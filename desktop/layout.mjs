import { maxText } from './limits.mjs'
import { elementsOf, heightOf, onlyOne, placeOf } from './targets.mjs'
import { unbuilt } from './progress.mjs'
import { canonical, plannedControls } from './planned.mjs'
// Treat model output as geometry and plain text only. Never run model-supplied markup.
export const kinds = ['button', 'field', 'card', 'form', 'list', 'banner', 'none']
const clip = (n, min, max) => Math.max(min, Math.min(max, n))
export const visual = (q) => unbuilt(q) || q.issues?.some((k) => ['design', 'build'].includes(k))
// `bottom` is how far the page reaches, in heights of its first view.
export const selectionBox = (b, bottom = 1) =>
  Array.isArray(b) &&
  b.length === 4 &&
  b.every((n, i) => Number.isFinite(n) && n >= 0 && n <= (i % 2 ? bottom : 1)) &&
  b[2] > 0 &&
  b[3] > 0 &&
  b[0] + b[2] <= 1.000001 &&
  b[1] + b[3] <= bottom + 0.000001
export const inside = (b, bottom) => selectionBox(b, bottom) && b[2] >= 0.04 && b[3] >= 0.025
export function fitBox([x, y, w, h], bottom = 1) {
  w = clip(w, 0.09, 0.97)
  h = clip(h, 0.045, bottom - 0.06)
  return [clip(x, 0, 1 - w), clip(y, 0, bottom - h), w, h].map((n) => Math.round(n * 10000) / 10000)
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
// Where the work goes, from the real rectangle of an element on the page instead of an estimate.
export const sides = ['none', 'on', 'inside', 'left', 'right', 'above', 'below']
export const sized = (v) =>
  [v?.x, v?.y, v?.width, v?.height].every(Number.isFinite) && v.width >= 9 && v.height >= 4
export function besides(box, side, layout, pic) {
  if (side === 'on') return box
  const [x, y, w, h] = box
  const button = layout.kind === 'button'
  const compact = button || layout.kind === 'field'
  const gapX = 8 / pic.w,
    gapY = 8 / pic.h
  // A label of this many letters at the size buttons usually have.
  const text = (String(layout.label || '').length * 13 + 36) / pic.w
  const wide = sized(layout) ? layout.width / 100 : compact ? (button ? text : 0.24) : 0.28
  const tall = sized(layout) ? layout.height / 100 : compact ? 38 / pic.h : 0.18
  const inside = side === 'inside'
  const width = Math.min(button ? text : wide, inside ? w : 0.97)
  const height = Math.min(compact && !inside && h < 72 / pic.h ? h : tall, inside ? h : 0.94)
  const spots = {
    inside: [x + w - width, y + h - height],
    left: [x - gapX - width, y + (compact ? (h - height) / 2 : 0)],
    right: [x + w + gapX, y + (compact ? (h - height) / 2 : 0)],
    above: [x, y - gapY - height],
    below: [x, y + h + gapY],
  }
  const bottom = Math.max(heightOf(pic), y + h)
  const fits = ([a, b]) => a >= 0 && b >= 0 && a + width <= 1 && b + height <= bottom
  const opposite = { left: 'right', right: 'left', above: 'below', below: 'above' }[side]
  const [a, b] = [spots[side], spots[opposite], spots.below, spots.above].find((v) => v && fits(v)) || [
    clip(spots[side][0], 0, 1 - width),
    clip(spots[side][1], 0, bottom - height),
  ]
  return [a, b, width, height].map((n) => Math.round(n * 10000) / 10000)
}
// `anchor.element` is a number of the page's elements. -1, -2 … are the ones the user picked.
// What was picked stands for the place when the answer names neither an element nor a position.
export function nearFor(page, layout, anchor, picked = []) {
  const pic = page?.pic
  if (!pic?.nodes?.length) return
  const { element = 0, side = 'none' } = anchor || {}
  const nodes = elementsOf(pic)
  const node = element > 0 ? nodes[element - 1] : undefined
  const chosen = element < 0 ? picked[-1 - element] : undefined
  const named = side !== 'none' && (node || chosen)
  const at = named || (!sized(layout) && picked[0])
  if (!at) return
  const source = at === node ? placeOf(at, pic) : at.box
  if (!selectionBox(source, heightOf(pic))) return
  const how = named ? side : 'on'
  const hit =
    node && at === node
      ? node
      : nodes.find((n) => placeOf(n, pic).every((v, i) => Math.abs(v - source[i]) < 0.0015))
  return {
    box: besides(source, how, layout, pic),
    near: { side: how, ...(hit && { key: hit.key, label: hit.label, tag: hit.tag }) },
  }
}
// A change of something that is on the page already is outlined there. Nothing is drawn over it.
export const changesInPlace = (q) => q.layout?.near?.side === 'on'
export function visibleControl(pic, layout) {
  return onlyOne(
    pic,
    (n) =>
      canonical(n.label) === canonical(layout.label) &&
      (controls[layout.kind]?.includes(n.tag) ||
        (layout.kind === 'button' && ['menuitem', 'tab', 'button'].includes(n.role))),
  )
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
  const box = free(wanted, occupied.filter((b) => inside(b)).slice(0, 35))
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
    .filter((box) => inside(box))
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
  for (const node of elementsOf(pic)) {
    if (!controls[q.layout.kind]?.includes(node.tag)) continue
    const text = clean(node.label)
    if (!text || !names.some((n) => text === n || (n.length >= 3 && text.includes(n)))) continue
    const b = placeOf(node, pic)
    if (!inside(b, heightOf(pic))) continue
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

// Until 1.28 a condition made in the chat without a position was drawn on a fixed area of the page.
// The element its request pointed at is the real place. Without one there is no place to draw.
export function replaceGuesses(p) {
  const fixed = [
    [0.14, 0.65, 0.72, 0.21],
    [0.08, 0.65, 0.84, 0.21],
    [0.14, 0.65, 0.72, 0.09],
    [0.08, 0.65, 0.84, 0.09],
  ].map(String)
  for (const f of p.features) {
    if (!f.chatGroup || !f.layout || !visual(f) || !fixed.includes(String(f.box))) continue
    // Moving the place would end a result or a reviewed place in the code that still counts.
    if (f.layout.anchor || f.layout.near || f.layout.collection || f.proof || f.implementation) continue
    const pic = p.screens.find((s) => s.id === f.screen)?.pic
    if (!pic?.nodes?.length) continue
    const picked = f.messages?.findLast((m) => m.who === 'user' && m.selection)?.selection
    const nodes = pic.nodes.filter((n) => [n.key, n.label].filter(Boolean).join(' ') === picked)
    // Neighbours of one name, such as a button and its icon, are one place: the larger is meant.
    const spread = (i, size) =>
      Math.max(...nodes.map((n) => n.box[i] + n.box[i + 2])) - Math.min(...nodes.map((n) => n.box[i])) <=
      size
    if (!nodes.length || (nodes.length > 1 && !(spread(0, pic.w * 0.2) && spread(1, pic.h * 0.1)))) {
      f.box = null
      continue
    }
    nodes.sort((a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3])
    const [{ key, label, tag, box }] = nodes
    f.box = box.map((v, i) => v / (i % 2 ? pic.h : pic.w))
    f.layout.near = { side: 'on', key, label, tag }
  }
}
