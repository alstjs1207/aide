import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fixture } from './fixtures.mjs'
import { analyze, projectFrom, applyScan, feature, proof, proofIsCurrent } from '../desktop/analyze.mjs'
import { ObservationBook } from '../desktop/observations.mjs'
import { impactScope, affected, stableJobs } from '../desktop/impact.mjs'
import { savePortable } from '../desktop/portable.mjs'
const source = 'function bell(){return 1}\nfunction drum(){return 3}\n'
async function setup(t) {
  const local = fixture(t)
  const repo = fixture(t)
  repo.write('index.html', '<button>bell</button><script src="events.js"></script>')
  repo.write('events.js', source)
  const p = projectFrom(repo.root, await analyze(repo.root))
  const s = p.screens[0]
  const nodes = ['bell', 'drum'].map((label, i) => ({
    label,
    key: '#' + label,
    tag: 'button',
    box: [i * 80, 0, 80, 60],
  }))
  s.pic = { nodes }
  savePortable(p)
  const file = '.aide/observations/' + p.id + '.json'
  const open = () => new ObservationBook(local.root)
  const book = open()
  function result(n, text = n.label) {
    const deps = impactScope(
      p,
      s,
      [],
      [
        {
          file: 'events.js',
          functions: [source.length, source.indexOf('}') + 1, source.length - 1].map((endOffset, i) => ({
            ranges: [{ endOffset, count: Number(!i || i - 1 === nodes.indexOf(n)) }],
          })),
        },
      ],
    )
    return { changes: [text], timing: [], refs: [], observed: true, dependencies: deps }
  }
  for (const node of nodes) assert.ok(book.remember(p, s, node, 'tap', undefined, result(node)))
  return { repo, p, s, nodes, book, file, open, result }
}
test('project observations survive restart, select functions, keep prior outcomes and fail closed on removal', async (t) => {
  const { repo, p, s, nodes, book, file, open, result } = await setup(t)
  const restart = open()
  const prior = book.view(p)
  assert.deepEqual(restart.view(p), prior)
  const before = repo.read(file)
  assert.equal(await restart.recheck(p, {}), false)
  assert.equal(repo.read(file), before)
  repo.write('events.js', source.replace('1', '2'))
  p.scan = await analyze(p.root)
  const calls = []
  const preview = {
    interaction: async (p, s, n) => {
      calls.push(n.label)
      return result(n, '2회')
    },
  }
  assert.equal(await restart.recheck(p, preview), true)
  assert.deepEqual(calls, ['bell'])
  const next = open().view(p)
  assert.equal(next.last.kept, 1)
  assert.deepEqual(next.entries[0], prior.entries[0])
  assert.equal(next.entries[1].history[0].changes[0], 'bell')
  assert.equal(next.entries[1].changed, true)
  repo.write('events.js', source + '\nconst shared=true')
  p.scan = await analyze(p.root)
  s.pic.nodes = [nodes[0]]
  await restart.recheck(p, preview)
  assert.deepEqual(calls, ['bell', 'bell'])
  assert.ok(restart.view(p).entries[0].stale)
  assert.deepEqual(restart.view(p).entries[0].changes, ['drum'])
})
test('portable edits never authorize replay and concurrent writes preserve the external version', async (t) => {
  const { repo, p, file, open, s, book, nodes, result } = await setup(t)
  const modified = repo.read(file).replaceAll('"bell"', '"elsewhere"')
  repo.write(file, modified)
  const other = open()
  assert.equal(other.view(p).imported, 1)
  assert.equal(other.view(p).entries.length, 1)
  assert.equal(book.remember(p, s, nodes[0], 'tap', undefined, result(nodes[0])), false)
  assert.equal(repo.read(file), modified)
  assert.ok(book.view(p).warning)
  repo.write(file, '{')
  assert.ok(open().view(p).warning)
})
test('untrusted paths are not followed and sensitive text is redacted', async (t) => {
  const { repo, p, s, file, nodes, book, open, result } = await setup(t)
  assert.ok(book.remember(p, s, nodes[0], 'hold', undefined, result(nodes[0], 'abc@example.com')))
  assert.equal(repo.read(file).includes('abc@example.com'), false)
  const target = fixture(t).write('external', 'private')
  fs.renameSync(repo.file(file), repo.file(file + '.old'))
  fs.symlinkSync(target, repo.file(file))
  assert.ok(open().view(p).warning)
  assert.equal(fs.readFileSync(target, 'utf8'), 'private')
})
test('only exact automatic proofs can survive changes outside executed functions', async (t) => {
  const { repo, p, s, nodes, result } = await setup(t)
  p.automation = {}
  const deps = result(nodes[1]).dependencies
  s.dependencies = deps
  const f = feature({ title: 'drum', condition: 'listen', screen: s.id, files: ['events.js'] })
  f.autoTest = { dependencies: deps }
  p.features = [f]
  proof(p, f, true, 'checked', '자동 실행 검사')
  const old = f.proof.at
  repo.write('events.js', source.replace('1', '2'))
  const scan = await analyze(p.root)
  assert.deepEqual(affected({ ...p, scan }, deps), [])
  applyScan(p, scan, stableJobs(p, scan))
  assert.equal(proofIsCurrent(p, f), true)
  assert.equal(f.proof.at, old)
  assert.ok(!s.outdated)
  f.condition = 'something else'
  assert.equal(proofIsCurrent(p, f), false)
})

test('a moved source reference follows the unchanged line without repeating the action', async (t) => {
  const { repo, p, s, nodes, book, result } = await setup(t)
  const info = result(nodes[1])
  info.refs = [{ file: 'events.js', digest: p.scan.files['events.js'].hash, line: 2, start: 2, end: 2 }]
  book.remember(p, s, nodes[1], 'hold', undefined, info)
  const before = book.view(p).entries[0]
  repo.write('events.js', source.replace('return 1', '\nreturn 2'))
  p.scan = await analyze(p.root)
  const after = book.view(p).entries[0]
  assert.equal(after.observedAt, before.observedAt)
  assert.equal(after.refs[0].line, 3)
  assert.equal(after.refs[0].digest, p.scan.files['events.js'].hash)
  assert.equal(after.stale, null)
})

test('discard a batch when the code changes again during a replay, then pick up the latest version', async (t) => {
  const { repo, p, file, book, result } = await setup(t)
  const raw = repo.read(file)
  repo.write('events.js', source.replace('1', '2'))
  p.scan = await analyze(p.root)
  const preview = {
    interaction: async (p, s, n) => {
      repo.write('events.js', source.replace('1', '4'))
      return result(n, '2회')
    },
  }
  assert.equal(await book.recheck(p, preview), false)
  assert.equal(repo.read(file), raw)
  assert.ok(book.view(p).entries[1].stale)
  p.scan = await analyze(p.root)
  assert.ok(await book.recheck(p, { interaction: async (p, s, n) => result(n, '4회') }))
  assert.equal(book.view(p).entries[1].changes[0], '4회')
})
