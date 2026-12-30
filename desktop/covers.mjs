import { canonical } from './planned.mjs'

// A check can prove one part of a condition and say nothing about the rest: a test that reads
// the text on a card passes with the background gone. So a check names the words of the
// condition it proves, and the condition counts as confirmed only when no part is left.
const separators =
  /[,.;·\n]|\s(?:및|그리고|또는|또한|and|or)\s|(?<=[가-힣])(?:와|과)\s|(?<=[가-힣](?:고|며|면서))\s/i
// These say nothing of their own once the rest of a part is gone.
const filler =
  /^(?:표시|보이|보인|보여|나타|나오|나온|된다|되고|되며|돼|한다|하고|하며|있다|있고|있는|없다|그대로|함께|기존|모두|각각|유지|화면|이때|실제|해당|the|is|are|and|with|shown|stays?|keeps?)/i
const wordsOf = (text) =>
  text.split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 1 && !filler.test(word))
// How something looks is not in a text or a number a unit test compares.
const appearance =
  /배경|스타일|색(?:상|깔|감|이|을|은|으로)|모양|모습|글꼴|서체|픽셀|디자인|레이아웃|정렬|여백|그림자|테두리|background|style|colou?r|font|layout|shadow|border/i
const drawn = /배지|이미지|그림|아이콘|위치|크기|badge|image|icon|position|size/i
export const keeps = /유지|그대로|바뀌지|달라지지|변하지|깨지지|keep|stay|unchanged/i
export const looks = (text) => appearance.test(text) || (drawn.test(text) && keeps.test(text))

const line = (text) =>
  String(text || '')
    .replace(/\s+/g, ' ')
    .replace(/;$/, '')
    .trim()
// The parts of the condition nothing has proved, and the phrases that were.
export function leftOver(condition, phrases) {
  const parts = condition.split(separators).filter((part) => part && wordsOf(part).length)
  const proved = phrases.map(canonical).filter((text) => text && canonical(condition).includes(text))
  const said = (part, text) =>
    canonical(part).includes(text) ||
    text.includes(canonical(part)) ||
    wordsOf(part).some((word) => text.includes(canonical(word)))
  return parts.filter((part) => !proved.some((text) => said(part, text))).map((part) => part.trim())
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
