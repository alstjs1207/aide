import assert from 'node:assert/strict'
import test from 'node:test'
import { flowTargets, planFor, sharedControls, observationKey } from '../src/flowModel.mjs'

const button = (label, x = 0) => ({ label, box: [x, 20, 30, 40], tag: 'button' })
test('action map · prioritize a scene control and preserve exact geometry, indices and duplicate names', () => {
  const page = {
    id: 'a',
    pic: {
      src: 's',
      w: 100,
      h: 200,
      nodes: [
        button('뒤로'),
        { tag: 'section', label: '시작' },
        button('별 보기', 50),
        button('뒤로', 70),
      ],
    },
  }
  const shared = sharedControls([page, { id: 'b', pic: { nodes: [button('뒤로')] } }])
  const goal = { title: '별 보기', box: [0.5, 0.1, 0.3, 0.2] }
  const targets = flowTargets(page, [goal], shared)
  assert.deepEqual(
    targets.map((t) => t.index),
    [2, 0, 3],
  )
  assert.equal(targets[0].plan, goal)
  assert.deepEqual(targets[0].box, goal.box)
  assert.equal(planFor([goal, { ...goal }], targets[0]), undefined)
  assert.deepEqual(flowTargets({ ...page, outdated: true }, [goal], shared), [])
  assert.deepEqual(flowTargets({}, [], shared), [])
})
test('action map · separate observations for changed project, scan, frame, control, point or gesture', () => {
  const p = { id: 'p', scan: { at: 1 } },
    s = { id: 's', pic: { src: 'pic', at: 1 } },
    t = { index: 1 }
  const key = (a = p, b = s, c = t, d = 'tap') => observationKey(a, b, c, d)
  assert.equal(
    new Set([
      key(),
      key({ ...p, id: 'other' }),
      key({ ...p, scan: { at: 2 } }),
      key(p, { ...s, id: 'next' }),
      key(p, { ...s, pic: { ...s.pic, at: 2 } }),
      key(p, s, { index: 2 }),
      key(p, s, { ...t, touchPoint: [5, 7] }),
      key(p, s, t, 'hold'),
    ]).size,
    8,
  )
})
