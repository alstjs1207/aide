import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { approves, checksFor, runChecks } from '../desktop/chat.mjs'
import { fixture } from './fixtures.mjs'
import { analyze, applyScan, feature, projectFrom } from '../desktop/analyze.mjs'
import { recheck } from '../desktop/automation.mjs'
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

test('chat · a broken toggle and a toggle moved into another row both fail the screen check', async (ctx) => {
  const { root } = fixture(ctx)
  for (const moved of [false, true]) {
    const f = feature({
      screen: 's',
      files: [],
      title: '알림 토글',
      condition: '알림 꺼짐을 누르면 알림 켜짐으로 전환된다',
      check: '알림 꺼짐과 알림 켜짐을 확인한다',
      status: 'check',
    })
    const p = {
      root,
      activity: [],
      features: [f],
      screens: [{ id: 's', kind: 'html' }],
      scan: { files: {} },
    }
    const test = {
      number: 1,
      kind: 'toggle',
      key: '#alert',
      label: '알림 꺼짐',
      within: { attribute: 'data-order-id', value: 'ORDER-1' },
      steps: [
        { key: '#alert', label: '알림 꺼짐' },
        { key: '#alert', label: '알림 켜짐' },
      ],
    }
    const checks = checksFor(p, [f], [test])
    const node = { key: test.key, label: test.label, pressed: false, scoped: !moved }
    const service = {
      p,
      progress() {},
      async refresh() {},
      preview: {
        async probe(_, __, steps) {
          assert.deepEqual(
            steps.map((step) => step.scope),
            [test.within, test.within],
          )
          if (moved) throw Error('알림 꺼짐 버튼이 지정한 영역에 없어 누를 수 없어요.')
          throw Object.assign(Error('알림 켜짐 버튼을 찾지 못했어요.'), {
            start: { nodes: [node] },
            before: { nodes: [node] },
          })
        },
      },
    }
    const messages = []
    await runChecks(service, checks, new AbortController().signal, messages)
    assert.equal(f.status, 'failed')
    assert.match(messages.at(-1).text, moved ? /지정한 영역/ : /눌림 상태가 바뀌지/)
  }
})

test('chat · the same regression recipe distinguishes a changed start from a broken action', async (ctx) => {
  const { root } = fixture(ctx)
  for (const pressed of [true, false]) {
    const f = feature({
      screen: 's',
      files: [],
      title: '필터',
      condition: '준비를 누르면 6건이 표시된다',
      check: '준비를 누른 뒤 6건',
      status: 'check',
    })
    const p = {
      root,
      activity: [],
      features: [f],
      screens: [{ id: 's', kind: 'html' }],
      scan: { files: {} },
    }
    const t = {
      number: 1,
      kind: 'visible',
      key: '#result',
      label: '6건',
      steps: [{ key: '#ready', label: '준비' }],
    }
    const checks = checksFor(p, [f], [t])
    checks[0].regress = true
    const start = { nodes: [{ key: '#ready', label: '준비', pressed }] }
    const service = {
      p,
      progress() {},
      preview: {
        async probe() {
          return { start, before: start, nodes: start.nodes }
        },
      },
    }
    const messages = []
    await runChecks(service, checks, new AbortController().signal, messages, true, undefined, {
      screenBefore: new Map([['s', { nodes: [{ key: '#ready', pressed: false }] }]]),
    })
    assert.equal(f.status, pressed ? 'check' : 'failed')
    assert.match(messages.at(-1).text, pressed ? /시작 상태가 달라졌어요/ : /실패 1/)
  }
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
  for (const condition of [
    '음원 재생',
    '서버의 비 저장',
    '계정 로그인',
    '결제 처리',
    '저장된 기록이 0이면 비가 표시된다',
    '기록이 없으면 비를 저장한다',
  ]) {
    f.condition = condition
    assert.equal(recipe({}), null)
  }
  // Nothing stored is where every preview starts, so its text can be read without a click.
  f.condition = '저장된 기록과 세션 기록이 모두 없는 날은 비로 표시된다'
  assert.deepEqual(recipe({ steps: [] }), { ...test, steps: [] })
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
    assert.match(messages.at(-1).text, /확인 필요 1|중지/)
    // The reason is named, so the user is not left guessing why nothing was checked.
    if (scenario === 'missingAsset')
      assert.match(messages.at(-1).text, /열 수 없는 경로\(\/api\/items\)/)
  }
})

test('chat · a path the automated run already could not open does not block a pass, and never turns a miss into a failure', async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aide-chat-')))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const target = { key: '#pick', label: '추천' }
  const expected = { key: '#result', label: '비' }
  for (const scenario of ['shown', 'absent', 'other']) {
    const f = {
      id: '1',
      screen: 'home',
      title: '추천',
      condition: '추천을 누르면 비가 표시된다',
      check: '추천 후 비',
      status: 'check',
      version: 1,
      files: [],
      links: [],
      issues: [],
      messages: [],
      history: [],
    }
    const p = {
      root,
      features: [f],
      screens: [{ id: 'home', kind: 'html' }],
      scan: { files: {} },
      activity: [],
      automation: { unavailable: ['/api/rank'] },
    }
    const checks = checksFor(p, [f], [{ number: 1, kind: 'visible', steps: [target], ...expected }])
    const service = {
      p,
      progress() {},
      async refresh() {},
      preview: {
        async probe() {
          return {
            nodes: scenario === 'absent' ? [] : [expected],
            before: { nodes: [] },
            unavailable: scenario === 'other' ? ['/api/rank', '/api/items'] : ['/api/rank'],
          }
        },
      },
    }
    const messages = []
    await runChecks(service, checks, new AbortController().signal, messages, true)
    if (scenario === 'shown') {
      assert.equal(f.status, 'verified')
      assert.match(f.proof.note, /열 수 없는 경로 1개 제외/)
    } else {
      assert.equal(f.proof, undefined)
      assert.equal(f.status, 'check')
      assert.match(messages.at(-1).text, /통과 0 · 실패 0 · 확인 필요 1/)
      assert.match(messages.at(-1).text, /열 수 없는 경로/)
    }
  }
})

test('chat · a named unit test proves a condition only after the app runs it, and stays linked for later runs', async (t) => {
  const { root, write } = fixture(t)
  const head = "import test from 'node:test'\nimport assert from 'node:assert/strict'\n"
  write('index.html', '<script type="module" src="src/best.js"></script>')
  write('src/best.js', 'export const best = (a, b) => Math.max(a, b)')
  write('src/other.js', 'export const other = 1')
  const body = (name, expected) =>
    "test('" + name + "', () => {\n  assert.equal(best(3, 5), " + expected + ')\n})\n'
  const suite = (...tests) =>
    write('test/best.test.mjs', head + "import { best } from '../src/best.js'\n" + tests.join(''))
  suite(body('높은 점수를 남긴다', 5), body('틀린 기대', 4))
  write(
    'test/mocked.test.mjs',
    head +
      "import { best } from '../src/best.js'\nglobalThis.store = {}\ntest('전역을 바꾼다', () => {\n  assert.equal(best(1, 2), 2)\n})\n",
  )
  write(
    'test/unrelated.test.mjs',
    head +
      "import { other } from '../src/other.js'\ntest('다른 모듈', () => {\n  assert.equal(other, 1)\n})\n",
  )
  const p = projectFrom(root, await analyze(root))
  p.automation = {}
  const add = (title) => {
    const f = feature({ title, condition: title, screen: p.selected, files: ['src/best.js'] })
    f.status = 'check'
    p.features.push(f)
    return f
  }
  const [kept, wrong, mocked, unrelated, missing, external] = [
    '높은 점수 보존',
    '낮은 점수 무시',
    '전역 저장소 판독',
    '다른 규칙',
    '없는 테스트',
    '서버 순위 등록',
  ].map(add)
  const name = (number, file, name) => ({ number, file: 'test/' + file + '.test.mjs', name })
  const units = [
    name(1, 'best', '높은 점수를 남긴다'),
    name(2, 'best', '틀린 기대'),
    name(3, 'mocked', '전역을 바꾼다'),
    name(4, 'unrelated', '다른 모듈'),
    name(5, 'best', '없는 이름'),
    name(6, 'best', '높은 점수를 남긴다'),
  ]
  const checks = checksFor(p, p.features, [], false, units)
  assert.deepEqual(
    checks.map((c) => c.units.length),
    [1, 1, 1, 1, 1, 0],
  )
  assert.deepEqual(checksFor(p, [kept], [], false, [name(1, '../outside', 'x')])[0].units, [])
  const signal = new AbortController().signal
  const service = {
    p,
    progress() {},
    async refresh() {},
    preview: { probe: async () => assert.fail('no page to open') },
  }
  const messages = []
  await runChecks(service, checks, signal, messages, true)
  assert.equal(kept.status, 'verified')
  assert.equal(kept.proof.method, '격리 단위 테스트')
  assert.match(kept.proof.note, /best\.test\.mjs \d+행 · 높은 점수를 남긴다 \(통과\)/)
  assert.equal(kept.supplement.kind, 'unit')
  assert.ok(kept.files.includes('test/best.test.mjs'))
  assert.equal(wrong.status, 'failed')
  for (const f of [mocked, unrelated, missing, external]) {
    assert.equal(f.status, 'check', f.title)
    assert.ok(!f.proof)
    assert.equal(f.supplement, undefined)
  }
  const text = messages.at(-1).text
  assert.match(text, /통과 1 · 실패 1 · 확인 필요 4/)
  assert.match(text, /근거로 쓰지 못한 단위 테스트/)
  assert.match(text, /mocked\.test\.mjs · 모의 객체나 전역 객체/)

  // The automated run now owns the link: a broken test turns the condition around.
  suite(body('높은 점수를 남긴다', 4), body('틀린 기대', 4))
  applyScan(p, await analyze(root))
  await recheck(p, service.preview, { progress() {}, signal })
  assert.notEqual(kept.status, 'verified')
})

test('chat checks · a unit test can prove what a share card shows, but not that sharing works', () => {
  const units = [{ number: 1, file: 'card.test.mjs', name: '카드에 단계를 그린다' }]
  const linked = (title, condition) => {
    const f = feature({ title, condition, check: '', status: 'check' })
    return checksFor({ features: [f] }, [f], [], false, units)[0].units.length
  }
  assert.equal(linked('공유 카드에 도달 단계 표시', '공유 카드에 도달 단계가 표시된다'), 1)
  assert.equal(linked('공유용 이미지', '공유용 이미지에 봉지 수를 그린다'), 1)
  assert.equal(linked('결과 공유', '결과를 친구에게 공유한다'), 0)
  assert.equal(linked('공유 이미지 보내기', '공유 이미지 전송이 끝나면 완료를 표시한다'), 0)
  assert.equal(linked('로그인', '로그인하면 이름이 보인다'), 0)
})
