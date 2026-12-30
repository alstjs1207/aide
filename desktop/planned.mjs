// Only explicit additions are plans. Ordinary QA tasks, examples, removals and
// completed checkboxes must not create controls or implementation evidence.
const lettersOnly = (value) =>
  String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
// Marks and spaces do not change what a sentence says, except next to a number: 1~200 is not
// 1200, 3.5 is not 35 and -5 is not 5. A comma that only groups digits is left out.
const range = /[-~\u2010-\u2015\u2212\u223c\u301c]/
export const canonical = (value) =>
  String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/(?<![\d.,])\d{1,3}(?:,\d{3})+(?![\d,])/g, (n) => n.replaceAll(',', ''))
    .replace(/(?<=\d)[^\p{L}\p{N}]+(?=\d)/gu, (gap) =>
      range.test(gap)
        ? /[~\u223c\u301c]\s*[-\u2212]$/.test(gap)
          ? '~\u2212'
          : '~'
        : gap.trim()[0] || ' ',
    )
    .replace(/(?<![\p{L}\p{N}~])[-\u2212](?=\d)/gu, '\u2212')
    // "< 5" and "> 5" ask for opposite things. A tag in front of a number does not count.
    .replace(/(?!(?<![\w"'/])[<>\u2264\u2265\u00b1]=?\s*\d)[^\p{L}\p{N}\u2212]/gu, (mark, at, text) =>
      /\d/.test(text[at - 1] || '') && /\d/.test(text[at + 1] || '') ? mark : '',
    )
// The form records written before 1.27 were stored under.
export { lettersOnly as formerCanonical }
const named =
  /[‘“'"`「『]([^’”'"`」』\n]{1,58})[’”'"`」』]\s*(메뉴|버튼|탭|링크|배너|입력란|필드|카드|폼|목록|화면|페이지|menu(?: item)?|button|tab|link|banner|field|card|form|list|page)/gi
const simple =
  /([\p{L}\p{N}·_-]{1,58})\s+(메뉴|버튼|탭|링크|배너|입력란|필드|카드|폼|목록|화면|페이지)(?:를|을)?\s*(?:추가|신설|구현|개발|만들|신규|미구현)/gu
export function plannedControls(text) {
  if (
    !/(?:추가|신설|신규|만들|개발\s*예정|구현|예정|\b(?:add|create|planned|implement|missing)\b)/i.test(
      text,
    ) ||
    /삭제|제거|폐기|취소|구현\s*완료|추가하지|\b(?:remove|delete|cancelled)\b/i.test(text)
  )
    return []
  const matches = [...text.matchAll(named)]
  if (!matches.length) matches.push(...text.matchAll(simple))
  return matches.flatMap(([, name, type]) => {
    const label = name.trim()
    if (!canonical(label) || /^(상단|하단|새|신규|해당|기존)$/.test(label)) return []
    const kind = /입력란|필드|field/i.test(type)
      ? 'field'
      : /배너|banner/i.test(type)
        ? 'banner'
        : /폼|form/i.test(type)
          ? 'form'
          : /목록|list/i.test(type)
            ? 'list'
            : /카드|페이지|화면|card|page/i.test(type)
              ? 'card'
              : 'button'
    return [{ label, type, kind }]
  })
}
export function samePlan(plan, raw) {
  const name = canonical(plan.label)
  const title = canonical(raw.title)
  return (
    canonical(raw.missingUI) === name ||
    canonical(raw.condition) === canonical(plan.text) ||
    title === name ||
    (title.includes(name) &&
      (title.includes(canonical(plan.type)) || canonical(raw.condition).includes(name)))
  )
}
