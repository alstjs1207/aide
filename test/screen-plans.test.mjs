import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixtures.mjs'
import { analyze, projectFrom } from '../desktop/analyze.mjs'
import { savePortable, restorePortable } from '../desktop/portable.mjs'
import { screenPlans } from '../desktop/screen-plans.mjs'
import { converse } from '../desktop/chat.mjs'

test('screen plans · restore validated bindings without messages, duplicates or draft across profiles', async (t) => {
  const files = fixture(t)
  files.write('index.html', '<title>메뉴</title>')
  const p = projectFrom(files.root, await analyze(files.root))
  const s = p.screens[0]
  s.chatDraft = { id: 'private-draft' }
  s.pic = {
    nodes: [
      { key: '#apples', label: '사과' },
      { key: '#pears', label: '배' },
      { key: 'button', label: '담기' },
      { key: 'button', label: '담기' },
    ],
  }
  const data = {
    action: 'record',
    title: '과일 가격',
    plan: '과일은 개당 천 원이다.',
    reply: 'private-answer',
    layout: { items: ['#pears', '담기', '없는 이름'] },
  }
  for (let i = 0; i < 2; i++) await converse({}, p, null, s, data, 'private-message', '#apples 사과')
  assert.deepEqual(s.chatDraft, { id: 'private-draft' })
  assert.equal(p.screenPlans.length, 1)
  assert.deepEqual(p.screenPlans[0].elements, ['#apples', '#pears'])
  savePortable(p)
  assert.ok(!p.portable.warning)
  const ref = JSON.parse(files.read('.aide/history/' + p.id + '.json')).refs.planning
  assert.doesNotMatch(files.read('.aide/planning/' + ref + '.json'), /private-|screenId/)
  const other = projectFrom(files.root, await analyze(files.root))
  assert.equal(restorePortable(other), true)
  const [restored] = screenPlans(other, other.screens[0])
  assert.equal(restored.plan, data.plan)
  assert.deepEqual(restored.elements, p.screenPlans[0].elements)
})

test('screen plans · empty or echoed save instructions do not report success or change the draft', async () => {
  const s = { id: 'one', chatDraft: { title: '추가 항목' } }
  const p = { features: [], screens: [s] }
  const query = '기획에 반영해줘'
  for (const plan of ['', query, undefined]) {
    await converse({}, p, null, s, { action: 'answer', reply: '저장했어요', plan }, query, '')
    assert.match(s.messages.at(-1).text, /저장하지 않았어요/)
  }
  assert.deepEqual(s.chatDraft, { title: '추가 항목' })
  assert.equal(p.screenPlans, undefined)
  assert.ok(!s.messages.some((m) => m.text === '저장했어요'))
})

test('screen plans · explicitly scoped Markdown only, with distinct screens even on the same route', async (t) => {
  const { write, root } = fixture(t)
  const first = { title: '목록', url: '/' },
    second = { title: '결제', url: '/' }
  const p = { screens: [first, second], scan: {}, root }
  write(
    '.aide/planning/options.md',
    '# 단계별 속도\n\n화면 · 목록\n\n## 빠른 단계\n관련 요소 · 빠른 단계 | 속도 변경\n\n3배속\n\n## 기타\n연결하지 않음',
  )
  write(
    '.aide/planning/unrelated.md',
    '# 별도 문서\n\n## 빠른 단계\n관련 요소 · 빠른 단계\n\n또 다른 내용',
  )
  assert.deepEqual(screenPlans(p, second), [])
  const notes = screenPlans(p, first)
  assert.equal(notes.length, 1)
  assert.deepEqual(notes[0].elements, ['빠른 단계', '속도 변경'])
  assert.equal(notes[0].plan, '3배속')
  p.screens.push({ ...first })
  assert.deepEqual(screenPlans(p, first), [])
})

test('conversation · a new condition is registered while another one is selected, a repeated one is not', async (t) => {
  const files = fixture(t)
  files.write('index.html', '<title>메뉴</title>')
  const p = projectFrom(files.root, await analyze(files.root))
  const s = p.screens[0]
  const { feature } = await import('../desktop/analyze.mjs')
  const add = (p, v) => {
    const f = feature({ ...v, files: v.files || [] })
    p.features.push(f)
    return f
  }
  const f = add(p, { title: '저장', condition: '저장할 수 있다', screen: s.id })
  p.focus = f.id
  const draft = (s.chatDraft = { id: 'draft', title: '다른 초안', criteria: [], layout: {} })
  const service = { p, proposals: new Map() }
  const ask = (criteria) =>
    converse(
      service,
      p,
      f,
      s,
      { action: 'register', reply: '', title: '빈 이름', plan: '', criteria, tests: [], units: [] },
      '이 내용도 완료 조건으로 등록하고 검증해 줘',
      '',
      'OpenAI',
      new AbortController().signal,
      add,
    )
  const next = { title: '빈 이름', condition: '이름이 비면 안내를 표시한다', check: '이름 없이 저장' }
  await ask([{ title: '저장', condition: '저장할 수 있다', check: '' }, next])
  assert.equal(p.features.length, 2)
  assert.equal(p.features[1].condition, next.condition)
  assert.equal(p.focus, p.features[1].id)
  assert.match(p.features[1].messages.at(-1).text, /1개를 등록했어요/)
  assert.equal(p.features[1].messages[0].who, 'user')
  assert.equal(s.chatDraft, draft)
  await ask([next])
  assert.equal(p.features.length, 2)
  assert.match(f.messages.at(-1).text, /이미 등록된 조건/)
})
