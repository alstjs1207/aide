import test from 'node:test'
import assert from 'node:assert/strict'
import { layoutFor, fitBox, occupiedFor, geometry, inside, visual } from '../desktop/layout.mjs'
import {
  score,
  valuesOf,
  percent,
  estimates,
  weightsOf,
  standard,
  validWeights,
  advance,
  saveEffort,
} from '../desktop/progress.mjs'
import { feature, proof, applyScan } from '../desktop/analyze.mjs'
import { Projects } from '../desktop/projects.mjs'
import { fixture } from './fixtures.mjs'
import { promptFor } from '../desktop/agent.mjs'
const action = { screen: 's', files: ['x.js'], title: '영수증', condition: '금액 표시', status: 'build' }
const layout = {
  kind: 'button',
  label: '영수증',
  detail: '클릭',
  items: [],
  x: 10,
  y: 65,
  width: 80,
  height: 10,
}
const one = { ...action, layout }
const stages = [100, 100, 50, 0, 0]
const page = {
  id: 's',
  url: '/',
  w: 390,
  h: 820,
  pic: {
    w: 390,
    h: 820,
    nodes: [{ tag: 'input', box: [39, 82, 78, 41], label: 'personal data', value: 'secret' }],
  },
}
const project = () => ({
  id: '00000000-0000-0000-0000-000000000000',
  root: '/temp',
  screens: [structuredClone(page)],
  selected: 's',
  features: [],
  activity: [],
  scan: { commits: [], todo: [], files: { 'x.js': { hash: '1' } }, screens: [], edges: [] },
})
test('stages · old projects have sensible defaults without rewriting proof', () => {
  assert.deepEqual(
    [
      'unknown',
      'plan',
      'design',
      'build',
      'backend',
      'connect',
      'check',
      'verified',
      'failed',
      'stale',
    ].map((status) => score({ status })),
    [0, 0, 10, 25, 50, 75, 90, 100, 90, 90],
  )
  assert.equal(score({ status: 'connect', issues: ['build'] }), 50)
  assert.deepEqual(weightsOf({ effort: { weights: [1] } }), standard)
  assert.equal(score({ status: 'build', effort: { values: [44] } }), 25)
})
test('stages · fractional work, planning estimates stay out of both evidence meters', async () => {
  const f = feature(action)
  const { reportFor } = await import('../desktop/evidence.mjs')
  assert.equal(reportFor(project()).verified.value, null)
  saveEffort(f, { values: stages, weights: standard })
  f.links.push({ screen: 's2', box: [0.1, 0.1, 0.2, 0.3] })
  assert.equal(score(f), 37.5)
  const p = project()
  p.features = [f, feature({ ...action, status: 'verified' })]
  assert.equal(reportFor(p).implemented.value, 0)
  assert.equal(reportFor(p).unknown.value, 100)
  assert.equal(percent(99.99), 99)
  saveEffort(f, { values: [100, 100, 100, 100, 100], weights: standard })
  assert.equal(f.status, 'check')
  assert.equal(score(f), 90)
  assert.equal(reportFor(p).verified.value, 0)
})
test('stages · per-feature custom weights and manual progress guardrails', () => {
  const f = feature(action)
  for (const weights of [
    [],
    [1, 1, 1, 1, 1, 1],
    [-1, 11, 15, 30, 35, 10],
    [10, 15, 25, 25, 15, 9.9],
    [NaN, 15, 25, 25, 15, 10],
    ['10', 15, 25, 25, 15, 10],
  ]) {
    assert.equal(validWeights(weights), false)
    assert.throws(() => saveEffort(f, { values: stages, weights }), /배점/)
  }
  for (const values of [[], [0, 0, 0, 0, 101], [1, 2, 3, '4', 5], [1, 2, 3, 4, -1]])
    assert.throws(() => saveEffort(f, { values, weights: standard }), /진척/)
  assert.throws(() => saveEffort(f, { values: stages, weights: standard }, true), /예제/)
  saveEffort(f, { values: [100, 100, 100, 0, 80], weights: [10, 20, 40, 0, 20, 10] })
  assert.equal(f.status, 'connect')
  assert.equal(score(f), 86)
  assert.equal(score(feature(action)), 25)
})
test('stages · weighted results follow changes, tests, failed checks and stale evidence', () => {
  const p = project(),
    f = feature(action)
  p.features.push(f)
  const weights = [10, 10, 30, 0, 30, 20]
  saveEffort(f, { values: stages, weights })
  advance(f, 'check')
  assert.equal(f.status, 'connect')
  assert.equal(score(f), 50)
  advance(f, 'check')
  assert.equal(score(f), 80)
  proof(p, f, false, '실패', '수동')
  assert.equal(score(f), 80)
  proof(p, f, true, '통과', '수동')
  assert.equal(score(f), 100)
  assert.deepEqual(valuesOf(f), [100, 100, 100, 100, 100])
  saveEffort(f, { weights, values: valuesOf(f) })
  assert.equal(f.status, 'verified')
  applyScan(p, { ...p.scan, files: { 'x.js': { hash: '2' } } })
  assert.equal(f.status, 'stale')
  assert.equal(score(f), 80)
  assert.equal(f.proof.note, '통과')
})
test('stages · AI estimates never award tests and clamp invalid numbers', () => {
  assert.equal(estimates(null), undefined)
  assert.equal(estimates({ plan: 3 }), undefined)
  assert.deepEqual(
    estimates({ plan: 108, design: 34.5, build: 100, connect: -5, backend: 80, test: 100 }, 'build'),
    [100, 35, 0, 80, 0],
  )
})
test('layout · percentage positions are bounded, legible, and inert', () => {
  assert.deepEqual(layoutFor(one, page).box, [0.1, 0.65, 0.8, 0.1])
  for (const box of [
    [-0.2, 1, 0.5, 0.2],
    [0, 0, 5, 6],
    [0.4, 0.6, 0, 0],
  ])
    assert.ok(inside(fitBox(box)))
  for (const box of [[0, 0, 0, 0.1], [0.5, 0.8, 0.4, 0.6], ['1', 2], null]) assert.ok(!inside(box))
  const bad = layoutFor(
    { ...one, layout: { ...layout, kind: 'script', items: ['text'.repeat(300)], x: 777, y: -80 } },
    page,
  )
  assert.equal(bad.layout.kind, 'card')
  assert.equal(bad.layout.items[0].length, 44)
  assert.ok(inside(bad.box))
  assert.ok(inside(layoutFor(action, page).box))
  assert.ok(inside(layoutFor(action).box))
  assert.deepEqual(layoutFor({ ...one, status: 'backend' }), {})
  assert.ok(inside(layoutFor(one, page, [[0, 0, 1, 1]]).box))
  assert.ok(visual({ status: 'backend', issues: ['build'] }))
})
test('layout · repeated placements avoid each other including linked screens', () => {
  const p = project()
  p.features = [
    { ...one, id: 'other', screen: 'y', links: [{ screen: page.id, box: [0.1, 0.65, 0.8, 0.1] }] },
  ]
  assert.deepEqual(occupiedFor(p, page, 'other'), [])
  const boxes = occupiedFor(p, page)
  for (let i = 0; i < 5; i++) {
    const b = layoutFor(one, page, boxes).box
    assert.ok(inside(b))
    for (const [x, y, w, h] of boxes)
      assert.ok(b[0] >= x + w || b[1] >= y + h || b[0] + b[2] <= x || b[1] + b[3] <= y)
    boxes.push(b)
  }
})
test('layout · prompt identifies source and geometry while excluding page content', () => {
  const p = project()
  assert.deepEqual(geometry(p)[0].elements, [['input', 10, 10, 20, 5]])
  const raw = promptFor(p, 'plan', '영수증', null, '')
  assert.doesNotMatch(raw, /personal data|secret/)
  assert.match(raw, /geometry/)
  assert.doesNotMatch(promptFor(p, 'ask', '영수증', null, ''), /geometry/)
})
test('stages · persist adjustments with version checks, without writing application code', async (t) => {
  const { root, read } = fixture(t)
  const repo = new Projects(root, '', {}, () => {})
  const p = (repo.p = project())
  const f = feature(action)
  p.features.push(f)
  p.focus = f.id
  const save = (overrides) =>
    repo.request('effort', {
      id: f.id,
      project: p.id,
      version: 0,
      values: stages,
      weights: standard,
      ...overrides,
    })
  await assert.rejects(save({ id: 'other' }), /조건/)
  await assert.rejects(save({ box: [1, 1, 1, 1] }), /위치/)
  await save({ box: [0.1, 0.2, 0.8, 0.1], layout })
  await assert.rejects(save({}), /조건/)
  const entry = JSON.parse(read(p.id + '.json')).features[0]
  assert.equal(entry.version, 1)
  assert.equal(entry.layout.label, '영수증')
  assert.equal(entry.history[0].progress.values[2], 50)
  assert.equal(entry.status, 'build')
  assert.equal(entry.proof, null)
})

import { renderedBox, reconcileControl } from '../desktop/layout.mjs'
test('layout · observed control beats a partial forecast but never certifies the action', () => {
  const el = { tag: 'button', label: '영수증', box: [50, 500, 260, 68] }
  const pic = { ...page.pic, nodes: [el] }
  const f = { ...one, issues: ['connect'], box: [0.1, 0.58, 0.8, 0.16], proof: null }
  const before = { ...pic, nodes: [] }
  const matched = renderedBox(f, pic)
  assert.ok(inside(matched))
  for (const n of [
    [el, el],
    [{ ...el, tag: 'p' }],
    [{ ...el, label: '다른 내용' }],
    [{ ...el, box: [0, 10, 220, 100] }],
  ])
    assert.equal(renderedBox(f, { ...pic, nodes: n }), undefined)
  assert.equal(reconcileControl(f, { ...page, pic, error: 'old' }, before), undefined)
  assert.equal(reconcileControl(f, { ...page, pic }, pic), undefined)
  assert.deepEqual(reconcileControl(f, { ...page, pic }, before), matched)
  assert.equal(f.status, 'connect')
  assert.equal(f.proof, null)
  assert.deepEqual(f.box, matched)
  const linked = {
    ...f,
    screen: 'elsewhere',
    links: [{ screen: 's', box: f.box }],
    status: 'build',
    issues: [],
  }
  assert.deepEqual(reconcileControl(linked, { ...page, pic }, before), matched)
  assert.equal(linked.status, 'check')
  assert.equal(linked.proof, null)
})
