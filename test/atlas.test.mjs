import test from 'node:test'
import assert from 'node:assert/strict'
import { summarize } from '../desktop/progress.mjs'
import { editMilestone, milestones, transitions } from '../desktop/journey.mjs'
import { arrange, layers, goalGraph, screenGraph, moduleGraph, around } from '../src/graphModel.mjs'

function project() {
  const first = { type: 'click', key: '#next', label: '선택' }
  const second = { type: 'click', key: '#next', label: '시작' }
  const back = { type: 'click', key: '#back', label: '돌아가기' }
  const screens = ['a', 'b', 'c'].map((id, i) => ({
    id,
    title: id,
    auto: { base: 'a' },
    steps: [first, second].slice(0, i),
    pic: {},
    file: 'index.html',
    scene: i > 0,
  }))
  const features = [
    ['to-b', 'b', [first], 'a'],
    ['to-c', 'c', [first, second], 'b'],
    ['return', 'b', [first, second, back], 'c'],
    ['manual', 'c', null, 'b'],
  ].map(([id, screen, steps, from]) => ({
    id,
    title: id,
    screen,
    links: [{ screen: from }],
    ...(steps
      ? { autoTest: { base: 'a', steps }, proof: { method: '자동 실행 검사', pass: true } }
      : {}),
  }))
  const p = { name: 'demo', screens, features, scan: { edges: [] } }
  const report = summarize(
    features.map((f, i) => ({ id: f.id, verified: i !== 3, weight: i === 3 ? 3 : 1 })),
  )
  return { p, report }
}

test('atlas · exact action prefixes, reverse journeys, cross-screen conditions and unique milestone weights', () => {
  const { p, report } = project()
  const map = screenGraph(p, report)
  assert.deepEqual(
    map.edges.map((e) => [e.from, e.to, e.kind]),
    [
      ['a', 'b', 'run'],
      ['b', 'c', 'run'],
      ['c', 'b', 'run'],
    ],
  )
  assert.equal(map.nodes[1].summary.total, 4)
  assert.equal(map.nodes[2].summary.total, 3)
  const tree = goalGraph(p, report)
  assert.equal(tree.nodes[0].summary.verified.value, 50)
  assert.equal(tree.nodes.find((n) => n.id === 'c').summary.verified.value, 25)
  assert.equal(
    tree.nodes.slice(1).reduce((s, n) => s + n.summary.total, 0),
    report.total,
  )
  assert.equal(tree.nodes.find((n) => n.id === 'c').before.id, 'to-b')
  assert.deepEqual(
    layers(map.nodes, map.edges).map((col) => col.map((n) => n.id)),
    [['a'], ['b'], ['c']],
  )
})
test('atlas · no invented navigation from shared criteria, stale replay, missing prefixes or HTML references', () => {
  const { p, report } = project()
  p.screens[1].outdated = true
  p.screens.push({ id: 'd', file: 'other.html' })
  p.scan.edges.push(['index.html', 'other.html'])
  const edges = transitions(p, report)
  assert.equal(edges.filter((e) => e.kind === 'run').length, 0)
  assert.equal(edges.filter((e) => e.kind === 'source').length, 1)
  assert.ok(edges.some((e) => e.kind === 'shared'))
  assert.ok(!edges.some((e) => e.from === 'a' && e.to === 'c'))
})
test('atlas · a regressed prerequisite stays visible but cannot count as passed', () => {
  const { p, report } = project()
  report.rows[0].verified = false
  p.features[0].proof.pass = false
  p.screens[1].outdated = true
  const goals = milestones(p, report)
  const blocked = goals.find((g) => g.id === 'c')
  assert.equal(blocked.ready, false)
  assert.equal(blocked.before.id, 'to-b')
  assert.equal(goalGraph(p, report).edges.find((e) => e.to === 'c').kind, 'waiting')
})
test('atlas · overrides reject circular or forged dependencies atomically and can be removed', () => {
  const { p, report } = project()
  const edit = (id, before, items) => editMilestone(p, report, { id, before, items, title: '작업' })
  assert.throws(() => edit('b', 'to-c', ['to-b', 'return']), /순환/)
  assert.equal(p.roadmap, undefined)
  assert.throws(() => edit('c', 'fake', ['to-c', 'manual']), /다시 선택/)
  assert.throws(() => edit('c', 'manual', ['to-c', 'manual']), /순환/)
  assert.throws(() => edit('b', null, ['fake']), /골라/)
  edit('c', null, ['to-c', 'manual'])
  edit('b', 'manual', ['to-b', 'return'])
  const prev = structuredClone(p)
  assert.equal(milestones(p, report).find((g) => g.id === 'b').ready, false)
  assert.throws(() => edit('c', 'to-b', ['to-c', 'manual']), /순환/)
  assert.deepEqual(p, prev)
  editMilestone(p, report, { id: 'b', reset: true })
  editMilestone(p, report, { id: 'c', reset: true })
  assert.equal(milestones(p, report).find((g) => g.id === 'c').parent, 'b')
})
test('atlas · custom grouping moves ownership, preserves original test results, handles archived prerequisites', () => {
  const { p, report } = project()
  const before = structuredClone(p.features)
  editMilestone(p, report, { title: '검토', items: ['manual', 'manual'], before: 'to-b' }, 'new')
  const revised = milestones(p, report)
  assert.deepEqual(p.features, before)
  assert.deepEqual(
    revised.flatMap((g) => g.items.map((f) => f.id)).sort(),
    p.features.map((f) => f.id).sort(),
  )
  assert.equal(revised.find((g) => g.id === 'new').summary.total, 1)
  p.features = p.features.filter((f) => f.id !== 'to-b')
  const g = milestones(p, report).find((g) => g.id === 'new')
  assert.equal(g.orphan, true)
  assert.equal(g.parent, undefined)
  editMilestone(p, report, { id: 'new', reset: true })
  assert.equal(milestones(p, report).find((g) => g.id === 'c').summary.total, 2)
})
test('atlas · directed module projection conserves references, including reciprocal, internal, inbound and isolated files', () => {
  const edges = [
    ['app.js', 'ui.js'],
    ['ui.js', 'app.js'],
    ['index.html', 'app.js'],
    ['api/order.js', 'app.js'],
    ['app.js', 'api/order.js'],
    ['scripts/dist.js', 'api/order.js'],
  ]
  const files = Object.fromEntries(
    [...edges.flat(), 'unused.js'].map((file) => [
      file,
      { type: file.startsWith('api/') ? 'server' : 'code' },
    ]),
  )
  const scan = { files, edges }
  const mod = moduleGraph(scan)
  const refs = [...mod.nodes.flatMap((n) => n.internal), ...mod.edges.flatMap((e) => e.refs)]
  assert.deepEqual(refs.sort(), [...edges].sort())
  assert.deepEqual(mod.other, ['unused.js'])
  assert.equal(around('unused.js', scan, mod).nodes.length, 1)
  const target = around('app.js', scan, mod)
  assert.equal(target.nodes.length, 4)
  assert.equal(target.edges.length, 5)
  assert.equal(target.nodes[0].inCount, 3)
  assert.equal(target.nodes[0].outCount, 2)
})
test('atlas · automatic layout includes every node exactly once, including cycles and disconnected islands', () => {
  const nodes = Array.from({ length: 95 }, (_, i) => ({ id: 'K' + i }))
  const edges = nodes.slice(1, 70).map((n, i) => ({ from: n.id, to: nodes[(i + 7) % 69].id }))
  for (const vertical of [true, false]) {
    for (const links of [edges, []]) {
      const model = { nodes, edges: links }
      const r = arrange(model, { w: 200, h: 100, dx: 40, dy: 30, vertical })
      assert.equal(r.size, nodes.length)
      assert.equal(new Set([...r.values()].map((n) => n.x + ',' + n.y)).size, nodes.length)
      assert.deepEqual(r, arrange(model, { w: 200, h: 100, dx: 40, dy: 30, vertical }))
    }
  }
})
