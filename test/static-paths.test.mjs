import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fixture } from './fixtures.mjs'
import { analyze, projectFrom } from '../desktop/analyze.mjs'
import { inventory } from '../desktop/discovery.mjs'
import { asset, Surfaces } from '../desktop/render.mjs'
import { target } from '../desktop/locations.mjs'

test('folder preview · exclude archived HTML from screens and analysis, retain product pages and files', async (t) => {
  const { root, write } = fixture(t)
  write('index.html', '<h1>Home</h1>')
  write('reference/index.html', '<button>Sign in to sample service</button>')
  write('References/sound/terms.htm', '<h2>Archive only</h2>')
  write('docs/reference/api.html', '<h1>Reference guide</h1>')
  write('src/pages/reference.tsx', 'export default function Page(){return <h1>API</h1>}')
  const p = projectFrom(root, await analyze(root))
  assert.ok(p.scan.files['reference/index.html'])
  assert.deepEqual(p.screens.map((s) => s.url).sort(), ['/', '/docs/reference/api.html', '/reference'])
  p.screens.push({ file: 'reference/index.html', url: '/reference/index.html' })
  const data = JSON.stringify(inventory(p, true).request)
  assert.doesNotMatch(data, /Archive only|Sign in to sample service|reference\/index.html/)
  assert.match(data, /Reference guide/)
})

test('folder preview · resolve public files, nested module and linked directory without running project scripts', async (t) => {
  const { root, write, file } = fixture(t)
  write('package.json', JSON.stringify({ scripts: { dev: 'touch started' } }))
  write('index.html', '<img src="/assets/x.webp"><script src="main.js"></script>')
  write('main.js', "import '/lab/tool.js?v=1'")
  write('public/assets/x.webp', 'poster')
  write('public/same.js', 'secondary')
  write('same.js', 'direct')
  const entry = '<script src="/lab/app.js?v=2"></script><a href="/lab/demo/">Play</a>'
  write('experiments/lab/index.html', entry)
  write('experiments/lab/tool.js', 'export const tool=1')
  write('experiments/lab/app.js', 'export const app=1')
  write('experiments/other/index.html', '<script src="./main.js"></script>')
  write('experiments/other/main.js', 'var a=1')
  const p = projectFrom(root, await analyze(root))
  const s = p.screens.find((s) => s.url === '/lab/')
  assert.equal(target(p, s), 'sf-local://project/lab/')
  assert.ok(p.scan.edges.some(([a, b]) => a === 'index.html' && b === 'public/assets/x.webp'))
  assert.ok(p.scan.edges.some(([a, b]) => a === 'main.js' && b === 'experiments/lab/tool.js'))
  const load = async (url) => (await asset(root, new URL(url, 'sf-local://project'))).data.toString()
  assert.equal(await load('/lab/'), entry)
  assert.equal(await load('/lab/demo/?q=1'), entry)
  assert.equal(await load('/lab/tool.js?v=1'), 'export const tool=1')
  assert.equal(await load('/assets/x.webp'), 'poster')
  assert.equal(await load('/same.js'), 'direct')
  assert.ok(!fs.existsSync(file('started')))
  fs.symlinkSync(file('same.js'), file('public/link.js'))
  fs.symlinkSync(file('same.js'), file('experiments/lab/link.js'))
  for (const path of [
    '/other/main.js',
    '/lab/missing/',
    '/lab/link.js',
    '/link.js',
    '/lab/%2e%2e%2fsame.js',
    '/.env',
    '/lab/.hidden.js',
  ])
    await assert.rejects(load(path))
})

test('folder preview · support bounded FLAC, MP4 ranges and HEAD while rejecting oversized media', async (t) => {
  const { root, write } = fixture(t)
  write('index.html', '<button>play</button>')
  write('public/movie.mp4', '0123456789')
  const path = write('public/loop.flac', '')
  fs.truncateSync(path, 15000000)
  const p = projectFrom(root, await analyze(root))
  assert.equal(p.scan.files['public/loop.flac'].type, 'asset')
  assert.equal(p.scan.files['public/movie.mp4'].type, 'asset')
  const registry = new Surfaces()
  const { url } = registry.issue(p, { ...p.screens[0], pic: {} })
  const request = (range, method = 'GET', file = 'movie.mp4') =>
    registry.handle({
      url: new URL(file, url).href,
      method,
      headers: new Headers(range ? { Range: 'bytes=' + range } : {}),
    })
  const head = await request(null, 'HEAD', 'loop.flac')
  assert.equal(head.headers.get('Content-Type'), 'audio/flac')
  assert.equal(head.headers.get('Content-Length'), '15000000')
  assert.equal(await head.text(), '')
  for (const [range, content] of [
    ['2-4', '234'],
    ['8-', '89'],
    ['-3', '789'],
    ['7-15', '789'],
  ]) {
    const res = await request(range)
    assert.equal(res.status, 206)
    assert.equal(res.headers.get('Content-Type'), 'video/mp4')
    assert.equal(res.headers.get('Content-Length'), String(content.length))
    assert.equal(await res.text(), content)
  }
  assert.equal((await request('25-')).status, 416)
  assert.equal((await request('4-2')).status, 416)
  assert.equal((await request('-0')).status, 416)
  assert.equal((await request()).status, 200)
  fs.truncateSync(path, 24000001)
  assert.equal((await request('1-2', 'GET', 'loop.flac')).status, 404)
})
