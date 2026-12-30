import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fakeCodex, fixture } from './fixtures.mjs'
import { analyze, projectFrom } from '../desktop/analyze.mjs'
import { batchesOf, compare, requirementsOf } from '../desktop/compare.mjs'
import { infer } from '../desktop/agent.mjs'
import { inventory, planFiles } from '../desktop/discovery.mjs'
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

const spec = [
  '# 이어하기',
  '## ADDED Requirements',
  '### Requirement: 한 번의 이어하기',
  '게임은 끝난 판을 한 번 이어서 할 수 있게 한다.',
  '#### Scenario: 광고 보기',
  '- **WHEN** 광고를 끝까지 본다',
  '- **THEN** 같은 판을 이어서 시작한다',
  '- [ ] 아직 하지 않은 작업입니다',
  '```',
  '코드 예시는 요구사항이 아닙니다.',
  '```',
  '| 항목 | 값 |',
  '| --- | --- |',
  '| 준비 시간 | 3초 동안 기다린다 |',
].join('\n')
const code = 'export function canResume() {\n  return false\n}\n'
async function init(t) {
  const ctx = fixture(t)
  ctx.write('source/index.js', code)
  ctx.write('source/README.md', '# 게임\n\n점수는 화면 위에 항상 보입니다.\n')
  ctx.write('source/openspec/changes/resume/specs/resume/spec.md', spec)
  ctx.write(
    'source/openspec/changes/archive/old/specs/old/spec.md',
    '# 옛 기획\n\n지난 기획의 문장입니다.\n',
  )
  const root = ctx.file('source')
  const repo = new Projects(ctx.file('profile'), '', {}, () => {}, { provider: 'codex' })
  fs.mkdirSync(repo.folder)
  const p = (repo.p = projectFrom(root, await analyze(root)))
  const run = (op, a = {}) => repo.request(op, { project: p.id, ...a }, new AbortController().signal)
  return { ...ctx, repo, p, run, root }
}
const empty = { same: 0, title: '', actual: '', condition: '', check: '', evidence: '', note: '' }
const options = { provider: 'codex', signal: new AbortController().signal }
const differing = {
  verdict: 'differs',
  title: '이어하기',
  actual: '끝난 판을 이어서 할 수 없다.',
  condition: '끝난 판을 한 번 이어서 할 수 있다.',
  check: '판을 끝낸 뒤 이어하기를 누른다',
}

test('compare · specs in nested folders are split into every sentence, without tasks, code, headings or archives', async (t) => {
  const { p } = await init(t)
  assert.deepEqual(planFiles(p).sort(), ['README.md', 'openspec/changes/resume/specs/resume/spec.md'])
  const rows = requirementsOf(p)
  assert.deepEqual(
    rows.map((r) => r.planned).sort(),
    [
      'THEN 같은 판을 이어서 시작한다',
      '게임은 끝난 판을 한 번 이어서 할 수 있게 한다.',
      '점수는 화면 위에 항상 보입니다.',
      '| 준비 시간 | 3초 동안 기다린다 |',
    ].sort(),
  )
  assert.match(rows.find((r) => r.planned.startsWith('THEN')).given, /WHEN 광고를 끝까지 본다/)
  assert.equal(rows.find((r) => r.planned.startsWith('게임은')).line, 4)
  assert.deepEqual(
    batchesOf(rows, 3)
      .map((b) => b.length)
      .reduce((a, b) => a + b),
    4,
  )
})

test('compare · a number left out is asked for again, and what never gets an answer stays visible', async (t) => {
  const { p } = await init(t)
  const asked = []
  const { comparison } = await compare(p, {
    ...options,
    async execute({ query }) {
      const { requirements, snippets } = JSON.parse(query)
      asked.push(requirements.length)
      const id = snippets.find((s) => s.file === 'index.js').id
      return {
        results: requirements
          .filter((r) => (asked.length > 1 ? !/점수/.test(r.text) : /게임은/.test(r.text)))
          .map(({ number }) => ({ ...empty, number, verdict: 'match', evidence: id })),
      }
    },
  })
  assert.deepEqual(asked, [4, 3])
  assert.equal(comparison.total, 4)
  assert.equal(comparison.items.length, 3)
  assert.ok(!comparison.items.some((x) => /점수/.test(x.text)))
})

test('compare · verdicts need code, shared causes become one item, and no answer is taken as a match', async (t) => {
  const { p } = await init(t)
  const { items, comparison } = await compare(p, {
    ...options,
    async execute({ query }) {
      const { requirements, snippets } = JSON.parse(query)
      const id = snippets.find((s) => s.file === 'index.js').id
      const first = requirements.find((r) => /게임은/.test(r.text)).number
      return {
        results: requirements.map(({ number, text }) => {
          if (number === first) return { ...empty, ...differing, number, evidence: id }
          if (/THEN/.test(text)) return { ...empty, ...differing, number, evidence: id, same: first }
          return { ...empty, number, verdict: 'match', evidence: /점수/.test(text) ? 'S999' : id }
        }),
      }
    },
  })
  assert.equal(items.length, 1)
  assert.deepEqual(
    items[0].also.map((x) => x.line),
    [7],
  )
  const of = (word) => comparison.items.find((x) => x.text.includes(word)).verdict
  assert.equal(of('점수'), 'unclear')
  assert.equal(of('준비'), 'match')
  assert.equal(of('THEN'), 'differs')
})

test('compare · analysis keeps what was compared, reports a failed comparison, and survives without one', async (t) => {
  const { p, run, write } = await init(t)
  cli.set({
    answer: { goal: '게임', reply: '정리했습니다.', mismatches: [], features: [] },
    compare: [{ text: '게임은', ...differing, evidence: 'S1' }],
  })
  await run('discover', { provider: 'codex', force: true })
  assert.equal(p.mismatches.length, 1)
  assert.equal(p.mismatches[0].title, '이어하기')
  assert.equal(p.comparison.total, 4)
  assert.equal(p.comparison.items.length, 4)
  assert.equal(p.comparison.outdated, false)
  await run('discover', { provider: 'codex', force: true })
  assert.equal(p.mismatches.length, 1)
  write('source/index.js', code + '// 바뀐 코드\n')
  await run('scan', { manual: true })
  assert.equal(p.comparison.outdated, true)
  const failing = await compare(p, {
    ...options,
    execute: () => Promise.reject(Error('사용 한도')),
  }).catch((e) => e.message)
  assert.equal(failing, '사용 한도')
})

test('compare · a difference the user reports needs a real sentence, is decided like others and is shared', async (t) => {
  const { p, run, root } = await init(t)
  const form = { quote: '점수는 화면 위에 항상 보입니다.', actual: '점수가 끝난 뒤에만 보인다.' }
  await assert.rejects(
    run('addMismatch', { ...form, quote: '없는 문장을 지어냈습니다.' }),
    /찾지 못했어요/,
  )
  await assert.rejects(run('addMismatch', { ...form, actual: ' ' }), /어떻게 동작/)
  await run('addMismatch', form)
  await assert.rejects(run('addMismatch', form), /이미 목록에 있는/)
  const [m] = p.mismatches
  assert.equal(m.condition, form.quote)
  assert.deepEqual(m.sources, [])
  const copy = projectFrom(root, await analyze(root))
  assert.equal(restorePortable(copy), true)
  assert.equal(copy.mismatches[0].manual, true)
  await run('resolveMismatch', { id: m.id, choice: 'code' })
  const f = p.features.at(-1)
  assert.equal(f.condition, form.actual)
  assert.ok(!f.implementation)
})

test('comparison · a sentence in a paragraph of several lines points to its own line', async (t) => {
  const ctx = fixture(t)
  ctx.write('index.js', code)
  ctx.write(
    'README.md',
    '# 조작\n\n시작 버튼을 누릅니다\n그러면 판이 열립니다. 틀리면 목숨이\n하나 줄어듭니다.\n오 초가 지나면 콤보가 풀립니다.\n\n점수는 위에 보입니다.\n',
  )
  const p = projectFrom(ctx.root, await analyze(ctx.root))
  assert.deepEqual(
    requirementsOf(p).map((r) => [r.line, r.planned]),
    [
      [3, '시작 버튼을 누릅니다 그러면 판이 열립니다.'],
      [4, '틀리면 목숨이 하나 줄어듭니다.'],
      [6, '오 초가 지나면 콤보가 풀립니다.'],
      [8, '점수는 위에 보입니다.'],
    ],
  )
})

test('compare · neither request of the default analysis carries a value, and plain sentences stay readable', async (t) => {
  const { hidden, plain } = JSON.parse(
    fs.readFileSync(new URL('./secret-lines.json', import.meta.url), 'utf8'),
  )
  const { write, root } = await init(t)
  // The lines of the fourth quality review, in a plan document and in the source.
  const lines = hidden.slice(0, 20)
  const kept = plain.slice(0, 20)
  write('source/README.md', '# 로그인\n\n' + lines.map(([line]) => '- ' + line + '\n').join(''))
  write('source/docs/PRD.md', '# 규칙\n\n' + kept.map((line) => '- ' + line + '\n').join(''))
  write(
    'source/index.js',
    lines.map(([line]) => '// ' + line + '\n').join('') + 'export function login() {\n  return 1\n}\n',
  )
  const p = projectFrom(root, await analyze(root))
  const data = fs.mkdtempSync(path.join(bin, 'data-'))
  const log = path.join(bin, 'test-bin/compare.jsonl')
  fs.rmSync(log, { force: true })
  cli.set({})
  await compare(p, { ...options, data })
  const compared = fs.readFileSync(log, 'utf8').trim().split('\n')
  cli.set({ answer: { goal: '', reply: '', scenes: [], features: [] } })
  const query = JSON.stringify(inventory(p, true).request)
  await infer({ p, ...options, data, progress: () => {}, mode: 'tour', query })
  const tour = cli.last().raw
  for (const sent of [...compared.map((line) => JSON.parse(line).raw), tour])
    for (const [line, value] of lines) {
      const inJson = JSON.stringify(value).slice(1, -1)
      assert.ok(!sent.includes(value) && !sent.includes(inJson), line)
    }
  const asked = compared
    .flatMap((line) => JSON.parse(JSON.parse(line).raw.trim().split('\n').at(-1)).requirements)
    .map((r) => (r.given || '') + '\n' + r.text)
    .join('\n')
  // Marks such as ` and ** go before a sentence is compared.
  const bare = (text) => text.replace(/[`*_\s]/g, '')
  assert.deepEqual(
    kept.filter((line) => !bare(asked).includes(bare(line))),
    [],
  )
})
