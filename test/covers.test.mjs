import assert from 'node:assert/strict'
import test from 'node:test'
import { leftOver, looks, provedByScreen, provedByUnits } from '../desktop/covers.mjs'

const condition = '공유 카드에 도달 단계를 표시하고 배경과 봉지 수는 그대로 유지한다'
test('coverage · a condition is confirmed only when no part of it is left', () => {
  assert.deepEqual(leftOver('카드에 도달 단계를 표시한다', ['도달 단계를 표시한다']), [])
  const rest = leftOver(condition, ['도달 단계를 표시'])
  assert.ok(rest.length && rest.join(' ').includes('배경') && rest.join(' ').includes('봉지'))
  assert.ok(leftOver(condition, []).length >= 2)
  // Words that are not in the condition prove nothing about it.
  assert.deepEqual(leftOver('카드에 도달 단계를 표시한다', ['점수를 저장한다']).length, 1)
})
test('coverage · a phrase counts only with an assertion that is in the test that passed', () => {
  const cases = [{ lines: ["assert.equal(label(2), '2단계');"] }]
  const named = (text, assertion) => provedByUnits([{ text, assert: assertion }], cases)
  assert.deepEqual(named('도달 단계', "assert.equal(label(2), '2단계')"), ['도달 단계'])
  assert.deepEqual(named('도달 단계', 'assert.ok(true)'), [])
  // A unit test compares values. It does not see a background, a color or a layout.
  assert.deepEqual(named('배경', "assert.equal(label(2), '2단계')"), [])
  assert.ok(looks('배지 이미지를 유지한다') && !looks('이미지를 저장한다'))
})
test('coverage · a label on the screen proves the part that names it', () => {
  const seen = (covers) =>
    provedByScreen('기록을 누르면 2단계와 봉지 3개가 보인다', {
      kind: 'visible',
      label: '2단계',
      steps: [{ label: '기록' }],
      covers,
    })
  assert.deepEqual(seen(['2단계', '봉지 3개']), ['2단계'])
})
