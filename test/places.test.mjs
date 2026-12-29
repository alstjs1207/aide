import test from 'node:test'
import assert from 'node:assert/strict'
import { documentList, placeContext, readPlaces, withoutMarks } from '../desktop/places.mjs'
import { findPlaces, locateElement, trailOf } from '../desktop/place-targets.mjs'
import { promptFor } from '../desktop/agent.mjs'

const node = (key, label, tag = 'button') => ({ key, label, tag, box: [0, 0, 10, 10] })
const project = () => ({
  id: 'p',
  name: '고양이',
  selected: 's1',
  screens: [
    {
      id: 's1',
      title: '홈',
      url: '/',
      pic: { w: 100, h: 100, nodes: [node('#start', '간식 작전 시작')] },
    },
    {
      id: 's2',
      title: '고양이 선택',
      url: '/',
      pic: {
        w: 100,
        h: 100,
        nodes: [
          node('#best', '아직 기록 없음', 'p'),
          node('button', '닫기'),
          node('#who', '이름', 'input'),
        ],
      },
    },
  ],
  features: Array.from({ length: 46 }, (_, i) => ({
    id: 'f' + (i + 1),
    screen: 's2',
    title: '조건 이름 ' + (i + 1),
    condition: '조건 ' + (i + 1),
  })),
  screenPlans: [
    { id: 'n1', screen: '고양이 선택', title: '최고 점수 기준', plan: '…' },
    { id: 'n2', screen: '홈', title: '소리 설정', plan: '…', sources: [] },
  ],
  scan: { files: { 'src/a.js': { type: 'code' }, 'a.png': { type: 'asset' } }, todo: [], commits: [] },
})
const docs = documentList({ planning: [{ file: 'plan.md', title: '제품 방향' }], policies: [] })
const words = (r) => r.places.map(({ start, end, to }) => [r.text.slice(start, end), to])

test('places · marks become words that keep a stable identity', () => {
  const r = readPlaces(
    project(),
    '[[S2.1|최고 점수]]는 [[S2|고양이 선택 화면]]에 있고 [[N1|기준]], [[N2|소리]], [[D1|문서]], [[M2|기능 맵]], [[T3|목표]], [[P4|명세]], [[F:src/a.js|코드]], [[C41~46|완료 조건 6개]]를 보세요.',
    docs,
  )
  assert.equal(
    r.text,
    '최고 점수는 고양이 선택 화면에 있고 기준, 소리, 문서, 기능 맵, 목표, 명세, 코드, 완료 조건 6개를 보세요.',
  )
  assert.deepEqual(words(r), [
    ['최고 점수', { kind: 'element', id: 's2', key: '#best', name: '아직 기록 없음' }],
    ['고양이 선택 화면', { kind: 'screen', id: 's2' }],
    ['기준', { kind: 'note', id: 'n1' }],
    ['소리', { kind: 'note', id: 'n2' }],
    ['문서', { kind: 'document', file: 'plan.md', section: '서비스 기획', name: '제품 방향' }],
    ['기능 맵', { kind: 'map', id: 's2' }],
    ['목표', { kind: 'goal', id: 'f3' }],
    ['명세', { kind: 'spec', id: 'f4' }],
    ['코드', { kind: 'file', file: 'src/a.js' }],
    ['완료 조건 6개', { kind: 'conditions', ids: ['f41', 'f42', 'f43', 'f44', 'f45', 'f46'] }],
  ])
  const p = project()
  assert.equal(trailOf(p, { kind: 'note', id: 'n2' }), '기획·정책 › 운영 정책 › 소리 설정')
  assert.ok(!trailOf(p, { kind: 'condition', id: 'gone' }))
  assert.ok(!trailOf(p, { kind: 'file', file: 'gone.js' }))
})

test('places · a mark the project cannot back leaves only its words, and a torn one disappears', () => {
  const r = readPlaces(
    project(),
    '[[C99|없는 조건]] [[S9|없는 곳]] [[F:../x|파일]] [[F:a.png|그림]] [[C2]] 끝 [[S1|홈',
  )
  assert.equal(r.text, '없는 조건 없는 곳 파일 그림 조건 이름 2 끝 ')
  assert.deepEqual(words(r), [['조건 이름 2', { kind: 'condition', id: 'f2' }]])
  assert.equal(withoutMarks('[[S1|홈]]에서 배열 [[1,2],[3]]'), '홈에서 배열 [[1,2],[3]]')
})

test('places · separate conditions share one mark, without the ones that do not exist', () => {
  const read = (text) => words(readPlaces(project(), text))
  assert.deepEqual(read('[[C3,5, C9~11|로그인 조건]]'), [
    ['로그인 조건', { kind: 'conditions', ids: ['f3', 'f5', 'f9', 'f10', 'f11'] }],
  ])
  assert.deepEqual(read('[[C3,3,99|조건]]'), [['조건', { kind: 'condition', id: 'f3' }]])
  assert.deepEqual(read('[[C98,99|조건]] [[S1,2|화면]]'), [])
})

test('places · condition numbers and exact names are linked without marks, counts are not', () => {
  const p = project()
  const find = (text) =>
    findPlaces(p, text).map(({ start, end, to }) => [text.slice(start, end), to.kind])
  // The sentence that prompted this change.
  assert.deepEqual(
    find(
      '홈에서 ‘간식 작전 시작’을 누르면 고양이 선택 화면에서 확인할 수 있어요. 관련 기획과 완료 조건은 41~46번에서 확인할 수 있어요.',
    ),
    [
      ['간식 작전 시작', 'element'],
      ['고양이 선택 화면', 'screen'],
      ['41~46번', 'conditions'],
    ],
  )
  assert.deepEqual(find('완료 조건 41번을 보세요'), [['41번', 'condition']])
  for (const text of [
    '버튼을 3번 누르면 조건을 통과해요',
    '조건은 3~5번 반복해 확인해요',
    '완료 조건은 3번째 항목이에요',
    '조건 41~99번',
    '‘닫기나 이름이 없는 것’',
  ])
    assert.deepEqual(find(text), [], text)
})

test('places · an element is found again after a new capture, or reported as moved', () => {
  const to = { key: '#best', name: '아직 기록 없음' }
  const page = (...nodes) => ({ pic: { nodes } })
  assert.equal(locateElement(page(node('p', '다른'), node('#best', '내 최고 10점')), to), 1)
  assert.equal(locateElement(page(node('p', '아직 기록 없음')), to), 0)
  assert.equal(locateElement(page(node('p', '아직 기록 없음'), node('b', '아직 기록 없음')), to), -1)
  assert.equal(locateElement({}, to), -1)
})

test('places · the request lists numbered places, the latest work and no typed fields', () => {
  const p = project()
  const context = placeContext(p, { docs, recent: ['f41', 'f46', 'gone'] }, true)
  assert.deepEqual(context.recentlyImplemented, [41, 46])
  assert.deepEqual(context.screens[1].elements, [
    [1, '#best', '아직 기록 없음'],
    [2, 'button', '닫기'],
  ])
  // The second one has no current source: its place is offered apart, without its text.
  assert.deepEqual(context.notes, [[1, '서비스 기획', '고양이 선택', '최고 점수 기준']])
  assert.deepEqual(context.notesToRecheck, [[2, '운영 정책', '홈', '소리 설정']])
  assert.deepEqual(context.documents, [[1, '서비스 기획', '제품 방향']])
  assert.match(promptFor(p, 'ask', '어디야?', null, ''), /"places":\{"screens"/)
  assert.doesNotMatch(promptFor(p, 'plan', '목표', null, ''), /"places"/)
})
