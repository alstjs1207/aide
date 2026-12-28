import test from 'node:test'
import assert from 'node:assert/strict'
import { approves, checksFor, runChecks } from '../desktop/chat.mjs'
import { indexMessages, projectConversation } from '../desktop/conversation.mjs'

test('project chat · older registered copies, repeated questions and separate projects', () => {
  const pair = [
    { who: 'user', text: '설명해줘' },
    { who: 'ai', text: '설명' },
  ]
  const guide = { who: 'guide', text: '완료 조건 2개를 등록했어요.' }
  const p = {
    screens: [
      { id: 'one', messages: structuredClone(pair) },
      { id: 'two', messages: structuredClone(pair) },
    ],
    features: [{ screen: 'one', chatGroup: 'group', messages: structuredClone([...pair, guide]) }],
  }
  indexMessages(p)
  const restored = JSON.parse(JSON.stringify(p))
  restored.screens[0].messages.push(...structuredClone(pair))
  indexMessages(restored)
  const history = projectConversation(restored)
  assert.deepEqual(
    history.map(({ message }) => message.order),
    [1, 2, 3, 4, 5, 6, 7],
  )
  assert.equal(history.at(-1).owner, restored.screens[0])
  assert.equal(restored.features[0].messages.length, 3)
  assert.deepEqual(projectConversation({ screens: [], features: [] }), [])
})

test('project chat · copied messages keep one position after saving and reopening', () => {
  const question = { who: 'user', text: '새 조건' }
  const p = { screens: [{ messages: [question] }], features: [{ messages: [question] }] }
  indexMessages(p)
  const restored = JSON.parse(JSON.stringify(p))
  restored.features[0].messages.push({ ...question, order: undefined })
  indexMessages(restored)
  assert.deepEqual(
    projectConversation(restored).map(({ message }) => message.order),
    [1, 2],
  )
})

test('chat · only a direct instruction can approve a pending diff', () => {
  for (const s of [
    '적용해줘',
    '변경안 적용하고 검증해줘',
    '그대로 적용해 주세요.',
    '이 변경안을 적용하자',
  ])
    assert.equal(approves(s), true, s)
  for (const s of [
    '적용해줘?',
    '적용하지 마',
    '적용하면 어떻게 돼?',
    '적용해줘 라고 하면 돼?',
    '이전 변경안 적용',
    '좋아',
    '다시 검증해줘',
  ])
    assert.equal(approves(s), false, s)
})

test('chat · recipes require a relevant observable and cannot claim audio, storage or click results from initial text', () => {
  const f = { id: 'case', condition: '추천을 누르면 비가 표시된다', check: '추천 후 비' }
  const p = { features: [f] }
  const test = {
    number: 1,
    kind: 'visible',
    steps: [{ key: '#pick', label: '추천' }],
    key: '#result',
    label: '비',
  }
  const recipe = (t) => checksFor(p, [f], [{ ...test, ...t }])[0].test
  assert.deepEqual(recipe({}), test)
  for (const patch of [
    { label: '홈' },
    { number: 2 },
    { steps: [] },
    { steps: Array(5).fill(test.steps[0]) },
    { key: 'div + #result' },
    { key: '#x;alert(1)' },
  ])
    assert.equal(recipe(patch), null)
  for (const condition of ['음원 재생', '서버의 비 저장', '계정 로그인', '결제 처리']) {
    f.condition = condition
    assert.equal(recipe({}), null)
  }
})

test('chat · hidden, ambiguous, unsafe, remote or already visible results never become a pass', async () => {
  const target = { key: '#pick', label: '추천' }
  const expected = { key: '#result', label: '비' }
  for (const scenario of ['unchanged', 'ambiguous', 'missingAsset', 'remote', 'blocked', 'cancelled']) {
    const f = {
      id: '1',
      screen: 'home',
      condition: '추천을 누르면 비가 표시된다',
      check: '추천 후 비',
      status: 'check',
    }
    const p = { features: [f], screens: [{ id: 'home', kind: 'html' }], scan: { files: {} } }
    const checks = checksFor(p, [f], [{ number: 1, kind: 'visible', steps: [target], ...expected }])
    let called = false
    const controller = new AbortController()
    const service = {
      p,
      progress() {},
      async refresh() {},
      preview: {
        async probe(project, s, steps) {
          called = true
          assert.deepEqual(steps, [{ type: 'click', ...target }])
          if (scenario === 'blocked') throw Error('unsafe click')
          if (scenario === 'cancelled') controller.abort()
          return {
            nodes: scenario === 'ambiguous' ? [expected, expected] : [expected],
            before: { nodes: scenario === 'unchanged' ? [expected] : [] },
            unavailable: scenario === 'missingAsset' ? ['/api/items'] : [],
          }
        },
      },
    }
    if (scenario === 'remote') p.origin = 'http://localhost'
    const messages = []
    await runChecks(service, checks, controller.signal, messages)
    assert.equal(called, scenario !== 'remote')
    assert.equal(f.proof, undefined)
    assert.match(messages.at(-1).text, /미확인 1|중지/)
  }
})
