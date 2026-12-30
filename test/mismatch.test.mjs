import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fakeCodex, fixture } from './fixtures.mjs'
import { analyze, projectFrom } from '../desktop/analyze.mjs'
import { adopt } from '../desktop/automation.mjs'
import { inventory } from '../desktop/discovery.mjs'
import { reportFor } from '../desktop/evidence.mjs'
import { locate, openMismatches } from '../desktop/mismatch.mjs'
import { restorePortable } from '../desktop/portable.mjs'

let cli, bin, Projects
before(async () => {
  bin = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sf-tests-')))
  cli = fakeCodex(bin)
  const { cliEnv } = await import('../desktop/providers.mjs')
  Object.assign(cliEnv, cli.env)
  ;({ Projects } = await import('../desktop/projects.mjs'))
})
after(() => fs.rmSync(bin, { force: true, recursive: true }))

const plan = '# 대여소\n\n- 한 사람은 최대 3권까지 빌릴 수 있습니다. 반납은 7일 안에 합니다.\n'
const code = 'export function rent(books) {\n  if (books.length > 3) return false\n  return true\n}\n'
const difference = (extra = {}) => ({
  quote: '최대 3권까지 빌릴 수 있습니다',
  title: '대여 한도',
  actual: '이미 3권을 빌려도 한 권을 더 빌릴 수 있다.',
  condition: '3권을 빌린 상태에서는 더 빌릴 수 없다.',
  check: '3권을 빌린 뒤 한 권을 더 빌려 거절되는지 확인',
  evidence: 'S1',
  screen: '/',
  existing: 0,
  ...extra,
})
const feature = (title, condition, extra = {}) => ({
  title,
  condition,
  check: '버튼을 눌러 확인',
  route: '/',
  evidence: 'S1',
  reason: '대여 처리',
  existing: 0,
  ...extra,
})
const answer = (mismatches, features = []) => ({
  goal: '대여',
  reply: '비교했습니다.',
  mismatches,
  features,
})
async function init(t) {
  const ctx = fixture(t)
  ctx.write('source/index.js', code)
  ctx.write('source/README.md', plan)
  const root = ctx.file('source')
  const repo = new Projects(ctx.file('profile'), '', {}, () => {}, { provider: 'codex' })
  fs.mkdirSync(repo.folder)
  const p = (repo.p = projectFrom(root, await analyze(root)))
  const run = (op, a = {}) => repo.request(op, { project: p.id, ...a }, new AbortController().signal)
  const scan = (value) => {
    cli.set({ answer: value })
    return run('discover', { provider: 'codex', force: true })
  }
  const decide = (choice, m = p.mismatches[0]) => run('resolveMismatch', { id: m.id, choice })
  return { ...ctx, repo, p, run, scan, decide, root }
}

test('mismatch · quotes resolve to whole sentences, wrapped paragraphs and table rows, never to invented text', () => {
  const lines = [
    '# 규칙',
    '- **최대 3권**까지 빌립니다. 반납은 7일입니다.',
    '- [ ] 최대 5권으로 늘리기',
    '| 단골 | 5% |',
    '연체하면 하루에',
    '500원을 냅니다.',
  ].map((text, i) => ({ line: i + 1, text }))
  const docs = [{ file: 'README.md', digest: 'd', lines }]
  assert.deepEqual(locate(docs, '최대 3권까지'), {
    file: 'README.md',
    line: 2,
    digest: 'd',
    planned: '최대 3권까지 빌립니다.',
  })
  assert.equal(locate(docs, '반납은 7일입니다.').planned, '반납은 7일입니다.')
  assert.equal(locate(docs, '| 단골 | 5% |').line, 4)
  assert.deepEqual(locate(docs, '연체하면 하루에 500원을 냅니다.'), {
    file: 'README.md',
    line: 5,
    digest: 'd',
    planned: '연체하면 하루에 500원을 냅니다.',
  })
  for (const quote of ['최대 5권으로 늘리기', '최대 4권까지', '', '3', undefined])
    assert.equal(locate(docs, quote), undefined)
})
test('mismatch · automatic setup keeps contradicting behavior out of conditions and progress', async (t) => {
  const { root, p } = await init(t)
  const p2 = projectFrom(root, await analyze(root))
  const input = inventory(p2)
  const scene = { base: p2.screens[0], ref: 'V1', meta: { w: 1, h: 1, nodes: [], title: '' }, steps: [] }
  const raw = { ...difference(), screen: 'V1' }
  adopt(
    p2,
    { views: [scene], traces: [], runs: 1, issues: [] },
    input,
    {
      goal: '대여',
      reply: '',
      scenes: [],
      mismatches: [raw, { ...raw, quote: '최대 9권까지 빌릴 수 있습니다' }, { ...raw, evidence: 'S99' }],
      features: [
        {
          ...feature('추가 대여', raw.actual),
          screen: 'V1',
          target: '',
          trace: '',
          expect: [],
          support: '',
          missingUI: '',
        },
      ],
    },
    'codex',
  )
  assert.equal(p2.features.length, 0)
  assert.equal(p2.mismatches.length, 1)
  assert.deepEqual(p2.automation.mismatches, { count: 1, skipped: 2 })
  assert.equal(reportFor(p2).total, 0)
  assert.equal(p2.mismatches[0].doc.line, 3)
  assert.equal(p.features.length, 0)
})
test('mismatch · planned side becomes an unimplemented condition and can be undone', async (t) => {
  const { p, scan, decide, read } = await init(t)
  const r = await scan(answer([difference()], [feature('대여 한도', '3권이면 추가 대여가 허용된다.')]))
  assert.equal(r.mismatched, 1)
  assert.equal(p.discovery.items.length, 0)
  assert.equal(p.discovery.mismatches, undefined)
  const next = await decide('plan')
  assert.equal(next.discoveryStale, false)
  assert.equal(next.report.rows[0].state, 'missing')
  assert.equal(p.features[0].condition, difference().condition)
  assert.match(p.features[0].plan, /README\.md 3행/)
  assert.equal(read('source/README.md'), plan)
  assert.equal(read('source/index.js'), code)
  await assert.rejects(decide('code'), /이미 처리한/)
  // The same answer does not ask again while its condition exists.
  await scan(answer([difference()]))
  assert.equal(openMismatches(p).length, 0)
  await decide('reopen')
  assert.equal(p.features.length, 0)
  assert.equal(openMismatches(p).length, 1)
  await decide('plan')
  p.features[0].version++
  await assert.rejects(decide('reopen'), /완료 조건이 바뀌었어요/)
})
test('mismatch · accepted code is evidence until that code changes, then the question returns', async (t) => {
  const { p, scan, decide, write } = await init(t)
  await scan(answer([difference()]))
  const next = await decide('code')
  assert.equal(next.report.rows[0].state, 'implemented')
  assert.equal(p.features[0].condition, difference().actual)
  await scan(answer([difference()]))
  assert.equal(openMismatches(p).length, 0)
  write('source/index.js', code.replace('> 3', '> 5'))
  await scan(answer([difference({ actual: '5권까지 빌릴 수 있다.' })]))
  assert.equal(openMismatches(p).length, 1)
})
test('mismatch · an existing condition that copied the bug is corrected in place and restorable', async (t) => {
  const { p, run, scan, decide } = await init(t)
  await run('add', {
    screen: p.screens[0].id,
    title: '추가 대여',
    condition: '3권이어도 추가 대여를 허용한다.',
    check: '확인',
    status: 'check',
  })
  const id = p.features[0].id
  await scan(
    answer(
      [difference({ existing: 1 })],
      [feature('추가 대여', '3권이어도 추가 대여를 허용한다.', { existing: 1 })],
    ),
  )
  assert.equal(p.discovery.items.length, 0)
  await decide('plan')
  assert.equal(p.features.length, 1)
  assert.equal(p.features[0].id, id)
  assert.equal(p.features[0].condition, difference().condition)
  await decide('reopen')
  assert.equal(p.features[0].condition, '3권이어도 추가 대여를 허용한다.')
})
test('mismatch · unrelated edits move citations; edited sources or sentences ask for another analysis', async (t) => {
  const { p, run, scan, decide, write } = await init(t)
  await scan(answer([difference()]))
  const m = p.mismatches[0]
  const start = m.sources[0].start
  write('source/index.js', '// note\n' + code)
  write('source/README.md', '소개\n' + plan)
  await run('scan')
  assert.equal(m.stale, undefined)
  assert.equal(m.sources[0].start, start + 1)
  assert.equal(m.doc.line, 4)
  write('source/index.js', code.replace('> 3', '>= 3'))
  await run('scan')
  assert.equal(m.stale, 'code')
  await assert.rejects(decide('code'), /다시 분석/)
  // A fixed difference disappears once a new analysis no longer reports it.
  await scan(answer([]))
  assert.equal(p.mismatches.length, 0)
})
test('mismatch · one missing answer does not discard an open question; secrets are never stored', async (t) => {
  const { p, scan } = await init(t)
  await scan(
    answer([difference(), difference({ quote: '반납은 7일 안에 합니다.', actual: 'api_key=abcd1234' })]),
  )
  assert.equal(p.mismatches.length, 1)
  await scan(answer([]))
  assert.equal(openMismatches(p).length, 1)
})
test('mismatch · shared records restore decisions and reject malformed ones', async (t) => {
  const { p, scan, decide, root, file } = await init(t)
  await scan(
    answer([
      difference(),
      difference({
        quote: '반납은 7일 안에 합니다.',
        title: '반납 기한',
        actual: '반납 기한이 없다.',
        condition: '7일 뒤 연체로 표시한다.',
      }),
    ]),
  )
  await decide('plan')
  const fresh = projectFrom(root, await analyze(root))
  assert.equal(restorePortable(fresh), true)
  assert.deepEqual(
    fresh.mismatches.map((m) => [m.id, m.state, m.planned, m.feature]),
    p.mismatches.map((m) => [m.id, m.state, m.planned, m.feature]),
  )
  assert.ok(fs.existsSync(file('source/.aide')))
})
test('shared records · screens, their conditions and the compared sentences come back without a run', async (t) => {
  const { p, scan, decide, root } = await init(t)
  await scan(answer([difference()]))
  await decide('plan')
  const base = p.screens[0]
  const scene = { ...base, id: 'opened', title: '연체 목록', scene: true, auto: { base: base.id } }
  p.screens.push(scene)
  p.mismatches[0].screen = scene.id
  p.features[0].screen = scene.id
  p.features[0].effort = { weights: [5, 5, 40, 40, 5, 5] }
  const { savePortable } = await import('../desktop/portable.mjs')
  savePortable(p)
  const fresh = projectFrom(root, await analyze(root))
  assert.equal(restorePortable(fresh), true)
  const titleOf = (project, id) => project.screens.find((s) => s.id === id)?.title
  assert.deepEqual(
    fresh.screens.map((s) => s.title),
    p.screens.map((s) => s.title),
  )
  assert.equal(titleOf(fresh, fresh.mismatches[0].screen), '연체 목록')
  assert.equal(titleOf(fresh, fresh.features[0].screen), '연체 목록')
  assert.deepEqual(fresh.features[0].effort.weights, [5, 5, 40, 40, 5, 5])
  assert.ok(p.comparison.items.length > 0)
  const facts = ({ items, total, documents, at }) => ({ items, total, documents, at })
  assert.deepEqual(facts(fresh.comparison), facts(p.comparison))
  // Opening the record alone does not write it again.
  const { head } = fresh.portable
  savePortable(fresh)
  assert.equal(fresh.portable.head, head)
})
