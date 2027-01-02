import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixtures.mjs'
import { analyze, projectFrom } from '../desktop/analyze.mjs'
import { hashesIn, screenAddress, screenNamed } from '../desktop/hash-routes.mjs'
import { addAskedScreens, addHashScreens } from '../desktop/hash-screens.mjs'
import { target } from '../desktop/locations.mjs'
import { Surfaces } from '../desktop/render.mjs'

const app = `import {shop} from './pages.js'
const page=()=>location.hash.slice(2)
window.addEventListener('hashchange',()=>shop(page()))`
async function shop(t, script = app) {
  const dir = fixture(t)
  dir.write('index.html', '<title>모아</title><main></main><script type="module" src="app.js"></script>')
  dir.write('app.js', script)
  dir.write(
    'pages.js',
    'export const shop=()=>\'<a href="#/shop?new=1">상품</a><a href="#/orders">주문</a>\'',
  )
  return { ...dir, p: projectFrom(dir.root, await analyze(dir.root)) }
}
const urls = (p) => p.screens.map((s) => s.url)

test('hash routes · every screen behind # is its own screen of the same file', async (t) => {
  const { p } = await shop(t)
  assert.deepEqual(urls(p), ['/', '/#/shop', '/#/orders'])
  const orders = p.screens[2]
  assert.equal(target(p, orders), 'sf-local://project/index.html#/orders')
  orders.pic = { nodes: [], w: 1024, h: 760 }
  assert.match(new Surfaces().issue(p, orders).url, /index\.html#\/orders$/)
})
test('hash routes · a page that never reads the address keeps one screen', async (t) => {
  const { p } = await shop(t, "import {shop} from './pages.js'\nshop()")
  assert.deepEqual(urls(p), ['/'])
})
test('hash routes · the menu names a screen and adds the ones the code builds', async (t) => {
  const { p } = await shop(t)
  const hashes = [
    { hash: '#/orders', label: '주문 관리' },
    { hash: '#/gift', label: '선물' },
  ]
  p.screens[0].pic = { nodes: [], shell: { hashes } }
  addHashScreens(p)
  addHashScreens(p)
  assert.deepEqual(
    p.screens.map((s) => s.title),
    ['모아', 'shop', '주문 관리', '선물'],
  )
})
test('hash routes · a new address is a screen once the saved code knows its name', async (t) => {
  const { p } = await shop(t)
  const ask = (after, file = 'src/app.js') =>
    addAskedScreens(p, '#/gift-preview에 새 화면을 만들어줘', [{ file, after }])
  ask("page === 'gift'")
  ask("'gift-preview'", 'README.md')
  assert.deepEqual(urls(p), ['/', '/#/shop', '/#/orders'])
  ask("page === 'gift-preview'")
  ask("page === 'gift-preview'")
  assert.deepEqual(urls(p), ['/', '/#/shop', '/#/orders', '/#/gift-preview'])
})
test('hash routes · a message opens a screen only when it names exactly one', async (t) => {
  const { p } = await shop(t)
  const named = (text) => screenNamed(p, text)?.url
  assert.equal(named('#/orders의 첫 행을 고쳐줘'), '/#/orders')
  assert.equal(named('`#/orders?status=new`에서 바꿔줘'), '/#/orders')
  assert.equal(named('#/에서 배너를 바꿔줘'), '/')
  assert.equal(named('#/shop과 #/orders를 고쳐줘'), undefined)
  assert.equal(named('#/missing을 만들어줘'), undefined)
  assert.equal(named('#order-query를 고쳐줘'), undefined)
})
test('hash routes · an address holds a path and a route, never a query', () => {
  for (const ok of ['/', '/shop', '/#/shop', '/app/#/a/b']) assert.match(ok, screenAddress)
  for (const no of ['//x', '/a?b=1', '/#top', '/#/a?b', 'shop']) assert.doesNotMatch(no, screenAddress)
  assert.deepEqual(hashesIn("'#/a' \"#/b/c?x=1\" '#top' `#/d/${id}`"), ['a', 'b/c'])
})
