import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fixture } from './fixtures.mjs'
import { testCases, inspectTests, tapStatus } from '../desktop/checks.mjs'
import { analyze, projectFrom, applyScan } from '../desktop/analyze.mjs'
import { inventory } from '../desktop/discovery.mjs'
import { adopt, recheck, coverTransitions } from '../desktop/automation.mjs'
import { reportFor } from '../desktop/evidence.mjs'
import { defaultGroups } from '../desktop/journey.mjs'
import { publicOrigin, publicIP, listPath, listMatches } from '../desktop/public-check.mjs'
import { differences } from '../desktop/explore.mjs'

const spec = `import test from 'node:test'
import assert from 'node:assert/strict'
import {twice} from './logic.mjs'
test('doubles points',()=>{
 assert.equal(twice(4),8)
})
`
const mac =
  process.platform === 'darwin' &&
  ['/opt/homebrew/bin/node', '/usr/local/bin/node'].some((x) => fs.existsSync(x))
const meta = { nodes: [], w: 300, h: 400, title: 'App', state: 'main' }
async function sample(t, source = spec) {
  const dir = fixture(t)
  dir.write('index.html', '<link rel="canonical" href="https://site.example.org/"><h1>App</h1>')
  dir.write('logic.mjs', 'export function twice(n){return n*2}')
  dir.write('action.mjs', 'import {twice} from "./logic.mjs"\nexport const update=n=>twice(n)')
  dir.write('logic.test.mjs', source)
  const p = projectFrom(dir.root, await analyze(dir.root))
  const input = inventory(p, true)
  const units = testCases(p, 'logic.test.mjs')
  input.units = units.map((x, i) => ({ ...x, id: 'U' + (i + 1) }))
  const refs = [...input.ranges]
    .filter(([, r]) => ['action.mjs', 'logic.mjs'].includes(r.file))
    .map(([key]) => key)
  const feature = {
    title: '두 배',
    condition: '점수가 두 배가 된다',
    check: '4점을 입력하여 8점 확인',
    reason: '계산과 반환 처리',
    evidence: refs.join(',') + ',U1',
    support: 'direct',
    screen: 'V1',
    target: '',
    trace: '',
    expect: [],
    missingUI: '',
  }
  const save = (overrides = {}) =>
    adopt(
      p,
      { views: [{ base: p.screens[0], ref: 'V1', meta, steps: [] }], traces: [], issues: [] },
      input,
      { scenes: [], features: [{ ...feature, ...overrides }] },
      'codex',
    )
  const check = () => recheck(p, { probe: async () => meta }, { progress() {} }, true)
  return { ...dir, p, input, save, check }
}
test(
  'accuracy · actual isolated unit run follows both sources and fails after a regression',
  { skip: !mac },
  async (t) => {
    const { p, save, write, root, check } = await sample(t)
    save()
    assert.equal(p.features[0].implementation.related.length, 1)
    assert.equal(reportFor(p).rows[0].state, 'implemented')
    await check()
    assert.equal(reportFor(p).rows[0].state, 'verified')
    write('logic.mjs', 'export function twice(n){return n}')
    applyScan(p, await analyze(root))
    assert.equal(reportFor(p).rows[0].state, 'unknown')
    await check()
    assert.equal(reportFor(p).rows[0].state, 'failed')
    write('logic.test.mjs', spec.replace("test('", "test.skip('"))
    applyScan(p, await analyze(root))
    await check()
    assert.equal(p.automation.waiting, 1)
    assert.equal(reportFor(p).verified.count, 0)
  },
)
test(
  'accuracy · disabled scripts, private file access, writes and subprocesses in test runtime',
  { skip: !mac },
  async (t) => {
    const { p, file, write } = await sample(
      t,
      spec +
        `
import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
test('permissions',()=>{
 assert.throws(()=>fs.readFileSync('.env'))
 assert.throws(()=>fs.writeFileSync('unwanted','hello'))
 assert.throws(()=>execFileSync('/usr/bin/true'))
})
`,
    )
    write('.env', 'do not read')
    const out = await inspectTests(p)
    assert.deepEqual(
      out.map((x) => x.status),
      ['pass', 'pass'],
    )
    assert.equal(fs.existsSync(file('unwanted')), false)
  },
)
test('accuracy · test names and assertion excerpts exclude secrets and duplicate declarations', async (t) => {
  const { input } = await sample(
    t,
    spec +
      `
test('api_key=hidden',()=>{assert.equal(1,1)})
test('repeat',()=>{assert.equal(2,2)})
test('repeat',()=>{assert.equal(2,2)})
`,
  )
  assert.equal(input.units.length, 1)
  assert.doesNotMatch(JSON.stringify(input.units), /hidden|repeat/)
})
test('accuracy · mock, unconnected, invalid citations and external systems cannot earn unit credit', async (t) => {
  for (const mode of ['mock', 'import', 'invalid', 'external']) {
    const { p, save, input } = await sample(t)
    if (mode === 'mock') input.units[0].mocked = true
    if (mode === 'import') input.units[0].imports = []
    save(
      { invalid: { evidence: 'S1,S999,U1' }, external: { condition: 'Google 로그인 후 서버에 저장' } }[
        mode
      ],
    )
    assert.equal(p.features[0].supplement, undefined)
    if (mode === 'invalid') assert.equal(p.features[0].implementation, undefined)
  }
})
test('accuracy · unmatched conditions do not become home milestones', async (t) => {
  const { p, save } = await sample(t)
  save({ screen: '' })
  assert.equal(defaultGroups(p)[0].title, '화면 미지정')
  assert.equal(p.features[0].unplaced, true)
})
test('accuracy · incomplete, skipped and duplicate TAP events never pass', () => {
  for (const text of [
    'ok 1 - test',
    'ok 1 - test # SKIP reason\n1..1\n# tests 1',
    'ok 1 - test\nok 2 - test\n1..2\n# tests 2',
  ])
    assert.equal(tapStatus(text, 'test'), 'unavailable')
})
test('accuracy · TAP results keep their suite when named tests share a title', () => {
  const output = `TAP version 13
# Subtest: Cart
    # Subtest: keeps a record
    ok 1 - keeps a record
    1..1
ok 1 - Cart
# Subtest: Orders
    # Subtest: keeps a record
    not ok 1 - keeps a record
    1..1
not ok 2 - Orders
1..2
# tests 2`
  assert.equal(tapStatus(output, 'Cart > keeps a record'), 'pass')
  assert.equal(tapStatus(output, 'Orders > keeps a record'), 'fail')
  assert.equal(tapStatus(output, 'keeps a record'), 'unavailable')
})
test('accuracy · public checks reject other origins, private networks, write actions and user-defined queries', async (t) => {
  const { p, write } = await sample(t)
  assert.equal(publicOrigin(p), 'https://site.example.org')
  for (const host of [
    'http://site.org',
    'https://localhost',
    'https://intranet.local',
    'https://id@site.org',
    'https://site.org:8080',
    'https://127.0.0.1',
    'https://site.org/?private=1',
  ]) {
    write('index.html', '<link rel="canonical" href="' + host + '">')
    assert.equal(publicOrigin(p), undefined)
  }
  for (const ip of [
    '10.1.2.3',
    '169.254.169.254',
    '192.168.0.2',
    '127.0.0.1',
    '172.16.1.1',
    '0.0.0.0',
    '100.64.0.1',
  ])
    assert.equal(publicIP(ip), false)
  for (const path of [
    '/api/products?action=delete',
    '//example.com/api/posts',
    '/api/admin',
    '/api/submit/list',
    '/api/items?token=1',
    '/api/users/me',
  ])
    assert.equal(listPath(path), false)
  assert.equal(listPath('/api/products?action=list'), true)
})
test('accuracy · response and visible list must match in order including numeric values', () => {
  const data = {
    entries: [
      { nickname: 'Panda', score: 1500 },
      { nickname: 'Coco', score: 227 },
    ],
  }
  const nodes = ['1 Panda 1,500점', '2 Coco 227점'].map((label, i) => ({
    tag: 'li',
    box: [0, 20 * i],
    label,
  }))
  assert.equal(listMatches(data, nodes), 2)
  assert.equal(
    listMatches(
      data,
      nodes.map((x) => ({ ...x, label: '없음' })),
    ),
    0,
  )
  assert.equal(listMatches(data.entries.reverse(), nodes), 0)
})
test('accuracy · accessible life counters require an actual decrease', () => {
  const state = (n) => ({ nodes: [{ key: '#lives', tag: 'strong', label: '라이프 ' + n + '개 남음' }] })
  assert.deepEqual(differences(state(3), state(2)), [{ kind: 'decrease', key: '#lives', by: 1, to: 2 }])
})

test('accuracy · first arrivals and resume actions are recovered, without duplicate or speculative transitions', () => {
  const step = { type: 'click', label: '상세 보기', key: '#open' }
  const view = { ref: 'V2', steps: [step] }
  const t = {
    id: 'T1',
    from: { ref: 'V1' },
    to: view,
    steps: [step],
    rules: [
      { kind: 'state', value: 'detail' },
      { kind: 'visible', key: '#list' },
    ],
  }
  const out = { features: [], scenes: [{ ref: 'V2', title: '상세' }] }
  assert.deepEqual(
    coverTransitions({ traces: [t, t] }, out).map((x) => x.trace),
    ['T1'],
  )
  assert.equal(coverTransitions({ traces: [{ ...t, rules: [t.rules[0]] }] }, out).length, 0)
  const resume = { ...t, id: 'T2', steps: [step, { type: 'click', label: '계속하기' }] }
  assert.deepEqual(
    coverTransitions({ traces: [t, resume] }, { ...out, features: [{ trace: 'T1' }] }).map(
      (x) => x.trace,
    ),
    ['T1', 'T2'],
  )
})
test('accuracy · a missing local API is not a failed product assertion and stale passes are withheld', async (t) => {
  const { p, input } = await sample(t)
  const view = { ref: 'V1', steps: [], meta, base: p.screens[0] }
  const trace = { id: 'T1', to: view, steps: [], rules: [{ kind: 'state', value: 'main' }] }
  adopt(
    p,
    { views: [view], traces: [trace], issues: [] },
    input,
    {
      scenes: [],
      features: [
        {
          title: '열기',
          condition: '처음 화면에 진입한다',
          check: '열기',
          screen: 'V1',
          trace: 'T1',
          expect: [1],
          evidence: '',
          support: 'none',
        },
      ],
    },
    'codex',
  )
  const check = (m) => recheck(p, { probe: async () => m }, { progress() {} }, true)
  await check(meta)
  assert.equal(reportFor(p).verified.count, 1)
  await check({ ...meta, state: 'loading', unavailable: ['/api/items'] })
  assert.equal(p.automation.waiting, 1)
  assert.equal(p.automation.failed, 0)
  assert.equal(reportFor(p).verified.count, 0)
  await check({ ...meta, state: 'error' })
  assert.equal(reportFor(p).rows[0].state, 'failed')
})
test('accuracy · a browser download proof cannot establish a login or survive a missing PNG', async (t) => {
  const { p, input, save } = await sample(t)
  input.extra = [{ id: 'X1', kind: 'download', ref: 'V1' }]
  save({ title: 'PNG 다운로드 준비', condition: '이미지 생성', evidence: 'X1' })
  const probe = async () => ({ ...meta, download: { note: 'PNG 120×180' } })
  await recheck(p, { probe }, { progress() {} }, true)
  assert.equal(reportFor(p).verified.count, 1)
  await recheck(p, { probe: async () => meta }, { progress() {} }, true)
  assert.equal(reportFor(p).verified.count, 0)
  const second = await sample(t)
  second.input.extra = input.extra
  second.save({ title: 'PNG 다운로드', condition: '로그인 후 계정 연결', evidence: 'X1' })
  assert.ok(!second.p.features[0].supplement)
})
test('accuracy · preserve submission call shape while excluding token values in the larger tour', async (t) => {
  const { p, write, root } = await sample(t)
  write(
    'submit.js',
    "const api_key='leaveThisOut'\nconst result=await post('submit', data, current.access_token);",
  )
  applyScan(p, await analyze(root))
  const request = JSON.stringify(inventory(p, true).request)
  assert.match(request, /post\('submit', data, \[REDACTED\]/)
  assert.doesNotMatch(request, /leaveThisOut|access_token/)
})

test('accuracy · an external action omitted by a long plan remains pending, without inventing a pass', async (t) => {
  const { p, input } = await sample(t)
  const result = {
    ref: 'V1',
    base: p.screens[0],
    steps: [],
    meta: {
      ...meta,
      nodes: [
        { tag: 'button', key: '#share', label: '기록 공유', box: [10, 10, 70, 40] },
        { tag: 'button', key: '#share2', label: '기록 공유', box: [30, 10, 70, 40] },
        { tag: 'button', key: '#account', label: '로그인 (a@b.com)', box: [0, 0, 70, 40] },
      ],
    },
  }
  const features = Array.from({ length: 30 }, (_, i) => ({
    title: '기능' + i,
    condition: '조건' + i,
    check: '확인',
    evidence: '',
    trace: '',
    expect: [],
    screen: 'V1',
  }))
  const analysis = { views: [result], traces: [], issues: [] }
  adopt(p, analysis, input, { scenes: [], features }, 'codex')
  assert.equal(p.features.length, 31)
  assert.equal(p.features.at(-1).title, '기록 공유 동작 확인')
  assert.equal(reportFor(p).rows.at(-1).state, 'unknown')
  assert.equal(
    coverTransitions(analysis, {
      scenes: [],
      features: [{ title: '기기 공유', condition: '기록 전달' }],
    }).length,
    1,
  )
})

test('accuracy · rank number or partial digits cannot stand in for the returned score', () => {
  const data = { entries: [{ nickname: 'Panda', score: 1 }] }
  assert.equal(listMatches(data, [{ tag: 'li', label: '1 Panda 1,500점', box: [0, 0] }]), 0)
})

test(
  'unit evidence · reuse a test across assertions, require every referenced test and reject missing evidence',
  { skip: !mac },
  async (t) => {
    const { p, input, check, write, root } = await sample(
      t,
      spec.replace('assert.equal(twice(4),8)', 'assert.equal(twice(4),8); assert.equal(twice(0),0)') +
        `
test('negative' ,()=>{
 assert.equal(twice(-1),-2)
})
`,
    )
    const main = [...input.ranges].find(([, v]) => v.file === 'logic.mjs')[0]
    const cases = [
      '점수 두 배',
      '점수가 0이면 두 배 적용 후에도 0 유지',
      '양수 음수',
      '잘못된 테스트',
    ].map((title, i) => ({
      title,
      condition: title + ' 계산',
      check: '예상 출력과 대조',
      reason: '연산자',
      support: 'direct',
      screen: 'V1',
      target: '',
      trace: '',
      expect: [],
      missingUI: '',
      evidence: main + ',' + ['U1', 'U1', 'U1,U2', 'U1,U900'][i],
    }))
    adopt(
      p,
      { views: [{ base: p.screens[0], ref: 'V1', meta, steps: [] }], traces: [], issues: [] },
      input,
      { scenes: [], features: cases },
      'codex',
    )
    assert.deepEqual(
      p.features.map((f) => f.supplement?.cases.length),
      [1, 1, 2, undefined],
    )
    await check()
    assert.equal(reportFor(p).done, 3)
    assert.match(p.features[2].proof.note, /negative/)
    write('logic.mjs', 'export function twice(n){return n<0 ? 0 : n*2}')
    applyScan(p, await analyze(root))
    await check()
    assert.equal(reportFor(p).done, 2)
    assert.equal(p.features[2].status, 'failed')
  },
)
test(
  'accuracy · a unit test that asserts one clause leaves the rest of the condition open',
  { skip: !mac },
  async (t) => {
    const covers = [{ text: '점수가 두 배가 된다', assert: 'assert.equal(twice(4),8)' }]
    const verdict = async (condition, named) => {
      const { p, save, check } = await sample(t)
      save({ condition, covers: named })
      await check()
      return { row: reportFor(p).rows[0], f: p.features[0], waiting: p.automation.waiting }
    }
    assert.ok((await verdict('점수가 두 배가 된다', covers)).row.verified)
    const part = await verdict('점수가 두 배가 된다. 이름 옆 배지를 표시한다', covers)
    assert.ok(!part.row.verified && !part.f.proof && part.waiting === 1)
    assert.match(part.f.pendingReason, /남은 내용: 이름 옆 배지를 표시한다/)
    assert.ok(!(await verdict('점수가 두 배가 된다', [])).row.verified)
    const invented = [{ ...covers[0], assert: 'assert.equal(twice(9),18)' }]
    assert.ok(!(await verdict('점수가 두 배가 된다', invented)).row.verified)
  },
)
test('accuracy · a replayed action confirms only what its observations show', async (t) => {
  const { p, input } = await sample(t)
  const view = { ref: 'V1', steps: [], meta, base: p.screens[0] }
  const trace = { id: 'T1', to: view, steps: [], rules: [{ kind: 'state', value: 'main' }] }
  const feature = {
    check: '열기',
    screen: 'V1',
    expect: [1],
    evidence: '',
    support: 'none',
    trace: 'T1',
  }
  const run = async (condition, covers) => {
    p.features = []
    const out = { scenes: [], features: [{ ...feature, title: '열기', condition, covers }] }
    adopt(p, { views: [view], traces: [trace], issues: [] }, input, out, 'codex')
    await recheck(p, { probe: async () => meta }, { progress() {} }, true)
    return p.features[0]
  }
  const opened = { text: '첫 화면이 열린다', assert: '1' }
  assert.equal((await run('첫 화면이 열린다', [opened])).status, 'verified')
  const f = await run('첫 화면이 열린다. 저장한 이름은 그대로 유지한다', [
    opened,
    { text: '저장한 이름은 그대로 유지한다', assert: '1' },
  ])
  assert.match(f.pendingReason, /저장한 이름은 그대로 유지한다/)
  assert.ok(!f.proof)
  // A number nobody observed, and an observation that was not chosen, prove nothing.
  assert.ok(!(await run('목록 10개가 열린다', [{ text: '목록 10개가 열린다', assert: '1' }])).proof)
  assert.ok(!(await run('첫 화면이 열린다', [{ ...opened, assert: '2' }])).proof)
})
test('accuracy · a download proves its picture and an open link only when that link was read', async (t) => {
  const verdict = async (condition, links) => {
    const { p, input, save } = await sample(t)
    input.extra = [{ id: 'X1', kind: 'download', ref: 'V1' }]
    save({ title: '이미지 다운로드', condition, evidence: 'X1', covers: [] })
    const probe = async () => ({ ...meta, download: { note: 'PNG', links } })
    await recheck(p, { probe }, { progress() {} }, true)
    return p.features[0]
  }
  const save = { label: '저장', opens: false, same: true }
  const open = { label: '열기', opens: true, same: true }
  const both = '결과 이미지를 다운로드하거나 새 탭에서 열 수 있다'
  assert.equal((await verdict('결과 이미지를 다운로드할 수 있다', [save])).status, 'verified')
  assert.equal((await verdict(both, [save, open])).status, 'verified')
  assert.ok((await verdict(both, [save])).pendingReason)
  assert.equal((await verdict(both, [save, { ...open, same: false }])).status, 'failed')
  assert.match(
    (await verdict('이미지를 저장하고, 점수와 등급을 이미지에 표시한다', [save])).pendingReason,
    /등급을 이미지에 표시한다/,
  )
})
