import { pageLimits } from './limits.mjs'

// What a text on a screen says apart from its numbers, and what a number in it is for. The
// automated check and the check asked for in a conversation read a screen by the same rules.
const number = /\d+(?:,\d{3})*(?:\.\d+)?/g
export const numbersIn = (text) =>
  (String(text || '').match(number) || []).map((n) => Number(n.replaceAll(',', '')))
// The same with the minus sign of a number that is below zero.
const signed = /(?:(?<=^|[\s([:~])[-\u2212])?\d+(?:,\d{3})*(?:\.\d+)?/gm
export const signedIn = (text) =>
  (String(text || '').match(signed) || []).map((n) =>
    Number(n.replaceAll(',', '').replace('\u2212', '-')),
  )
// The day of the week that belongs to a date: 12월 30일 (수).
const weekday = /(?<=\d일?\.?\s?\(?)[일월화수목금토](?=\)|요일)/g
const wordsIn = (text) =>
  String(text || '')
    .replace(weekday, '#')
    .replace(number, '#')
    .replace(/\s+/g, ' ')
    .trim()
export const sameWords = (a, b) => wordsIn(a) === wordsIn(b)

// "고객 123" names someone and "12:30" is a time: another number says the same thing about
// another day. Any other number is a result, so another one is another result.
const unit =
  /^\s?(?:원|점|개|건|명|회(?!차)|번(?!호|째)|배|장|권|곳|대(?![\p{L}])|%|퍼센트|포인트|p(?:t|oints?)?\b|k?g\b|k?m\b|items?\b|times?\b)/iu
const names = [
  new RegExp(pageLimits.moment, 'g'),
  // A-1001, v1.2, 010-1234-5678. Not x2, P100 or a score of 3-0.
  /(?<![\w-])(?!(?:KRW|USD|EUR|JPY|GBP|CNY|HP|MP|XP|x|P)[-\d]|(?:KRW|USD|EUR|JPY|GBP|CNY)\b)[A-Za-z]+[-_]?\d[\w.-]*|(?=[\d-]*\d{3})\d+(?:-\d+)+/gi,
  /(?:번호|#|(?<![a-z])id|(?<!\p{L})(?:제|no\.?|page|step|version|버전|단계|페이지|레벨|level))\s*[:#]?\s*\d+/giu,
  // 20261230 and the number of a parcel, but no sum
  /(?<!\d|(?:액|금|계|수|total)\s*:?\s*)\d{8,}(?!\d)/gi,
  /(?<!총\s?)\d+\s?(?:번째|번호|호(?!\p{L})|층|단계|페이지|쪽|회차|차시|학년)/gu,
]
// 고객 123 is one customer. 총 고객 120 is how many there are, and so are 회원 120 and 고객 0.
const several = String.raw`(?<!(?:총|전체|신규|누적|오늘|현재|남은|대기|방문|활성|가입|완료|월|달|일일|주간|total|new|all)\s?)`
const people = [
  new RegExp(several + String.raw`(?:고객|손님|guest)\s*#?\s*\d+`, 'gi'),
  new RegExp(
    several + String.raw`(?:회원|사용자|방문자|주문|예약|order|user)\s*(?:#\s*\d+|\d{4,})`,
    'gi',
  ),
]
export const dated = new RegExp(pageLimits.moment)
const spansOf = (list, text) =>
  list.flatMap((x) => [...text.matchAll(x)].map((m) => [m.index, m.index + m[0].length]))
// What each number of a text is: an amount, someone or the name of something.
const roles = (text) => {
  const [things, persons] = [spansOf(names, text), spansOf(people, text)]
  return [...text.matchAll(number)].map((m) => {
    const inside = (spans) => spans.some(([from, to]) => m.index >= from && m.index < to)
    // Nobody writes a name as 1,204.
    if (m[0].includes(',') || unit.test(text.slice(m.index + m[0].length))) return 'amount'
    return inside(things) ? 'name' : inside(persons) ? 'person' : 'amount'
  })
}

// How a text that is there compares with the one that was seen when the check was made.
// 'other' is another statement, 'number' the same words with an amount the condition does not
// settle, and 'same' covers numbers that only name something.
export function compareText(expected, seen, condition = '') {
  if (expected === seen) return 'same'
  if (!sameWords(expected, seen)) return 'other'
  const [was, now] = [numbersIn(expected), numbersIn(seen)]
  const stated = numbersIn(condition)
  const role = roles(expected)
  let result = 'same'
  for (const [i, value] of was.entries()) {
    if (now[i] === value) continue
    if (stated.includes(value)) return 'other'
    const other = String(now[i]).length !== String(value).length
    // Nothing is called 0, but it is what a count falls to.
    if (String(now[i]) === '0' && !dated.test(seen)) result = 'number'
    if (role[i] === 'amount' || (role[i] === 'person' && other)) result = 'number'
  }
  return result
}

// The same for the part of a long text that is not in its label. Only its fingerprint is kept.
export function compareRest(was, now) {
  if (was === now) return 'same'
  return was && now && was.split('.')[0] === now.split('.')[0] ? 'number' : 'other'
}

// The only number that moved between two readings of the same element.
export function movement(before, after, read = spelled) {
  // From 9천원 to 1만 1천원.
  const [from, to] = [read(before), read(after)]
  if (from === to || !sameWords(from, to)) return
  const [was, now] = [numbersIn(from), numbersIn(to)]
  const moved = now.flatMap((n, i) => (n === was[i] ? [] : [i]))
  if (moved.length !== 1) return
  const [i] = moved
  // Binary fractions would make 0.3 - 0.1 another amount than 0.2.
  return { by: Number(Math.abs(now[i] - was[i]).toFixed(6)), to: now[i], up: now[i] > was[i] }
}
// A clock moves by however long the check took.
const clock = /time|timer|clock|countdown|second|남은 ?시간|경과|\d:\d\d|\d\s?초/i
// Words for a change. The same letters also mean other things: 오늘, 첫 줄, 추가 버튼, 내려받기.
const done = String.raw`(?=\s*(?:된|되|돼|됩|됐|한다|한\s|하[고며면는여]|해|할|합|했|시(?=\s|$))|\s*(?:$|[.,)\n]))`
const up = String.raw`(?:증가|상승|적립|추가)${done}|(?<![오하그바마비])늘(?=[어었린려리립릴고며면는습지])|오르(?=[고며면는지])|오른(?=다|\s)|올라(?=간|가|갔|$|\s)|올린|올리(?=[고며면는])|더(?:하|해|한)(?=[고며면는\s다진지져졌집]|$)|높아(?=[지진져졌집])|쌓(?=[이인여였])`
const down = String.raw`(?:감소|차감|하락|할인|인하)${done}|(?<!(?:[첫한두세네]|번째)\s?)줄(?=어|었|인다|여|[고며면는습]|이[고며면])|내려(?=간|가|갔)|내린(?=다)|낮아(?=[지진져졌집])|빠지(?=[고며면는])|빠(?:진다|집니다)|빼(?=[고며면는])|뺀다|깎(?=[이인여는])`
// 1만 5천, 5천만, 3,000. In "5 만족", "3 만화 카페" and "3 천안점" the same letters start a word.
const counted = '원|명|개|회|점|건|장|권|번|대|배|곳|석|표|포인트|달러|엔(?!드)|위안|유로'
const joined = String.raw`(?:[억천백십]|만)+(?=[\s\d]|$|[^\p{L}]|[a-z]|${counted}|[을를이가은는의에로도과와여씩보쯤]|까지|부터|정도)`
const apart = String.raw`\s(?:[억천백십]|만)+(?=\s?\d|\s*$|\s?(?:원|명|달러)|\s(?:${counted}))`
const worth = String.raw`\d[\d,]*(?:\.\d+)?(?:(?:${joined}|${apart})(?:\s?\d[\d,]*(?:\.\d+)?)?)*`
const change = new RegExp(
  `(?:(${worth})\\s*([\\p{L}%]{0,6}?)\\s*(?:(?:만큼|씩)\\s*)?(?:더\\s*)?)?(?:(${up})|${down})`,
  'gu',
)
function valueOf(text) {
  const scale = { 억: 1e8, 만: 1e4, 천: 1e3, 백: 100, 십: 10 }
  let [total, part] = [0, 0]
  for (const [, digits, marks] of text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*([억만천백십]*)/g)) {
    let value = Number(digits.replaceAll(',', ''))
    for (const mark of marks)
      if (scale[mark] < 1e4) value *= scale[mark]
      else {
        total += (part + value) * scale[mark]
        part = value = 0
      }
    part += value
  }
  return total + part
}
// "1만 5천원" and "15,000원" are one amount.
export const spelled = (text) =>
  String(text).replace(new RegExp(worth, 'gu'), (found) =>
    /[억만천백]/.test(found) ? String(valueOf(found)) : found,
  )
const measure =
  /^(?:시간|분|초|일|주|개월|달|년|[KMGT]?B(?![a-z])|[ckm]?m(?![a-z])|k?g(?![a-z])|m?l(?![a-z]))/i
// What the number in front of "increases" is: by 100, to 100, or something that needs more than
// this sentence, as in "up to 100", "10%", "1 point per 1,000" and "1 hour" of a value in minutes.
function amountOf(digits, word, ahead, label) {
  if (/(?:최소|최대|약|대략|적어도|또는|이나|시간|분|[~/–-])\s*$/.test(ahead)) return {}
  if (/(?:당|(?<!때\s?|클릭|터치|번)마다|하나에)(?=\s)/.test(ahead.split(/(?:고|며|면)\s|[,.]/).at(-1)))
    return {}
  if (/^(?:%|퍼센트|프로|배)|(?:까지|이상|이하|이내|미만|초과|마다|부터|에서|단위|단위로)$/.test(word))
    return {}
  const measured = measure.exec(word)?.[0]
  if (measured && !label.includes(measured)) return {}
  const value = valueOf(digits)
  return /로$/.test(word) ? { to: value } : { by: value }
}
// "When one item is added" is what the action does, not what the condition promises.
const situation = (rest) =>
  /(?:(?<![화장정측표반전])면|(?:때|후|뒤|다음|시)에?)(?=\s|$)/.test(
    rest.split(/(?:고|며|지만)(?=\s|$)|[,.]/)[0],
  )
// "배송비 3,000원을 더한 13,000원" names a part of the amount that follows.
const sumsOf = (word, rest) =>
  /^\S*(?:된|진|한|뺀|인|른|린|든|난|운|간|[져해어여])\s/.test(word.slice(-1) + rest)
    ? numbersIn(spelled(rest))
    : []
function changes(condition, label = '') {
  const text = String(condition || '')
  return [...text.matchAll(change)].flatMap((m) => {
    const rest = text.slice(m.index + m[0].length)
    const amount = m[1] ? amountOf(m[1], m[2], text.slice(0, m.index), label) : {}
    // "Add one item and the sum grows" says what is done first as well.
    const when = situation(rest) || (m[0].endsWith('추가') && /^\s*하고/.test(rest))
    // "The list that grew" names a list. Only a verb that ends a statement says what happens.
    const firm = /^\s?\p{L}{0,4}?(?:다|고|며|음|함)?(?=$|[\s.,)])/u.exec(rest)?.[0]
    const states =
      firm !== undefined && (!firm.trim() || /(?:다|고|며|음|함)$/.test(firm) || /다$/.test(m[0]))
    return when || (amount.by ?? amount.to) !== undefined || states
      ? [{ ...amount, up: !!m[3], when, sums: sumsOf(m[0], rest) }]
      : []
  })
}

// "수량이 1 늘고 합계가 바뀐다" tells of two numbers. An amount of one says nothing about the other.
const amounts = String.raw`\d|합계|금액|가격|잔액|비용|점수|개수|수량|인원|총|[률율]|포인트`
const about = new RegExp(amounts + '|바뀌|바뀐|변경|갱신')
const results = (condition) =>
  String(condition)
    .split(/\n|[.,](?!\d)|(?<=[가-힣](?:고|며|면서))\s/)
    .map((part) => part.replace(/^.*(?:(?<![화장정측표반전])면|때|후|뒤)(?:에는|에|는)?\s/, '').trim())
    .filter((part) => /(?:다|고|며|면서|요|음|함)$/.test(part))
const twofold = (condition) => results(condition).filter((part) => about.test(part)).length > 1
const startOf = (x, up) => x.to - (up ? x.by : -x.by)
// Whether a number moved the way the condition says. Without an amount in the condition, the
// one seen when the check was made is what it is compared with, and a difference is a question.
export function compareMovement(rule, seen, condition = '', label = '') {
  const said = changes(condition, label)
  const stated = said.filter(
    (c) => !c.when && (rule.kind === undefined || c.up === (rule.kind === 'increase')),
  )
  const known = stated.filter((c) => c.by !== undefined || c.to !== undefined)
  const fits = (x) => known.filter((c) => (c.by === undefined ? c.to === x.to : c.by === x.by))
  // The whole is what this number shows, and the amount of the change is only a part of it.
  const goal = rule.by === undefined ? seen : rule
  if (!fits(goal).length && known.some((c) => c.sums.includes(goal.to)))
    return rule.by === undefined ? 'same' : compareStated(rule, seen, condition, said, label)
  if (known.length && (rule.by === undefined || known.length === stated.length || fits(rule).length)) {
    // "to 6,000" was seen from another start: this page holds other data.
    const own = rule.by === undefined ? known : fits(rule)
    const meant = own.length ? own : known
    // None of the amounts is that of this number.
    if (rule.by !== undefined && !own.length && twofold(condition))
      return compareStated(rule, seen, condition, said, label)
    if (fits(seen).some((c) => meant.includes(c))) return 'same'
    const moves = rule.by !== undefined && meant.every((c) => c.to !== undefined)
    return moves && startOf(seen, stated[0].up) !== startOf(rule, stated[0].up) ? 'number' : 'other'
  }
  return compareStated(rule, seen, condition, said, label)
}
// The same with the numbers of the condition that are no amounts of a change.
function compareStated(rule, seen, condition, said, label) {
  // A number of the action itself says nothing about the one that moved.
  const acts = said.filter((c) => c.when).map((c) => c.by)
  const numbers = [...numbersIn(condition), ...numbersIn(spelled(condition))].filter(
    (n) => !acts.includes(n),
  )
  if (rule.by !== undefined) {
    if (numbers.includes(rule.to) && seen.to !== rule.to) {
      const up = seen.up ?? rule.kind === 'increase'
      return startOf(seen, up) === startOf(rule, up) ? 'other' : 'number'
    }
    // From nothing to 100 the two are one number, and which one is meant stays open.
    if (numbers.includes(rule.by) && rule.by !== rule.to && seen.by !== rule.by) return 'other'
    if (seen.by !== rule.by && !clock.test(rule.key + ' ' + label)) return 'number'
  }
  return 'same'
}
// The better place is the smaller number.
const place = /\d\s*(?:위(?!\p{L}*험)|등(?!급))/u
const ranked = (condition, label) =>
  place.test(label) ||
  (/순위|랭킹|등수|\brank/i.test(condition) && !/\d\s*(?:원|점|개|명|회|%|포인트)/.test(label))
// A value that was on the page before the action, when only the condition says how it changes.
export function movedAsSaid(key, moved, condition, label = '') {
  const said = changes(condition, label).filter((c) => !c.when)
  const seen = ranked(condition, label) ? { ...moved, up: !moved.up } : moved
  // One number goes down and another one up: the sentence does not say which one this is.
  if (new Set(said.map((c) => c.up)).size !== 1) return 'number'
  if (said.every((c) => c.up !== seen.up))
    return twofold(condition) || seen !== moved ? 'number' : 'other'
  if (!said.some((c) => (c.by ?? c.to) !== undefined)) return 'number'
  return compareMovement({ key, kind: seen.up ? 'increase' : 'decrease' }, seen, condition, label)
}
// Whether a condition with an amount in it only speaks of the other direction.
export function movedAgainst(seen, condition, label = '') {
  if (ranked(condition, label)) return false
  const now = (text) => changes(text, label).filter((c) => !c.when)
  // Another result of the same sentence can be the one this number belongs to.
  const open = results(condition).some((part) => new RegExp(amounts).test(part) && !now(part).length)
  const said = now(condition)
  return (
    !(twofold(condition) && open) &&
    said.some((c) => (c.by ?? c.to) !== undefined) &&
    said.every((c) => c.up !== seen.up)
  )
}
