import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fixture } from './fixtures.mjs'
import {
  analyze,
  applyScan,
  projectFrom,
  feature,
  proof,
  record,
  sourcePath,
  readText,
  safeName,
  scanned,
} from '../desktop/analyze.mjs'
import { originOf, target } from '../desktop/locations.mjs'
import { load, save } from '../desktop/store.mjs'

for (const [dependency, expected] of [
  ['vue', 'Vue'],
  ['react', 'React'],
  ['vite', 'Vite'],
  ['next', 'Next.js'],
  ['other', 'Node.js'],
]) {
  test('detects ' + expected + ' and reads scripts without running them', async (t) => {
    const { root, file, write } = fixture(t)
    write(
      'package.json',
      JSON.stringify({
        dependencies: { [dependency]: '1' },
        scripts: { start: 'touch started', test: 'touch tested' },
      }),
    )
    write('index.html', '<title>시작</title>')
    const scan = await analyze(root)
    assert.equal(scan.framework, expected)
    assert.equal(scan.screens[0].kind, expected === 'Node.js' ? 'html' : 'web')
    assert.equal(scan.dev, 'touch started')
    assert.equal(scan.test, 'touch tested')
    assert.ok(!fs.existsSync(file('started')) && !fs.existsSync(file('tested')))
  })
}
test('extracts page conventions, route declarations, titles and API references without non-pages', async (t) => {
  const { root, write } = fixture(t)
  write('src/pages/index.tsx', '<h1> 나의   홈 </h1>')
  write('src/pages/account/index.tsx', '<h1>내 정보</h1>')
  write('src/pages/_document.tsx', 'x')
  write('src/pages/api/skip.ts', 'x')
  write('src/app/(catalog)/shop/[id]/page.tsx', "fetch('/api/pay')")
  write('src/app/api/pay/route.ts', 'export const GET=()=>{}')
  write('src/app/homepage.tsx', 'export default null')
  write('routes.jsx', '<Route path="/browse" />\nconst o = { path: "/detail" }')
  write('tests/router.test.tsx', '<Route path="/test" />')
  const scan = await analyze(root)
  assert.deepEqual(scan.screens.map((s) => s.url).sort(), [
    '/',
    '/account',
    '/browse',
    '/detail',
    '/shop/[id]',
  ])
  assert.equal(scan.screens[0].title, '나의 홈')
  assert.equal(scan.files['src/app/api/pay/route.ts'].type, 'server')
  assert.deepEqual(scan.edges, [['src/app/(catalog)/shop/[id]/page.tsx', 'src/app/api/pay/route.ts']])
})
test('links direct local imports, html resources and nested index modules only once', async (t) => {
  const { root, write } = fixture(t)
  write('package.json', '{invalid')
  write(
    'index.html',
    '<title>Shop</title><link href="/style.css?v=2"><img src="icon.png"><a href="next.htm#buy">Next</a>',
  )
  write('icon.png', 'PNG')
  write('style.css', 'body{}')
  write('next.htm', '<h1>Next</h1>')
  write('src/ui.js', "import './widgets'; require('./widgets'); import('./util'); import 'react'")
  write('src/widgets/index.tsx', 'export {}')
  write('src/util.ts', 'export {}')
  write('db/order.sql', 'select 1')
  write('docs/intro.mdx', 'intro')
  write('specs/cart.jsx', 'ok')
  const r = await analyze(root)
  assert.equal(r.framework, 'HTML')
  assert.deepEqual(
    r.screens.map((s) => s.url),
    ['/', '/next.htm'],
  )
  assert.deepEqual(
    r.edges.sort(),
    [
      ['index.html', 'icon.png'],
      ['index.html', 'next.htm'],
      ['index.html', 'style.css'],
      ['src/ui.js', 'src/util.ts'],
      ['src/ui.js', 'src/widgets/index.tsx'],
    ].sort(),
  )
  assert.deepEqual(
    ['icon.png', 'db/order.sql', 'docs/intro.mdx', 'specs/cart.jsx'].map((k) => r.files[k].type),
    ['asset', 'server', 'doc', 'test'],
  )
})
test('reads up to five recent commits and stops at the selected project boundary', async (t) => {
  const { root, file, write } = fixture(t)
  const git = (...args) =>
    execFileSync('/usr/bin/git', args, {
      cwd: root,
      env: {
        PATH: '/usr/bin:/bin',
        HOME: root,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: '/dev/null',
      },
    })
  git('init', '--quiet', '--template=')
  for (let i = 0; i < 6; i++)
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=test@example.invalid',
      'commit',
      '--quiet',
      '--allow-empty',
      '-m',
      'fixture ' + i,
    )
  write('nested/index.html', 'ok')
  assert.deepEqual(
    (await analyze(root)).commits.map((x) => x.split(' ').slice(1).join(' ')),
    [5, 4, 3, 2, 1].map((i) => 'fixture ' + i),
  )
  assert.deepEqual((await analyze(file('nested'))).commits, [])
})
test('limits routes, pending notes and traversal depth, flags skipped binary or oversized files', async (t) => {
  const { root, write } = fixture(t)
  write('notes.js', Array.from({ length: 35 }, (_, i) => '// FIXME: note ' + i).join('\n'))
  const paths = Array.from({ length: 105 }, (_, i) => "{ path: '/screen" + i + "' },")
  write('routes.ts', 'export const routes = [\n' + paths.join('\n') + '\n]')
  write('deep/'.repeat(14) + 'x.js', 'no')
  write('binary.css', Buffer.from([0, 5]))
  write('invalid.js', Buffer.from([0xff]))
  write('large.html', 'a'.repeat(1_000_001))
  write('vendor/unwanted.js', 'none')
  const r = await analyze(root)
  assert.equal(r.todo.length, 30)
  assert.deepEqual(r.todo[0], { file: 'notes.js', text: 'note 0' })
  assert.equal(r.screens.length, 100)
  assert.equal(r.truncated, true)
  assert.equal(r.skipped, 3)
  assert.deepEqual(Object.keys(r.files).sort(), ['notes.js', 'routes.ts'])
})
test('the file count cap is visible and leaves projects unchanged', async (t) => {
  const { root, write } = fixture(t)
  for (let i = 0; i < 3001; i++) write('icons/' + i + '.svg', '')
  const r = await analyze(root)
  assert.equal(Object.keys(r.files).length, 3000)
  assert.equal(r.truncated, true)
})
test('source reading checks file type, size, encoding, aliases and root identity', async (t) => {
  const { root, write, file } = fixture(t)
  write('a.ts', 'hello')
  fs.linkSync(file('a.ts'), file('b.ts'))
  fs.symlinkSync(root, file('alias'))
  for (const k of [
    'a.ts',
    'b.ts',
    'absent.js',
    'alias/new.js',
    '.hidden/x.js',
    'bad:port.js',
    'x//v.js',
    'bundle.min.js',
    'package-lock.json',
    'mytoken.json',
  ])
    assert.throws(() => sourcePath(root, k))
  for (const k of [
    'hidden/.env',
    '/a.ts',
    'src/../a.ts',
    'a\\b.ts',
    'a\0.ts',
    'release/x.ts',
    'Node_Modules/pkg/index.js',
    'app/PODS/x.js',
    'x'.repeat(420) + '.js',
  ])
    assert.equal(safeName(k), false)
  // A product folder that merely shares a word with build output keeps its own spelling.
  assert.equal(safeName('src/Build/Panel.jsx'), true)
  assert.equal(safeName('폰트.woff'), false)
  assert.equal(safeName('폰트.woff', true), true)
  write('icon.svg', '<svg/>')
  assert.throws(() => readText(root, 'icon.svg'))
  await assert.rejects(analyze(file('alias')), /폴더/)
  await assert.rejects(analyze(file('a.ts')), /폴더/)
})
test('a linked asset invalidates a capture without expiring an unrelated verification', async (t) => {
  const { root, write } = fixture(t)
  write('index.html', '<img src="hero.svg"><a href="second.html">go</a>')
  write('second.html', '<h1>two</h1>')
  write('hero.svg', 'a')
  const p = projectFrom(root, await analyze(root))
  for (const s of p.screens) s.pic = { src: 'mock' }
  const f = feature({ screen: p.selected, files: ['index.html'], title: 'Go', issues: ['backend'] })
  p.features = [f]
  proof(p, f, false, 'not yet', 'manual')
  assert.equal(f.status, 'failed')
  assert.deepEqual(f.issues, ['backend'])
  proof(p, f, true, 'ok', 'manual')
  assert.deepEqual(f.issues, [])
  write('hero.svg', 'larger')
  assert.equal(applyScan(p, await analyze(root)), 1)
  assert.equal(p.screens[0].outdated, true)
  assert.equal(p.screens[1].outdated, undefined)
  assert.equal(f.status, 'verified')
  delete p.screens[0].outdated
  write('second.html', 'changed')
  write('third.html', 'third')
  assert.equal(applyScan(p, await analyze(root)), 2)
  assert.equal(p.screens.length, 3)
  assert.equal(p.screens[0].outdated, undefined)
  assert.equal(p.screens[1].outdated, true)
  assert.equal(applyScan(p, await analyze(root)), 0)
})
test('versions stay monotonic while activity and history are capped independently', (t) => {
  const f = feature({ title: 'first', files: [] }),
    p = { activity: [] }
  for (let i = 1; i <= 90; i++) record(p, f, 'step' + i)
  assert.equal(f.version, 90)
  assert.deepEqual(
    f.history.map((x) => x.version),
    Array.from({ length: 80 }, (_, i) => 90 - i),
  )
  assert.equal(p.activity.length, 60)
  assert.equal(p.activity.at(-1).label, 'step31')
  assert.equal(new Set(f.history.map((x) => x.id)).size, 80)
})
test('local preview accepts loopback base URLs and rejects other origins and credentials', () => {
  assert.equal(originOf('  '), '')
  for (const host of ['localhost', '127.0.0.1', '[::1]'])
    assert.equal(originOf('http://' + host + ':5173/'), 'http://' + host + ':5173')
  for (const bad of [
    'invalid',
    'file:///tmp/',
    'https://example.org',
    'http://localhost:5173/path',
    'http://user@localhost',
    'http://localhost?a=1',
    'http://localhost#hash',
    'ftp://localhost',
  ])
    assert.throws(() => originOf(bad))
  const p = { origin: 'http://localhost:5173' }
  assert.equal(target(p, { url: '/cart' }), p.origin + '/cart')
  assert.throws(() => target(p, { url: '//example.com' }))
  assert.throws(() => target({}, { kind: 'web' }))
  assert.equal(target({}, { kind: 'html', file: 'index.html' }), 'sf-local://project/index.html')
})
test('store recovers only accepted payloads and preserves both unreadable originals', (t) => {
  const { file, read, write, root } = fixture(t)
  const name = file('state.json'),
    accept = (x) => x?.id === 1
  save(name, { id: 1 }, accept)
  assert.equal(fs.statSync(name).mode & 0o777, 0o600)
  save(name, { id: 1, more: true }, accept)
  write('state.json', '{"id":2}')
  assert.deepEqual(load(name, accept), { value: { id: 1 }, recovered: true })
  write('state.json.bak', 'bad')
  assert.throws(() => load(name, accept), /보존/)
  assert.throws(() => save(name, { big: 1n }, accept))
  assert.equal(read('state.json'), '{"id":2}')
  assert.equal(read('state.json.bak'), 'bad')
  assert.deepEqual(fs.readdirSync(root).sort(), ['state.json', 'state.json.bak'])
})

test('store · the same text is not written twice, but a file changed elsewhere is replaced', (t) => {
  const { file, read, write } = fixture(t)
  const name = file('list.json')
  save(name, { list: [1] })
  const first = fs.statSync(name)
  save(name, { list: [1] })
  assert.equal(fs.statSync(name).ino, first.ino)
  // The backup still receives the copy a second write would have left there, once.
  assert.equal(read('list.json.bak'), '{"list":[1]}')
  const backup = fs.statSync(name + '.bak')
  save(name, { list: [1] })
  assert.equal(fs.statSync(name).ino, first.ino)
  assert.equal(fs.statSync(name + '.bak').mtimeMs, backup.mtimeMs)
  write('list.json', '{"list":[]}')
  save(name, { list: [1] })
  assert.equal(read('list.json'), '{"list":[1]}')
  assert.equal(read('list.json.bak'), '{"list":[]}')
  fs.rmSync(name)
  save(name, { list: [1] })
  assert.equal(read('list.json'), '{"list":[1]}')
})
test('watcher · only paths the scan reads count as a change', () => {
  for (const name of ['src/app.js', 'index.html', 'app/release/page.tsx', 'docs/plan.md'])
    assert.equal(scanned(name), true, name)
  for (const name of [
    '.tmp/run.log',
    '.vite/deps/react.js',
    'node_modules/x/index.js',
    'dist/app.js',
    'out/index.html',
    'release/1.0/app.zip',
    'src/.cache/a.js',
    '.aide/history/a.json',
    '.git/index',
  ])
    assert.equal(scanned(name), false, name)
})
test('a temporarily unreadable subfolder is reported, but an inaccessible root fails the scan', async (t) => {
  const { root, file, write } = fixture(t)
  write('unreadable/one.js', '1')
  write('ok.js', '2')
  const original = fs.promises.readdir
  const mock = t.mock.method(fs.promises, 'readdir', async (dir, options) => {
    if (dir === file('unreadable')) throw Error('denied')
    return original(dir, options)
  })
  const r = await analyze(root)
  assert.equal(r.skipped, 1)
  assert.deepEqual(Object.keys(r.files), ['ok.js'])
  mock.mock.mockImplementation(async () => {
    throw Error('not available')
  })
  await assert.rejects(analyze(root), /not available/)
})

test('paths · a refusal names the file and the reason, never the folders outside the project', (t) => {
  const { root, write } = fixture(t)
  write('index.html', '<h1>기록</h1>')
  for (const [name, shown] of [
    ['../secret.txt', 'secret.txt'],
    ['a/../../secret.txt', 'secret.txt'],
    ['/Users/someone/private/note.md', 'note.md'],
    ['C:\\work\\note.md', 'note.md'],
    ['..\\note.md', 'note.md'],
  ])
    assert.throws(
      () => readText(root, name),
      (e) =>
        e.message === '프로젝트 폴더 밖의 파일은 열거나 바꾸지 않아요. ' + shown &&
        !e.message.includes('someone'),
    )
  assert.throws(() => readText(root, '.env'), /숨김 파일이거나 .* \.env$/)
  assert.throws(() => readText(root, ''), /빈 경로$/)
})

test('Vite · standalone examples open locally while module entry points still need compilation', async (t) => {
  const { root, write } = fixture(t)
  write('package.json', '{"devDependencies":{"vite":"1"}}')
  write('index.html', '<script type="module" src="/src/main.jsx"></script>')
  write('example/index.html', '<title>주문</title><script src="order.js"></script>')
  write('examples/example.html', '<script type=module src="./app.ts"></script>')
  write('example/nested.html', '<script defer TYPE = "module">import "./app.ts"</script>')
  const { screens } = await analyze(root)
  assert.deepEqual(
    screens.filter((s) => s.kind === 'html').map((s) => s.file),
    ['example/index.html'],
  )
  assert.equal(screens.length, 4)
})
