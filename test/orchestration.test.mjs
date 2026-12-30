import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fixture } from './fixtures.mjs'
import { projectFrom, analyze, record, proof, applyScan } from '../desktop/analyze.mjs'
import { syncPlans } from '../desktop/automation.mjs'
import { startQueue, AgentPool, prepareQueue, manageQueue } from '../desktop/orchestrator.mjs'
import { usage } from '../desktop/usage.mjs'
import { savePortable, restorePortable } from '../desktop/portable.mjs'
const plan = (n) => '- [ ] ‘검색' + n + '’ 버튼 추가. 필터 목록을 모달로 표시한다.'
async function setup(t, count) {
  const repo = fixture(t)
  repo.write('index.html', '<h1>검색</h1>')
  repo.write('TASKS.md', Array.from({ length: count }, (_, i) => plan(i)).join('\n'))
  const p = projectFrom(repo.root, await analyze(repo.root))
  p.automation = {}
  startQueue(p, 'codex')
  syncPlans(p)
  prepareQueue(p)
  assert.equal(p.agents.jobs.length, count)
  return { ...repo, p }
}
const response = (role, items) => {
  const rows = items.map(({ id, label, kind }) => {
    if (role === 'ux')
      return {
        id,
        design: {
          kind,
          summary: label,
          sections: [{ title: label, description: '', format: 'list', items: [{ name: label }] }],
        },
      }
    if (role === 'behavior') return { id, action: '선택', result: '표시', exception: '비어 있음' }
    return { id, verdict: 'accept', note: '요구사항 일치' }
  })
  return { [{ ux: 'designs', behavior: 'flows', audit: 'reviews' }[role]]: rows }
}
const turn = () => new Promise((r) => setTimeout(r, 15))
async function settle(pool, p) {
  for (let n = 0; n < 300; n++) {
    pool.pump(p, 'codex', () => {})
    if (!pool.active.size) return
    await turn()
  }
  assert.fail('queue blocked')
}
test('agents · all plans, bounded fanout, selection, independent review and a single changed requirement', async (t) => {
  const { p, read, write } = await setup(t, 13)
  const calls = []
  const pool = new AgentPool(
    () => {},
    async ({ role, query }) => {
      const { plannedUI } = JSON.parse(query)
      if (role === 'behavior') assert.ok(plannedUI.every((j) => j.design && !j.flow))
      if (role === 'audit') assert.ok(plannedUI.every((j) => j.design && j.flow))
      calls.push({ role, plannedUI })
      return response(role, plannedUI)
    },
  )
  pool.pump(p, 'codex', () => {})
  assert.equal(pool.active.size, 2)
  assert.deepEqual(
    calls.map((c) => c.role),
    ['ux', 'ux'],
  )
  p.agents.priority = p.features.at(-1).id
  await settle(pool, p)
  assert.equal(calls[2].plannedUI[0].id, p.features.at(-1).id)
  for (const role of ['ux', 'behavior', 'audit']) {
    const selected = calls.filter((c) => c.role === role)
    assert.equal(selected.flatMap((c) => c.plannedUI).length, 13)
    assert.ok(selected.every((c) => c.plannedUI.length <= 3))
  }
  assert.ok(p.features.every((f) => f.flow && !f.proof && f.prototype.provider === 'codex'))
  calls.length = 0
  write('TASKS.md', read('TASKS.md').replace(plan(2), plan(2) + ' 상세 조건 변경') + '\n' + plan(13))
  applyScan(p, await analyze(p.root))
  syncPlans(p)
  prepareQueue(p)
  assert.equal(p.agents.jobs.filter((j) => j.state === 'waiting').length, 2)
  await settle(pool, p)
  assert.deepEqual(
    calls
      .flatMap((c) => c.plannedUI)
      .map((r) => r.label)
      .sort(),
    ['검색13', '검색13', '검색13', '검색2', '검색2', '검색2'],
  )
})
test('agents · rejected design stays unpublished, retry, quota pause and resume from a saved stage', async (t) => {
  const { p } = await setup(t, 1)
  let count = 0
  const exec = async ({ role, query }) => {
    const items = JSON.parse(query).plannedUI
    if (role === 'ux' && !count++) throw Error('사용 한도')
    if (role === 'audit') return { reviews: [{ id: items[0].id, verdict: 'revise', note: '주제 누락' }] }
    return response(role, items)
  }
  const pool = new AgentPool(() => {}, exec)
  await settle(pool, p)
  assert.ok(p.agents.paused)
  manageQueue(p, 'resume')
  await settle(pool, p)
  assert.equal(p.agents.jobs[0].state, 'failed')
  assert.equal(p.features[0].prototype.provider, '')
  manageQueue(p, 'retry')
  await settle(
    new AgentPool(
      () => {},
      async ({ role, query }) => response(role, JSON.parse(query).plannedUI),
    ),
    p,
  )
  assert.equal(p.agents.jobs[0].state, 'done')
})
test('agents · a file changed during generation or a manual edit supersedes in-flight work', async (t) => {
  const { p, write } = await setup(t, 2)
  const pool = new AgentPool(
    () => {},
    async ({ role, query }) => response(role, JSON.parse(query).plannedUI),
  )
  pool.pump(p, 'codex', () => {})
  write('TASKS.md', plan(0) + '\n- [ ] ‘검색1’ 버튼 추가. 결과를 표로 표시한다.')
  p.features[0].manualDesign = true
  prepareQueue(p)
  await settle(pool, p)
  assert.equal(p.agents.jobs.length, 1)
  assert.ok(p.agents.awaitScan)
  assert.ok(p.features.every((f) => !f.prototype.provider))
})
test('agents · editing code neither repeats a finished design nor discards one in flight', async (t) => {
  const { p, write, root } = await setup(t, 2)
  let calls = 0
  const pool = new AgentPool(
    () => {},
    async ({ role, query }) => {
      if (!calls++) write('index.html', '<h1>검색</h1><!-- 작성 중 수정 -->')
      return response(role, JSON.parse(query).plannedUI)
    },
  )
  await settle(pool, p)
  assert.equal(calls, 3)
  assert.ok(p.agents.jobs.every((j) => j.state === 'done'))
  write('index.html', '<h1>검색</h1><!-- 주석 -->')
  applyScan(p, await analyze(root))
  syncPlans(p)
  prepareQueue(p)
  await settle(pool, p)
  assert.equal(calls, 3)
})
test('agents · the daily limit pauses background design before another request', async (t) => {
  const { p } = await setup(t, 1)
  const previous = usage.data
  t.after(() => (usage.data = previous))
  usage.data = { days: {}, limit: 10 }
  for (let i = 0; i < 10; i++) usage.start(true)
  const pool = new AgentPool(
    () => {},
    () => assert.fail('request sent'),
  )
  pool.pump(p, 'codex', () => {})
  assert.ok(p.agents.paused)
  assert.match(p.agents.reason, /한도/)
  usage.setLimit(30)
  manageQueue(p, 'resume')
  assert.equal(usage.exhausted(), false)
  assert.throws(() => usage.setLimit(5))
})
test('portable · explicit fields only, local proof invalidation, history, fresh records and conflicting writers', async (t) => {
  const { p, read } = await setup(t, 1)
  const f = p.features[0]
  p.goal = '포터블'
  f.plan = '결정 사항'
  f.messages.push({ who: 'user', text: 'private-message' })
  record(p, f, '이벤트', { note: 'private-note' })
  proof(p, f, true, 'private-proof', 'test')
  savePortable(p)
  const all = fs
    .readdirSync(p.root + '/.aide', { recursive: true })
    .filter((k) => k.endsWith('.json'))
    .map((k) => read('.aide/' + k))
    .join('')
  assert.doesNotMatch(all, /private-|messages|autoTest|\/Users\//)
  const restored = projectFrom(p.root, await analyze(p.root))
  assert.ok(restorePortable(restored))
  assert.equal(restored.goal, p.goal)
  assert.equal(restored.features[0].history.length, f.history.length)
  assert.equal(restored.features[0].proof, null)
  assert.equal(restored.features[0].plan, f.plan)
  assert.ok(!restored.agents && !restored.automation)
  assert.deepEqual(Object.keys(restored.scan.files).sort(), ['TASKS.md', 'index.html'])
  p.goal = 'new'
  savePortable(p)
  restored.goal = 'collide'
  savePortable(restored)
  assert.ok(restored.portable.warning)
  const q = projectFrom(p.root, p.scan)
  assert.ok(restorePortable(q))
  assert.equal(q.goal, 'new')
  const fresh = projectFrom(p.root, p.scan)
  savePortable(fresh)
  assert.notEqual(fresh.portable.id, p.portable.id)
  assert.ok(read('.aide/history/' + p.portable.id + '.json'))
})
test('portable · symlink, invalid manifest and damaged content cannot redirect writes or restore executable fields', async (t) => {
  const { p, file, write, read } = await setup(t, 2)
  const other = fixture(t)
  fs.symlinkSync(other.root, file('.aide'))
  savePortable(p)
  assert.ok(p.portable.warning)
  assert.deepEqual(fs.readdirSync(other.root), [])
  fs.unlinkSync(file('.aide'))
  write('.aide/project.json', '{}')
  savePortable(p)
  assert.equal(read('.aide/project.json'), '{}')
  write('.aide/project.json', JSON.stringify({ format: 'aide', version: 1 }))
  savePortable(p)
  assert.ok(!p.portable.warning)
  const filename = fs.readdirSync(file('.aide/features'))[0]
  write('.aide/features/' + filename, '[]')
  const q = projectFrom(p.root, p.scan)
  assert.ok(!restorePortable(q))
  assert.ok(q.portable.blocked)
  assert.equal(q.features.length, 0)
})
test('portable · legacy project records still restore and accept updates in place', async (t) => {
  const { p, file, write, read } = await setup(t, 1)
  p.goal = '기존 목표'
  savePortable(p)
  const manifest = JSON.parse(read('.aide/project.json'))
  const jobs = JSON.parse(read('.aide/agents/' + manifest.latest + '.json'))
  fs.renameSync(file('.aide'), file('.sideflow'))
  write('.sideflow/project.json', JSON.stringify({ ...manifest, format: 'sideflow' }))
  write(
    '.sideflow/agents/' + manifest.latest + '.json',
    JSON.stringify({ ...jobs, format: 'sideflow-jobs' }),
  )

  const restored = projectFrom(p.root, p.scan)
  assert.ok(restorePortable(restored))
  assert.equal(restored.goal, '기존 목표')
  assert.equal(restored.portable.id, manifest.latest)
  p.goal = '수정한 목표'
  savePortable(p)
  assert.equal(p.portable.warning, undefined)
  assert.equal(fs.existsSync(file('.aide')), false)
  assert.equal(JSON.parse(read('.sideflow/project.json')).format, 'sideflow')
  assert.ok(restorePortable(restored))
  assert.equal(restored.goal, '수정한 목표')
})

test('portable · work size and excluded conditions come back, invalid sizes and older records are accepted', async (t) => {
  const { p } = await setup(t, 3)
  const [kept, sized, left] = p.features
  sized.size = 5
  left.size = 3
  record(p, left, '목표에서 제외됨')
  p.archived = [left]
  p.features = [kept, sized]
  savePortable(p)
  const copy = projectFrom(p.root, await analyze(p.root))
  assert.ok(restorePortable(copy))
  assert.deepEqual(
    copy.features.map((f) => [f.id, f.size]),
    [
      [kept.id, kept.size],
      [sized.id, 5],
    ],
  )
  assert.deepEqual(
    copy.archived.map((f) => [
      f.id,
      f.size,
      f.condition,
      f.history.some((e) => e.label === '목표에서 제외됨'),
    ]),
    [[left.id, 3, left.condition, true]],
  )
  p.archived = []
  sized.size = 4
  savePortable(p)
  const old = projectFrom(p.root, await analyze(p.root))
  assert.ok(restorePortable(old))
  assert.equal(old.archived, undefined)
  assert.equal(old.features[1].size, undefined)
})
test('portable · an excluded condition returns to its own screen, and a small control keeps its position', async (t) => {
  const { p } = await setup(t, 3)
  const [base] = p.screens
  const scenes = ['홈', '결과'].map((title, i) => ({
    ...base,
    id: 'scene-' + i,
    title,
    scene: true,
    auto: true,
    outdated: true,
    sceneKey: String(i).repeat(20),
  }))
  p.screens.push(...scenes)
  p.features[1].screen = 'scene-0'
  p.features[2].screen = 'scene-1'
  p.features[1].box = [0.9, 0.01, 0.03, 0.015]
  p.features[2].box = [0.4, 0.5, 0.2, 0.02]
  p.archived = [p.features.pop()]
  savePortable(p)
  const q = projectFrom(p.root, await analyze(p.root))
  assert.ok(restorePortable(q))
  const screenOf = (f) => q.screens.find((s) => s.id === f.screen).title
  assert.equal(screenOf(q.features[1]), '홈')
  assert.equal(screenOf(q.archived[0]), '결과')
  assert.deepEqual(q.features[1].box, [0.9, 0.01, 0.03, 0.015])
  assert.deepEqual(q.archived[0].box, [0.4, 0.5, 0.2, 0.02])
})
