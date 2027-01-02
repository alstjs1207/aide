import test from 'node:test'
import assert from 'node:assert/strict'
import { besides, fitBox, inside, nearFor, renderedBox, selectionBox } from '../desktop/layout.mjs'
import { elementsOf, heightOf, onlyOne, placeOf } from '../desktop/targets.mjs'
import { changedBoxes } from '../desktop/outcome.mjs'
import { picture } from '../desktop/picture.mjs'
import { targetFor } from '../desktop/image-target.mjs'
import { locateElement } from '../desktop/place-targets.mjs'

const node = (key, label, box, rest) => ({ key, label, tag: 'button', box, ...rest })
const pic = {
  w: 1000,
  h: 500,
  full: 1500,
  complete: true,
  nodes: [
    node('#top', '담기', [0, 0, 100, 50]),
    node('#card', '카드', [0, 450, 500, 50], { tag: 'section', whole: [0, 450, 500, 300] }),
  ],
  below: [node('#more', '더 보기', [100, 1000, 200, 50]), node('#again', '담기', [0, 1200, 100, 50])],
}

test('tall page · places keep the height of the first view as their unit', () => {
  assert.equal(heightOf(pic), 3)
  assert.equal(heightOf({ w: 10, h: 10 }), 1)
  assert.deepEqual(placeOf(pic.nodes[0], pic), [0, 0, 0.1, 0.1])
  assert.deepEqual(placeOf(pic.nodes[1], pic), [0, 0.9, 0.5, 0.6])
  assert.deepEqual(placeOf(pic.below[0], pic), [0.1, 2, 0.2, 0.1])
})
test('tall page · a place past the first view needs a page that reaches there', () => {
  const box = [0.1, 2, 0.2, 0.1]
  assert.equal(selectionBox(box), false)
  assert.equal(inside(box, heightOf(pic)), true)
  assert.equal(selectionBox([0.1, 2.95, 0.2, 0.1], heightOf(pic)), false)
  assert.deepEqual(fitBox(box), [0.1, 0.9, 0.2, 0.1])
  assert.deepEqual(fitBox(box, 3), box)
})
test('tall page · the first view stays first and decides what is unique', () => {
  assert.deepEqual(
    elementsOf(pic).map((n) => n.key),
    ['#top', '#card', '#more', '#again'],
  )
  assert.equal(onlyOne(pic, (n) => n.label === '담기').key, '#top')
  assert.equal(onlyOne(pic, (n) => n.label === '더 보기').key, '#more')
  assert.equal(locateElement({ pic }, { name: '더 보기' }), 2)
  assert.equal(locateElement({ pic }, { key: '#again', name: '담기' }), 3)
})
test('tall page · work is placed beside an element further down', () => {
  const layout = { kind: 'button', label: '접기' }
  const found = nearFor({ pic }, layout, { element: 3, side: 'below' })
  assert.equal(found.near.key, '#more')
  assert.ok(Math.abs(found.box[1] - (2.1 + 8 / 500)) < 0.001)
  const [, y, , h] = besides([0.1, 2.9, 0.2, 0.1], 'below', layout, pic)
  assert.ok(y + h <= 2.9, 'above the element, since nothing fits under it')
  assert.deepEqual(
    renderedBox(
      { title: '더 보기', box: [0.1, 2, 0.2, 0.1], layout: { kind: 'button', label: '' } },
      pic,
    ),
    [0.1, 2, 0.2, 0.1],
  )
})
test('tall page · a change further down is found, but not against an older picture', () => {
  const now = { ...pic, below: [...pic.below, node('#new', '새 버튼', [0, 1400, 100, 50])] }
  assert.deepEqual(changedBoxes(pic, now), [[0, 2.8, 0.1, 0.1]])
  const { below, full, complete, ...old } = pic
  const first = old.nodes.map(({ whole, ...n }) => n)
  assert.deepEqual(changedBoxes({ ...old, nodes: first }, now), [])
})
test('tall page · a kept picture and an image target cover the whole page', () => {
  const kept = picture({ ...pic, wide: [], before: {} }, 'x')
  assert.deepEqual([kept.full, kept.below.length, kept.src, 'wide' in kept], [1500, 2, 'code-x', false])
  const s = { id: 's', title: '홈', file: '', pic: { ...pic, src: 'a' } }
  const p = { scan: { files: {} } }
  assert.deepEqual(targetFor(p, s, { screen: 's', pic: 'a', index: 2 }).box, [0.1, 2, 0.2, 0.1])
  assert.throws(() => targetFor(p, s, { screen: 's', pic: 'a', rect: [0, 3, 0.2, 0.1] }))
})
