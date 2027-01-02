import { maxText, maxCount } from './limits.mjs'
import { elementsOf, onlyOne } from './targets.mjs'
import { id } from './analyze.mjs'
import { planningDocuments } from './planning-documents.mjs'

// A heading alone is never a binding. Only explicitly scoped service plans participate.
const documents = new WeakMap()
function documentPlans(p) {
  if (!p.scan || !p.root || p.offline) return []
  if (!documents.has(p.scan)) {
    const notes = []
    for (const { title, body, file } of planningDocuments(p).planning) {
      const [header, ...sections] = body.split(/^## +/m)
      const screen = /^화면 · ([^\r\n]+)\r?$/m.exec(header)?.[1]?.trim()
      if (!screen) continue
      for (const part of sections) {
        const [heading, line, ...content] = part.split(/\r?\n/)
        const plan = content.join('\n').trim()
        if (!heading || !line?.startsWith('관련 요소 · ') || !plan) continue
        const elements = line
          .slice('관련 요소 · '.length)
          .split('|')
          .map((v) => v.trim())
          .filter(Boolean)
        notes.push({ screen, title: title + ' · ' + heading.trim(), elements, plan, file })
      }
    }
    documents.set(p.scan, notes)
  }
  return documents.get(p.scan)
}

export function screenPlans(p, s) {
  if (!s) return []
  const namesakes = p.screens.filter((page) => page.title === s.title)
  const saved = (p.screenPlans || []).filter((v) => v.screen === s.title && v.url === s.url)
  const original =
    !p.codeOnly && namesakes.length === 1 ? documentPlans(p).filter((v) => v.screen === s.title) : []
  return [
    ...saved.filter(
      (v) =>
        v.screenId === s.id || (!v.screenId && namesakes.filter((x) => x.url === s.url).length === 1),
    ),
    ...original,
  ]
}

export function saveScreenPlan(p, s, out, selection, codeKey) {
  const plan = out.plan?.trim().slice(0, maxText.plan)
  if (!plan) return
  const title = out.title?.trim().slice(0, maxText.title) || s.title + ' 기획'
  const nodes = codeKey ? [] : elementsOf(s.pic)
  const requested = new Set(out.layout?.items || [])
  const elements = new Set(codeKey ? [codeKey] : [])
  const picked = new Set([].concat(selection || []))
  for (const node of nodes) {
    const { key, label } = node
    if (!label) continue
    const attached = picked.has(key + ' ' + label)
    const byId = key?.startsWith('#') && (attached || requested.has(key))
    const ref = byId ? key : label
    if (
      !attached &&
      !byId &&
      !requested.has(label) &&
      !(requested.size === 0 && label.length >= 3 && plan.includes(label))
    )
      continue
    if (onlyOne(s.pic, (n) => (byId ? n.key : n.label) === ref) === node) elements.add(ref)
    if (elements.size === 40) break
  }
  const notes = (p.screenPlans ??= [])
  const previous = notes.find(
    (v) =>
      !v.sources &&
      v.screen === s.title &&
      v.url === s.url &&
      (!v.screenId || v.screenId === s.id) &&
      v.plan === plan &&
      (!codeKey || v.elements.includes(codeKey)),
  )
  if (previous) {
    previous.elements = [...new Set([...previous.elements, ...elements])].slice(0, maxCount.elements)
    return previous
  }
  const note = {
    id: id(),
    screenId: s.id,
    screen: s.title,
    url: s.url,
    title,
    plan,
    elements: [...elements],
  }
  notes.unshift(note)
  return note
}
