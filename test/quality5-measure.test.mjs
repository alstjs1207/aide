import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixtures.mjs'
import { actionsOf } from '../desktop/actions.mjs'
import { analyze, projectFrom } from '../desktop/analyze.mjs'
import { adopt } from '../desktop/automation.mjs'
import { sourceFiles } from '../desktop/discovery.mjs'
import { declaredRoutes, drawsScreen } from '../desktop/routes.mjs'
import { unusedFiles } from '../desktop/unused.mjs'

// What one analysis of a real project with a real AI showed after the fifth quality round.
const site = async (t, files) => {
  const dir = fixture(t)
  for (const [name, text] of Object.entries(files)) dir.write(name, text)
  return projectFrom(dir.root, await analyze(dir.root))
}
const routes = (body) =>
  "import { index, layout, prefix, route } from '@react-router/dev/routes'\nexport default [" +
  body +
  ']'
const urls = (body) => declaredRoutes('app/routes.ts', routes(body)).map((r) => r.url)
const view = (name) => 'export default function ' + name + '() { return <h1>' + name + '</h1> }'

test('Q5-M1 · a prefix stays in front of a route that starts with a slash', () => {
  assert.deepEqual(
    urls(
      "...prefix('/api', [route('/email', 'a.ts'), ...prefix('/users', [index('b.ts'), route('/email', 'c.ts')])])",
    ),
    ['/api/email', '/api/users', '/api/users/email'],
  )
  assert.deepEqual(urls("...prefix('admin/', [layout('l.tsx', [route('edit', 'a.tsx')])])"), [
    '/admin/edit',
  ])
  // Inside another route the framework's own rule holds: a slash starts from the root.
  assert.deepEqual(
    urls("...prefix('/a', [route('/b', 'b.tsx', [route('c', 'c.tsx'), route('/a/b/d', 'd.tsx')])])"),
    ['/a/b', '/a/b/c', '/a/b/d'],
  )
})
test('Q5-M1 · routes of a condition are read, except for tools of a development build', () => {
  assert.deepEqual(
    urls(
      "...(process.env.NODE_ENV !== 'production' ? prefix('/debug', [route('/x', 'x.tsx')]) : []), ...(shop ? [route('/shop', 's.tsx')] : [])",
    ),
    ['/shop'],
  )
})
test('Q5-M1 · an address that only answers with data is no screen, and equal names are told apart', async (t) => {
  const p = await site(t, {
    'app/routes.ts': routes(
      "index('home.ts'), ...prefix('/api', [route('/save', 'save.ts')]), route('/orders/:id/edit', 'order.tsx'), route('/users/:id/edit', 'user.tsx'), route('/cart', 'cart.tsx')",
    ),
    'app/home.ts': "export const loader = () => redirect('/cart')",
    'app/save.ts': 'export const action = () => null',
    'app/order.tsx': view('Order'),
    'app/user.tsx': view('User'),
    'app/cart.tsx': 'function Cart() { return <p/> }\nexport { Cart as default }',
  })
  assert.deepEqual(p.screens.map((s) => [s.url, s.title]).sort(), [
    ['/', '홈'],
    ['/cart', 'cart'],
    ['/orders/:id/edit', 'orders / :id / edit'],
    ['/users/:id/edit', 'users / :id / edit'],
  ])
  assert.ok(!drawsScreen('export const defaultValue = 1'))
})

test('Q5-M2 · the follow-up asks what changes something, not what only changes the view', () => {
  const button = (label, run) => '<button onClick={' + run + '}>' + label + '</button>'
  const asked = (label, run) =>
    actionsOf('a.tsx', 'const A = () => ' + button(label, run)).some((a) => a.label === label)
  for (const [label, run] of [
    ['이전 달', '() => navigateMonth(-1)'],
    ['다음 페이지', '() => goToPage(currentPage + 1)'],
    ['선택 해제', '() => setMarked([])'],
    ['가능 시간 다시 불러오기', 'reload'],
    ['초대 링크 만들기', '() => setInviteOpen(true)'],
    ['전체 상태', '(v) => handleStatusFilter(v)'],
  ])
    assert.equal(asked(label, run), false, label)
  for (const [label, run] of [
    ['비밀번호 바꾸기', '() => changePassword(value)'],
    ['카드 옮기기', '() => moveCard(id)'],
    ['점프', 'jump'],
    ['소리 끄기', 'toggleMute'],
    ['이 상품 삭제', 'onDelete'],
    ['회차 추가', '() => openRow(row)'],
  ])
    assert.equal(asked(label, run), true, label)
})

const shop = {
  'package.json': '{"dependencies":{"react":"19","vite":"7"}}',
  'index.html': '<div id="root"></div><script type="module" src="/src/main.jsx"></script>',
  'src/main.jsx':
    "import { Cart } from './Cart'\nimport { Row } from './Row'\nconst Late = lazy(() => import('./Late'))\nroot.render(<Cart/>)",
  'src/Cart.jsx': 'export const Cart = () => <p>장바구니</p>',
  'src/Row.jsx': 'export const Row = () => <li/>',
  'src/Late.jsx': 'export default () => <p>늦게</p>',
  'src/Named.jsx': 'export const Named = () => <p/>',
  'src/loads.js': "export const file = 'src/Named.jsx'",
  'src/Old.jsx': "import { OldRow } from './OldRow'\nexport const Old = () => <OldRow/>",
  'src/OldRow.jsx': 'export const OldRow = () => <li>예전 목록</li>',
  'test/old.test.jsx': "import { Old } from '../src/Old'",
  'files.json': '{"path":"src/Old.jsx"}',
}
test('Q5-M3 · a component that nothing loads is not analyzed', async (t) => {
  const p = await site(t, shop)
  assert.deepEqual([...unusedFiles(p)].sort(), ['src/Old.jsx', 'src/OldRow.jsx'])
  assert.ok(sourceFiles(p).includes('src/Cart.jsx') && !sourceFiles(p).includes('src/Old.jsx'))
})
test('Q5-M3 · a project that may load components in another way keeps all of them', async (t) => {
  for (const extra of [
    { 'src/all.js': "export const all = import.meta.glob('./*.jsx')" },
    { 'package.json': '{"dependencies":{"expo-router":"4"}}' },
  ])
    assert.equal(unusedFiles(await site(t, { ...shop, ...extra })).size, 0)
  const loose = Object.fromEntries(['A', 'B', 'C'].map((n) => ['src/' + n + '.jsx', view(n)]))
  assert.equal(unusedFiles(await site(t, loose)).size, 0, 'most of them unused')
  const p = await site(t, shop)
  p.scan = { ...p.scan, truncated: true }
  assert.equal(unusedFiles(p).size, 0, 'a project read in part')
})

test('Q5-M4 · without a running app a condition goes to the address named or to the one screen that uses the code', async (t) => {
  const p = await site(t, {
    'app/routes.ts': routes("route('/cart', 'cart.tsx'), route('/orders', 'orders.tsx')"),
    'app/cart.tsx': "import { pay } from './pay'\nimport { text } from './shared'\n" + view('Cart'),
    'app/orders.tsx': "import { text } from './shared'\n" + view('Orders'),
    'app/pay.ts': 'export const pay = () => 1',
    'app/shared.ts': 'export const text = 1',
  })
  const ranges = new Map(
    ['app/pay.ts', 'app/shared.ts', 'app/orders.tsx'].map((file, i) => [
      'S' + (i + 1),
      { file, start: 1, end: 1, digest: p.scan.files[file].hash },
    ]),
  )
  const said = (title, screen, evidence) => ({
    title,
    condition: title + ' 결과를 표시한다',
    check: '확인',
    reason: '코드에서 처리',
    evidence,
    support: 'direct',
    screen,
    target: '',
    trace: '',
    expect: [],
    missingUI: '',
  })
  adopt(
    p,
    { views: [], traces: [], issues: [] },
    { ranges, planDocs: [] },
    {
      scenes: [],
      features: [
        said('주소', '/orders', 'S1'),
        said('결제', '', 'S1'),
        said('자기 화면', '', 'S3'),
        said('공용', '', 'S2'),
        said('없는 주소', '/nowhere', ''),
      ],
    },
    'claude',
  )
  const at = (title) => {
    const f = p.features.find((x) => x.title === title)
    return f.unplaced ? null : p.screens.find((s) => s.id === f.screen).url
  }
  assert.deepEqual(['주소', '결제', '자기 화면', '공용', '없는 주소'].map(at), [
    '/orders',
    '/cart',
    '/orders',
    null,
    null,
  ])
})
