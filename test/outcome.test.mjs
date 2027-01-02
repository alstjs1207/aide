import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixtures.mjs'
import { analyze, projectFrom } from '../desktop/analyze.mjs'
import { buildModule } from '../desktop/compiler.mjs'
import { asset } from '../desktop/render.mjs'
import { boxesOf, differences, outcomeOf, unseenNote } from '../desktop/outcome.mjs'
import { Projects } from '../desktop/projects.mjs'
import { besides, nearFor, replaceGuesses } from '../desktop/layout.mjs'
import { screenMade } from '../desktop/progress.mjs'

const node = (key, label, box, tag = 'button') => ({ key, label, box, tag })
const pic = {
  w: 1000,
  h: 500,
  nodes: [node('#model', 'Claude', [700, 450, 100, 30]), node('nav', '메뉴', [0, 0, 1000, 50], 'nav')],
}
const empty = { kind: 'none', label: '', detail: '', items: [], x: 0, y: 0, width: 0, height: 0 }
const model = [0.7, 0.9, 0.1, 0.06]

test('place · the picked element is the place when the answer gives none', () => {
  const found = nearFor({ pic }, empty, { element: 0, side: 'none' }, [{ box: model }])
  assert.deepEqual(found.box, model)
  assert.deepEqual(found.near, { side: 'on', key: '#model', label: 'Claude', tag: 'button' })
  assert.equal(nearFor({ pic }, empty, undefined, []), undefined)
})

test('place · an element the answer names wins, and a position in an empty area stays an estimate', () => {
  const picked = [{ box: [0, 0, 1, 0.1] }]
  assert.deepEqual(nearFor({ pic }, empty, { element: 1, side: 'on' }, picked).box, model)
  const free = { ...empty, x: 10, y: 20, width: 30, height: 20 }
  assert.equal(nearFor({ pic }, free, { element: 0, side: 'none' }, picked), undefined)
  // A number the page does not have must not draw anything somewhere else.
  assert.deepEqual(nearFor({ pic }, empty, { element: 99, side: 'on' }, picked).box, [0, 0, 1, 0.1])
  assert.equal(nearFor({ pic }, free, { element: 99, side: 'on' }, []), undefined)
})

test('place · a new part lies next to its element and never leaves the page', () => {
  const layout = { ...empty, kind: 'button', label: '추가' }
  const [x, y, w, h] = besides(model, 'right', layout, pic)
  assert.ok(x >= model[0] + model[2] && Math.abs(y + h / 2 - 0.93) < 0.001 && x + w <= 1)
  for (const side of ['left', 'right', 'above', 'below', 'inside'])
    for (const box of [[0, 0, 0.1, 0.06], [0.9, 0.94, 0.1, 0.06], [0, 0, 1, 1], model]) {
      const [a, b, c, d] = besides(box, side, layout, pic)
      assert.ok(a >= 0 && b >= 0 && c > 0 && d > 0 && a + c <= 1.0001 && b + d <= 1.0001, side + box)
    }
})

test('place · an old fixed area moves to the element of its request or is not drawn', () => {
  const guess = (selection, extra) => ({
    chatGroup: 'g',
    screen: 's',
    status: 'build',
    box: [0.14, 0.65, 0.72, 0.21],
    layout: { kind: 'card', label: '버전' },
    messages: [{ who: 'user', text: '요청', selection }],
    ...extra,
  })
  const p = {
    screens: [{ id: 's', pic }],
    features: [
      guess('#model Claude'),
      guess(''),
      guess('', { box: [0.2, 0.65, 0.72, 0.21] }),
      guess('', { chatGroup: undefined }),
      guess('#model Claude', { proof: { pass: true } }),
    ],
  }
  replaceGuesses(p)
  assert.deepEqual(p.features[0].box, model)
  assert.equal(p.features[0].layout.near.side, 'on')
  assert.equal(p.features[1].box, null)
  assert.equal(p.features[2].box[0], 0.2)
  assert.equal(p.features[3].box[0], 0.14)
  // The place is part of what was checked, so a recorded result keeps it.
  assert.equal(p.features[4].box[0], 0.14)

  // A button and the icon beside it can share a name. The same name far apart says nothing.
  for (const [x, expected] of [
    [820, model],
    [100, null],
  ]) {
    const nodes = [node('#model', 'Claude', [x, 450, 30, 30]), ...pic.nodes]
    const two = { screens: [{ id: 's', pic: { ...pic, nodes } }], features: [guess('#model Claude')] }
    replaceGuesses(two)
    assert.deepEqual(two.features[0].box, expected)
  }
})

test('outcome · only the parts that differ are marked, not what holds them', () => {
  const before = [
    node('section', '모델 Opus', [0, 0, 500, 200], 'section'),
    node('#a', 'Opus', [10, 10, 80, 30]),
  ]
  const after = [
    node('section', '모델 Opus 5.6', [0, 0, 500, 200], 'section'),
    node('#a', 'Opus 5.6', [10, 10, 100, 30]),
  ]
  assert.deepEqual(
    differences(before, after).map((n) => n.key),
    ['#a'],
  )
  assert.deepEqual(differences(after, after), [])
  assert.deepEqual(boxesOf([after[1]], pic), [[0.01, 0.02, 0.1, 0.06]])
  const wider = [before[0], { ...before[1], box: [10, 10, 180, 30] }]
  assert.deepEqual(
    differences(before, wider).map((n) => n.key),
    ['#a'],
  )
})

test('outcome · an applied screen is no longer a mock-up while server work stays open', () => {
  const f = { status: 'design', issues: ['build', 'connect'] }
  screenMade(f)
  assert.deepEqual([f.status, f.issues], ['connect', []])
  const g = {
    status: 'build',
    issues: [],
    effort: { values: [100, 40, 50, 100, 100], weights: [10, 15, 25, 25, 15, 10] },
  }
  screenMade(g)
  assert.deepEqual([g.status, g.effort.values], ['check', [100, 100, 100, 100, 100]])
  const done = { status: 'verified', issues: [] }
  screenMade(done)
  assert.equal(done.status, 'verified')
})

test('outcome · a proposal is built and served without being written', async (t) => {
  const { root, write, read } = fixture(t)
  write('index.html', '<div id="root"></div><script type="module" src="/src/main.js"></script>')
  write('src/main.js', 'document.title = "before"')
  const files = new Map([
    ['src/main.js', 'import { name } from "./name"\ndocument.title = name'],
    ['src/name.js', 'export const name = "proposed title"'],
  ])
  const output = await buildModule(root, await analyze(root), files)
  assert.match(output.get('aide-entry.js').data.toString(), /proposed title/)
  assert.doesNotMatch(
    (await buildModule(root, await analyze(root))).get('aide-entry.js').data.toString(),
    /proposed/,
  )
  const get = async (name, draft) =>
    (await asset(root, new URL('sf-local://project/' + name), draft)).data.toString()
  assert.match(await get('src/name.js', { files }), /proposed title/)
  assert.match(await get('src/main.js', { files }), /\.\/name/)
  assert.match(await get('src/main.js'), /before/)
  assert.match(await get('aide-entry.js', { files, output }), /proposed title/)
  assert.match(read('src/main.js'), /before/)
})

test('outcome · a result behind a press is shown in that state, and a broken one says so', async (t) => {
  const { root, write } = fixture(t)
  write('index.html', '<button id="model">Claude</button>')
  const p = projectFrom(root, await analyze(root))
  const page = p.screens[0]
  page.pic = pic
  const f = { id: 'f', screen: page.id, layout: { near: { side: 'on', ...pic.nodes[0] } } }
  const changes = [{ file: 'index.html', before: '', after: '<button id="model">Claude</button><p>' }]
  const preview = {
    probe: async ({ draft }, _, steps) => ({
      ...pic,
      nodes: steps.length
        ? [...pic.nodes, node('li', draft ? 'Opus 5.6' : 'Opus', [700, 400, 100, 30], 'li')]
        : pic.nodes,
    }),
  }
  const made = await outcomeOf(p, f, changes, { preview })
  assert.deepEqual(made.pressed, ['Claude'])
  assert.deepEqual(made.boxes, [[0.7, 0.8, 0.1, 0.06]])
  // Once applied the project is the new page and the one before it is made from memory.
  const swapped = {
    probe: ({ draft }, _, steps) => preview.probe({ draft: draft ? undefined : {} }, _, steps),
  }
  const applied = await outcomeOf(p, f, changes, { preview: swapped, applied: true })
  assert.deepEqual([applied.pressed, applied.boxes], [made.pressed, made.boxes])
  assert.equal(applied.draft.files.get('index.html'), '')
  const broken = { probe: async ({ draft }) => (draft ? Promise.reject(Error('x')) : pic) }
  await assert.rejects(outcomeOf(p, f, changes, { preview: broken }), /열리지 않아요/)
  await assert.rejects(
    outcomeOf({ ...p, origin: 'http://localhost:1' }, f, changes, { preview }),
    /적용한 뒤/,
  )
})

test('proposal · it stays open wherever the user looks, until other work starts there', () => {
  const said = (order) => [{ who: 'user', text: '요청', order }]
  const a = { id: 'a', screen: 's', status: 'build', messages: said(5) }
  const b = { id: 'b', screen: 's', status: 'build', messages: said(3) }
  const s = { id: 's', messages: said(2) }
  const service = {
    p: { features: [a, b], screens: [s], selected: 's' },
    proposals: new Map([['a', []]]),
  }
  const open = (focus) => Projects.prototype.openProposal.call(service, focus)
  assert.deepEqual([open('a'), open('b'), open(null)], ['a', 'a', 'a'])
  // A question about the page is no other work, and neither is one about a finished condition.
  s.messages = said(7)
  b.messages = said(8)
  assert.equal(open(null), 'a')
  assert.equal(open('b'), undefined)
  b.status = 'verified'
  assert.equal(open('b'), 'a')
  s.chatDraft = { id: 'd' }
  assert.equal(open(null), undefined)
  // The message being answered has no order yet.
  s.messages = [...said(4), { who: 'user', text: '취소해줘' }]
  assert.equal(open(null), 'a')
  service.proposals.clear()
  assert.equal(open('a'), undefined)
})

test('outcome · a change the canvas cannot show is named with what was tried and what is missing', async (t) => {
  const { root, write } = fixture(t)
  write('index.html', '<button id="model">Claude</button>')
  const p = projectFrom(root, await analyze(root))
  const page = p.screens[0]
  page.pic = pic
  const f = { id: 'f', screen: page.id, layout: { near: { side: 'on', ...pic.nodes[0] } } }
  const changes = [{ file: 'index.html', before: '', after: '<!-- server only -->' }]
  const same = { probe: async () => ({ ...pic, unavailable: ['/api/models'] }) }
  const made = await outcomeOf(p, f, changes, { preview: same, applied: true })
  assert.deepEqual(
    [made.boxes, made.tried, made.missing, made.compared],
    [[], ['Claude'], ['/api/models'], true],
  )
  assert.match(unseenNote(made), /‘Claude’까지 눌러.*\/api\/models 응답을 받지 못해/)
  assert.match(unseenNote({}), /처음 연 상태만.*계정 연결 없이/)
  // Without the page from before there is nothing to compare, so nothing may be claimed.
  const half = { probe: async ({ draft }) => (draft ? Promise.reject(Error('x')) : pic) }
  assert.equal((await outcomeOf(p, f, changes, { preview: half, applied: true })).compared, false)
})
