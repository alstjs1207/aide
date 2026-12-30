import { maxText } from './limits.mjs'
import { feature, needsRecheck, record } from './analyze.mjs'
import { secret } from './discovery.mjs'
import { collectRevisions } from './revisions.mjs'

const clean = (value, max) =>
  String(value || '')
    .trim()
    .replace(/[^\S\n]+/g, ' ')
    .slice(0, max)

// Words any change can have say nothing about which condition describes it.
const common = /^(?:표시|추가|변경|수정|삭제|제거|구현|기능|화면|버튼|문구|조건|적용|개선|확인)/
// A related condition is easy to mistake for the requested one: 'PNG를 만든다' does not say
// that the reached stage is on it. Most words of the request, or all words of the condition
// proposed for it, have to be in the one that is there.
function covers(title, wanted, target, condition) {
  if (!numbers(wanted).every((n) => numbers(condition).includes(n))) return false
  const share = (text) => found(text, (target.title + ' ' + condition).toLowerCase())
  return share(title) > 0.5 || share(wanted) === 1
}
function found(asked, text) {
  const words = asked
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 1 && !common.test(word))
  // Korean words change their endings, so their first two letters are compared.
  const hits = words.filter((word) => text.includes(/[가-힣]/.test(word) ? word.slice(0, 2) : word))
  return words.length ? hits.length / words.length : 0
}

// '3글자까지' does not say '5글자까지', however alike the sentences are.
const number = /\d+(?:[.,]\d+)*/g
const numbers = (text) => text.match(number) || []
const unnumbered = (text) =>
  text
    .replace(number, '#')
    .replace(/[\s.]+/g, ' ')
    .trim()

// What the user asked for in this change, each with the condition that says so. A request no
// condition describes becomes a new one, which is added when the code is applied.
export function collectRequested(p, screen, raws, revisions, nominate) {
  const list = []
  for (const [i, raw] of raws.slice(0, 8).entries()) {
    const condition = clean(raw.condition, maxText.condition)
    const check = clean(raw.check, maxText.check)
    const named = clean(raw.title, maxText.title) || condition.slice(0, 90)
    // Every request keeps its place, because the checks are named by it.
    const title = named && !secret.test(named) ? named : '요청 ' + (i + 1)
    const nominated = p.features[raw.number - 1]
    const revised = (f) => revisions.find((r) => r.id === f?.id)?.after.condition
    // The same sentence with another number is the old condition with its new value.
    if (nominated && !revised(nominated) && unnumbered(condition) === unnumbered(nominated.condition))
      revisions.push(...collectRevisions(p, nominated, [raw], true))
    const target =
      nominated && covers(title, condition, nominated, revised(nominated) || nominated.condition)
        ? nominated
        : p.features.find((f) => f.screen === screen && (revised(f) || f.condition).trim() === condition)
    if (target)
      list.push({
        id: target.id,
        title,
        kind: revised(target) ? 'revised' : 'existing',
        condition: revised(target) || target.condition,
      })
    else if (condition && !secret.test(condition + '\n' + check)) {
      const f = feature({ title, condition, check, screen, files: [], box: null, status: 'check' })
      const { test, units, picture } = nominate(f, i)
      list.push({ id: f.id, title, kind: 'new', condition, check, screen, test, units, picture })
    } else list.push({ id: null, title, kind: 'none', condition: '' })
  }
  return list
}
// Adds the new conditions with the code. The user can also keep the conditions as they are:
// the old wording may still pass then, and that says nothing about the request.
export function applyRequested(p, list, changes, keep) {
  if (keep)
    return {
      added: [],
      list: list?.map((r) =>
        r.kind === 'existing' ? r : { ...r, id: null, skipped: r.kind !== 'none' },
      ),
    }
  const files = changes.map((c) => c.file)
  const added = (list || [])
    .filter((r) => r.kind === 'new')
    .map(({ id, title, condition, check, screen, test, units, picture }) => {
      const f = feature({ title, condition, check, screen, files, box: null, status: 'check' })
      f.id = id
      p.features.push(f)
      record(p, f, '대화에서 요청한 내용으로 추가됨', { note: condition, files })
      return { id, test, units, picture, condition, check, resolved: true }
    })
  return { added, list }
}
// Undo takes out only what the change added. An edited condition is the user's own by now,
// and a removed one can still be brought back from the list of excluded conditions.
export function removeRequested(p, list = []) {
  for (const { id, condition } of list) {
    const f = p.features.find((x) => x.id === id)
    if (!f) continue
    if (f.condition !== condition) {
      needsRecheck(f)
      continue
    }
    record(p, f, '코드를 되돌려 목표에서 제외됨')
    ;(p.archived ??= []).push(f)
    p.features = p.features.filter((x) => x !== f)
    if (p.focus === id) p.focus = null
  }
}
// How each request will be checked, for the review before anything is applied.
export function reviewRequested(list, checks = []) {
  return list?.map(({ id, title, kind, condition, ...own }) => {
    const check = checks.find((c) => c.id === id)
    const { test, units, picture } =
      (kind === 'new' ? own : kind === 'revised' ? check?.revised : check) || {}
    const by = test ? 'screen' : units?.length ? 'unit' : picture ? 'picture' : 'hand'
    // The code that draws the result is shown with the change, so it can be read as well.
    return { id, title, kind, condition, by, ...(picture && { picture }) }
  })
}
