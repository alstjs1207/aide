import { maxText } from './limits.mjs'
import { unbuilt } from './progress.mjs'
import { canonical, plannedControls } from './planned.mjs'
// Treat model output as geometry and plain text only. Never run model-supplied markup.
export const kinds = ['button', 'field', 'card', 'form', 'list', 'banner', 'none']
const clip = (n, min, max) => Math.max(min, Math.min(max, n))
export const visual = (q) => unbuilt(q) || q.issues?.some((k) => ['design', 'build'].includes(k))
export const selectionBox = (b) =>
  Array.isArray(b) &&
  b.length === 4 &&
  b.every((n) => Number.isFinite(n) && n >= 0 && n <= 1) &&
  b[2] > 0 &&
  b[3] > 0 &&
  b[0] + b[2] <= 1.000001 &&
  b[1] + b[3] <= 1.000001
export const inside = (b) => selectionBox(b) && b[2] >= 0.04 && b[3] >= 0.025
export function fitBox([x, y, w, h]) {
  w = clip(w, 0.09, 0.97)
  h = clip(h, 0.045, 0.94)
  return [clip(x, 0, 1 - w), clip(y, 0, 1 - h), w, h].map((n) => Math.round(n * 10000) / 10000)
}
const conflicts = ([x, y, w, h], others) =>
  others.some(
    ([a, b, c, d]) => x < a + c + 0.008 && x + w + 0.008 > a && y < b + d + 0.008 && y + h + 0.008 > b,
  )
function free(wanted, others) {
  if (!conflicts(wanted, others)) return wanted
  // Prefer the nearest free position, reducing the footprint only if no full-size slot fits.
  for (const factor of [1, 0.8, 0.55, 0.35, 0.2, 0.12]) {
    const [x, y, w, h] = fitBox([wanted[0], wanted[1], wanted[2] * factor, wanted[3] * factor])
    const candidates = [
      x,
      0.04,
      1 - w - 0.04,
      ...others.flatMap(([a, , c]) => [a + c + 0.018, a - w - 0.018]),
    ].flatMap((a) =>
      [y, 0.04, 1 - h - 0.04, ...others.flatMap(([, b, , d]) => [b + d + 0.018, b - h - 0.018])].map(
        (b) => fitBox([a, b, w, h]),
      ),
    )
    const best = candidates
      .filter((b) => !conflicts(b, others))
      .sort((a, b) => Math.hypot(a[0] - x, a[1] - y) - Math.hypot(b[0] - x, b[1] - y))[0]
    if (best) return best
  }
  return wanted
}
// Match names from the rendered navigation, never model-provided coordinates.
// A pair must identify a single row. The goal frame will reflow that row and
// return the final slot rect, while the stored box is its centered estimate.
export function navPosition(pic, text, label, anchor) {
  if (!pic?.nodes?.length) return
  const groups = new Map()
  for (const node of pic.nodes) {
    if (!Number.isInteger(node.nav)) continue
    if (!groups.has(node.nav)) groups.set(node.nav, [])
    groups.get(node.nav).push(node)
  }
  const matches = []
  const context = canonical(text)
  for (const [nav, row] of groups) {
    row.sort((a, b) => a.order - b.order)
    const existing = row.filter((n) => canonical(n.label) === canonical(label))
    for (let i = 0; i < row.length - 1; i++) {
      const left = row[i],
        right = row[i + 1 + (existing.includes(row[i + 1]) ? 1 : 0)]
      if (!right) continue
      const a = canonical(left.label),
        b = canonical(right.label)
      if (!a || !b || a === b) continue
      if (
        anchor
          ? a !== canonical(anchor.left) || b !== canonical(anchor.right)
          : !['과', '와', '및', ''].some((join) => context.includes(a + join + b + '사이')) &&
            !context.includes('between' + a + 'and' + b)
      )
        continue
      const [x, y, w, h] = left.box,
        [r, t, u, v] = right.box
      if (r < x + w - 1 || Math.abs(y + h / 2 - t - v / 2) > Math.min(h, v) / 2) continue
      const width = Math.round((w + u) / 2),
        height = Math.min(h, v)
      const box = [
        (x + w + r - width) / 2 / pic.w,
        (y + (h - height) / 2) / pic.h,
        width / pic.w,
        height / pic.h,
      ]
      matches.push({
        nav,
        before: left.order,
        after: right.order,
        left: left.label,
        right: right.label,
        width,
        box,
        existing: existing[0],
      })
    }
  }
  return matches.length === 1 ? matches[0] : undefined
}
export function visibleControl(pic, layout) {
  const matches = pic?.nodes?.filter(
    (n) =>
      canonical(n.label) === canonical(layout.label) &&
      (controls[layout.kind]?.includes(n.tag) ||
        (layout.kind === 'button' && ['menuitem', 'tab', 'button'].includes(n.role))),
  )
  return matches?.length === 1 ? matches[0] : undefined
}
export function layoutFor(q, page, occupied = [], instruction = '') {
  if (!visual(q)) return {}
  const input = q.layout || {}
  const text = [instruction, q.condition, q.title, q.plan, input.detail].join(' ')
  const named = plannedControls(text).find((x) => x.kind === 'button')
  const label = named?.label || input.label || q.title
  const slot = navPosition(page?.pic, text, label, input.anchor)
  if (slot) {
    const { left, right, existing, box } = slot
    return {
      layout: { kind: 'button', label, anchor: { left, right }, detail: q.condition, items: [] },
      box: existing ? existing.box.map((n, i) => n / (i % 2 ? page.pic.h : page.pic.w)) : box,
    }
  }
  const kind = kinds.includes(input.kind) && input.kind !== 'none' ? input.kind : 'card'
  const compact = ['button', 'field'].includes(kind)
  const mobile = (page?.pic?.w || page?.w || 1280) < 600
  const [x, y, w, h] = [input.x, input.y, input.width, input.height].map((n) => n / 100)
  const valid = [x, y, w, h].every(Number.isFinite) && w >= 0.09 && h >= 0.04
  const wanted = fitBox(
    valid
      ? [x, y, w, h]
      : [
          mobile ? 0.08 : 0.14,
          page?.pic?.nodes?.length ? 0.65 : 0.16,
          mobile ? 0.84 : 0.72,
          compact ? 0.09 : 0.21,
        ],
  )
  const box = free(wanted, occupied.filter(inside).slice(0, 35))
  const layout = {
    kind,
    label: String(input.label || q.title)
      .trim()
      .slice(0, maxText.control),
    detail: String(input.detail || q.condition)
      .trim()
      .slice(0, 140),
    items: Array.isArray(input.items)
      ? input.items.slice(0, 4).map((x) => String(x).trim().slice(0, 44))
      : [],
  }
  return { box, layout }
}
export function occupiedFor(p, page, excluded) {
  if (!page) return []
  return p.features
    .filter((f) => f.id !== excluded && visual(f))
    .map((f) => (f.screen === page.id ? f.box : f.links?.find((l) => l.screen === page.id)?.box))
    .filter(inside)
}
// Send only geometry and element types; text typed into live screens stays on the device.
export function geometry(p) {
  const selected = p.screens.find((s) => s.id === p.selected)
  return p.screens
    .filter((s) => s === selected || (s.pic && !s.scene && s.url !== selected?.url))
    .sort((a, b) => Number(b === selected) - Number(a === selected))
    .slice(0, 12)
    .map((s) => {
      const w = s.pic?.w || s.w,
        h = s.pic?.h || s.h
      return {
        route: s.url,
        width: w,
        height: h,
        reserved: occupiedFor(p, s).map((b) => b.map((n) => Math.round(100 * n))),
        elements:
          s.pic?.nodes
            ?.slice(0, 55)
            .filter((n) => n.box)
            .map((n) => [n.tag, ...n.box.map((v, i) => Math.round((100 * v) / (i % 2 ? h : w)))]) || [],
      }
    })
}

// A fractional AI estimate is not evidence that a control is missing. Prefer a
// newly rendered, unambiguous control at the planned location over the mock-up.
const controls = {
  button: ['button', 'a'],
  field: ['textarea', 'input', 'select'],
  form: ['form'],
  list: ['li'],
  card: ['article', 'section'],
  banner: ['header', 'section'],
}
export function renderedBox(q, pic) {
  if (!q.layout || !q.box || !pic?.nodes?.length || !pic.w || !pic.h) return
  if (q.layout.anchor) {
    const found = navPosition(pic, '', q.layout.label, q.layout.anchor)?.existing
    return found?.box.map((n, i) => n / (i % 2 ? pic.h : pic.w))
  }
  const clean = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/\s+/g, '')
  const names = [clean(q.layout.label), clean(q.title)].filter(Boolean)
  const [left, top, width, height] = q.box
  const matches = []
  for (const node of pic.nodes) {
    if (!controls[q.layout.kind]?.includes(node.tag)) continue
    const text = clean(node.label)
    if (!text || !names.some((n) => text === n || (n.length >= 3 && text.includes(n)))) continue
    const b = node.box.map((a, i) => a / (i % 2 ? pic.h : pic.w))
    if (!inside(b)) continue
    const [x, y, w, h] = b
    const overlap =
      Math.max(0, Math.min(left + width, x + w) - Math.max(x, left)) *
      Math.max(0, Math.min(top + height, y + h) - Math.max(y, top))
    if (overlap > 0.45 * Math.min(w * h, width * height)) matches.push(b)
  }
  return matches.length === 1 ? matches[0] : undefined
}
export function reconcileControl(f, page, before) {
  const link = f.screen === page.id ? f : f.links?.find((l) => l.screen === page.id)
  if (!link || page.error || page.outdated || !f.layout || !['button', 'field'].includes(f.layout.kind))
    return
  const target = { ...f, box: link.box }
  const box = renderedBox(target, page.pic)
  if (!box || renderedBox(target, before)) return
  link.box = box
  f.issues = f.issues.filter((k) => k !== 'build')
  if (f.status === 'build') f.status = f.issues.shift() || 'check'
  // Keep both the actual work estimate and the proof record unchanged.
  return box
}
