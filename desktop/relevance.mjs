import { readText } from './analyze.mjs'
import { canonical } from './planned.mjs'
import { numbersIn } from './readings.mjs'

// An analyst can cite real lines that have nothing to do with the claim. Whether they implement
// it is for a person to read; what the claim names and the lines never mention is for the app.
const generic =
  /^(?:api|url|http|https|ui|ux|web|app|id|ok|the|and|for|with|from|json|html|css|js|ts|sql|get|post|put|delete|ai)$/i
const quoted = /[‘“'"`「『]([^’”'"`」』\n]{2,40})[’”'"`」』]/g
const named = /([\p{L}\p{N}·+-]{2,20})\s*(?:버튼|단추|메뉴|탭|링크|배너|배지)/gu
const hangul = /[가-힣]{2,}/g
// These appear in any condition and say nothing about its subject.
const common =
  /^(?:표시|선택|버튼|단추|메뉴|화면|경우|사용|완료|조건|확인|이동|입력|결과|상태|기능|동작|해당|다시|이후|이전|다른|모든|하나|누르|클릭|있다|없다|된다|한다|하면|되면|보인|열린|내용|목록|정보|항목|값이|값을|증가|감소)/
// How code writes a key a person presses, or a file they get.
const keys = {
  esc: /\b27\b/,
  enter: /submit|\b13\b/i,
  space: /['"] ['"]|\b32\b/,
  excel: /xlsx|csv/i,
  delete: /\b46\b|backspace/i,
}
const comments = /\/\*[^]*?\*\/|(?<![:'"])\/\/.*|<!--[^]*?-->/g
const stem = (word) => word.slice(0, 2)

export function namedIn(text) {
  const latin = (text.match(/[A-Za-z][A-Za-z\d.+-]{1,}/g) || []).filter((w) => !generic.test(w))
  const labels = [...text.matchAll(quoted), ...text.matchAll(named)].map((m) => m[1])
  return [...new Set([...latin, ...labels].map(canonical).filter((w) => w.length > 1))]
}
export function unrelated(quote, { title, condition }) {
  const claim = title + '\n' + condition
  const code = canonical(quote)
  const words = (text) => (text.match(hangul) || []).filter((w) => !common.test(w)).map(stem)
  const pairs = (text) =>
    new Set((text.match(hangul) || []).flatMap((w) => [...w].map((_, i) => w.slice(i, i + 2))))
  const inCode = pairs(quote)
  const names = namedIn(claim)
  const own = words(claim)
  if (names.some((name) => code.includes(name)) || own.some((w) => inCode.has(w))) return false
  // The same limit in both, and the number behind the name of a key.
  const values = numbersIn(quote)
  if (numbersIn(claim).some((n) => n > 1 && values.includes(n))) return false
  if (names.some((name) => keys[name]?.test(quote))) return false
  // Code without a word of Korean can still do what a Korean sentence says.
  return (
    names.some((name) => /[a-z]/.test(name)) ||
    (pairs(quote.replace(comments, '')).size > 0 && own.length > 0)
  )
}
// The cited lines together, since a call and what it calls are often in different files.
export function unrelatedSources(p, sources, claim) {
  try {
    const text = sources.map(({ file, start, end }) =>
      [
        file,
        ...readText(p.root, file)
          .split(/\r?\n/)
          .slice(start - 1, end),
      ].join('\n'),
    )
    return unrelated(text.join('\n'), claim)
  } catch {
    return true
  }
}
