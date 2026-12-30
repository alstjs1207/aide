import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fixture } from './fixtures.mjs'
import {
  analyze,
  applyScan,
  projectFrom,
  feature,
  proof,
  scopeOf,
  expireEvidence,
  record,
} from '../desktop/analyze.mjs'
import {
  recordImplementation,
  citationFor,
  sourceRange,
  judgment,
  reportFor,
  observedControl,
} from '../desktop/evidence.mjs'
import { standard, applicableWeights, saveEffort, sizes } from '../desktop/progress.mjs'
import { Projects } from '../desktop/projects.mjs'

async function setup(t, count = 1) {
  const folder = fixture(t)
  const { write, file } = folder
  fs.mkdirSync(file('data'))
  write('app/index.html', '<title>저장</title><script src="logic.js"></script>')
  write(
    'app/logic.js',
    "// TODO\nimport { send } from './api.js'\nexport function save() {\n  return send(42)\n}\n",
  )
  write('app/api.js', 'export const send = id => id')
  write('app/PLAN.md', 'save()')
  write('app/logic.test.js', 'assert.ok(save())')
  write('app/package.json', '{}')
  write('app/view.html', '<button>other</button>')
  const root = file('app')
  const p = projectFrom(root, await analyze(root))
  p.features = Array.from({ length: count }, (_, i) =>
    feature({
      screen: p.selected,
      title: '저장' + i,
      files: ['index.html'],
      condition: '저장한다',
      status: 'check',
    }),
  )
  const [f] = p.features
  p.focus = f.id
  const repo = new Projects(file('data'), '', {}, () => {})
  repo.p = p
  const request = (op, a = {}) => repo.request(op, { project: p.id, id: f.id, version: f.version, ...a })
  const refresh = async () => applyScan(p, await analyze(root))
  const source = () => sourceRange(p, { file: 'logic.js', start: 3, end: 5 })
  const code = () => ({ kind: 'code', note: '저장할 때 send를 호출', ...source() })
  return { ...folder, root, p, f, repo, request, refresh, source, code }
}
const metrics = (p) => {
  const r = reportFor(p)
  return [r.implemented.value, r.verified.value, r.unknown.value]
}
test('evidence · no target is unscored, duplicates and archived conditions never inflate the denominator', async (t) => {
  const { p, f } = await setup(t)
  p.features = []
  p.archived = [f]
  p.proposals = [{ ...f, values: [100, 100, 100, 100, 100] }]
  assert.deepEqual(metrics(p), [null, null, null])
  f.links = [{ screen: p.screens[1].id, box: [0, 0, 1, 1] }]
  p.features = [f, f]
  assert.equal(reportFor(p).total, 1)
  assert.deepEqual(metrics(p), [0, 0, 100])
})
test('evidence · model, manual sliders and an unbacked verified status cannot earn credit', async (t) => {
  const { p, f } = await setup(t)
  f.status = 'verified'
  assert.deepEqual(metrics(p), [0, 0, 100])
  expireEvidence(p)
  assert.equal(f.status, 'stale')
  saveEffort(f, { weights: standard, values: [100, 100, 100, 100, 100], assessed: true })
  f.suggestion = { file: 'index.html' }
  assert.deepEqual(metrics(p), [0, 0, 100])
})
test('evidence · exactly 60% implemented, 40% verified, 20% unknown on the five payment conditions', async (t) => {
  const { p, code } = await setup(t, 5)
  const [a, b, c, d] = p.features
  for (const f of [a, b]) proof(p, f, true, '금액 대조 통과', '직접 확인')
  recordImplementation(p, c, code())
  recordImplementation(p, d, { kind: 'missing', note: '해당 분기 없음' })
  assert.deepEqual(metrics(p), [60, 40, 20])
  assert.deepEqual(
    reportFor(p).rows.map((r) => r.state),
    ['verified', 'verified', 'implemented', 'missing', 'unknown'],
  )
  assert.equal(reportFor(p).done, 2)
  c.size = 3
  assert.deepEqual(metrics(p), [71, 29, 14])
  assert.equal(reportFor(p).implemented.sum, 5)
  assert.equal(reportFor(p).weight, 7)
})
test('evidence · unverified code is not a pass and the latest failed check wins', async (t) => {
  const { f, p, code, request, write, refresh } = await setup(t)
  await request('evidence', code())
  assert.deepEqual(metrics(p), [100, 0, 0])
  await request('proof', { pass: true, note: '버튼 눌러 서버 응답 확인' })
  assert.deepEqual(metrics(p), [100, 100, 0])
  await request('proof', { pass: false, note: '서버 오류' })
  assert.equal(judgment(p, f).state, 'failed')
  assert.deepEqual(metrics(p), [0, 0, 0])
  write('app/api.js', 'export const send = id => id+1')
  await refresh()
  assert.deepEqual(metrics(p), [0, 0, 100])
  assert.equal(f.history.filter((h) => h.result).length, 2)
})
test('evidence · reviewed lines outlive unrelated edits, the verdict does not, and an edited line never revives', async (t) => {
  const { p, f, write, request, refresh, code, file } = await setup(t)
  const a = code()
  await request('evidence', a)
  const reopened = new Projects(file('data'), '', {}, () => {})
  const before = await reopened.request('boot', {})
  assert.equal(before.report.implemented.value, 100)
  assert.equal(before.p.features[0].implementation.digest, a.digest)
  assert.ok(!JSON.stringify(before.p.features).includes('return send(42)'))
  await request('proof', { pass: true, note: '통과' })
  write('app/view.html', '변경')
  await refresh()
  assert.deepEqual(metrics(p), [100, 100, 0])
  write('app/api.js', '// new\nexport const send = id => id')
  await refresh()
  // The passed check expires with its dependency. The reviewed code is still in place.
  assert.equal(f.status, 'stale')
  assert.equal(f.implementation.expired, undefined)
  assert.deepEqual(metrics(p), [100, 0, 0])
  const logic = fs.readFileSync(file('app/logic.js'), 'utf8')
  write('app/logic.js', '// 설명\n' + logic)
  await refresh()
  assert.equal(f.implementation.start, a.start + 1)
  assert.deepEqual(metrics(p), [100, 0, 0])
  write('app/logic.js', logic.replace('send(42)', 'send(43)'))
  await refresh()
  assert.equal(f.implementation.expired, true)
  write('app/logic.js', logic)
  await refresh()
  assert.deepEqual(metrics(p), [0, 0, 100])
  await request('evidence', code())
  assert.deepEqual(metrics(p), [100, 0, 0])
  await request('evidence', { kind: 'clear' })
  assert.deepEqual(metrics(p), [0, 0, 100])
})
test('evidence · reference validation rejects ambiguous, invented, sensitive and non-implementation records', async (t) => {
  const { p, write, refresh, source, request, code } = await setup(t)
  assert.equal(source().quote, 'export function save() {\n  return send(42)\n}')
  assert.equal(source().total, 6)
  const valid = { file: 'logic.js', quote: 'return send(42)', reason: '코드' }
  assert.deepEqual(citationFor(p, valid, 'Codex'), {
    file: 'logic.js',
    start: 4,
    end: 4,
    digest: source().digest,
    method: 'Codex',
    note: '코드',
  })
  for (const quote of ['', '// TODO', 'return missing()', 'send'])
    assert.equal(citationFor(p, { ...valid, quote }), undefined)
  for (const file of [
    'PLAN.md',
    'package.json',
    'logic.test.js',
    '../index.html',
    '.env',
    'secrets.js',
    'foo.js',
    'toString',
  ]) {
    assert.throws(() => sourceRange(p, { file, start: 1, end: 1 }), /구현 파일/)
    assert.equal(citationFor(p, { file, quote: 'save()' }), undefined)
  }
  for (const [start, end] of [
    [0, 1],
    [3, 1],
    [1, 7],
    [1.5, 2],
    [1, 90],
  ])
    assert.throws(() => sourceRange(p, { file: 'logic.js', start, end }), /1~50/)
  await assert.rejects(request('evidence', { ...code(), start: 1, end: 1 }), /구현 줄/)
  const stale = code()
  write('app/logic.js', 'function other() {}')
  await refresh()
  assert.throws(() => sourceRange(p, stale), /달라졌어요/)
  assert.deepEqual(metrics(p), [0, 0, 100])
})
test('evidence · file edits between viewing and saving block both code and manual proof', async (t) => {
  const { p, f, write, request, code } = await setup(t)
  const review = code(),
    scope = scopeOf(p, f).key
  write('app/logic.js', 'function nope() {}')
  await assert.rejects(request('evidence', { ...review, scope }), /변경/)
  await assert.rejects(request('proof', { scope, pass: true, note: 'old' }), /변경/)
  assert.equal(f.proof, null)
  assert.equal(f.implementation, undefined)
  assert.deepEqual(metrics(p), [0, 0, 100])
})
test('evidence · stale versions, unsupported actions, blank reasons and invalid sizes do not mutate history', async (t) => {
  const { request, f, p } = await setup(t)
  await assert.rejects(request('size', { size: 1, version: 12 }), /바뀌었/)
  for (const size of [null, 0, -1, 4, NaN, [], 1.5, '3', 10])
    await assert.rejects(request('size', { size }), /규모/)
  await assert.rejects(request('evidence', { kind: 'clear' }), /해제할/)
  await assert.rejects(request('evidence', { kind: 'code', note: ' ' }), /이유/)
  await assert.rejects(request('evidence', { kind: 'verified', note: 'fake' }), /유형/)
  assert.equal(f.version, 0)
  proof(p, f, true, 'ok', '직접 확인')
  for (const size of sizes) {
    const { report } = await request('size', { size })
    assert.equal(report.weight, size)
    assert.equal(report.verified.value, 100)
  }
})
test('evidence · unbound conditions use full inventory and offline projects suspend all credit', async (t) => {
  const { p, f, write, refresh } = await setup(t)
  f.files = []
  p.screens[0].file = ''
  proof(p, f, true, '통과', '직접 확인')
  assert.equal(f.proof.scope.all, true)
  p.offline = true
  assert.deepEqual(metrics(p), [0, 0, 100])
  p.offline = false
  assert.deepEqual(metrics(p), [100, 100, 0])
  write('app/random.py', 'ok')
  await refresh()
  assert.deepEqual(metrics(p), [0, 0, 100])
})
test('evidence · legacy passes require matching file hashes, a note and an authentic result record', async (t) => {
  const { p, f } = await setup(t)
  proof(p, f, true, 'passed', 'old')
  delete f.proof.scope
  expireEvidence(p)
  assert.ok(f.proof.scope)
  assert.deepEqual(metrics(p), [100, 100, 0])
  const valid = f.proof
  for (const patch of [
    { hash: 'changed' },
    { pass: false },
    { method: '' },
    { note: ' ' },
    { files: [] },
    { version: 20 },
  ]) {
    f.proof = { ...valid, ...patch }
    assert.equal(judgment(p, f).verified, false)
  }
})
test('evidence · a new named control is only implementation evidence and does not survive stale, missing or duplicate targets', async (t) => {
  const { p, f } = await setup(t)
  const s = p.screens[0],
    box = [0.1, 0.2, 0.5, 0.1]
  const node = { tag: 'button', key: '#save', label: '저장', box: [10, 20, 50, 10] }
  f.layout = { kind: 'button', label: '저장' }
  f.box = box
  s.pic = { nodes: [node], w: 100, h: 100, at: Date.now(), src: 'test' }
  assert.deepEqual(metrics(p), [0, 0, 100])
  observedControl(p, f, s, box)
  record(p, f, 'observed')
  assert.deepEqual(metrics(p), [100, 0, 0])
  s.outdated = true
  assert.deepEqual(metrics(p), [0, 0, 100])
  s.outdated = false
  s.pic.nodes.push({ ...node })
  assert.deepEqual(metrics(p), [0, 0, 100])
  s.pic.nodes = []
  assert.deepEqual(metrics(p), [0, 0, 100])
})
test('evidence · a negative finding expires when the agreed criterion changes', async (t) => {
  const { p, f, request } = await setup(t)
  await request('evidence', { kind: 'missing', note: '해당 동작 없음' })
  assert.equal(judgment(p, f).state, 'missing')
  await request('update', { ...f, condition: '시각을 함께 저장한다' })
  assert.deepEqual(metrics(p), [0, 0, 100])
  assert.equal(f.implementation.expired, true)
})
test('evidence · planning exclusions never receive completion credit or affect evidence', () => {
  assert.deepEqual(applicableWeights(standard, ['backend', 'connect']), [17, 25, 42, 0, 0, 16])
  assert.deepEqual(applicableWeights([0, 0, 0, 100, 0, 0], ['backend']), [0, 0, 0, 0, 0, 100])
  for (const key of ['build', 'backend', 'connect']) {
    const result = applicableWeights(standard, [key])
    assert.equal(
      result.reduce((a, b) => a + b),
      100,
    )
    assert.equal(result[{ build: 2, backend: 3, connect: 4 }[key]], 0)
  }
})

test('evidence · non-applicable phases or a contrary estimate do not undo a test verdict', async (t) => {
  const { p, f, request } = await setup(t)
  for (const pass of [true, false]) {
    proof(p, f, pass, '동작 확인', '직접 확인')
    await request('effort', {
      assessed: true,
      weights: applicableWeights(standard, ['backend']),
      values: [0, 0, 0, 0, 0],
    })
    assert.equal(judgment(p, f).state, pass ? 'verified' : 'failed')
  }
})
test('evidence · editing the linked criterion and restoring a removed condition both require a fresh review', async (t) => {
  const { p, f, request, code } = await setup(t)
  await request('evidence', code())
  await request('remove')
  assert.equal(reportFor(p).weight, 0)
  await request('restore')
  assert.deepEqual(metrics(p), [0, 0, 100])
  await request('evidence', code())
  await request('update', { ...f, condition: '결과도 보여준다' })
  assert.deepEqual(metrics(p), [0, 0, 100])
})
test('evidence · legacy record with no linked revision and new manual proof with an obsolete version are rejected', async (t) => {
  const { p, f, request } = await setup(t)
  f.files = []
  proof(p, f, true, '확인됨', '직접 확인')
  delete f.proof.scope
  expireEvidence(p)
  assert.equal(f.status, 'stale')
  await assert.rejects(request('proof', { pass: true, note: '통과', version: 0 }), /바뀌었/)
  assert.equal(reportFor(p).verified.value, 0)
})

test('rules · one function sends a condition back for a check, and a choice is offered only when it is accepted', async () => {
  const { needsRecheck } = await import('../desktop/analyze.mjs')
  const { choiceBlocked } = await import('../desktop/mismatch-rules.mjs')
  const after = (status, options) => {
    const f = { status }
    needsRecheck(f, options)
    return f.status
  }
  for (const status of ['verified', 'failed', 'check']) assert.equal(after(status), 'stale')
  assert.equal(after('verified', { passOnly: true }), 'stale')
  assert.equal(after('failed', { passOnly: true }), 'failed')
  assert.equal(after('build'), 'build')
  assert.equal(choiceBlocked({ state: 'open' }, 'code'), null)
  assert.equal(choiceBlocked({ state: 'open', stale: 'code' }, 'plan'), null)
  assert.ok(choiceBlocked({ state: 'open', stale: 'code' }, 'code'))
  assert.ok(choiceBlocked({ state: 'open', stale: 'doc' }, 'plan'))
  assert.equal(choiceBlocked({ state: 'open', stale: 'doc' }, 'dismiss'), null)
  assert.ok(choiceBlocked({ state: 'plan' }, 'dismiss'))
  // The condition itself must not be written out again anywhere else.
  const { default: fs } = await import('node:fs')
  for (const file of fs.readdirSync('desktop').filter((x) => x.endsWith('.mjs'))) {
    const text = fs.readFileSync('desktop/' + file, 'utf8')
    if (file !== 'analyze.mjs') assert.doesNotMatch(text, /=== 'verified'\) \w+\.status = 'stale'/, file)
    assert.equal(/!== c\.before|!== c\.after/.test(text) && file !== 'agent.mjs', false, file)
  }
})
