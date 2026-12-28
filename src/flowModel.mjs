import { canTouch } from '../desktop/runtime.mjs'

export const gestures = { tap: '한 번 터치', hold: '길게 누르기', drag: '드래그' }

export function planFor(items, selection) {
  const exact = items.filter(
    (q) => q.box && q.box.every((v, i) => Math.abs(v - selection.box[i]) < 0.002),
  )
  if (exact.length === 1) return exact[0]
  const words = [...new Set(selection.label.split(/\s+/).filter((word) => word.length >= 2))]
  if (words.length < 2) return
  const related = items.filter((q) => words.filter((word) => q.title.includes(word)).length >= 2)
  if (related.length === 1) return related[0]
}

export function sharedControls(screens) {
  const seen = new Set(),
    shared = new Set()
  for (const page of screens) {
    for (const label of new Set((page.pic?.nodes || []).filter(canTouch).map((n) => n.label))) {
      if (seen.has(label)) shared.add(label)
      seen.add(label)
    }
  }
  return shared
}
export function flowTargets(page, items, shared) {
  const pic = page.pic
  if (!pic?.nodes || page.error || page.outdated) return []
  // Put scene-specific controls ahead of repeated chrome, full-screen
  // backdrops and canvases. Never collapse distinct targets with the same name.
  return pic.nodes
    .flatMap((node, index) => {
      if (!canTouch(node) || !node.box || node.box[2] <= 0 || node.box[3] <= 0) return []
      const box = node.box.map((v, i) => v / (i % 2 ? pic.h : pic.w))
      const area = { box, label: node.label, key: node.key, tag: node.tag, index, pic: pic.src }
      const plan = planFor(items, area)
      const rank =
        (node.canvas ? 10 : 0) +
        (box[2] * box[3] > 0.45 ? 6 : 0) +
        (['label', 'input'].includes(node.tag) ? 3 : 0) +
        (shared.has(node.label) ? 2 : 0) +
        (plan ? 0 : 1)
      return [{ ...area, rank, plan }]
    })
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
}

// In-flight requests expire with a capture. Saved observations use a stable scene and control identity.
export const observationKey = (p, s, selection, gesture) =>
  JSON.stringify([
    p.id,
    p.scan.at,
    p.offline,
    p.origin,
    s.id,
    s.pic.src,
    s.pic.at,
    s.outdated,
    s.error,
    selection.index,
    selection.touchPoint,
    gesture,
  ])
