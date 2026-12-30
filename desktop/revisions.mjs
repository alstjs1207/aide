import { needsRecheck, record } from './analyze.mjs'
import { holdTest } from './automation.mjs'
import { secret } from './discovery.mjs'
import { completed } from './progress.mjs'

const clean = (value, max) =>
  String(value || '')
    .trim()
    .replace(/[^\S\n]+/g, ' ')
    .slice(0, max)

// A fix can make the wording of a condition wrong. The new text is only a
// suggestion shown beside the code, and it is saved when that code is applied.
export function collectRevisions(p, f, raws = [], own = false) {
  const list = []
  for (const raw of raws.slice(0, own ? 1 : 12)) {
    const target = own ? f : p.features[raw.number - 1]
    const condition = clean(raw.condition, 800)
    if (!target || !condition || list.some((r) => r.id === target.id)) continue
    const check = clean(raw.check, 1200) || target.check
    if (condition === target.condition || secret.test(condition + '\n' + check)) continue
    list.push({
      id: target.id,
      title: target.title,
      before: { condition: target.condition, check: target.check },
      after: { condition, check },
    })
  }
  return list
}
export const revisable = (p, list) =>
  !list?.length ||
  list.every((r) => p.features.some((f) => f.id === r.id && f.condition === r.before.condition))

function replace(p, r, from, to, label) {
  const f = p.features.find((x) => x.id === r.id)
  if (!f || f.condition !== from.condition) return
  Object.assign(f, to)
  holdTest(f, from.condition)
  delete f.suggestion
  if (['verified', 'failed'].includes(f.status)) {
    completed(f)
    needsRecheck(f)
  }
  record(p, f, label, { note: from.condition + ' → ' + to.condition })
}
export function applyRevisions(p, list = []) {
  for (const r of list) replace(p, r, r.before, r.after, '코드 변경에 맞춰 완료 조건 수정')
}
export function undoRevisions(p, list = []) {
  for (const r of list) replace(p, r, r.after, r.before, '완료 조건을 이전 내용으로 복원')
}
