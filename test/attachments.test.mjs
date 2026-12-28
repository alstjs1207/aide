import test from 'node:test'
import assert from 'node:assert/strict'
import { describe, edit, insert, picksOf, removeBefore, segments } from '../src/attachments.mjs'
import { promptFor } from '../desktop/agent.mjs'
import { saveScreenPlan } from '../desktop/screen-plans.mjs'

const area = (index, label = '요소 ' + index, extra = {}) => ({
  pic: 'one',
  index,
  key: '#e' + index,
  label,
  box: [index / 100, 0.1, 0.005, 0.05],
  ...extra,
})
const names = (draft) => picksOf(draft).map((m) => m.area.label)

test('picked elements · each one enters the sentence at the caret and follows the text as it is edited', () => {
  let { draft, caret } = insert({ text: '' }, area(1, '구매'))
  assert.equal(draft.text, '@구매 ')
  assert.equal(caret, 4)
  draft = edit(draft, '@구매 버튼과 문구를 맞춰줘')
  // In the middle of a sentence it takes the spaces it needs and no more.
  ;({ draft, caret } = insert(draft, area(2, '무료 배송'), 8))
  assert.equal(draft.text, '@구매 버튼과 @무료 배송 문구를 맞춰줘')
  assert.equal(draft.text.slice(0, caret), '@구매 버튼과 @무료 배송 ')
  assert.deepEqual(names(draft), ['구매', '무료 배송'])
  // Typing before, between and after keeps both. Picking one again adds nothing.
  draft = edit(draft, '먼저 ' + draft.text)
  draft = edit(draft, draft.text + ' 부탁해')
  draft = edit(draft, draft.text.replace('버튼과', '버튼이랑'))
  assert.deepEqual(names(draft), ['구매', '무료 배송'])
  const again = insert(draft, area(1, '구매'))
  assert.equal(again.draft.text, draft.text)
  assert.equal(draft.text.slice(0, again.caret), '먼저 @구매')
  assert.deepEqual(
    segments(draft).map((s) => [s.text, !!s.area]),
    [
      ['먼저 ', false],
      ['@구매', true],
      [' 버튼이랑 ', false],
      ['@무료 배송', true],
      [' 문구를 맞춰줘 부탁해', false],
    ],
  )
  // A name that begins another name is still its own element.
  ;({ draft } = insert(draft, area(3, '구매하기')))
  assert.deepEqual(names(draft), ['구매', '무료 배송', '구매하기'])
  // Breaking a name leaves ordinary text. One Backspace behind a name removes all of it.
  const broken = edit(draft, draft.text.replace('@무료 배송', '@무료 송'))
  assert.deepEqual(names(broken), ['구매', '구매하기'])
  const cut = removeBefore(draft, draft.text.indexOf('@구매') + 3)
  assert.equal(cut.draft.text.startsWith('먼저  버튼이랑'), true)
  assert.deepEqual(names(cut.draft), ['무료 배송', '구매하기'])
  assert.equal(removeBefore(draft, 1), null)
  assert.deepEqual(names(edit(draft, '')), [])
  // Two points touched on one element are two places.
  const point = (x) => area(9, '지도 (' + x + ', 40)', { touchPoint: [x, 40] })
  const twice = insert(insert({ text: '' }, point(120)).draft, point(180)).draft
  assert.deepEqual(names(twice), ['지도 (120, 40)', '지도 (180, 40)'])
  assert.equal(insert(twice, point(120)).draft.text, twice.text)
  // There is no count to run into, and a long name is shortened in the sentence only.
  let many = { text: '' }
  for (let i = 0; i < 20; i++) many = insert(many, area(i)).draft
  assert.equal(picksOf(many).length, 20)
  const long = insert(
    { text: '' },
    area(1, '고객센터 운영 시간 안내와 반품 정책을 한 번에 확인하기'),
  ).draft
  assert.equal(long.text.length, 26)
  assert.equal(
    describe(picksOf(long)[0].area),
    '#e1 고객센터 운영 시간 안내와 반품 정책을 한 번에 확인하기',
  )
})

test('picked elements · the request lists each one with its name in the sentence, and a saved plan links all of them', () => {
  const s = {
    id: 'home',
    title: '홈',
    url: '/',
    file: 'index.html',
    pic: {
      nodes: [
        { key: '#buy', label: '구매' },
        { key: '#note', label: '무료 배송' },
        { key: '#etc', label: '기타' },
      ],
    },
  }
  const p = {
    name: 'shop',
    selected: 'home',
    screens: [s],
    features: [],
    scan: { files: {}, commits: [], todo: [] },
  }
  const boxes = [
    [0.1, 0.1, 0.2, 0.1],
    [0.1, 0.3, 0.2, 0.1],
  ]
  const context = (selection, box, mentions) => {
    const lines = promptFor(p, 'ask', '질문', null, selection, box, mentions).split('\n')
    return JSON.parse(lines.find((l) => l.startsWith('{"project"')))
  }
  const many = context(['#buy 구매', '#note 무료 배송'], boxes, ['@구매', '@무료 배송'])
  assert.deepEqual(many.selections, [
    { number: 1, mention: '@구매', element: '#buy 구매', box: boxes[0] },
    { number: 2, mention: '@무료 배송', element: '#note 무료 배송', box: boxes[1] },
  ])
  assert.equal(many.selection, undefined)
  const one = context('#buy 구매', boxes[0])
  assert.equal(one.selection, '#buy 구매')
  assert.deepEqual(one.selectionBox, boxes[0])
  assert.equal(one.selections, undefined)
  const note = saveScreenPlan(
    p,
    s,
    { title: '배송 안내', plan: '두 요소를 함께 바꾼다', layout: { items: [] } },
    ['#buy 구매', '#note 무료 배송'],
  )
  assert.deepEqual(note.elements, ['#buy', '#note'])
})
