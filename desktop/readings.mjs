// What a text on a screen says apart from its numbers, and what a number in it is for. The
// automated check and the check asked for in a conversation read a screen by the same rules.
const number = /\d+(?:,\d{3})*(?:\.\d+)?/g
export const numbersIn = (text) =>
  (String(text || '').match(number) || []).map((n) => Number(n.replaceAll(',', '')))
const wordsIn = (text) =>
  String(text || '')
    .replace(number, '#')
    .replace(/\s+/g, ' ')
    .trim()
export const sameWords = (a, b) => wordsIn(a) === wordsIn(b)

// "고객 123" names someone and "12:30" is a time: another number says the same thing about
// another day. "100포인트" and "₩3,000" are amounts, so another number is another result.
const unit =
  /^\s?(?:원|점|개|건|명|회|번(?!호)|배|장|권|곳|대(?![\p{L}])|%|퍼센트|포인트|p(?:t|oints?)?\b|k?g\b|k?m\b|items?\b|times?\b)/iu
const amounts = (text) =>
  [...String(text || '').matchAll(number)].map(
    (m) => unit.test(text.slice(m.index + m[0].length)) || /[₩$€¥+−-]\s?$/.test(text.slice(0, m.index)),
  )

// How a text that is there compares with the one that was seen when the check was made.
// 'other' is another statement, 'number' the same words with an amount the condition does not
// settle, and 'same' covers numbers that only name something.
export function compareText(expected, seen, condition = '') {
  if (expected === seen) return 'same'
  if (!sameWords(expected, seen)) return 'other'
  const [was, now] = [numbersIn(expected), numbersIn(seen)]
  const stated = numbersIn(condition)
  const role = amounts(expected)
  let result = 'same'
  for (const [i, value] of was.entries()) {
    if (now[i] === value) continue
    if (stated.includes(value)) return 'other'
    if (role[i] || !wordsIn(expected).replace(/[^\p{L}]/gu, '')) result = 'number'
  }
  return result
}

// The only number that moved between two readings of the same element.
export function movement(before, after) {
  if (before === after || !sameWords(before, after)) return
  const [was, now] = [numbersIn(before), numbersIn(after)]
  const moved = now.flatMap((n, i) => (n === was[i] ? [] : [i]))
  if (moved.length !== 1) return
  const [i] = moved
  // Binary fractions would make 0.3 - 0.1 another amount than 0.2.
  return { by: Number(Math.abs(now[i] - was[i]).toFixed(6)), to: now[i], up: now[i] > was[i] }
}
// A clock moves by however long the check took.
const clock = /time|timer|clock|countdown|second|남은 ?시간|경과|\d:\d\d|\d\s?초/i
const change =
  /(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:\p{L}{1,4}|%)?\s*(?:만큼|씩)?\s*(?:더\s*)?(?:증가|감소|늘|줄|오르|올라|올린|내려|내린|적립|차감|추가|더하|더해|빼|깎|쌓)/gu
export const statedAmounts = (text) =>
  [...String(text || '').matchAll(change)].map((m) => Number(m[1].replaceAll(',', '')))

// Whether a number moved the way the condition says. Without an amount in the condition, the
// one seen when the check was made is what it is compared with, and a difference is a question.
export function compareMovement(rule, seen, condition = '', label = '') {
  const stated = statedAmounts(condition)
  if (stated.length) return stated.includes(seen.by) ? 'same' : 'other'
  const numbers = numbersIn(condition)
  if (rule.by !== undefined) {
    if (numbers.includes(rule.to) && seen.to !== rule.to) return 'other'
    if (numbers.includes(rule.by) && seen.by !== rule.by) return 'other'
    if (seen.by !== rule.by && !clock.test(rule.key + ' ' + label)) return 'number'
  }
  return 'same'
}
