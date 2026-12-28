import test from 'node:test'
import assert from 'node:assert/strict'
import { CanvasCache, canvasKey } from '../src/canvasCache.mjs'

test('canvas · bound decoded memory, retain recently viewed images and release replaced pixels', () => {
  const cache = new CanvasCache(32)
  const closed = []
  const image = (name, width = 2) => ({ width, height: 2, close: () => closed.push(name) })
  cache.put('a', image('first'), { boxes: [1] })
  cache.put('b', image('second'))
  assert.deepEqual(cache.get('a').geometry, { boxes: [1] })
  cache.put('c', image('third'))
  assert.equal(cache.get('b'), undefined)
  assert.deepEqual(closed, ['second'])
  cache.put('a', image('new'))
  assert.equal(cache.bytes, 32)
  cache.clear()
  assert.equal(cache.bytes, 0)
  assert.deepEqual(closed, ['second', 'first', 'third', 'new'])
  cache.put('d', image('huge', 5))
  assert.equal(cache.get('d'), undefined)
  assert.equal(cache.bytes, 0)
  assert.equal(closed.at(-1), 'huge')
})

test('canvas · cache identities distinguish captures, replay steps, layout and project', () => {
  const project = { id: 'one', origin: '' }
  const page = { id: 'scene', pic: { src: 'code-a', at: 1, w: 390, h: 794 } }
  const key = (p = {}, s = {}, slots = '[]', item = 'null') =>
    canvasKey({ ...project, ...p }, { ...page, ...s }, slots, item)
  assert.equal(key(), key({ offline: false }))
  const entries = [
    key(),
    key({ id: 'two' }),
    key({ offline: true }),
    key({ origin: 'http://localhost:3000' }),
    key({}, { id: 'other' }),
    key({}, { example: 'test' }),
    key({}, { steps: [{ type: 'tap' }] }),
    key({}, { pic: { ...page.pic, src: 'code-b' } }),
    key({}, { pic: { ...page.pic, at: 2 } }),
    key({}, { pic: { ...page.pic, w: 768 } }),
    key({}, { outdated: true }),
    key({}, {}, '[{"nav":1}]'),
    key({}, {}, '[]', '{"position":2}'),
  ]
  assert.equal(new Set(entries).size, entries.length)
})

test('canvas · cap small scenes at 32 even when there is room for more pixels', () => {
  const cache = new CanvasCache()
  const released = []
  for (let i = 0; i < 34; i++) {
    cache.put(i, { width: 10, height: 10, close: () => released.push(i) })
  }
  assert.equal(cache.bytes, 32 * 10 * 10 * 4)
  assert.deepEqual(released, [0, 1])
  assert.equal(cache.has(0), false)
  assert.equal(cache.has(2), true)
  cache.clear()
  assert.equal(new Set(released).size, 34)
})

test('project cache · one capture across simultaneous views and a same-commit menu change', async () => {
  const cache = new CanvasCache()
  const pending = Promise.withResolvers()
  const events = []
  let requests = 0
  const load = () => {
    requests++
    return pending.promise
  }
  const subscribe = (name) =>
    cache.subscribe('scene', load, (entry, restored) => events.push([name, restored]), assert.fail)
  const leave = subscribe('map')
  leave()
  const left = subscribe('current')
  const right = subscribe('goal')
  await Promise.resolve()
  pending.resolve({ bitmap: { width: 4, height: 6, close() {} }, geometry: null })
  await pending.promise
  left()
  right()
  subscribe('flow')
  assert.deepEqual(events, [
    ['current', false],
    ['goal', false],
    ['flow', true],
  ])
  assert.equal(requests, 1)
  assert.equal(cache.bytes, 96)
  cache.clear()
})

test('project cache · cancellation and project reset reject late pixels and allow a new request', async () => {
  const cache = new CanvasCache()
  for (const reset of [false, true]) {
    let signal
    let closed = 0
    const pending = Promise.withResolvers()
    const leave = cache.subscribe(
      'scene',
      (s) => {
        signal = s
        return pending.promise
      },
      assert.fail,
      assert.fail,
    )
    if (reset) cache.clear()
    else leave()
    await Promise.resolve()
    assert.ok(signal.aborted)
    pending.resolve({ bitmap: { close: () => closed++ } })
    await pending.promise
    assert.equal(closed, 1)
    assert.equal(cache.has('scene'), false)
    assert.equal(cache.bytes, 0)
  }
  let error
  cache.subscribe(
    'scene',
    async () => {
      throw Error('unable to render')
    },
    assert.fail,
    (e) => {
      error = e.message
    },
  )
  await Promise.resolve()
  assert.equal(error, 'unable to render')
  assert.equal(cache.has('scene'), false)
})
