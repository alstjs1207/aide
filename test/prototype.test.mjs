import test from 'node:test'
import assert from 'node:assert/strict'
import { designData, prototypeFor, destination } from '../desktop/prototype.mjs'
test('prototype · source fallback preserves named topics even without AI output', () => {
  const page = prototypeFor({
    label: '통계',
    type: '메뉴',
    kind: 'button',
    text: '통계 메뉴 추가. 클릭하면 이번 달의 일별 매출, 취소 내역과 주문 건수를 확인한다.\n',
  })
  assert.equal(page.kind, 'page')
  assert.deepEqual(
    page.sections.map((s) => s.title),
    ['일별 매출', '취소 내역', '주문 건수'],
  )
  assert.equal(destination({ text: '버튼 클릭 시 모달', kind: 'button' }), 'modal')
  assert.equal(destination({ text: '새 영역', kind: 'card' }), 'section')
})
test('prototype · only inert bounded design fields survive, and a page remains a page', () => {
  const section = {
    title: '요약',
    description: '요약',
    format: 'table',
    items: Array(20).fill({
      name: '항목',
      detail: 'x'.repeat(300),
      tag: '예시',
      href: 'file:///tmp/document',
    }),
  }
  const data = { kind: 'modal', sections: [section, section], html: '<button>' }
  const design = designData(data)
  assert.equal(design.sections.length, 1)
  assert.equal(design.sections[0].items.length, 8)
  assert.equal(design.sections[0].items[0].detail.length, 150)
  assert.doesNotMatch(JSON.stringify(design), /file:|button/)
  assert.equal(designData({ ...data, kind: 'script' }), undefined)
  assert.equal(prototypeFor({ type: '메뉴', text: '분석 화면' }, data, 'codex').kind, 'page')
})
