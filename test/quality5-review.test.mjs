import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fixture } from './fixtures.mjs'
import { actionsOf } from '../desktop/actions.mjs'
import { analyze, applyScan, projectFrom } from '../desktop/analyze.mjs'
import { adopt } from '../desktop/automation.mjs'
import { leftByTest, leftOver } from '../desktop/covers.mjs'
import { differences, judge } from '../desktop/explore.mjs'
import { impactScope, runOf, runStands } from '../desktop/impact.mjs'
import { plain, sentences } from '../desktop/mismatch.mjs'
import { canonical } from '../desktop/planned.mjs'
import { compareText, movedAgainst, movedAsSaid, movement, signedIn } from '../desktop/readings.mjs'
import { unrelated } from '../desktop/relevance.mjs'
import { declaredRoutes, flatRoute } from '../desktop/routes.mjs'
import { unusedFiles } from '../desktop/unused.mjs'

const box = [0, 0, 80, 20]
const node = (key, label, x = {}) => ({ tag: 'li', key, label, box, ...x })
const page = (...nodes) => ({ nodes, w: 300, h: 400, title: '', state: '' })
const rows = (...labels) => page(...labels.map((label, row) => node('li', label, { row })))
const total = (label) => page(node('#total', label, { tag: 'output' }))
const answer = (from, to, before, now, condition = '') =>
  differences(from, to).map((rule) => judge(rule, before, now, { condition }))
const deps = (...names) =>
  JSON.stringify({ dependencies: Object.fromEntries(names.map((name) => [name, '1'])) })
const view = (name) => 'export default function ' + name + '() { return <p>' + name + '</p> }'
async function site(t, files) {
  const d = fixture(t)
  for (const [name, text] of Object.entries(files)) d.write(name, text)
  const p = projectFrom(d.root, await analyze(d.root))
  return { ...d, p, rescan: async () => applyScan(p, await analyze(d.root)) }
}
const addresses = (p) => Object.fromEntries(p.screens.map((s) => [s.url, s.file]))

test('Q5-R1 · an amount of the action does not stand for the amount of the result', () => {
  const both = '상품 1개를 추가하면 합계가 3,000원 증가한다'
  const run = (now, condition) =>
    answer(total('0원'), total('3,000원'), total('0원'), total(now), condition)
  assert.deepEqual(run('3,000원', both), ['pass'])
  assert.deepEqual(run('1원', both), ['fail'])
  assert.deepEqual(run('3,000원', '상품 1개를 추가하면 합계가 증가한다'), ['pass'])
  assert.deepEqual(run('3,001원', '상품 1개를 추가하면 합계가 증가한다'), ['number'])
  assert.deepEqual(run('3,000원', '추가를 누르면 합계가 100원 증가한다'), ['fail'])
})
test('Q5-R1 · a row is known by the words it had before the action', () => {
  const before = rows('사과', '망고', '배')
  const run = (now, start = before) =>
    answer(before, rows('사과', '품절', '배'), start, now, '망고 행에 품절이 표시된다')
  assert.deepEqual(run(rows('사과', '품절', '배')), ['pass'])
  assert.deepEqual(run(rows('품절', '망고', '배')), ['fail'])
  // Without that row the page holds other data, which decides nothing.
  assert.deepEqual(run(rows('감', '품절', '귤'), rows('감', '키위', '귤')), ['row'])
})
test('Q5-R1 · the end of a long text counts', () => {
  const run = (more) =>
    answer(
      total(''),
      page(node('#total', '긴 문구', { more: 'a.1' })),
      total(''),
      page(node('#total', '긴 문구', { more })),
    )
  assert.deepEqual([run('a.1'), run('a.2'), run('b.2')], [['pass'], ['number'], ['fail']])
})
test('Q5-R1 · a number is a result unless it names something', () => {
  for (const [a, b] of [
    ['합계 3000', '합계 0'],
    ['잔액: 12,000', '잔액: 1'],
    ['남은 좌석 5', '남은 좌석 0'],
    ['3000KRW', '1KRW'],
    ['5일 남음', '0일 남음'],
  ])
    assert.equal(compareText(a, b), 'number', a)
  for (const [a, b] of [
    ['2026-12-30 저장됨', '2026-12-31 저장됨'],
    ['010-1234-5678 등록', '010-1234-9999 등록'],
    ['주문 A-1001 완료', '주문 A-1002 완료'],
    ['고객 1 님', '고객 2 님'],
    ['12:30 시작', '13:40 시작'],
    ['3분 전', '5분 전'],
  ])
    assert.equal(compareText(a, b), 'same', a)
})
test('Q5-R9 · a value that was there before is read by how it moved', () => {
  const moved = (by, up, condition) => movedAsSaid('#pt', { by, to: 600, up }, condition)
  assert.equal(moved(100, true, '포인트가 100 증가한다'), 'same')
  assert.equal(moved(101, true, '포인트가 100 증가한다'), 'other')
  assert.equal(moved(100, false, '포인트가 100 증가한다'), 'other')
  assert.equal(moved(101, true, '포인트가 늘어난다'), 'number')
  assert.equal(moved(1, true, '다음 고객을 표시한다'), 'number')
})
test('Q5-R2 · a sign, a date and a struck number stay what the plan says', () => {
  assert.notEqual(canonical('기온이 -5도 이하'), canonical('기온이 5도 이하'))
  assert.notEqual(canonical('-5~-3도'), canonical('-5~3도'))
  assert.notEqual(canonical('응답 < 5초'), canonical('응답 > 5초'))
  assert.equal(canonical('1 ~ 200건'), canonical('1-200건'))
  assert.deepEqual(signedIn('기온 -5도, 3-4월, 1,000원'), [-5, 3, 4, 1000])
  assert.equal(plain('2026. 1. 15.부터 적용한다'), '2026. 1. 15.부터 적용한다')
  assert.equal(plain('12. 목록을 표시한다'), '목록을 표시한다')
  assert.deepEqual(sentences('쿠폰은 2026. 3. 31.까지 쓴다. 그 뒤에는 만료된다.'), [
    '쿠폰은 2026. 3. 31.까지 쓴다.',
    '그 뒤에는 만료된다.',
  ])
  assert.equal(plain('한 번에 최대 ~~100~~200건을 표시한다'), '한 번에 최대 200건을 표시한다')
})
test('Q5-R1 · a comma inside a number separates no part of a condition', () => {
  assert.deepEqual(leftOver('합계가 3,000원 증가한다', ['합계가 3,000원 증가한다']), [])
  assert.deepEqual(leftOver('합계가 3,000원 증가하고, 재고가 줄어든다', ['합계가 3,000원 증가']), [
    '재고가 줄어든다',
  ])
})
test('Q5-R8 · code that does what a sentence says is not called unrelated', () => {
  const claim = (condition) => ({ title: '동작', condition })
  assert.ok(!unrelated('// 최대 개수\nconst LIMIT = 200', claim('한 번에 200건을 보여 준다')))
  assert.ok(!unrelated('if (e.keyCode === 27) close()', claim('ESC를 누르면 창이 닫힌다')))
  assert.ok(!unrelated('form.addEventListener("submit", search)', claim('Enter를 누르면 검색한다')))
  assert.ok(unrelated('const total = "합계"', claim('장바구니를 비운다')))
})
test('Q5-R4 · a file the scan leaves out and an address of another alphabet end a result', async (t) => {
  const { p, write, root, rescan } = await site(t, { 'index.html': '<h1>배송</h1>' })
  const s = p.screens[0]
  write('data/all.json', JSON.stringify('가'.repeat(600000)))
  await rescan()
  assert.ok(!p.scan.files['data/all.json'])
  const run = runOf(p, s, { dependencies: impactScope(p, s, ['data/all.json']), unavailable: [] })
  assert.ok(runStands(p, run))
  fs.appendFileSync(path.join(root, 'data/all.json'), ' ')
  assert.ok(!runStands(p, run))
  for (const [asked, file] of [
    ['/data/제한.json', 'data/제한.json'],
    ['/notice/', 'notice/index.html'],
  ]) {
    const missed = runOf(p, s, { dependencies: impactScope(p, s), unavailable: [asked] })
    assert.ok(runStands(p, missed))
    write(file, '{}')
    assert.ok(!runStands(p, missed), file)
  }
})

const spa = {
  'package.json': deps('react', 'vite', 'react-router'),
  'index.html': '<div id="root"></div><script type="module" src="/src/main.jsx"></script>',
}
test('Q5-M1 · routes are read through conditions, constants, variables and nested routers', async (t) => {
  const urls = (source) => declaredRoutes('src/App.jsx', source).map((r) => r.url)
  assert.deepEqual(
    urls("const A = () => <Routes>{ok && <Route path='/a'/>}{x ? <Route path='/b'/> : null}</Routes>"),
    ['/a', '/b'],
  )
  assert.deepEqual(
    urls(
      "const R = { cart: '/cart' }\nconst kids = [{ path: 'users', element: <U/> }]\nconst router = createBrowserRouter([{ path: R.cart, element: <C/> }, { path: '/admin', element: <A/>, children: kids }])",
    ),
    ['/cart', '/admin', '/admin/users'],
  )
  for (const [test, shown] of [
    [
      "import.meta.env.MODE === 'production' ? [{ path: '/b', element: <B/> }] : [{ path: '/dev', element: <D/> }]",
      ['/b'],
    ],
    [
      "process.env.NODE_ENV !== 'production' ? [{ path: '/dev', element: <D/> }] : [{ path: '/b', element: <B/> }]",
      ['/b'],
    ],
    ['import.meta.env.DEV ? [{ path: "/dev", element: <D/> }] : []', []],
  ])
    assert.deepEqual(urls('const routes = [...(' + test + ')]'), shown, test)
  const { p } = await site(t, {
    ...spa,
    'src/main.jsx':
      "import Admin from './Admin'\nroot.render(<Routes><Route path='/admin/*' element={<Admin/>}/></Routes>)",
    'src/Admin.jsx':
      "export default () => <Routes><Route path='/' element={<A/>}/><Route path='users' element={<U/>}/></Routes>",
  })
  assert.deepEqual(Object.keys(addresses(p)).sort(), ['/', '/admin', '/admin/users'])
  assert.equal(flatRoute('app/routes/_auth.tsx'), undefined)
  assert.equal(flatRoute('app/routes/_auth.login.tsx'), '/login')
})
test('Q5-M1 · one list of routes is read from the file it starts in', async (t) => {
  const { p } = await site(t, {
    'package.json': deps('react-router', '@react-router/dev'),
    'app/routes.ts':
      "import { index, prefix } from '@react-router/dev/routes'\nimport { shop } from './shop.routes'\nexport default [index('home.tsx'), ...prefix('shop', shop)]",
    'app/shop.routes.ts':
      "import { route } from '@react-router/dev/routes'\nexport const shop = [route('cart', 'cart.tsx')]",
    'app/home.tsx': view('Home'),
    'app/cart.tsx': view('Cart'),
  })
  assert.deepEqual(addresses(p), { '/': 'app/home.tsx', '/shop/cart': 'app/cart.tsx' })
})
test('Q5-M1 · a folder called pages makes addresses only where something turns names into them', async (t) => {
  const files = { 'src/main.jsx': "import './pages/UserPage'", 'src/pages/UserPage.jsx': view('U') }
  assert.deepEqual(Object.keys(addresses((await site(t, { ...spa, ...files })).p)), ['/'])
  const next = { 'package.json': deps('next', 'react'), 'pages/users.jsx': view('U') }
  assert.deepEqual(Object.keys(addresses((await site(t, next)).p)), ['/users'])
})

const parts = {
  ...spa,
  'src/main.jsx': "import { Cart } from './Cart'\nimport { Row } from './Row'\nroot.render(<Cart/>)",
  'src/Cart.jsx': 'export const Cart = () => <p>장바구니</p>',
  'src/Row.jsx': 'export const Row = () => <li/>',
  'src/ui/Old.jsx': 'export const Old = () => <p>예전</p>',
}
test('Q5-M3 · a component stays when anything that runs may mean it', async (t) => {
  assert.deepEqual([...unusedFiles((await site(t, parts)).p)], ['src/ui/Old.jsx'])
  for (const [name, extra] of Object.entries({
    'an address put together': { 'src/load.js': 'export const load = (n) => import(`./ui/${n}.jsx`)' },
    'an address nobody can read': { 'src/load.js': 'export const load = (n) => import(n)' },
    'an MDX page': { 'src/guide.mdx': "import { Old } from './ui/Old'\n\n<Old/>" },
    'an alias of a tool': { 'src/other.js': "import { Old } from '#design/ui/Old'" },
    'a list of a tool': { 'plugins.json': '{"entry":"./src/ui/Old.jsx"}' },
    'a file the scan does not open': {
      'src/main.jsx': parts['src/main.jsx'] + "\nimport './token-form'",
      'src/token-form.jsx': "import './ui/Old'",
    },
  }))
    assert.equal(unusedFiles((await site(t, { ...parts, ...extra })).p).size, 0, name)
  // A method that is called require loads nothing.
  const { p } = await site(t, {
    ...parts,
    'src/sandbox.ts': 'const box = {\n  require(id: string) {\n    return id\n  },\n}',
  })
  assert.equal(unusedFiles(p).size, 1)
})

const claim = (x) => ({
  title: '동작',
  condition: '동작한다',
  check: '확인',
  reason: '코드에서 처리',
  evidence: '',
  support: 'direct',
  screen: '',
  target: '',
  trace: '',
  expect: [],
  missingUI: '',
  ...x,
})
test('Q5-M4 · code of a layout, a router or two screens belongs to none in particular', async (t) => {
  const { p } = await site(t, {
    'package.json': deps('next', 'react'),
    'app/layout.tsx': "import { Bar } from '../lib/bar'\n" + view('Layout'),
    'app/page.tsx': "import { Bar } from '../lib/bar'\n" + view('Home'),
    'app/cart/page.tsx': "import { pay } from '../../lib/pay'\n" + view('Cart'),
    'app/my/page.tsx': view('My'),
    'lib/bar.ts': 'export const Bar = 1',
    'lib/pay.ts': 'export const pay = 1',
  })
  const names = ['lib/bar.ts', 'lib/pay.ts', 'app/cart/page.tsx', 'app/my/page.tsx']
  const ranges = new Map(
    names.map((file, i) => ['S' + (i + 1), { file, start: 1, end: 1, digest: p.scan.files[file].hash }]),
  )
  const cases = { S1: null, S2: '/cart', 'S1,S3': '/cart', 'S3,S1': '/cart', 'S3,S4': null }
  adopt(
    p,
    { views: [], traces: [], issues: [] },
    { ranges, planDocs: [] },
    {
      scenes: [],
      features: [
        ...Object.keys(cases).map((evidence, i) =>
          claim({ title: '동작 ' + i, condition: evidence + ' 동작 ' + i, evidence }),
        ),
        claim({ title: '영수증', condition: '영수증을 출력한다', missingUI: '영수증 출력' }),
      ],
      goal: '',
      reply: '',
    },
    'claude',
  )
  const where = p.features.map((f) => (f.unplaced ? null : p.screens.find((s) => s.id === f.screen).url))
  assert.deepEqual(where, [...Object.values(cases), null])
})
test('Q5-M2 · a button is asked about by what it runs', () => {
  const asked = (jsx) => actionsOf('a.tsx', 'const A = () => ' + jsx).map((a) => a.label)
  for (const [jsx, label] of [
    ['<button onClick={props.onDelete}>항목 삭제</button>', '항목 삭제'],
    ['<button onClick={busy ? undefined : remove}>항목 빼기</button>', '항목 빼기'],
    ['<button onClick={() => closeAccount(id)}>계좌 해지</button>', '계좌 해지'],
    ['<form onSubmit={save}><button>글쓰기</button></form>', '글쓰기'],
    ['<button formAction={deletePost}>글 삭제</button>', '글 삭제'],
    ['<input type="submit" value="가입하기"/>', '가입하기'],
    ['<Button title="저장하기" onPress={saveProfile}/>', '저장하기'],
  ])
    assert.ok(asked(jsx).includes(label), jsx)
  for (const jsx of [
    '<button onClick={() => dispatch(nextMonth())}>다음 달</button>',
    '<button onClick={() => toggleDetail(id)}>자세히</button>',
    '<button onClick={() => router.push("/x")}>상세 보기</button>',
  ])
    assert.deepEqual(asked(jsx), [], jsx)
})

test('Q5-M1 · names, lists and parents of routes are followed across files', async (t) => {
  const app = (more) => ({
    'package.json': deps('react', 'react-router-dom', 'vite'),
    'index.html': '<script type="module" src="/src/App.jsx"></script>',
    'src/Shell.jsx': view('Shell'),
    ...more,
  })
  const urls = async (more) => Object.keys(addresses((await site(t, app(more))).p)).sort()
  const element = 'element: <Shell/>'
  // A constant that comes through an index, an enum and a whole module.
  for (const [use, from, more] of [
    [
      'ROUTES.CART',
      "import { ROUTES } from './constants'",
      { 'src/constants/index.js': "export * from './routes'" },
    ],
    ['ROUTES.CART', "import { ROUTES } from './constants/routes'", {}],
    ['all.ROUTES.CART', "import * as all from './constants/routes'", {}],
  ])
    assert.deepEqual(
      await urls({
        'src/App.jsx': `${from}\nexport default () => <Routes><Route path={${use}} element={<Shell/>}/></Routes>`,
        'src/constants/routes.js': "export const ROUTES = { CART: '/cart' }",
        'src/pages/CartPage.jsx': view('CartPage'),
        ...more,
      }),
      ['/', '/cart'],
      use,
    )
  // Children in another file have the address of their parent and none of their own.
  assert.deepEqual(
    await urls({
      'src/App.jsx': `import users from './users'\nexport default createBrowserRouter([{ path: '/admin', ${element}, children: users }])`,
      'src/users.jsx': `export default [{ path: 'users', ${element} }]`,
    }),
    ['/', '/admin', '/admin/users'],
  )
  // A nested router in the same file, behind an index and below the whole site.
  const nested = 'return <Routes><Route path="users" element={<Shell/>}/></Routes>'
  assert.deepEqual(
    await urls({
      'src/App.jsx': `function Admin() { ${nested} }\nexport default () => <Routes><Route path="/admin/*" element={<Admin/>}/></Routes>`,
    }),
    ['/', '/admin', '/admin/users'],
  )
  assert.deepEqual(
    await urls({
      'src/App.jsx': `import { Admin } from './admin'\nexport default createBrowserRouter([{ path: '/admin/*', element: <Admin/> }])`,
      'src/admin/index.js': "export { default as Admin } from './Admin'",
      'src/admin/Admin.jsx': `export default function Admin() { ${nested} }`,
    }),
    ['/', '/admin', '/admin/users'],
  )
  assert.deepEqual(
    await urls({
      'src/App.jsx':
        "import Main from './Main'\nexport default () => <Routes><Route path='/*' element={<Main/>}/></Routes>",
      'src/Main.jsx': `export default function Main() { ${nested} }`,
    }),
    ['/', '/users'],
  )
  // Pages stay known by their files as long as the addresses cannot be read.
  assert.ok(
    (
      await urls({
        'src/App.jsx':
          'export default () => <Routes><Route path={useCart()} element={<Shell/>}/></Routes>',
        'src/pages/CartPage.jsx': view('CartPage'),
      })
    ).includes('/CartPage'),
  )
})
test('Q5-M1 · names that lead back to each other and names like a build stop nothing', () => {
  const urls = (source) => declaredRoutes('src/App.jsx', source).map((r) => r.url)
  assert.deepEqual(
    urls(`export const routes = [{ path: '/a', element: <A/> }]
      const to = (route) => { const item = { path: route.path }; return item }
      const from = (item) => { const route = { path: item.path }; return route }`),
    ['/a'],
  )
  assert.deepEqual(
    urls(`const one = { path: 'a', element: <A/>, children: [two] }
      const two = { path: 'b', element: <B/>, children: [one] }
      export const routes = [{ path: '/x', element: <X/>, children: [one] }]`).slice(0, 3),
    ['/x', '/x/a', '/x/a/b'],
  )
  assert.deepEqual(
    urls(`function f() { const path = '/wrong'; return path }
      const App = () => { const path = '/right'; return <Route path={path} element={<A/>}/> }`),
    ['/right'],
  )
  assert.deepEqual(
    urls(`<Routes>{isDevice && <Route path="/scan"/>}{isProducer ? <Route path="/studio"/> : <Route path="/listen"/>}
      {isDevMode && <Route path="/debug"/>}<Route path="/user/:id(\\d+)"/></Routes>`),
    ['/scan', '/studio', '/listen', '/user/:id'],
  )
})
test('Q5-M4 · what only shows a component is no frame, and an app that starts is no screen', async (t) => {
  const uses = (...names) => names.map((name) => `import '${name}'\n`).join('')
  const cited = async (files, name) => {
    const { p } = await site(t, files)
    const ranges = new Map([['S1', { file: name, start: 1, end: 1, digest: p.scan.files[name].hash }]])
    const f = { title: '담기', condition: '담는다', check: '확인', evidence: 'S1', support: 'direct' }
    adopt(
      p,
      { views: [], traces: [], issues: [] },
      { ranges, planDocs: [] },
      { scenes: [], features: [{ ...f, screen: '', trace: '', expect: [], missingUI: '' }] },
      'claude',
    )
    const [made] = p.features
    return made.unplaced ? null : p.screens.find((s) => s.id === made.screen).url
  }
  assert.equal(
    await cited(
      {
        'package.json': deps('next', 'react'),
        'app/page.tsx': view('Home'),
        'app/cart/page.tsx': uses('../../ui/List') + view('Cart'),
        'app/cart/loading.tsx': uses('../../ui/List') + view('Loading'),
        'ui/List.tsx': view('List'),
        'ui/List.stories.tsx': "import List from './List'\nexport default { component: List }",
      },
      'ui/List.tsx',
    ),
    '/cart',
  )
  const app = {
    'package.json': deps('react', 'react-router-dom', 'vite'),
    'index.html': '<script type="module" src="/src/main.jsx"></script>',
    'src/main.jsx': uses('./App', './Theme'),
    'src/Theme.jsx': view('Theme'),
    'src/App.jsx':
      "import Home from './Home'\nexport default () => <Routes><Route path='/' element={<Home/>}/><Route path='/login' element={<p/>}/></Routes>",
    'src/Home.jsx': view('Home'),
  }
  assert.equal(await cited(app, 'src/Theme.jsx'), null)
  assert.equal(await cited(app, 'src/Home.jsx'), null)
})
test('Q5-M2 · a reducer and a list given anew are asked about, a search and a link are not', () => {
  const asked = (jsx) => actionsOf('a.jsx', 'const A = () => ' + jsx).map((a) => a.label)
  for (const [run, label] of [
    ["dispatch({ type: 'checkout' })", '계산대로'],
    ["dispatch({ type: 'cart/REMOVE_ITEM' })", '메모 지우기'],
    ['setItems(items.filter((x) => x.id !== id))', '메모 지우기'],
    ['setItems([])', '장바구니 비우기'],
  ])
    assert.deepEqual(asked(`<button onClick={() => ${run}}>${label}</button>`), [label], run)
  for (const [run, label] of [
    ["dispatch({ type: 'SET_TAB' })", '후기 탭'],
    ["navigate('/checkout')", '결제하기'],
    ['setFilters([])', '필터 초기화'],
    ['refetch()', '다시 읽기'],
  ])
    assert.deepEqual(asked(`<button onClick={() => ${run}}>${label}</button>`), [], run)
  assert.deepEqual(asked('<form onSubmit={find}><button>검색</button></form>'), [])
  assert.deepEqual(asked('<button onClick={remove} aria-label={t("order.delete")}/>'), ['order.delete'])
})
test('Q5-R1 · a target, a limit and a share are not the amount of a change', () => {
  const run = (from, to, now, condition) =>
    answer(total(from), total(to), total(from), total(now), condition).join()
  for (const [condition, from, to, wrong] of [
    ['수량이 1에서 2로 늘어난다', '1개', '2개', '3개'],
    ['합계가 6,000원으로 늘어난다', '3,000원', '6,000원', '9,000원'],
    ['잔액이 9,000원으로 줄어든다', '10,000원', '9,000원', '8,000원'],
    ['잔액이 5천원 늘어난다', '1,000원', '6,000원', '1,005원'],
    ['점수가 100만큼 늘어난다', '0점', '100점', '1점'],
  ]) {
    assert.equal(run(from, to, to, condition), 'pass', condition)
    assert.equal(run(from, to, wrong, condition), 'fail', condition)
  }
  for (const [condition, from, to, wrong] of [
    ['10개까지 늘릴 수 있다', '1개', '2개', '3개'],
    ['합계가 10% 늘어난다', '1,000원', '1,100원', '1,200원'],
    ['점수가 2배로 늘어난다', '10', '20', '30'],
  ]) {
    assert.equal(run(from, to, to, condition), 'pass', condition)
    assert.equal(run(from, to, wrong, condition), 'number', condition)
  }
  assert.equal(movedAsSaid('#a', { by: 1, to: 2, up: true }, '수량이 1에서 2로 늘어난다'), 'same')
  assert.equal(movedAsSaid('#a', { by: 2, to: 3, up: true }, '수량이 1에서 2로 늘어난다'), 'other')
})
test('Q5-R1 · counts are results, days and identifiers are names, and rows keep their numbers', () => {
  for (const [a, b] of [
    ['맞힌 문제 8', '맞힌 문제 0'],
    ['총 결제 13,000', '총 결제 0'],
    ['오늘 방문자 1,204', '오늘 방문자 0'],
    ['아메리카노 x2', '아메리카노 x5'],
    ['3-0 승', '0-0 승'],
  ])
    assert.equal(compareText(a, b), 'number', a)
  for (const [a, b] of [
    ['2026.12.30 (수) 저장', '2026.12.31 (목) 저장'],
    ['주문 1001', '주문 1002'],
    ['송장 123456789', '송장 123456790'],
  ])
    assert.equal(compareText(a, b), 'same', a)
  const before = rows('주문 1001 접수', '주문 1002 접수')
  const made = rows('주문 1001 취소됨', '주문 1002 접수')
  assert.deepEqual(answer(before, made, before, made), ['pass'])
  assert.deepEqual(answer(before, made, before, rows('주문 1001 접수', '주문 1002 취소됨')), ['fail'])
})
test('Q5-R2 · a struck line is no plan and a decimal is no date', () => {
  assert.equal(plain('- ~~최대 5개까지 담는다~~'), '')
  assert.equal(plain('- [x] ~~최대 5개까지 담는다~~'), '[x] 최대 5개까지 담는다')
  assert.equal(plain('2. 3.5점 이상이면 합격이다'), '3.5점 이상이면 합격이다')
  assert.equal(plain('2026. 1. 15. 배포'), '2026. 1. 15. 배포')
  assert.equal(
    unrelated('<form onSubmit={runSearch}>', { title: '검색', condition: 'Enter를 누르면 찾는다' }),
    false,
  )
})
test('Q5-M1 · routes are found in elements, wrappers, mapped lists and functions with a parameter', () => {
  const urls = (source, file = 'src/App.jsx') =>
    [...new Set(declaredRoutes(file, source).map((r) => r.url))].sort()
  for (const [name, source, ...wanted] of [
    [
      'inside an element',
      `<Routes><Route path="/admin/*" element={<Shell><Routes><Route path="users" element={<U/>}/></Routes></Shell>}/></Routes>`,
      '/admin',
      '/admin/users',
    ],
    [
      'inside render',
      `<Switch><Route path="/login" component={L}/><Route render={() => <Shell><Route path="/users" component={U}/></Shell>}/></Switch>`,
      '/login',
      '/users',
    ],
    [
      'children through a function',
      `createBrowserRouter([{ path: '/', element: <L/>, children: protect([{ path: 'users', element: <U/> }]) }])`,
      '/',
      '/users',
    ],
    [
      'children that are mapped',
      `const kids = [{ path: 'users', element: <U/> }]
      createBrowserRouter([{ path: '/admin', element: <L/>, children: kids.map((k) => ({ ...k, element: <G/> })) }])`,
      '/admin',
      '/admin/users',
    ],
    [
      'a list drawn as elements below a parent',
      `const list = [{ path: 'users', element: <U/> }]
      const A = () => <Routes><Route path="/admin" element={<L/>}>{list.map((r) => <Route key={r.path} path={r.path} element={r.element}/>)}</Route></Routes>`,
      '/admin',
      '/admin/users',
    ],
    [
      'a path made by a function',
      `const p = (s) => '/shop/' + s
      const A = () => <Routes><Route path={p('cart')} element={<C/>}/></Routes>`,
      '/shop/cart',
    ],
    [
      'constants spread into others, taken apart and in a class',
      `const B = { HOME: '/' }; const R = { ...B, CART: '/cart' }; const { CART } = R; class P { static ME = '/me' }
      const A = () => <Routes><Route path={R.HOME} element={<H/>}/><Route path={CART} element={<C/>}/><Route path={P.ME} element={<C/>}/></Routes>`,
      '/',
      '/cart',
      '/me',
    ],
    [
      'a tree of files',
      `export const files = [{ name: 'src', path: 'src', children: [{ path: 'src/a' }] }]`,
    ],
  ])
    assert.deepEqual(urls(source), wanted, name)
})
test('Q5-M1 · what cannot be read hides no page, and parts of a page are none', async (t) => {
  const { p } = await site(t, {
    'package.json': deps('react', 'react-router-dom', 'vite'),
    'index.html': '<script type="module" src="/src/admin.jsx"></script>',
    'src/admin.jsx': `import { users } from './users'
      export default createBrowserRouter([{ path: useBase(), element: <L/>, children: users }])`,
    'src/users.jsx': "export const users = [{ path: 'users', element: <U/> }]",
  })
  assert.ok(Object.keys(addresses(p)).includes('/users'))
  const pages = await site(t, {
    'package.json': deps('next', 'react'),
    'pages/cart/index.jsx': view('Cart'),
    'pages/cart/useCart.js': 'export const useCart = () => 1',
    'pages/cart/styles.js': 'export default {}',
  })
  assert.ok(Object.keys(addresses(pages.p)).includes('/cart'))
})
test('Q5-M2 · a favourite, a reducer constant and a list that is pushed to are asked about', () => {
  const asked = (jsx) => actionsOf('a.jsx', 'const A = () => ' + jsx).map((a) => a.label)
  for (const [run, label] of [
    ['onToggleLike(id)', '찜하기'],
    ['dispatch({ type: ACTIONS.CHECKOUT, id })', '주문 확정'],
    ['cart.push(item)', '장바구니 담기'],
    ['forwardMessage(id)', '메시지 전달'],
  ])
    assert.deepEqual(asked(`<button onClick={() => ${run}}>${label}</button>`), [label], run)
  for (const [run, label] of [
    ['onToggleMenu()', '전체 메뉴'],
    ["router.push('/orders')", '주문 목록'],
    ['setKeywords([])', '검색어 지우기'],
  ])
    assert.deepEqual(asked(`<button onClick={() => ${run}}>${label}</button>`), [], run)
})
test('Q5-R1 · amounts written in Korean, in another unit and per piece fail no correct page', () => {
  const run = (from, to, now, condition) =>
    answer(total(from), total(to), total(from), total(now), condition).join()
  for (const [condition, from, to, wrong] of [
    ['잔액이 1만 5천원 늘어난다', '0원', '15,000원', '5,000원'],
    ['한도가 5천만원 늘어난다', '0원', '50,000,000원', '5,000원'],
    ['한도가 1억 5천만원 늘어난다', '0원', '150,000,000원', '50,000,000원'],
    ['금액이 1만2천원으로 줄어든다', '15,000원', '12,000원', '2,000원'],
    ['장바구니 개수가 0에서 1로 바뀐다', '0', '1', '2'],
  ]) {
    assert.equal(run(from, to, to, condition), 'pass', condition)
    assert.equal(run(from, to, wrong, condition), 'fail', condition)
  }
  for (const [condition, from, to] of [
    ['이용 시간이 1시간 늘어난다', '30분', '90분'],
    ['1,000원당 1점씩 적립된다', '0점', '30점'],
    ['상품 1개를 추가하고 합계가 증가하는지 확인한다', '0원', '3,000원'],
  ])
    assert.equal(run(from, to, to, condition), 'pass', condition)
})
test('Q5-R1 · an amount in words is proved by the number on the page', () => {
  const autoTest = {
    rules: [{ kind: 'increase', key: '#sum', by: 15000, to: 15000 }],
    steps: [],
  }
  const left = (condition, text = condition) =>
    leftByTest({ condition, autoTest: { ...autoTest, covers: [{ text, rule: 0 }] }, supplement: {} })
  assert.deepEqual(left('잔액이 1만 5천원 늘어난다'), [])
  assert.equal(left('잔액이 2만 5천원 늘어난다').length, 1)
})
test('Q5-R9 · letters inside another word say nothing about a direction', () => {
  for (const [condition, from, to] of [
    ['조회를 누르면 오늘 할 일이 2개로 표시된다', '3개', '2개'],
    ['추가 할인을 적용한 금액 9,000원이 보인다', '10,000원', '9,000원'],
    ['첫 줄에 글자 수 5자를 표시한다', '0자', '5자'],
    ['파일을 내려받은 횟수가 2회로 표시된다', '1회', '2회'],
    ['추가하기 전 개수 2개로 돌아간다', '3개', '2개'],
  ]) {
    const seen = movement(from, to)
    assert.notEqual(movedAsSaid('#a', seen, condition), 'other', condition)
    assert.equal(movedAgainst(seen, condition), false, condition)
  }
  assert.equal(movedAgainst(movement('700', '600'), '포인트가 100 증가한다'), true)
})
test('Q5-R1 · a list of days that moved on is a question, and a count of 0 is not a name', () => {
  const days = (from, done) =>
    rows(...[0, 1, 2].map((i) => `12월 ${from + i}일 예약 ${i === done ? '완료' : '가능'}`))
  const verdict = (done, now) => answer(days(28), days(28, done), days(29), days(29, now)).join()
  assert.equal(verdict(1, 1) === 'fail', false)
  assert.equal(verdict(0, 1) === 'pass', false)
  assert.equal(verdict(1, 0) === 'pass', false)
  assert.deepEqual(answer(days(28), days(28, 0), days(28), days(28, 1)), ['fail'])
  for (const [a, b] of [
    ['이번 달 방문자 1520', '이번 달 방문자 0'],
    ['대기 고객 5', '대기 고객 0'],
    ['총액 10000000', '총액 90000000'],
  ])
    assert.equal(compareText(a, b), 'number', a)
})
test('Q5-R2 · struck words leave a sentence, and a range written with ~~ stays', () => {
  assert.equal(plain('결제는 ~~카드~~ 계좌이체로 한다'), '결제는 계좌이체로 한다')
  assert.equal(plain('10~~20개를 30~~40개로'), '10~~20개를 30~~40개로')
})
test('Q5-M1 · routes drawn by a function that calls itself, enum keys, modules and match paths', async (t) => {
  const urls = (source) => [...new Set(declaredRoutes('src/App.jsx', source).map((r) => r.url))].sort()
  const data = `const list = [{ path: '/login', element: <L/> }, { path: '/admin', element: <A/>, children: [{ path: 'users', element: <U/> }] }]`
  for (const draw of [
    `const draw = (l) => l.map((r) => <Route key={r.path} path={r.path} element={r.element}>{r.children && draw(r.children)}</Route>)
      const App = () => <Routes>{draw(list)}</Routes>`,
    `const App = () => <Routes>{list.map((r) => <Route path={r.path} element={r.element}>{r.children?.map((c) => <Route path={c.path} element={c.element}/>)}</Route>)}</Routes>`,
  ])
    assert.deepEqual(urls(data + '\n' + draw), ['/admin', '/admin/users', '/login'], draw)
  assert.deepEqual(
    urls(`enum Page { MAIN = 'main', ABOUT = 'about' }
      const paths = { [Page.MAIN]: '/', [Page.ABOUT]: '/about' }
      const config = { [Page.MAIN]: { path: paths[Page.MAIN], element: <M/> }, [Page.ABOUT]: { path: paths[Page.ABOUT], element: <B/> } }
      const App = () => <Routes>{Object.values(config).map(({ path, element }) => <Route key={path} path={path} element={element}/>)}</Routes>`),
    ['/', '/about'],
  )
  assert.deepEqual(
    urls(`function Topics() { const match = useRouteMatch(); return <Switch><Route path={match.path + '/:id'} component={T}/></Switch> }
      const App = () => <Switch><Route path="/topics" component={Topics}/></Switch>`),
    ['/topics', '/topics/:id'],
  )
  const { p } = await site(t, {
    'package.json': deps('@angular/core', '@angular/router'),
    'src/index.html': '<!DOCTYPE html><body><app-root></app-root></body>',
    'src/app/app.routes.ts':
      "export const routes = [{ path: 'old', loadChildren: () => import('./old/old.module').then((m) => m.OldModule) }]",
    'src/app/old/old.module.ts':
      "import { OldRoutingModule } from './old-routing.module'\nexport class OldModule {}",
    'src/app/old/old-routing.module.ts':
      "const routes = [{ path: 'list', component: ListComponent }]\nconst made = RouterModule.forChild(routes)\nexport class OldRoutingModule {}",
  })
  const found = Object.keys(addresses(p))
  assert.ok(found.includes('/old/list') && !found.includes('/list'), found.join())
  assert.equal(found.includes('/src/index.html'), false)
})
test('Q5-M1 · one address that cannot be read turns no part of a page into a screen', async (t) => {
  const files = (more) => ({
    'package.json': deps('react', 'react-router-dom', 'vite'),
    'index.html': '<script type="module" src="/src/App.jsx"></script>',
    'src/pages/my/index.jsx': view('My'),
    'src/pages/my/card.jsx': view('Card'),
    'src/pages/Admin.jsx': view('Admin'),
    ...more,
  })
  const app = (extra) =>
    `import My from './pages/my'\nimport Admin from './pages/Admin'\n${extra[0]}\nexport default () => <Switch><Route path="/my" component={My}/>${extra[1]}</Switch>`
  for (const [extra, ...wanted] of [
    [['const Private = ({ path, ...rest }) => <Route path={path} {...rest}/>', ''], '/', '/my'],
    [['', '<Route path={import.meta.env.VITE_ADMIN} component={Admin}/>'], '/', '/Admin', '/my'],
  ]) {
    const { p } = await site(t, files({ 'src/App.jsx': app(extra) }))
    assert.deepEqual(Object.keys(addresses(p)).sort(), wanted)
  }
  const next = await site(t, {
    'package.json': deps('next', 'react'),
    'app/page.tsx': view('Home'),
    'lib/nav.ts': "export const nav = [{ path: '/ghost', component: Icon }]",
  })
  assert.deepEqual(Object.keys(addresses(next.p)), ['/'])
})
test('Q5-M3 · an import of a type without semicolons hides no other import', async (t) => {
  const { p } = await site(t, {
    'package.json': deps('react', 'vite'),
    'index.html': '<script type="module" src="/src/App.tsx"></script>',
    'src/App.tsx':
      "import type { Wallet } from './types'\nimport TokenList from './wallet/TokenList'\n" +
      view('App'),
    'src/types.ts': 'export type Wallet = {}',
    'src/wallet/TokenList.jsx': "import Row from '../ui/Row'\n" + view('TokenList'),
    'src/ui/Row.jsx': view('Row'),
    ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`src/more/M${i}.jsx`, view('M' + i)])),
  })
  assert.equal([...unusedFiles(p)].includes('src/ui/Row.jsx'), false)
})
test('Q5-M2 · a window that asks first and a list that opens are no change', () => {
  const asked = (jsx) => actionsOf('a.jsx', 'const A = () => ' + jsx).map((a) => a.label)
  for (const [run, label] of [
    ["navigate('/withdraw')", '회원 탈퇴'],
    ['setLogoutOpen(true)', '로그아웃'],
    ['backToList()', '목록으로'],
    ["dataLayer.push({ event: 'x' })", '자세히 보기'],
    ['setItem(product)', '상품 보기'],
    ['onToggleRow(id)', '펼치기'],
    ['showFavorites()', '즐겨찾기'],
  ])
    assert.deepEqual(asked(`<button onClick={() => ${run}}>${label}</button>`), [], run)
  for (const [run, label] of [
    ["{ setUser(null); navigate('/') }", '로그아웃'],
    ["localStorage.setItem('draft', text)", '임시 보관'],
    ['forwardToTeam(id)', '전달하기'],
  ])
    assert.deepEqual(asked(`<button onClick={() => ${run}}>${label}</button>`), [label], run)
})
test('Q5-R1 · two results in one sentence are judged apart', () => {
  const run = (from, to, before, now, condition) =>
    answer(total(from), total(to), total(before), total(now), condition).join()
  for (const [condition, from, to] of [
    ['수량이 1 늘고 합계가 12,000원이 된다', '6,000원', '12,000원'],
    ['수량이 1개 증가하고 합계 금액도 바뀐다', '6,000원', '12,000원'],
    ['수량이 1 늘고 합계에 6,000원이 더해진다', '6,000원', '12,000원'],
    ['쿠폰이 1장 줄고 결제 금액은 7,000원이 된다', '10,000원', '7,000원'],
    ['잔액이 2만원 늘어난다', '3만원', '5만원'],
    ['잔액이 5만원으로 늘어난다', '3만원', '5만원'],
    ['인기 점수가 높아진다', '50', '60'],
  ])
    assert.equal(run(from, to, from, to, condition), 'pass', condition)
  assert.notEqual(
    run('6,000원', '12,000원', '6,000원', '9,000원', '수량이 1 늘고 합계가 12,000원이 된다'),
    'pass',
  )
  // One result with the wrong amount still fails when the check is made.
  assert.equal(run('0점', '1점', '0점', '1점', '점수가 100점 늘어난다'), 'fail')
  assert.equal(run('0개', '1개', '4개', '5개', '버튼을 누를 때 마다 수량이 1 증가한다'), 'pass')
  assert.equal(movedAgainst(movement('3위', '2위'), '순위가 3위에서 2위로 올라간다', '2위'), false)
})
test('Q5-M1 · a file named config/routes is a list of screens only for Umi', async (t) => {
  const pages = { 'pages/index.vue': '<template/>', 'pages/cart.vue': '<template/>' }
  const menu = {
    'config/routes.ts': "export const routes = [{ path: '/cart', label: 'Cart', icon: 'i' }]",
  }
  const nuxt = await site(t, { 'package.json': deps('nuxt', 'vue-router'), ...pages, ...menu })
  assert.deepEqual(addresses(nuxt.p), { '/': 'pages/index.vue', '/cart': 'pages/cart.vue' })
  // An application with its own routes next to pages that Next.js reads.
  const next = await site(t, {
    'package.json': deps('next', 'react'),
    'app/page.tsx': view('Home'),
    'admin/package.json': deps('react', 'react-router-dom', 'vite'),
    'admin/index.html': '<div id="root"></div><script type="module" src="/src/App.jsx"></script>',
    'admin/src/App.jsx':
      'import { Routes, Route } from \'react-router-dom\'\nexport default () => <Routes><Route path="/users" element={<U/>}/></Routes>',
  })
  assert.deepEqual(Object.keys(addresses(next.p)).sort(), ['/', '/users'])
})
test('Q5-M1 · routes below the address another file shows a component at', async (t) => {
  const { p } = await site(t, {
    'package.json': deps('react', 'react-router-dom', 'react-scripts'),
    'public/index.html': '<body><div id="root"></div></body>',
    'src/App.js':
      'import Users from \'./pages/Users\'\nimport Topics from \'./pages/Topics\'\nexport default () => <Switch><Route path="/users" component={Users}/><Route path="/topics"><Topics/></Route></Switch>',
    'src/pages/Users.js':
      'export default ({ match }) => <Switch><Route path={`${match.path}/:id`} component={D}/></Switch>',
    'src/pages/Topics.js':
      'export default function Topics() { const { path } = useRouteMatch(); return <Route path={`${path}/new`} component={D}/> }',
    'src/pages/helper.js': view('Helper'),
  })
  assert.deepEqual(
    Object.keys(addresses(p))
      .filter((url) => url !== '/')
      .sort(),
    ['/topics', '/topics/new', '/users', '/users/:id'],
  )
})
test('Q5-M1 · wrappers, tables of addresses and lists in lists name their routes', async (t) => {
  const urls = (source) =>
    declaredRoutes('src/App.jsx', source)
      .map((r) => r.url)
      .sort()
  assert.deepEqual(
    urls(
      "const M = { '/a': A, '/b': B }\nconst App = () => <Routes>{Object.entries(M).map(([path, C]) => <Route path={path} element={<C/>}/>)}</Routes>",
    ),
    ['/a', '/b'],
  )
  assert.deepEqual(
    urls(`const list = [{ route: '/a', component: <A/> }, { collapse: [{ collapse: [{ route: '/g/c', component: <C/> }] }] }]
      const draw = (l) => l.map((r) => { if (r.collapse) return draw(r.collapse); return <Route path={r.route} element={r.component}/> })
      const App = () => <Routes>{draw(list)}</Routes>`),
    ['/a', '/g/c'],
  )
  for (const wrapper of [
    'const Private = (props) => <Route path={props.path} component={props.component}/>',
    'const Private = (props) => { const { path } = props; return <Route path={path}/> }',
    'const All = ({ routes }) => <Routes>{routes.map((r) => <Route path={r.path} element={r.element}/>)}</Routes>',
  ]) {
    const { p } = await site(t, {
      'package.json': deps('react', 'react-router-dom', 'vite'),
      'index.html': '<script type="module" src="/src/App.jsx"></script>',
      'src/App.jsx': `import My from './pages/my'\n${wrapper}\nexport default () => <Switch><Route path="/my" component={My}/></Switch>`,
      'src/pages/my.jsx': view('My'),
      'src/pages/helper.jsx': view('Helper'),
    })
    assert.deepEqual(Object.keys(addresses(p)).sort(), ['/', '/my'], wrapper)
  }
})
test('Q5-M2 · optional calls change things, reading and resetting a filter does not', () => {
  const asked = (label, run) =>
    actionsOf('a.jsx', `const A = () => <button onClick={() => ${run}}>${label}</button>`).length
  for (const [label, run] of [
    ['삭제', 'onDelete?.(id)'],
    ['삭제', 'removeItem?.mutate(id)'],
    ['메뉴 수정', 'updateMenu(m)'],
    ['일정 저장', 'updateDate(d)'],
  ])
    assert.equal(asked(label, run), 1, run)
  for (const [label, run] of [
    ['주문 상세', 'onSelectOrder(id)'],
    ['초기화', 'resetFilters()'],
    ['등록', 'handleOpenModal()'],
    ['추가하기', 'onOpen()'],
  ])
    assert.equal(asked(label, run), 0, run)
})
test('Q5-M1 · very long lists keep their first routes', () => {
  const list = (name, n) => `const ${name} = [${Array.from({ length: n }, (_, i) => `'${name}${i}'`)}]\n`
  const routes = declaredRoutes(
    'src/App.jsx',
    list('l', 40) +
      list('t', 60) +
      list('u', 60) +
      'const App = () => <Routes>{l.map((a) => t.map((b) => u.map((c) => <Route path={`/${a}/${b}/${c}`} element={<P/>}/>)))}</Routes>',
  )
  assert.equal(routes.length, 200)
})
test('Q5-R2 · 만, 천 and 백 scale a number only where they end its amount', () => {
  for (const [before, after, by] of [
    ['매우 만족 5 만족 3', '매우 만족 6 만족 3', 1],
    ['찜 3 만화 카페', '찜 4 만화 카페', 1],
    ['좋아요 3 천안점', '좋아요 4 천안점', 1],
    ['3 백엔드 개발자', '4 백엔드 개발자', 1],
    ['3만원', '5만원', 20000],
    ['1억원', '1억 2천만원', 20000000],
    ['1.1만명', '1.2만명', 1000],
  ])
    assert.equal(movement(before, after)?.by, by, after)
  assert.equal(
    answer(
      { ...total('없음') },
      total('5천원 할인 쿠폰'),
      total('없음'),
      total('5천원 할인 쿠폰'),
      '5만원 할인 쿠폰이 표시된다',
    ).join(),
    'pass',
  )
  const covers = (condition, value) =>
    leftByTest({
      condition,
      autoTest: {
        rules: [{ kind: 'text', key: '#c', value }],
        steps: [],
        covers: [{ text: condition, rule: 0 }],
      },
    }).length
  assert.equal(covers('5만원 할인 쿠폰이 표시된다', '5천원 할인 쿠폰'), 1)
  assert.equal(covers('5,000원 할인 쿠폰이 표시된다', '5천원 할인 쿠폰'), 0)
})
test('Q5-R1 · a fee inside a total, opposite directions and ranks', () => {
  for (const condition of [
    '배송비 3,000원이 더해진 13,000원이 표시된다',
    '배송비 3,000원을 더한 13,000원이 표시된다',
    '배송비 3,000원이 추가된 총 13,000원이 표시된다',
  ])
    assert.equal(
      answer(total('0원'), total('13,000원'), total('0원'), total('13,000원'), condition).join(),
      'pass',
      condition,
    )
  const chat = (from, to, condition) => movedAsSaid('#v', movement(from, to), condition, to)
  assert.equal(chat('5개', '6개', '재고가 1개 줄고 장바구니가 1개 늘어난다'), 'number')
  assert.equal(chat('5위', '6위', '순위가 1 올라간다'), 'number')
  assert.equal(chat('5위', '4위', '순위가 1 올라간다'), 'same')
  const against = '쿠폰이 1장 줄고 총 금액이 9,000원으로 할인된다'
  assert.equal(movedAgainst(movement('8,000원', '9,000원'), against, '9,000원'), true)
  assert.equal(movedAgainst(movement('10,000원', '9,000원'), against, '9,000원'), false)
})
test('Q5-R1 · checks of 1.27.0 keep their verdict on a page that did not change', () => {
  const scaled = false
  const rule = { kind: 'increase', key: '#total', by: 2, to: 5 }
  const old = (from, to, condition) => judge(rule, total(from), total(to), { condition, scaled })
  assert.equal(old('3만원', '5만원', '합계가 늘어난다'), 'pass')
  assert.equal(old('3만원', '5만원', '잔액이 5만원이 된다'), 'pass')
  assert.equal(old('3만원', '4만원', '잔액이 5만원이 된다'), 'older')
  assert.equal(old('3원', '5원', '합계가 늘어난다'), 'pass')
  const button = { kind: 'text', key: '#total', value: '담기' }
  assert.equal(judge(button, total('담기'), total('담기'), { scaled }), 'older')
  assert.equal(judge(button, total('담기'), total('담기')), 'fail')
  // The 1 before the action was too narrow to be read.
  const seen = { kind: 'text', key: '#total', value: '2' }
  assert.equal(judge(seen, total('1'), total('2'), { condition: '수량이 2로 표시된다' }), 'pass')
  assert.equal(judge(seen, total('1'), total('3'), { condition: '수량이 2로 표시된다' }), 'fail')
})
test('Q5-M1 · a child of a Solid route continues its address', async (t) => {
  const urls = (from) =>
    declaredRoutes(
      'src/App.jsx',
      `import { Router, Route } from '${from}'
      export default () => <Router><Route path="/users"><Route path="/" component={L}/><Route path="/:id" component={U}/></Route><Route path="/about" component={A}/></Router>`,
    )
      .map((r) => r.url)
      .sort()
  assert.deepEqual(urls('@solidjs/router'), ['/about', '/users', '/users/:id'])
  assert.ok(!urls('react-router-dom').includes('/users/:id'))
  // A file with routes alone is read by what the application uses.
  const { p } = await site(t, {
    'package.json': deps('solid-js', '@solidjs/router', 'vite'),
    'index.html': '<div id="root"></div><script type="module" src="/src/App.jsx"></script>',
    'src/App.jsx':
      'export default () => <Router><Route path="/users" component={U}><Route path="/:id" component={V}/></Route></Router>',
  })
  assert.ok(addresses(p)['/users/:id'])
})
