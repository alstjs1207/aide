import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixtures.mjs'
import { analyze, projectFrom, applyScan } from '../desktop/analyze.mjs'
import { codeElements } from '../desktop/code-elements.mjs'
import { inventory } from '../desktop/discovery.mjs'
import { applyPolicies } from '../desktop/policies.mjs'
import { screenPlans, saveScreenPlan } from '../desktop/screen-plans.mjs'
import { savePortable, restorePortable } from '../desktop/portable.mjs'
import { adopt } from '../desktop/automation.mjs'

const shared = `export function Unused(){return <button>다른 기능</button>}
export function Manager({days}) {
  const canCancel = days <= 10
  return canCancel && <button onClick={cancel}>예약 취소</button>
}`
async function sample(t) {
  const d = fixture(t)
  for (const page of ['week', 'list'])
    d.write(
      'app/' + page + '/page.tsx',
      `import {Manager as Calendar} from '../../ui'
 export default function Screen(){return <Calendar/>}`,
    )
  d.write(
    'app/admin/page.tsx',
    `export default function Page(){return <><button>예약 취소</button><button>예약 취소</button></>}`,
  )
  d.write('ui.tsx', shared)
  d.write('README.md', '취소 기간은 30일')
  d.write('theme.ts', 'export const name="테마 색상 변경"')
  const p = projectFrom(d.root, await analyze(d.root))
  p.codeOnly = true
  const input = inventory(p, true, [])
  const id = input.request.snippets.find((s) => s.file === 'ui.tsx').id
  const item = input.request.codeElements.find((e) => e.file === 'ui.tsx')
  const policy = {
    table: '',
    screen: '/week',
    title: '예약 취소',
    rule: '10일 이내에 취소할 수 있다.',
    targets: [item.key],
    evidence: [id],
  }
  return { p, input, item, policy, d }
}

test('source controls · the same guarded JSX declaration has two routes, no admin button or simulated geometry', async (t) => {
  const { p, input, item, policy, d } = await sample(t)
  assert.deepEqual(input.request.docs, [])
  assert.deepEqual(item.routes.sort(), ['/list', '/week'])
  assert.equal(item.guard, 'canCancel')
  assert.equal(item.line, 4)
  assert.equal(item.label, '예약 취소')
  assert.ok(!('box' in item))
  const page = p.screens.find((s) => s.url === '/week')
  assert.equal(codeElements(p, page).length, 1)
  const adm = p.screens.find((s) => s.url === '/admin')
  assert.equal(new Set(codeElements(p, adm).map((e) => e.key)).size, 2)
  const result = applyPolicies(p, new Map(), input, [
    policy,
    { ...policy, screen: '/admin' },
    { ...policy, screen: '/admin', targets: ['예약 취소'] },
    { ...policy, targets: [item.key, '#bad'] },
    { ...policy, evidence: [] },
    { ...policy, rule: '30일 이내 취소' },
  ])
  assert.equal(result.count, 2)
  assert.equal(result.skipped, 5)
  assert.equal(screenPlans(p, adm).length, 0)
  saveScreenPlan(p, page, { plan: '30일로 변경' }, null, item.key)
  assert.equal(screenPlans(p, page).length, 2)
  savePortable(p)
  const restored = projectFrom(d.root, await analyze(d.root))
  assert.ok(restorePortable(restored))
  const week = restored.screens.find((s) => s.url === '/week')
  assert.equal(screenPlans(restored, week).length, 2)
  d.write('ui.tsx', '\n' + shared)
  applyScan(restored, await analyze(d.root))
  assert.equal(codeElements(restored, week)[0].key, item.key)
  assert.equal(codeElements(restored, week)[0].line, 5)
  assert.ok(screenPlans(restored, week).every((n) => n.elements[0] === item.key))
  d.write('ui.tsx', 'export function Manager(){return null}')
  applyScan(restored, await analyze(d.root))
  assert.deepEqual(codeElements(restored, week), [])
})

test('source controls · HTML labels, no private controls, no execution or arbitrary selectors', async (t) => {
  const d = fixture(t)
  d.write(
    'index.html',
    '<label for="qty">수량</label><input id="qty"><input type="password" placeholder="PIN"><button hidden>닫기</button><a href="/list">목록</a>',
  )
  const p = projectFrom(d.root, await analyze(d.root))
  const got = codeElements(p, p.screens[0])
  assert.deepEqual(
    got.map((e) => e.label),
    ['수량', '목록'],
  )
  assert.equal(got[0].selector, '#qty')
  assert.ok(!p.screens[0].pic)
})

test('source controls · features point to source declarations without passing or assuming a location', async (t) => {
  const { p, input, item, policy } = await sample(t)
  const feature = {
    title: '예약 취소',
    condition: policy.rule,
    reason: '취소 버튼 표시 조건',
    check: '취소 버튼 확인',
    screen: policy.screen,
    target: item.key,
    support: 'direct',
    evidence: policy.evidence[0],
    trace: '',
    expect: [],
    missingUI: '',
  }
  adopt(
    p,
    { views: [], traces: [], runs: 0, issues: [] },
    input,
    { goal: '예약', reply: '코드', features: [feature], scenes: [], policies: [policy] },
    'codex',
  )
  assert.equal(p.features[0].codeElement, item.key)
  assert.equal(p.features[0].status, 'check')
  assert.ok(!p.features[0].box && !p.features[0].proof)
  assert.equal(p.automation.policies.count, 2)
})

test('source controls · JSX labels may follow the field, and a theme snippet cannot justify a policy', async (t) => {
  const { p, d, policy } = await sample(t)
  d.write(
    'app/search/page.tsx',
    'export default function Search(){return <><input id="q"/><label htmlFor="q">검색어</label></>}',
  )
  d.write(
    'app/week/page.tsx',
    "import '../../theme';import {Manager} from '../../ui';export default function Screen(){return <Manager/>}",
  )
  applyScan(p, await analyze(d.root))
  const next = projectFrom(d.root, p.scan)
  const item = codeElements(
    next,
    next.screens.find((s) => s.url === '/search'),
  )[0]
  assert.equal(item.label, '검색어')
  const input = inventory(next, true, [])
  const theme = input.request.snippets.find((s) => s.file === 'theme.ts')
  const result = applyPolicies(next, new Map(), input, [
    { ...policy, evidence: [theme.id], rule: '학생이 취소할 수 있다.' },
  ])
  assert.equal(result.skipped, 1)
})
