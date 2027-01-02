import { judge } from '../desktop/explore.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixtures.mjs'
import { analyze, projectFrom } from '../desktop/analyze.mjs'
import { inspectTests, testCases } from '../desktop/checks.mjs'
import { acted, beyondClicks } from '../desktop/covers.mjs'
import { checksFor, runChecks } from '../desktop/chat.mjs'

const head = `import test, { describe } from 'node:test'
import assert from 'node:assert/strict'
import { twice } from './logic.mjs'
`
async function sample(t, body) {
  const dir = fixture(t)
  dir.write('index.html', '<button id="double">두 배</button>')
  dir.write('logic.mjs', 'export const twice = (n) => n * 2')
  dir.write('logic.test.mjs', head + body)
  return projectFrom(dir.root, await analyze(dir.root))
}
test('evidence · grouped tests, fixed template names and assertions over several lines are read and run', async (t) => {
  const p = await sample(
    t,
    `describe('점수', () => {
  test(\`두 배\`, { timeout: 900 }, () => {
    for (const n of [1, 2])
      assert.deepEqual(
        [twice(n), twice(n + 1)],
        [n * 2, (n + 1) * 2],
      )
  })
  test('틀림', () => { assert.equal(twice(2), 5) })
})
test('이름 ' + 1, () => { assert.ok(true) })
test('함수 안', () => { const later = () => { assert.ok(false) } })
`,
  )
  const cases = testCases(p, 'logic.test.mjs')
  assert.deepEqual(
    cases.map((c) => c.name),
    ['점수 > 두 배', '점수 > 틀림'],
  )
  assert.deepEqual(cases[0].lines, [
    'assert.deepEqual( [twice(n), twice(n + 1)], [n * 2, (n + 1) * 2], )',
  ])
  if (process.platform !== 'darwin') return
  const ran = await inspectTests(p)
  assert.deepEqual(
    ran.map((c) => c.status),
    ['pass', 'fail'],
  )
})
test('evidence · what happens on an action needs the action, not only the function behind it', async (t) => {
  for (const text of [
    '버튼을 클릭하면 점수가 두 배가 된다',
    '카드를 다른 자리로 끌면 순서가 바뀐다',
    '알림 토글이 켜진다',
    'Press the button',
  ])
    assert.match(text, acted)
  for (const text of ['점수가 두 배가 된다', '합계를 표시한다', '알림 토글이 처음에 꺼져 있다'])
    assert.doesNotMatch(text, acted)
  for (const text of [
    '문의를 입력한 뒤 탭을 바꿔도 남아 있다',
    '카드를 드래그하면 순서가 바뀐다',
    'Esc를 누르면 닫힌다',
  ])
    assert.match(text, beyondClicks)
  for (const text of [
    '이름을 입력하지 않고 저장을 누르면 오류가 보인다',
    '후기 탭을 누르면 평점이 보인다',
  ])
    assert.doesNotMatch(text, beyondClicks)
  if (process.platform !== 'darwin') return
  const assertion = 'assert.equal(twice(4), 8)'
  const p = await sample(t, `test('두 배', () => { ${assertion} })`)
  const verdict = async (condition) => {
    const f = {
      id: 'a'.repeat(20),
      title: '두 배',
      condition,
      check: '',
      files: ['logic.mjs'],
      screen: p.screens[0].id,
      status: 'check',
      messages: [],
      history: [],
    }
    p.features = [f]
    const covers = [{ text: condition, assert: assertion }]
    const units = [{ number: 1, file: 'logic.test.mjs', name: '두 배', covers }]
    const messages = []
    const service = { p, progress() {}, refresh: async () => {}, preview: {} }
    await runChecks(service, checksFor(p, [f], [], false, units), new AbortController().signal, messages)
    return [f.status, messages.at(-1).text]
  }
  assert.equal((await verdict('점수가 두 배가 된다'))[0], 'verified')
  const [status, text] = await verdict('점수를 클릭하면 점수가 두 배가 된다')
  assert.notEqual(status, 'verified')
  assert.match(text, /확인 필요 1/)
})
test('evidence · a switch that keeps its name is pressed twice and has to change its state', async (t) => {
  const p = await sample(t, '')
  const node = (pressed) => ({
    key: '#alarm',
    label: '주문 알림',
    tag: 'button',
    role: 'switch',
    box: [10, 10, 40, 20],
    pressed,
  })
  const press = { key: '#alarm', label: '주문 알림' }
  const check = { number: 1, kind: 'toggle', steps: [press, press], ...press }
  const verdict = async (works) => {
    const f = {
      id: 'b'.repeat(20),
      title: '주문 알림 토글',
      condition: '주문 알림 토글을 누르면 켜지고 다시 누르면 꺼진다',
      check: '',
      files: [],
      screen: p.screens[0].id,
      status: 'check',
      messages: [],
      history: [],
    }
    p.features = [f]
    const meta = (n) => ({ nodes: [node(works && n % 2 === 1)], w: 800, h: 600, unavailable: [] })
    const preview = {
      probe: async (_, base, steps) => ({ ...meta(steps.length), before: meta(steps.length - 1) }),
    }
    const messages = []
    const service = { p, progress() {}, refresh: async () => {}, preview }
    const failed = await runChecks(service, checksFor(p, [f], [check]), {}, messages)
    return [f.status, failed.length, messages.at(-1).text]
  }
  assert.equal((await verdict(true))[0], 'verified')
  const [status, failed, text] = await verdict(false)
  assert.equal(status, 'failed', text)
  assert.equal(failed, 1)
})
test('evidence · a click never proves that typed text was kept', async (t) => {
  const p = await sample(t, '')
  const tab = { key: '#tab', label: '문의', tag: 'button', box: [10, 10, 40, 20] }
  const title = { key: '#title', label: '문의 초안', tag: 'h2', box: [10, 50, 90, 20] }
  const meta = (nodes) => ({ nodes, w: 800, h: 600, unavailable: [] })
  const verdict = async (condition, covers) => {
    const f = {
      id: 'c'.repeat(20),
      title: '문의 초안',
      condition,
      check: '',
      files: [],
      screen: p.screens[0].id,
      status: 'check',
      messages: [],
      history: [],
    }
    p.features = [f]
    const check = { number: 1, kind: 'visible', steps: [{ key: '#tab', label: '문의' }], covers }
    const preview = { probe: async () => ({ ...meta([tab, title]), before: meta([tab]) }) }
    const service = { p, progress() {}, refresh: async () => {}, preview }
    const named = checksFor(p, [f], [{ ...check, key: '#title', label: '문의 초안' }])
    await runChecks(service, named, new AbortController().signal, [])
    return f.status
  }
  const kept =
    '문의 초안을 입력한 뒤 다른 탭으로 갔다가 문의 탭으로 돌아와도 입력한 내용이 그대로 남아 있다'
  assert.equal(await verdict(kept, ['다른 탭으로 갔다가 문의 탭으로 돌아와도']), 'check')
  const shown = '문의를 누르면 문의 초안이 표시된다'
  assert.equal(await verdict(shown, [shown]), 'verified')
})
test('evidence · a heading that was given an id is still the heading the check looks for', () => {
  const page = (...nodes) => ({ title: '상품', nodes })
  const node = (key, label, tag = 'h2') => ({ key, label, tag, x: 0, y: 0, w: 100, h: 20 })
  const rule = { kind: 'text', key: 'h2', value: '라운지 체어' }
  const open = (...nodes) => judge(rule, page(), page(...nodes))
  assert.equal(open(node('h2', '라운지 체어')), 'pass')
  assert.equal(open(node('#detail-title', '라운지 체어')), 'pass')
  assert.equal(open(node('#detail-title', '테이블 램프')), 'fail')
  assert.equal(open(node('#detail-title', '라운지 체어', 'button')), 'fail')
  assert.equal(open(node('#one', '라운지 체어'), node('#two', '라운지 체어')), 'fail')
  const shown = page(node('#detail-title', '라운지 체어'))
  assert.equal(judge(rule, shown, shown), 'fail')
})
