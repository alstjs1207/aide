import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import path from 'node:path'
import { after, fixture, tree } from './fixtures.mjs'
import { actionsOf, followUpFor, unanswered } from '../desktop/actions.mjs'
import { analyze, applyScan, feature, hash, proof, projectFrom, record } from '../desktop/analyze.mjs'
import { adopt, recheck } from '../desktop/automation.mjs'
import { runChecks } from '../desktop/chat.mjs'
import { nearest, requirementsOf, spread } from '../desktop/compare.mjs'
import { differences, judge } from '../desktop/explore.mjs'
import { runOf, runStands } from '../desktop/impact.mjs'
import { maxText } from '../desktop/limits.mjs'
import {
  keyFor,
  locate,
  mergeMismatches,
  mismatchFrom,
  plain,
  resolveMismatch,
  syncMismatches,
} from '../desktop/mismatch.mjs'
import { canonical } from '../desktop/planned.mjs'
import { restorePortable, savePortable } from '../desktop/portable.mjs'
import { compareText } from '../desktop/readings.mjs'
import { unrelated } from '../desktop/relevance.mjs'
import { declaredRoutes, flatRoute } from '../desktop/routes.mjs'
import { Projects } from '../desktop/projects.mjs'

// Counterexamples of the fifth quality round. Each one passed, failed or got lost wrongly.
const box = [0, 0, 80, 20]
const node = (key, label, extra = {}) => ({ tag: 'li', key, label, box, ...extra })
const page = (...nodes) => ({ nodes, w: 300, h: 400, title: 'App', state: '' })
const list = (...labels) => page(...labels.map((label, row) => node('li', label, { row })))
const verdict = (from, to, now, condition = '', before = from) => {
  const rules = differences(from, to)
  assert.ok(rules.length, 'the first run leaves something to check')
  const answers = rules.map((r) => judge(r, before, now, { condition }))
  return answers.includes('fail') ? 'fail' : answers.find((a) => a !== 'pass') || 'pass'
}

test('Q5-04 · a row that changes is told apart from the rows that say the same', () => {
  const before = list('수량 0', '수량 0', '수량 0')
  const second = list('수량 0', '수량 1', '수량 0')
  assert.equal(verdict(before, second, second), 'pass')
  assert.equal(verdict(before, second, list('수량 1', '수량 0', '수량 0')), 'fail')
  assert.equal(verdict(before, second, list('수량 0', '수량 0', '수량 1')), 'fail')
  assert.equal(verdict(before, second, before), 'fail')
  const fruit = list('사과 0', '망고 0')
  const apple = list('사과 1', '망고 0')
  assert.equal(verdict(fruit, apple, apple), 'pass')
  assert.equal(verdict(fruit, apple, list('사과 0', '망고 1')), 'fail')
})
test('Q5-05 · an accessible name does not stand in for the words on the screen', () => {
  const before = page()
  const seen = (label, text) => page(node('#result', label, { tag: 'p', text }))
  const shown = seen('저장 완료', '저장 성공')
  assert.equal(verdict(before, shown, shown), 'pass')
  assert.equal(verdict(before, shown, seen('저장 완료', '저장 실패')), 'fail')
})
test('Q5-06 · an amount the condition states has to match and any other one is a question', () => {
  const points = (n) => page(node('#points', n + '포인트', { tag: 'output' }))
  const condition = '적립하면 포인트가 100 증가한다'
  for (const [n, wanted] of [
    [0, 'fail'],
    [1, 'fail'],
    [99, 'fail'],
    [100, 'pass'],
    [101, 'fail'],
  ])
    assert.equal(verdict(points(0), points(100), points(n), condition), wanted, n + '포인트')
  assert.equal(verdict(points(0), points(100), points(1), '적립하면 포인트가 늘어난다'), 'number')
  assert.equal(compareText('고객 123 님', '고객 456 님', '고객 이름을 표시한다'), 'same')
  assert.equal(compareText('100포인트', '1포인트', '100포인트를 표시한다'), 'other')
  assert.equal(compareText('100포인트', '1포인트', '포인트를 표시한다'), 'number')
})

test('Q5-01 · numbers and names of a plan reach the comparison, the card and the condition unchanged', async (t) => {
  for (const [text, wanted] of [
    ['- 한 번에 1~200건을 표시한다', '한 번에 1~200건을 표시한다'],
    ['**1~1440분** 사이만 받는다', '1~1440분 사이만 받는다'],
    ['`MAP_KEY`와 API_BASE_URL을 읽는다', 'MAP_KEY와 API_BASE_URL을 읽는다'],
    ['_강조_와 ~~취소~~ 1~48개', '강조와 1~48개'],
    ['3*4 배열, __init__ 파일', '3*4 배열, __init__ 파일'],
  ])
    assert.equal(plain(text), wanted)
  for (const [a, b] of [
    ['1~200건', '1200건'],
    ['3.5초', '35초'],
    ['-5점', '5점'],
    ['10:30', '1030'],
  ])
    assert.notEqual(canonical(a), canonical(b))
  assert.equal(canonical('1,200원'), canonical('1200 원'))
  assert.equal(canonical('1 – 200건'), canonical('1~200건'))

  const { write, root } = fixture(t)
  write('index.js', 'export const limit = 200')
  write('index.html', '<h1>출결</h1>')
  write('기획.md', '# 출결\n\n- 한 번에 **1~200건**을 MAP_KEY로 표시한다.\n')
  const p = projectFrom(root, await analyze(root))
  const [r] = requirementsOf(p)
  assert.equal(r.planned, '한 번에 1~200건을 MAP_KEY로 표시한다.')
  const s = p.scan.files['index.js']
  const sources = [{ file: 'index.js', start: 1, end: 1, digest: s.hash, print: hash('x') }]
  const raw = { title: '표시 건수', actual: '500건까지 표시한다', check: '201건 입력', evidence: 'S1' }
  const card = (condition) =>
    mismatchFrom(p, { raw: { ...raw, condition }, doc: r, sources, provider: 'codex' })
  assert.equal(card('200건까지 표시한다').condition, '200건까지 표시한다')
  const m = card('1200건까지 표시한다')
  assert.equal(m.planned, r.planned)
  assert.equal(m.condition, r.planned)
  p.mismatches = [m]
  const add = (p, v) => {
    const f = feature(v)
    p.features.push(f)
    return f
  }
  resolveMismatch(p, { id: m.id, choice: 'plan' }, { add, select() {} })
  assert.equal(p.features[0].condition, '한 번에 1~200건을 MAP_KEY로 표시한다.')
})
test('Q5-01 · decisions stored before keep their sentence, and a card about a damaged number goes', async (t) => {
  const { write, root } = fixture(t)
  write('index.html', '<h1>출결</h1>')
  write('기획.md', '# 출결\n\n- MAP_KEY 값을 읽는다.\n- 한 번에 1~200건을 표시한다.\n')
  const p = projectFrom(root, await analyze(root))
  const digest = p.scan.files['기획.md'].hash
  const old = (id, planned, line) => ({
    id,
    key: hash('기획.md\n' + planned.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')),
    state: 'dismissed',
    title: planned,
    planned,
    doc: { file: '기획.md', line, digest },
    actual: '다르다',
    condition: planned,
    check: '확인',
    sources: [],
  })
  p.mismatches = [old('a', 'MAPKEY 값을 읽는다.', 3), old('b', '한 번에 1200건을 표시한다.', 4)]
  mergeMismatches(p, [])
  assert.deepEqual(
    p.mismatches.map((m) => [m.id, m.planned]),
    [['a', 'MAP_KEY 값을 읽는다.']],
  )
  assert.equal(p.mismatches[0].key, keyFor({ file: '기획.md', planned: 'MAP_KEY 값을 읽는다.' }))
  const lines = [{ line: 4, text: '- 한 번에 1~200건을 표시한다.' }]
  assert.equal(locate([{ file: '기획.md', digest, lines }], '1200건을 표시한다'), undefined)
})

async function site(t, files) {
  const dir = fixture(t)
  for (const [name, text] of Object.entries(files)) dir.write(name, text)
  const p = projectFrom(dir.root, await analyze(dir.root))
  const rescan = async () => applyScan(p, await analyze(dir.root))
  return { ...dir, p, rescan }
}
test('Q5-07 · a replay stops counting when its width, a file it read or a missing file changes', async (t) => {
  const { p, write, rescan } = await site(t, {
    'index.html': '<script src="app.js"></script>',
    'app.js': 'fetch("data/" + name + ".json")',
    'data/a.json': '[1]',
    'other.js': 'export const x = 1',
  })
  const [s] = p.screens
  const files = ['index.html', 'app.js', 'data/a.json']
  const dependencies = files.map((file) => ({ file, hash: p.scan.files[file].hash }))
  const run = runOf(p, s, { dependencies, unavailable: ['/data/b.json'] })
  assert.ok(runStands(p, run))
  s.w += 100
  assert.ok(!runStands(p, run), 'another width')
  s.w -= 100
  write('other.js', 'export const x = 2')
  await rescan()
  assert.ok(runStands(p, run), 'a file the page never read')
  write('data/b.json', '[2]')
  await rescan()
  assert.ok(!runStands(p, run), 'a file that was missing')
  fs.rmSync(path.join(p.root, 'data/b.json'))
  await rescan()
  assert.ok(runStands(p, run))
  write('data/a.json', '[3]')
  await rescan()
  assert.ok(!runStands(p, run), 'a file whose address the code puts together')
})
test('Q5-07 · code that reads a whole folder is stale once a file is added', async (t) => {
  const { p, write, rescan } = await site(t, {
    'index.html': '<script type="module" src="app.js"></script>',
    'app.js': 'export const pages = import.meta.glob("./pages/*.js")',
    'pages/a.js': 'export default 1',
  })
  const dependencies = [{ file: 'app.js', hash: p.scan.files['app.js'].hash }]
  const run = runOf(p, p.screens[0], { dependencies })
  assert.ok(runStands(p, run))
  write('pages/b.js', 'export default 2')
  await rescan()
  assert.ok(!runStands(p, run))
})

const answer = (extra) => ({
  title: '요약 보기',
  condition: '누르면 요약을 표시한다',
  check: '누른 뒤 요약 확인',
  reason: '코드에서 처리',
  evidence: '',
  support: 'direct',
  screen: 'V1',
  target: '',
  trace: '',
  expect: [],
  missingUI: '',
  ...extra,
})
test('Q5-02 · a read-only page neither passes nor fails a condition, in the automated check and in a conversation', async (t) => {
  const { p } = await site(t, { 'index.html': '<button id="pay">요약 보기</button>' })
  const before = page(node('#pay', '요약 보기', { tag: 'button' }))
  const done = page(...before.nodes, node('#receipt', '요약', { tag: 'p' }))
  const steps = [{ type: 'click', key: '#pay', label: '요약 보기' }]
  const base = p.screens[0]
  const trace = {
    id: 'T1',
    steps,
    rules: differences(before, done),
    from: { ref: 'V1', base },
    to: { ref: 'V1', base },
  }
  const views = [{ base, ref: 'V1', meta: before, steps: [] }]
  adopt(
    p,
    { views, traces: [trace], issues: [] },
    { ranges: new Map(), planDocs: [] },
    {
      scenes: [],
      features: [
        answer({
          trace: 'T1',
          expect: [1],
          covers: [{ text: '누르면 요약을 표시한다', assert: '1' }],
        }),
      ],
      goal: '',
      reply: '',
    },
    'codex',
  )
  const [f] = p.features
  const check = (meta) => recheck(p, { probe: async () => meta }, { progress() {} }, true)
  await check({ ...done, before })
  assert.equal(f.proof?.pass, true, f.pendingReason)
  for (const meta of [
    { ...done, before, readOnly: true },
    { ...before, before, readOnly: true },
  ]) {
    delete f.proof
    f.status = 'check'
    await check(meta)
    assert.equal(f.proof, undefined)
    assert.match(f.pendingReason, /읽기 전용/)
  }
  const chat = async (meta) => {
    delete f.pendingReason
    f.proof = null
    f.status = 'check'
    const c = {
      id: f.id,
      condition: f.condition,
      check: f.check,
      units: [],
      test: { number: 1, kind: 'visible', key: '#receipt', label: '요약', steps },
    }
    const service = {
      p,
      preview: { probe: async () => meta, capture: async () => {} },
      progress() {},
      save() {},
    }
    const said = []
    await runChecks(service, [c], new AbortController().signal, said, true, [
      { id: f.id, title: f.title },
    ])
    return f.proof?.pass ?? said.at(-1)?.text
  }
  assert.equal(await chat({ ...done, before }), true)
  assert.match(await chat({ ...done, before, readOnly: true }), /읽기 전용/)
})
test('Q5-M1 · both checks read a text with a number by one rule', async (t) => {
  const { p } = await site(t, { 'index.html': '<button id="go">취소</button>' })
  const start = page(node('#go', '취소', { tag: 'button' }))
  const shows = (text) => ({
    ...page(...start.nodes, node('#note', text, { tag: 'p' })),
    before: start,
  })
  const steps = [{ type: 'click', key: '#go', label: '취소' }]
  const seen = shows('고객 123 취소 완료')
  const condition = '취소를 누르면 취소 완료가 표시된다'
  const f = feature({ ...values(), title: '취소', condition, screen: p.screens[0].id })
  p.features = [f]
  const rules = differences(start, seen)
  const test = { number: 1, kind: 'visible', key: '#note', label: '고객 123 취소 완료', steps }
  for (const [text, wanted] of [
    ['고객 123 취소 완료', 'pass'],
    ['고객 456 취소 완료', 'pass'],
    ['고객 456 취소 실패', 'fail'],
    ['고객 123 배송 완료', 'fail'],
  ]) {
    const meta = shows(text)
    assert.equal(judge(rules[0], start, meta, { condition }), wanted, 'automated · ' + text)
    f.proof = null
    f.status = 'check'
    const c = { id: f.id, condition, check: f.check, units: [], test: { ...test, covers: [condition] } }
    const service = { p, preview: { probe: async () => meta }, progress() {}, save() {} }
    await runChecks(service, [c], new AbortController().signal, [], true)
    assert.equal(f.proof && (f.proof.pass ? 'pass' : 'fail'), wanted, 'conversation · ' + text)
  }
})
test('Q5-02 · code that never mentions what a condition names is a suggestion, not evidence', () => {
  const about = (title, condition) => ({ title, condition })
  const json = 'res.end(JSON.stringify({ ok: true, items: [] }))'
  assert.ok(unrelated(json, about('PDF 내려받기', '‘PDF 저장’ 버튼을 누르면 파일을 받는다')))
  assert.ok(!unrelated("button.textContent = 'PDF 저장'", about('PDF 내려받기', 'PDF 파일을 받는다')))
  assert.ok(unrelated("alert('배송 조회')", about('쿠폰 등록', '쿠폰 번호를 등록한다')))
  assert.ok(!unrelated("alert('쿠폰을 등록했어요')", about('쿠폰 등록', '쿠폰 번호를 등록한다')))
  assert.ok(!unrelated('return value * 2', about('두 배', '점수가 두 배가 된다')), 'code without Korean')
})

test('Q5-R01 · only declared routes become screens, however the project declares them', () => {
  const paths = (file, source) =>
    declaredRoutes(file, source)
      .map((r) => r.url)
      .sort()
  assert.deepEqual(paths('app/session.ts', "createCookie('s', { path: '/', maxAge: 1 })"), [])
  assert.deepEqual(paths('app/admin.ts', "const cookie = { path: '/admin', httpOnly: true }"), [])
  assert.deepEqual(
    paths(
      'app/routes.ts',
      "import {index, route, prefix} from '@react-router/dev/routes'\nexport default [index('home.tsx'), route('login','login.tsx'), ...prefix('admin',[route('users','users.tsx')])]",
    ),
    ['/', '/admin/users', '/login'],
  )
  assert.deepEqual(
    paths(
      'src/App.jsx',
      'export const A = () => <Routes><Route path="/cart" element={<Cart/>}/></Routes>',
    ),
    ['/cart'],
  )
  const flat = Object.fromEntries(
    ['app/routes/_index.tsx', 'app/routes/admin.users.tsx', 'app/routes/_auth.login.tsx'].map((f) => [
      f,
      flatRoute(f),
    ]),
  )
  assert.deepEqual(Object.values(flat), ['/', '/admin/users', '/login'])
})

async function manager(t, files) {
  const dir = fixture(t)
  for (const [name, text] of Object.entries(files)) dir.write('app/' + name, text)
  fs.mkdirSync(dir.file('data'))
  const preview = {
    async capture(p, s) {
      s.pic = { src: 'x', nodes: [], w: s.w, h: s.h }
      delete s.outdated
    },
    async hidden(p, s, fn) {
      const wc = new EventEmitter()
      wc.executeJavaScript = async (code) => {
        if (code.includes('.click()')) wc.emit('did-finish-load')
        return true
      }
      return fn(wc)
    },
  }
  const make = (data = 'data') => {
    fs.mkdirSync(dir.file(data), { recursive: true })
    return new Projects(dir.file(data), path.resolve('example'), preview, () => {})
  }
  const repo = make()
  const calls =
    (repo) =>
    (op, a = {}) =>
      repo.request(op, { project: repo.p?.id, ...a }, new AbortController().signal)
  const call = calls(repo)
  await call('boot')
  await call('connect', { root: dir.file('app') })
  return { ...dir, repo, call, calls, make, p: repo.p }
}
const values = (extra = {}) => ({
  title: '결제',
  condition: '주문을 생성한다',
  check: '확인',
  status: 'plan',
  files: ['index.html'],
  ...extra,
})
test('P2 · a shared record restores unplaced conditions, text up to its limit and the order of one moment', async (t) => {
  const { p, root } = await site(t, {
    'index.html': '<h1>홈</h1>',
    'done.html': '<h1>완료</h1>',
  })
  const [one, two] = p.screens
  const texts = [maxText.check - 1, maxText.check].map((n) => '가'.repeat(n))
  p.features = [
    feature({ ...values(), title: '하나', condition: '하나', check: texts[0], screen: one.id }),
    feature({ ...values(), title: '둘', condition: '둘', check: texts[1], screen: two.id }),
  ]
  p.features[0].unplaced = true
  for (const label of ['첫째', '둘째', '셋째']) record(p, p.features[1], label)
  const at = Date.now()
  for (const e of p.features[1].history) e.at = at
  const order = p.features[1].history.map((e) => e.label)
  savePortable(p)
  assert.equal(p.portable.warning, undefined)
  const fresh = projectFrom(root, await analyze(root))
  restorePortable(fresh)
  assert.deepEqual(
    fresh.features.map((f) => [f.title, !!f.unplaced, f.check.length]),
    [
      ['하나', true, texts[0].length],
      ['둘', false, texts[1].length],
    ],
  )
  assert.deepEqual(
    fresh.features[1].history.map((e) => e.label).filter((l) => order.includes(l)),
    order,
  )
})
test('P2 · opening a project whose files moved on does not rewrite its shared record, a change does', async (t) => {
  const { p, root, write, file } = await site(t, {
    'index.html': '<h1>출결</h1>',
    '기획.md': '# 출결\n\n- 한 번에 1~200건을 표시한다.\n',
  })
  const planned = '한 번에 1~200건을 표시한다.'
  const doc = { file: '기획.md', line: 3, digest: p.scan.files['기획.md'].hash }
  p.features = [feature({ ...values(), title: '하나', condition: '하나', screen: p.screens[0].id })]
  p.mismatches = [
    {
      id: randomUUID(),
      key: keyFor({ file: '기획.md', planned }),
      state: 'open',
      title: '표시 건수',
      planned,
      doc,
      actual: '100건만 표시한다.',
      condition: planned,
      check: '확인',
      at: Date.now(),
      manual: true,
      sources: [],
    },
  ]
  for (const label of ['첫째', '둘째', '셋째']) record(p, p.features[0], label)
  const at = Date.now()
  for (const e of p.features[0].history) e.at = at
  savePortable(p)
  const stored = file('.aide/history/' + p.portable.id + '.json')
  // A record written before 1.27 holds the events of one moment newest first.
  const old = JSON.parse(fs.readFileSync(stored))
  old.events.reverse()
  fs.writeFileSync(stored, JSON.stringify(old, null, 2) + '\n')
  const before = tree(file('.aide'))
  write('기획.md', '# 출결\n\n머리말이 늘었다.\n\n- ' + planned + '\n')
  const fresh = projectFrom(root, await analyze(root))
  restorePortable(fresh)
  assert.deepEqual(
    fresh.features[0].history.map((e) => e.label).filter((l) => l.endsWith('째')),
    ['셋째', '둘째', '첫째'],
  )
  syncMismatches(fresh)
  savePortable(fresh)
  assert.equal(fresh.portable.warning, undefined)
  assert.deepEqual(tree(file('.aide')), before)
  assert.equal(fresh.mismatches[0].doc.line, 5)
  fresh.features[0].plan = '새로 정한 내용'
  savePortable(fresh)
  assert.notDeepEqual(tree(file('.aide')), before)
})
test('Q5-R · scenes of one address and explicit links come back as they were in a new profile', async (t) => {
  const { p, root } = await site(t, { 'index.html': '<h1>홈</h1>', 'done.html': '<h1>완료</h1>' })
  const [one, two] = p.screens
  const scene = (title) => ({ ...one, id: randomUUID(), title, scene: true, steps: [] })
  // Names as long as the app accepts, which differ only at the end.
  const names = ['목록', '상세'].map((end) => '가'.repeat(maxText.pageTitle - 2) + end)
  p.screens.push(...names.map(scene))
  const [, , rows, detail] = p.screens
  const at = (title, screen, extra) =>
    Object.assign(feature({ ...values(), title, condition: title, screen: screen.id }), extra)
  p.features = [
    at('가', rows, { links: [{ screen: detail.id, box: null }] }),
    at('나', detail, { links: [{ screen: two.id, box: null }] }),
    at('다', one, { unplaced: true }),
    at('라', one),
  ]
  savePortable(p)
  const fresh = projectFrom(root, await analyze(root))
  assert.ok(restorePortable(fresh))
  const shape = (p) => {
    const name = (id) => {
      const s = p.screens.find((x) => x.id === id)
      return s.scene ? s.title : s.url
    }
    return p.features.map((f) => [
      f.title,
      name(f.screen),
      f.links.map((l) => name(l.screen)),
      !!f.unplaced,
    ])
  }
  assert.deepEqual(shape(fresh), [
    ['가', names[0], [names[1]], false],
    ['나', names[1], [two.url], false],
    ['다', one.url, [], true],
    ['라', one.url, [], false],
  ])
  assert.deepEqual(shape(fresh), shape(p))
})
test('Q5-07 · every disconnected record of a folder is offered, not only the latest', async (t) => {
  const { call, repo, file } = await manager(t, { 'index.html': '<h1>홈</h1>' })
  const root = file('app')
  const first = repo.p.id
  const second = (await call('connect', { root, fresh: true })).p.id
  await call('disconnect', { id: first })
  const left = await call('disconnect', { id: second })
  assert.deepEqual(
    left.disconnected.map((m) => m.id),
    [second, first],
  )
  assert.ok(left.disconnected.every((m) => Number.isFinite(m.detached)))
  const back = await call('connect', { root })
  assert.equal(back.p.id, second)
  assert.equal(back.others, 1)
  const older = await call('switch', { id: first })
  assert.equal(older.p.id, first)
  assert.equal(older.disconnected.length, 0)
})
test('Q5-R · undo puts linked files and evidence back and keeps what came after', async (t) => {
  const { restoreState } = await import('../desktop/changes.mjs')
  const pin = { kind: 'code', file: 'a.js', start: 1, end: 1 }
  const f = {
    files: ['a.js', 'new.js', 'mine.js'],
    status: 'check',
    issues: [],
    implementation: { ...pin, end: 9 },
  }
  const state = {
    status: 'pass',
    issues: [],
    links: { files: ['a.js'], implementation: pin, proof: { pass: true } },
    after: { files: ['a.js', 'new.js'], implementation: { ...pin, end: 9 } },
  }
  assert.ok(!restoreState(f, state, () => true), 'a later link means it is not the same as before')
  assert.deepEqual(f.files, ['a.js', 'mine.js'])
  assert.deepEqual(f.implementation, pin)
  assert.deepEqual(f.proof, { pass: true })
  const same = {
    files: ['a.js', 'new.js'],
    status: 'check',
    issues: [],
    implementation: { ...pin, end: 9 },
  }
  assert.ok(restoreState(same, state, (k) => k !== 'new.js'))
  assert.equal(same.status, 'pass')
})

test('Q5-10 · what a user can do in the code and no condition mentions is asked for by name', async (t) => {
  const source = [
    "import { Form } from 'react-router'",
    'export async function action({ request }) {',
    "  const intent = (await request.formData()).get('intent')",
    "  if (intent === 'cancel-booking') return cancelBooking(request)",
    "  if (intent === 'repeat-weekly') return repeatWeekly(request)",
    '}',
    'export default function Booking() {',
    '  return <Form method="post">',
    '    <button name="intent" value="cancel-booking">예약 취소하기</button>',
    '    <button name="intent" value="repeat-weekly">주간 반복 등록</button>',
    '    <button type="button" onClick={close}>닫기</button>',
    '  </Form>',
    '}',
  ].join('\n')
  const labels = actionsOf('app/booking.tsx', source).map((a) => a.label)
  assert.ok(labels.includes('예약 취소하기') && labels.includes('주간 반복 등록'))
  assert.ok(!labels.includes('닫기'))
  const { p } = await site(t, { 'index.html': '<h1>예약</h1>', 'booking.tsx': source })
  const actions = actionsOf('booking.tsx', source)
  const known = [answer({ title: '예약 취소하기', condition: '학생이 예약을 취소한다', evidence: '' })]
  const left = unanswered(actions, known, new Map()).map((a) => a.label)
  assert.ok(!left.includes('예약 취소하기') && left.includes('주간 반복 등록'))
  const ranges = new Map()
  let n = 5
  const more = followUpFor(
    p,
    { request: { goal: '', pages: [], views: [] }, ranges },
    known,
    actions,
    () => ++n,
  )
  assert.equal(more.request.followUp, true)
  assert.ok(more.request.missedActions.some((a) => a.label === '주간 반복 등록'))
  assert.match(more.request.snippets.map((s) => s.code).join('\n'), /repeatWeekly/)
  assert.ok(more.snippets.every((s) => ranges.get(s.id).digest === p.scan.files['booking.tsx'].hash))
})
test('Q5-10 · a long plan is compared across its documents and with the code that speaks of it', () => {
  const rows = ['가.md', '나.md', '다.md'].flatMap((file) =>
    Array.from({ length: 50 }, (_, i) => ({ file, section: 'S' + (i % 5), planned: file + i })),
  )
  const chosen = spread(rows, 30)
  assert.equal(chosen.length, 30)
  assert.deepEqual([...new Set(chosen.map((r) => r.file))], ['가.md', '나.md', '다.md'])
  assert.equal(new Set(chosen.map((r) => r.file + r.section)).size, 15)
  const code = (text) => ({ snippets: [{ file: 'a.js', code: text }] })
  const codes = [code('배송 조회'), code('쿠폰 등록'), code('예약 취소')]
  assert.equal(nearest([{ section: '쿠폰', planned: '쿠폰을 등록한다' }], codes, 1)[0], codes[1])
  assert.equal(nearest([], codes, 3).length, 3)
})

test('P2 · a change to a file in another encoding shows in the comparison of a whole project', (t) => {
  const { root, file } = fixture(t)
  fs.writeFileSync(file('euc.txt'), Buffer.from([0xb0, 0xa1]))
  const before = tree(root)
  fs.writeFileSync(file('euc.txt'), Buffer.from([0xb0, 0xa2]))
  assert.notDeepEqual(tree(root), after(before, {}))
})

test('Q5-R6 · a long decision is kept whole, and one that does not fit is refused', async (t) => {
  const { call, p } = await manager(t, { 'index.html': '<h1>홈</h1>' })
  await call('add', { ...values(), screen: p.selected })
  const [f] = p.features
  const long = '가'.repeat(5000) + '끝'
  await call('record', { text: long })
  assert.equal(f.plan, long)
  // A form that was opened for the title alone sends the plan as it was.
  await call('update', { ...f, title: '이름만 바꿈' })
  assert.equal(f.plan, long)
  await assert.rejects(call('update', { ...f, plan: long + '더' }), /저장하지 않았어요/)
  await assert.rejects(call('record', { text: '가'.repeat(maxText.message + 1) }), /저장하지 않았어요/)
  assert.equal(f.plan, long)
})
test('Q5-R6 · a condition without a screen stays there until one is chosen', async (t) => {
  const { call, p } = await manager(t, { 'index.html': '<h1>홈</h1>', 'done.html': '<h1>완료</h1>' })
  await call('add', { ...values(), screen: p.selected })
  const [f] = p.features
  f.unplaced = true
  await call('update', { ...f, condition: '문장만 고친다' })
  assert.equal(f.unplaced, true)
  await call('update', { ...f, unplaced: undefined, screen: p.screens[1].id })
  assert.equal(f.unplaced, undefined)
})
test('Q5-R6 · pages someone added or renamed come back with their conditions and links', async (t) => {
  const { call, calls, make, p, root } = await manager(t, {
    'index.html': '<title>홈</title>',
    'done.html': '<title>완료</title>',
  })
  const app = p.root || root
  await call('screen', { url: '/orders/pay', title: '결제 화면' })
  const pay = p.screens.at(-1)
  await call('screen', { url: '/done.html', title: '끝 화면' })
  await call('add', { ...values(), title: '결제 조건', screen: pay.id })
  await call('add', { ...values(), title: '홈 조건', screen: p.screens[0].id })
  await call('select', { screen: pay.id, focus: null })
  await call('link', { id: p.features[1].id, box: [0.1, 0.1, 0.2, 0.2] })
  const shape = (p) => ({
    screens: p.screens.map((s) => [s.url, s.title]),
    features: p.features.map((f) => [
      f.title,
      p.screens.find((s) => s.id === f.screen).url,
      f.links.map((l) => p.screens.find((s) => s.id === l.screen).url),
    ]),
  })
  const other = make('data-2')
  await calls(other)('boot')
  await calls(other)('connect', { root: app })
  assert.deepEqual(shape(other.p), shape(p))
  assert.ok(shape(p).screens.some(([url]) => url === '/orders/pay'))
})
