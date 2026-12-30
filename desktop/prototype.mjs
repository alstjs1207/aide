import { maxText } from './limits.mjs'
import { canonical } from './planned.mjs'

// A design is inert display data. It does not create routes, evidence, or test steps.
const clean = (s, limit) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, limit) : '')
export const formats = ['cards', 'list', 'table', 'form']
export const destinations = ['page', 'modal', 'section']
export function destination(plan) {
  if (/모달|팝업|대화상자|dialog|modal/i.test(plan.text)) return 'modal'
  if (
    /메뉴|탭|페이지|화면|menu|tab|page/i.test(plan.type) ||
    /별도 페이지|화면으로 이동|새 페이지|전용 페이지/i.test(plan.text)
  )
    return 'page'
  return plan.kind === 'button' ? 'modal' : 'section'
}
export function designData(data) {
  if (!destinations.includes(data?.kind) || !Array.isArray(data.sections)) return
  const sections = []
  const names = new Set()
  for (const item of data.sections.slice(0, 8)) {
    const title = clean(item.title, 32)
    const key = canonical(title)
    if (!key || names.has(key) || !formats.includes(item.format) || !Array.isArray(item.items)) continue
    const items = item.items
      .slice(0, 8)
      .map((row) => ({
        name: clean(row.name, 44),
        detail: clean(row.detail, 150),
        tag: clean(row.tag, 16),
      }))
      .filter((row) => row.name)
    if (!items.length) continue
    names.add(key)
    sections.push({
      title,
      description: clean(item.description, maxText.section),
      format: item.format,
      items,
    })
  }
  if (!sections.length) return
  return { kind: data.kind, summary: clean(data.summary, maxText.section), sections }
}

// Keep the interaction available if the planner omits a design or the saved
// project predates interactive drafts. Do not invent implementation details.
export function prototypeFor(plan, suggestion, provider) {
  const kind = destination(plan)
  const data = designData(suggestion)
  if (data) return { ...data, kind: kind === 'page' ? 'page' : data.kind, provider }
  const description = plan.text
    .trim()
    .split(/[.!?]\s+/)
    .at(-1)
    .trim()
  const enumeration = description
    .replace(/^.*?하면\s+/, '')
    .replace(/^[^,]+의\s+/, '')
    .match(/(?:의\s+|^)([^,.]{1,26},[^.]{1,100}?)(?:을|를)\s*(?:확인|보|조회|관리|입력)/)?.[1]
  const labels = enumeration
    ?.split(/\s*,\s*|(?:과|와|및)\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
  const topics = labels?.length ? labels : plan.items?.length ? plan.items : [plan.label]
  return {
    kind,
    provider: '',
    summary: clean(description, maxText.section),
    sections: topics.slice(0, 8).map((title) => ({
      title: clean(title, 32),
      description: '',
      format: ['form', 'field'].includes(plan.kind) ? 'form' : 'list',
      items: [{ name: clean(title, 44), detail: clean(plan.text, 150), tag: '예정' }],
    })),
  }
}
