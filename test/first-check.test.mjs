import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixtures.mjs'
import { analyze, applyScan, projectFrom } from '../desktop/analyze.mjs'
import { adopt, checkParts, revision } from '../desktop/automation.mjs'
import { differences } from '../desktop/explore.mjs'
import { inventory } from '../desktop/discovery.mjs'
import { reportFor } from '../desktop/evidence.mjs'
import { FirstCheck, startChecks } from '../desktop/first-check.mjs'
import { lanes } from '../desktop/lanes.mjs'

const snapshot = (n) => ({
  w: 400,
  h: 760,
  at: Date.now(),
  title: 'Counter',
  state: 'home',
  nodes: [{ tag: 'strong', key: '#number', label: String(n), box: [0, 0, 120, 60] }],
})
// One button for every feature, so that each needs a check of its own.
async function setup(t, count = lanes + 1) {
  const ctx = fixture(t)
  ctx.write('index.html', '<button>change</button><script>function increase(){return 2}</script>')
  const p = projectFrom(ctx.root, await analyze(ctx.root))
  const scene = { base: p.screens[0], ref: 'V1', meta: snapshot(0), steps: [] }
  const traces = Array.from({ length: count }, (_, i) => ({
    from: scene,
    to: scene,
    id: 'T' + (i + 1),
    steps: [{ type: 'click', key: '#go' + i, label: '더하기 ' + i }],
    rules: differences(snapshot(0), snapshot(2)),
  }))
  const features = traces.map((x, i) => ({
    title: '횟수 증가 ' + i,
    condition: '버튼 ' + i + '을 누르면 값이 증가한다',
    check: '더하기',
    target: '#number',
    trace: x.id,
    expect: [1],
    evidence: 'S1',
    support: 'direct',
    reason: '증가 처리',
    missingUI: '',
    screen: 'V1',
  }))
  adopt(
    p,
    { views: [scene], traces, runs: 2, issues: [] },
    inventory(p),
    { goal: '계산', scenes: [], features },
    'codex',
  )
  assert.equal(p.features.length, count)
  startChecks(p)
  const probes = []
  const service = {
    p,
    preview: {
      probe: async (work, s, steps) => {
        probes.push(steps.map((x) => x.key).join())
        await service.during?.(steps)
        return steps.length ? { ...snapshot(2), before: snapshot(0) } : snapshot(0)
      },
    },
    observations: { sample: async () => [], saveSamples: () => (service.sampled = true) },
  }
  let woken
  const wake = () => new Promise((resolve) => (woken = resolve))
  const checker = new FirstCheck((outdated) => woken(outdated))
  let saves = 0
  const pump = () => checker.pump(service, () => saves++)
  // Lets one part run, and publishes it as the app does between two requests.
  const step = async () => {
    const done = wake()
    pump()
    return checker.active ? done : undefined
  }
  const finish = async () => {
    for (let i = 0; p.automation.checking && i < 20; i++) await step()
    assert.equal(p.automation.checking, undefined)
  }
  return { ...ctx, p, service, checker, pump, step, wake, finish, probes, saves: () => saves }
}
test('first check · features change one part at a time, and the project counts as checked at the end', async (t) => {
  const { p, pump, step, wake, finish, service, saves, probes } = await setup(t)
  const total = p.features.length
  assert.equal(p.automation.checking.left.length, total)
  await step()
  // Nothing is written until the app comes to it between two requests.
  assert.equal(reportFor(p).verified.count, 0)
  const next = wake()
  pump()
  assert.equal(reportFor(p).verified.count, lanes)
  assert.equal(p.automation.checking.left.length, total - lanes)
  assert.equal(p.automation.revision, undefined)
  assert.ok(!p.activity.some((x) => JSON.stringify(x).includes('자동 검증 ·')))
  assert.equal(saves(), 1)
  await next
  await finish()
  assert.equal(reportFor(p).verified.count, total)
  assert.equal(p.automation.revision, revision(p))
  assert.deepEqual([p.automation.passed, p.automation.failed, p.automation.tests], [total, 0, total])
  assert.ok(service.sampled)
  // Every button was pressed once.
  assert.equal(probes.filter(Boolean).length, total)
  assert.equal(p.activity.filter((x) => JSON.stringify(x).includes('자동 검증 ·')).length, 1)
})
test('first check · a feature edited or talked about meanwhile keeps what the user wrote', async (t) => {
  const { p, step, finish } = await setup(t, 2)
  await step()
  const [edited, talked] = p.features
  edited.condition = '두 번 눌러야 증가한다'
  edited.version++
  talked.messages = [...(talked.messages || []), { who: 'user', text: '이 버튼은 뭐야?' }]
  await finish()
  assert.equal(edited.condition, '두 번 눌러야 증가한다')
  assert.ok(!edited.proof)
  assert.equal(talked.messages.at(-1).text, '이 버튼은 뭐야?')
  assert.equal(talked.status, 'verified')
  assert.deepEqual([p.automation.passed, p.automation.tests], [1, 1])
})
test('first check · a changed file waits for the scan and starts over with the new files', async (t) => {
  const { p, root, write, service, step, pump, finish, probes } = await setup(t, 2)
  service.during = () =>
    write('index.html', '<button>new</button><script>function increase(){return 2}</script>')
  assert.equal(await step(), true)
  service.during = null
  const before = probes.length
  pump()
  pump()
  assert.equal(probes.length, before)
  assert.equal(reportFor(p).verified.count, 0)
  applyScan(p, await analyze(root))
  await finish()
  assert.equal(p.automation.revision, revision(p))
  assert.equal(probes.filter(Boolean).length, 4)
})
test('first check · closing the app keeps the finished part, and the next start does the rest', async (t) => {
  const { p, step, pump, checker, service, probes } = await setup(t)
  await step()
  pump()
  checker.close()
  const saved = JSON.parse(JSON.stringify(p))
  assert.equal(checkParts(saved, saved.automation.checking.done).length, 1)
  probes.length = 0
  service.p = saved
  let woken
  const again = new FirstCheck(() => woken())
  for (let i = 0; saved.automation.checking && i < 9; i++) {
    const done = new Promise((resolve) => (woken = resolve))
    again.pump(service, () => {})
    if (saved.automation.checking) await done
  }
  assert.equal(probes.filter(Boolean).length, 1)
  assert.equal(reportFor(saved).verified.count, saved.features.length)
})
test('first check · a check that cannot run is tried twice, then says so and the others go on', async (t) => {
  const { p, service, finish } = await setup(t, 2)
  let failures = 0
  // Not a page that fails to open, which is a result: the check itself breaks.
  service.preview.probe = async () => {
    failures++
    return { ...snapshot(2), before: snapshot(0), nodes: null }
  }
  await finish()
  assert.ok(failures > 0)
  assert.equal(reportFor(p).verified.count, 0)
  assert.ok(p.features.every((f) => f.pendingReason))
  assert.equal(p.automation.revision, revision(p))
})
