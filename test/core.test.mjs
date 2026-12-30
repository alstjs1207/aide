import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixtures.mjs'
import path from 'node:path'
import fs from 'node:fs'
import {
  analyze,
  applyScan,
  projectFrom,
  feature,
  proof,
  readText,
  sourcePath,
} from '../desktop/analyze.mjs'
import { prepare, applyChanges } from '../desktop/agent.mjs'

test('discovers Next.js routes, docs, tests and dependencies without indexing credentials or dependencies', async (t) => {
  const { root, write } = fixture(t)
  write('package.json', '{"dependencies":{"next":"1"}}')
  write('src/app/(shop)/cart/page.tsx', 'import Button from "./Button";\n<h1>장바구니</h1>')
  write('src/app/(shop)/cart/Button.tsx', 'export default 42')
  write('src/app/api/pay/route.ts', 'export const GET=1')
  write('src/app/page.tsx', '// TODO: start')
  write('tests/pay.spec.ts', 'aaa')
  write('PLAN.md', 'b')
  write('node_modules/demo/index.html', 'no')
  write('.env.local', 'no')
  write('credentials.json', 'no')
  fs.symlinkSync(root, path.join(root, 'copy'))
  const r = await analyze(root)
  assert.equal(r.framework, 'Next.js')
  assert.deepEqual(
    r.screens.map((x) => x.url),
    ['/', '/cart'],
  )
  assert.equal(r.screens[1].title, '장바구니')
  assert.equal(r.edges[0][1], 'src/app/(shop)/cart/Button.tsx')
  assert.equal(r.files['tests/pay.spec.ts'].type, 'test')
  assert.equal(r.files['PLAN.md'].type, 'doc')
  assert.equal(Object.keys(r.files).length, 7)
})
test('only a changed condition loses its verification; undoing the code does not invent a new pass', async (t) => {
  const { root, write } = fixture(t)
  write('first.js', 'one')
  write('second.js', 'two')
  const p = projectFrom(root, await analyze(root))
  p.features = ['first.js', 'second.js'].map((k) => feature({ title: k, files: [k] }))
  for (const f of p.features) proof(p, f, true, 'checked in browser', 'manual')
  write('second.js', 'three')
  assert.equal(applyScan(p, await analyze(root)), 1)
  assert.deepEqual(
    p.features.map((f) => f.status),
    ['verified', 'stale'],
  )
  write('second.js', 'two')
  applyScan(p, await analyze(root))
  assert.equal(p.features[1].status, 'stale')
  assert.equal(p.features[1].history[1].result.note, 'checked in browser')
  fs.unlinkSync(path.join(root, 'first.js'))
  applyScan(p, await analyze(root))
  assert.equal(p.features[0].status, 'stale')
})
test('reviewed changes cannot write via paths outside the folder or to protected files', (t) => {
  const { root, write } = fixture(t)
  write('file.js', 'text')
  fs.symlinkSync(root, path.join(root, 'link'))
  for (const file of [
    '../outside.js',
    'lib/../../x.js',
    '.env',
    'credentials.json',
    'a\\\\b.js',
    '/tmp/x.js',
    'link/new.js',
    'src/.hidden/s.ts',
    'package.json',
    'vite.config.js',
    'node_modules/test.js',
  ])
    assert.throws(() => prepare(root, [{ file, find: '', replace: 'code' }]))
  fs.symlinkSync('file.js', path.join(root, 'other.js'))
  assert.throws(() => sourcePath(root, 'other.js'))
})
test('a refused path says why and which file, and not what a missing file says', (t) => {
  const { root, write } = fixture(t)
  const outside = fixture(t)
  outside.write('out.js', 'secret')
  fs.symlinkSync(outside.root, path.join(root, 'linked'))
  fs.symlinkSync(path.join(outside.root, 'out.js'), path.join(root, 'alias.js'))
  fs.linkSync(outside.file('out.js'), path.join(root, 'hard.js'))
  write('kept.js', 'text')
  const calls = [
    (file) => readText(root, file),
    (file) => prepare(root, [{ file, find: '', replace: 'code' }]),
    (file) => applyChanges(root, [{ file, before: null, after: 'code' }]),
  ]
  for (const call of calls) {
    for (const file of ['../out.js', outside.file('out.js')])
      assert.throws(() => call(file), /프로젝트 폴더 밖의 파일은 .* out\.js/)
    for (const [file, named] of [
      ['alias.js', /링크라서 .* alias\.js/],
      ['linked/out.js', /링크라서 .* linked/],
      ['hard.js', /하드 링크라서 .* hard\.js/],
    ])
      assert.throws(() => call(file), named)
  }
  assert.throws(() => readText(root, 'none.js'), /찾을 수 없어요\. none\.js/)
  assert.throws(() => calls[1]('vite.config.js'), /설정 파일.* vite\.config\.js/)
  assert.equal(outside.read('out.js'), 'secret')
})
test('rejects ambiguous changes and protects every reviewed file against concurrent writes', (t) => {
  const { root, read, write } = fixture(t)
  write('index.html', '<a>one</a>')
  write('cart.js', '111')
  assert.throws(() => prepare(root, [{ file: 'cart.js', find: '1', replace: '2' }]))
  const changes = prepare(root, [
    { file: 'index.html', find: 'one', replace: 'two' },
    { file: 'cart.js', find: '111', replace: '222' },
  ])
  write('cart.js', '333')
  assert.throws(() => applyChanges(root, changes))
  assert.equal(read('index.html'), '<a>one</a>')
  assert.equal(read('cart.js'), '333')
})
test('new and updated files retain literal dollar strings and UTF-8', (t) => {
  const { root, read, write } = fixture(t)
  write('index.html', '\uFEFF<h1>hello</h1>\r\n')
  const changes = prepare(root, [
    { file: 'index.html', find: 'hello', replace: '$& 안녕하세요' },
    { file: 'ui/flow.jsx', find: '', replace: 'export default 1' },
  ])
  applyChanges(root, changes)
  assert.equal(read('index.html'), '\uFEFF<h1>$& 안녕하세요</h1>\r\n')
  assert.equal(read('ui/flow.jsx'), 'export default 1')
})
test('recovers a truncated workspace file without replacing its last good copy on save', async (t) => {
  const { root, read, write } = fixture(t)
  const { save, load } = await import('../desktop/store.mjs')
  const file = path.join(root, 'state.json'),
    ok = (value) => Array.isArray(value?.features)
  save(file, { features: ['A'] }, ok)
  save(file, { features: ['A', 'B'] }, ok)
  write('state.json', '{')
  const backup = load(file, ok)
  assert.ok(backup.recovered)
  assert.deepEqual(backup.value.features, ['A'])
  save(file, backup.value, ok)
  assert.equal(read('state.json'), read('state.json.bak'))
  assert.equal(load(file, ok).recovered, false)
})
test('a second alias in one change set cannot replace the first file on a Mac', (t) => {
  const { root } = fixture(t)
  assert.throws(() =>
    prepare(root, [
      { file: 'Cart.js', find: '', replace: 'hello' },
      { file: 'cart.js', find: '', replace: 'world' },
    ]),
  )
})
test('existing placeholder receives actual HTML associated with its route after implementation', async (t) => {
  const { root, write } = fixture(t)
  const p = projectFrom(root, await analyze(root))
  const initial = p.selected
  write('index.html', '<title>Complete</title><main>Complete</main>')
  applyScan(p, await analyze(root))
  assert.equal(p.screens.length, 1)
  assert.equal(p.screens[0].id, initial)
  assert.equal(p.screens[0].kind, 'html')
  assert.equal(p.screens[0].file, 'index.html')
})
test('frontends with a Vite shell are previewed from the dev server, not raw entry markup', async (t) => {
  const { root, write } = fixture(t)
  write('index.html', '<div id="root"></div>')
  write('package.json', JSON.stringify({ devDependencies: { vite: '*' } }))
  assert.equal((await analyze(root)).screens[0].kind, 'web')
})
