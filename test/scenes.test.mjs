import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixtures.mjs'
import { analyze, projectFrom, applyScan, safeName } from '../desktop/analyze.mjs'
import { inventory, discoveryKey, decisions } from '../desktop/discovery.mjs'
import { reportFor } from '../desktop/evidence.mjs'
import { sourceEligible } from '../desktop/condition-rules.mjs'
import { geometry } from '../desktop/layout.mjs'

test('scenes · portrait HTML in a Node project excludes QA views, non-product snippets and arbitrary text', async (t) => {
  const { root, write } = fixture(t)
  write(
    'index.html',
    '<meta name="viewport" content="width=device-width,initial-scale=1"><canvas height=800 width="450"></canvas><script type="module" src="play.js"></script>',
  )
  write('play.js', "import './rules.js'; export const start = () => render()")
  write('rules.js', 'export const rules=3')
  write('audio/alert.wav', 'wave')
  write('package.json', '{"scripts":{"start":"start-local"}}')
  write('qa/review.html', '<title>internalOnly</title>')
  write('qa/audit.mjs', 'internalOnly()')
  write('scripts/build.mjs', 'internalOnly()')
  write('other.txt', 'internalOnly')
  write('QA.txt', '테스트 계획\napi_key=internalOnly')
  write('README.txt', '시작 방법')
  write(
    'openspec/changes/ui/tasks.md',
    '- [x] 추가\n~~~\n- [ ] internalOnly\n~~~\n* [X] 저장\n- [ ] 실제 기기 확인',
  )
  write('openspec/changes/archive/ui/tasks.md', '- [ ] internalOnly')
  const scan = await analyze(root),
    p = projectFrom(root, scan)
  assert.deepEqual(
    p.screens.map((s) => [s.url, s.w, s.h]),
    [['/', 390, 794]],
  )
  assert.equal(scan.files['qa/audit.mjs'].type, 'test')
  assert.equal(scan.files['audio/alert.wav'].type, 'asset')
  assert.equal(safeName('other.txt'), false)
  assert.equal(sourceEligible(scan, 'QA.txt'), false)
  assert.equal(sourceEligible(scan, 'qa/review.html'), false)
  assert.equal(scan.checklists.length, 1)
  const list = scan.checklists[0]
  assert.deepEqual([list.total, list.done, list.pending[0].line], [3, 2, 6])
  const { request } = inventory(p)
  assert.doesNotMatch(JSON.stringify(request), /internalOnly/)
  for (const item of ['시작 방법', '테스트 계획', '실제 기기 확인'])
    assert.ok(request.docs.join(' ').includes(item))
  assert.equal(reportFor(p).total, 0)
  const home = p.screens[0]
  home.pic = { src: 'base' }
  const scene = { ...home, scene: true, id: 's2', pic: { src: 'second' } }
  p.screens.push(scene)
  write('rules.js', 'export const rules=4')
  applyScan(p, await analyze(root))
  assert.ok(home.outdated && scene.outdated)
  assert.equal(scene.pic.src, 'second')
})

test('scenes · literal DOM handlers for ids, aliases and named functions retain exact source lines', async (t) => {
  const { root, write } = fixture(t)
  write(
    'index.html',
    '<button id="on">알림</button><button id="save">저장</button><button id="dup">가</button><button id="dup">나</button><button id="bad">확인</button>',
  )
  write(
    'app.js',
    [
      "const sound = document.querySelector('#on')",
      'sound.onclick = () => {',
      '  audio.toggle()',
      '}',
      'const find = id => document.getElementById(id)',
      "find('save').addEventListener('click', submit)",
      'function submit() { persist() }',
      "find('dup').onclick = () => wrong()",
      "find('bad').onclick = () => send('api_key=abcd1234')",
      'find(dynamicId).onclick = () => wrong()',
    ].join('\n'),
  )
  const { request, ranges } = inventory(projectFrom(root, await analyze(root)))
  const handlers = request.snippets.filter((x) => x.entry)
  assert.deepEqual(
    handlers.map((x) => [x.entry.label, ranges.get(x.id).start, ranges.get(x.id).end]),
    [
      ['알림', 2, 4],
      ['저장', 7, 7],
    ],
  )
  assert.match(handlers[0].code, /audio.toggle/)
  assert.doesNotMatch(JSON.stringify(request), /api_key/)
})

test('scenes · a single path has one AI route and geometry targets the active scene, explicit approval keeps its identity', async (t) => {
  const { root, write } = fixture(t)
  write('index.html', '<title>Step one</title>')
  const p = projectFrom(root, await analyze(root))
  const home = p.screens[0]
  home.pic = { w: 390, h: 790, nodes: [] }
  const key = discoveryKey(p)
  p.screens.push({
    ...home,
    id: 'scene',
    scene: true,
    title: 'step two',
    pic: { w: 380, h: 770, nodes: [] },
  })
  p.selected = 'scene'
  assert.equal(discoveryKey(p), key)
  assert.deepEqual(inventory(p).request.pages, ['/'])
  assert.deepEqual(
    geometry(p).map((x) => x.width),
    [380],
  )
  p.discovery = { id: 'batch', key, items: [{ id: 'q' }] }
  const accept = (screen) =>
    decisions(p, {
      batch: 'batch',
      rows: [
        { id: 'q', title: 'go', condition: 'submit', check: 'click', route: '/', screen, accept: true },
      ],
    })
  assert.equal(accept('scene')[0].screen.id, 'scene')
  assert.equal(accept(undefined)[0].screen.id, home.id)
  assert.throws(() => accept('deleted'), /화면/)
})
