import { canonical } from './planned.mjs'
import { numbersIn, spelled } from './readings.mjs'

// A check can prove one part of a condition and say nothing about the rest: a test that reads
// the text on a card passes with the background gone. So a check names the words of the
// condition it proves, and the condition counts as confirmed only when no part is left.
// A comma or a point inside a number separates nothing: 3,000 and 3.5.
const separators =
  /[,.](?!\d)|(?<!\d)[,.]|[;·\n]|\s(?:및|그리고|또는|또한|and|or)\s|(?<=[가-힣])(?:와|과)\s|(?<=[가-힣](?:고|며|면서))\s/i
// These say nothing of their own once the rest of a part is gone.
const filler =
  /^(?:표시|보이|보인|보여|나타|나오|나온|된다|되고|되며|돼|한다|하고|하며|있다|있고|있는|없다|그대로|함께|기존|모두|각각|유지|화면|이때|실제|해당|문구|글자|텍스트|내용|show|display|appear|keep|stay)|^(?:주고|주며|준다|the|an|is|are|and|with|to|of|in|on)$/i
// When something happens is where the part starts from, not what it promises.
const situation = /^.*(?:(?<![화장정측표반전])면|때|후|뒤)(?:에는|에|는)?(?=\s|$)/
const particle =
  /(?:에서는|에서|에게|에는|으로|까지|부터|처럼|마다|을|를|이|가|은|는|도|와|과|만|의|에|로)$/
const subject = /(?:을|를|이|가|은|는|도|와|과|만)$/
const place = /(?:에서는|에서|에게|에는|에)$/
const stem = (word) =>
  /[가-힣](?:다|고|며|면서)$/.test(word) && word.length > 2
    ? word.slice(0, 2)
    : word.replace(particle, '') || word
const wordsOf = (text) =>
  text
    .replace(/(?<=\d),(?=\d{3}(?!\d))/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => (word.length > 1 || /\d/.test(word)) && !filler.test(word))
// How something looks is not in a text or a number a unit test compares.
const appearance =
  /배경|스타일|색(?:상|깔|감|이|을|은|으로)|모양|모습|글꼴|서체|픽셀|디자인|레이아웃|정렬|여백|그림자|테두리|background|style|colou?r|font|layout|shadow|border/i
const drawn = /배지|이미지|그림|아이콘|위치|크기|badge|image|icon|position|size/i
export const keeps = /유지|그대로|바뀌지|달라지지|변하지|깨지지|keep|stay|unchanged/i
export const looks = (text) => appearance.test(text) || (drawn.test(text) && keeps.test(text))

// What happens on an action is shown only by doing it: a test of the function behind a button
// passes while nothing calls it.
export const acted =
  /클릭|누르|눌러|눌렀|탭하|드래그|끌어|끌면|끌고|끌 때|스와이프|키보드|방향키|Esc(?:ape)?\b|Enter\b|호버|포커스|초점|스크롤|켜고|끄고|켜거나|켜진다|꺼진다|토글(?:하|을 (?:켜|끄))|선택하면|선택 시|\b(?:click|press|drag|swipe|hover|scroll|toggl(?:es|ed|ing))/i

// A click does not prove typing, dragging, keyboard or pointer behavior. Only an explicit
// sample search step can cover its input, and the other interactions still need their own observations.
export const beyondClicks =
  /(?:입력|작성|기입)(?:한|했|하고|하면|하여|해)|(?:적어|써) ?(?:두|둔|놓)|드래그|끌어|끌면|끌고|드롭|떨구|스와이프|쓸어|키보드|방향키|Esc(?:ape)?\b|Enter\b|호버|마우스를 올|포커스|초점|스크롤|잘림|잘리지|뷰포트|화면 밖|\b(?:typed|typing|drag|drop|swipe|hover|scroll|keyboard|clipp(?:ed|ing)|viewport)/i

export const requiresBrowser = (text) => beyondClicks.test(text)

const line = (text) =>
  String(text || '')
    .replace(/\s+/g, ' ')
    .replace(/;$/, '')
    .trim()
// The words of a part a check has to speak of: what is shown or done and every number.
// "The badge next to the name" is about the badge, so the name alone does not prove it.
function needed(part, others) {
  const words = wordsOf(part.replace(situation, ''))
  const main = words.filter((word) => subject.test(word) || /\d/.test(word))
  const said = main.length ? main : words.filter((word) => !place.test(word))
  const chosen = said.length ? said : words
  // The same thing in two parts is told apart by the words around it.
  const shared = chosen.every((word) => others.some((other) => other.includes(stem(word))))
  return shared ? words.filter((word) => !place.test(word) || chosen.includes(word)) : chosen
}
const claimsOf = (condition) =>
  condition.split(separators).filter((part) => part && wordsOf(part.replace(situation, '')).length)
// The parts of the condition nothing has proved.
export function leftOver(condition, phrases, canCover = () => true) {
  const proved = phrases.map(canonical).filter((text) => text && canonical(condition).includes(text))
  const words = phrases.filter((text) => proved.includes(canonical(text))).flatMap(wordsOf)
  const known = new Set(words.flatMap((word) => [word, stem(word)]))
  const claims = claimsOf(condition)
  // A sentence of filler words alone still promises something.
  if (!claims.length) return proved.includes(canonical(condition)) ? [] : [condition.trim()]
  return claims
    .filter((part, i) => {
      if (!canCover(part)) return true
      if (proved.some((text) => text.includes(canonical(part)))) return false
      const others = claims.filter((_, k) => k !== i)
      return !needed(part, others).every((word) => {
        const base = stem(word)
        return (
          known.has(base) || (base.length > 1 && proved.some((text) => text.includes(canonical(base))))
        )
      })
    })
    .map((part) => part.trim())
}
// The phrase has to come with an assertion that is really in the test that passed.
// `old` holds the tests that already passed before the change: they prove only what stays.
export const provedByUnits = (covers, cases, old = []) =>
  covers
    .filter(({ text, assert }) =>
      cases.some(
        (c) => (!old.includes(c) || keeps.test(text)) && c.lines?.some((l) => line(l) === line(assert)),
      ),
    )
    .map((c) => c.text)
    .filter((text) => !looks(text))
// A label on the screen proves the part that names it.
export function provedByScreen(condition, test) {
  const named = canonical(condition).includes(canonical(test.label))
  const labels = [test.label, ...test.steps.map((s) => s.label)].map(canonical)
  return (test.covers || []).filter(
    (text) =>
      !looks(text) &&
      (test.kind !== 'visible' || !named || labels.some((label) => canonical(text).includes(label))),
  )
}

// A replayed action shows a state, a text or a number that moved. It cannot show that something
// stayed, how it looks, or a number that none of the observations has.
function provedByReplay(condition, { covers, rules, steps, precise, scaled }) {
  return covers
    .filter(({ text, rule }) => {
      const seen = rules[rule]
      if (!seen || looks(text) || keeps.test(text)) return false
      const shown = [seen.value, seen.shown, seen.by, seen.to, seen.key, ...steps.map((s) => s.label)]
      // The page and the condition may each write 5천원 or 5,000원. Checks made by 1.27.0 kept
      // the 5 alone.
      const plain = precise && !scaled && seen.by !== undefined
      const reads = [spelled, ...(plain ? [String] : [])]
      const proved = (read) => {
        const known = shown.flatMap((x) => numbersIn(read(x ?? '')))
        return numbersIn(read(text)).every((n) => known.includes(n))
      }
      if (!reads.some(proved)) return false
      const named = seen.kind === 'text' && canonical(condition).includes(canonical(seen.value))
      return !named || canonical(text).includes(canonical(seen.value))
    })
    .map((c) => c.text)
}
// The app itself decides what these two checks prove: a picture behind the links on the page,
// and the rows of a public list next to the rows on the screen.
const pictured =
  /PNG|이미지|그림|사진|카드|결과|다운로드|내려받|저장|생성|만들|링크|버튼|파일|download|image|link/i
const listed =
  /목록|조회|순위|랭킹|리스트|응답|API|공개|로컬|데이터|일치|이름|제목|점수|항목|상품|rank|list|item/i
export const opens =
  /열기|새 ?탭|새 ?창|(?:^|[\s‘'"])(?:열(?:고|며|수|린|릴|리|어|람)|연다|열 수)|\bopen/i
const alike = /같은|같다|동일|똑같|두 (?:링크|버튼)|\bsame\b/i
function leftByDownload(condition, links = []) {
  const words = condition.split(/[\s,.;·]+/).filter((word) => pictured.test(word) || opens.test(word))
  const rest = leftOver(condition, words)
  const opened = links.some((x) => x.opens && x.same)
  const both = links.length > 1 && links.every((x) => x.same)
  return claimsOf(condition)
    .map((part) => part.trim())
    .filter((part) => {
      const said = part.replace(situation, '')
      return rest.includes(part) || (opens.test(said) && !opened) || (alike.test(said) && !both)
    })
}
const leftByList = (condition) =>
  leftOver(
    condition,
    condition.split(/[\s,.;·]+/).filter((word) => listed.test(word)),
  )
// What is left of a condition after its own automated check passed. A test the user linked to
// the sentence, or one the app wrote the sentence for, speaks for all of it.
export function leftByTest({ condition, autoTest, supplement: s }, { units, links } = {}) {
  if (autoTest) return autoTest.covers ? leftOver(condition, provedByReplay(condition, autoTest)) : []
  if (s.kind === 'unit' && requiresBrowser(condition)) return ['브라우저에서 조작하거나 확인한 결과']
  if (s.whole) return []
  if (s.kind === 'download') return leftByDownload(condition, links)
  if (s.kind === 'list') return leftByList(condition)
  const covers = (s.cases || [s]).map((c) => c.covers)
  return covers.every(Boolean) ? leftOver(condition, provedByUnits(covers.flat(), units)) : []
}
export const leftNote = (how, rest) =>
  how + '는 통과했지만 이 내용까지는 확인하지 못했어요. 남은 내용: ' + rest.join(', ') + '.'
