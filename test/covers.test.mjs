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
test('coverage · a word shared with a proved part does not prove what the part is about', () => {
  const left = (text, phrases) => leftOver(text, phrases)
  assert.deepEqual(left('이름 옆 배지를 유지하며 이름을 표시한다', ['이름을 표시한다']), [
    '이름 옆 배지를 유지하며',
  ])
  assert.deepEqual(left('이름 옆 배지를 유지하며 이름을 표시한다', ['이름을 표시', '배지']), [])
  // A place, a moment and filler words are not what the part promises.
  assert.deepEqual(left('저장을 누르면 카드에 안내 문구를 표시한다', ['안내 문구']), [])
  assert.deepEqual(
    left('저장을 누르면 카드에 안내 문구를 표시한다', ['저장을 누르면', '카드에']).length,
    1,
  )
  // A number belongs to the promise, and the same thing twice needs the words that differ.
  assert.deepEqual(left('봉지 3개를 표시한다', ['봉지']), ['봉지 3개를 표시한다'])
  assert.deepEqual(left('현재 단계를 보여 주고 다음 단계를 보여 준다', ['현재 단계']), [
    '다음 단계를 보여 준다',
  ])
  assert.deepEqual(left('Show the score and keep the badge', ['the score']), ['keep the badge'])
  assert.deepEqual(left('화면이 표시된다', []), ['화면이 표시된다'])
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
