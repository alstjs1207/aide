// Elements picked on the canvas sit inside the sentence being written, as "@name". Each one
// is a range of the text. A range the user breaks by editing becomes ordinary text again.

// A draft region, a list slot and an open prototype each stand for one thing. They are sent alone.
export const single = (a) => !!(a.draftId || a.collectionId || a.prototype)
const near = (a, b, gap) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < gap)
// Two points touched on one element are two places, so they are told apart by the point.
export const same = (a, b) =>
  a.pic === b.pic &&
  (a.touchPoint || b.touchPoint
    ? !!a.touchPoint &&
      !!b.touchPoint &&
      near(a.touchPoint, b.touchPoint, 0.5) &&
      near(a.box, b.box, 0.0005)
    : Number.isInteger(a.index) && Number.isInteger(b.index)
      ? a.index === b.index
      : near(a.box, b.box, 0.0005))
export const describe = (a) => [a.key, a.label].filter(Boolean).join(' ')
export const mentionOf = (area) => {
  const name = String(area.label || area.key || '영역')
    .replace(/\s+/g, ' ')
    .trim()
  return '@' + (name.length > 24 ? name.slice(0, 23) + '…' : name)
}
const ordered = (picks) => [...picks].sort((a, b) => a.start - b.start)
export const picksOf = (draft) =>
  ordered(
    (draft?.picks || []).filter((m) => (draft.text || '').slice(m.start, m.end) === mentionOf(m.area)),
  )

// Follow each range through an edit: the part before the change stays, the part after it moves,
// and a range the change touches is given up.
export function edit(draft, text) {
  const old = draft?.text || ''
  const picks = draft?.picks || []
  if (!picks.length || old === text) return { ...draft, text }
  let head = 0
  const limit = Math.min(old.length, text.length)
  while (head < limit && old[head] === text[head]) head++
  let tail = 0
  while (tail < limit - head && old[old.length - 1 - tail] === text[text.length - 1 - tail]) tail++
  const end = old.length - tail
  const shift = text.length - old.length
  return {
    ...draft,
    text,
    picks: picks.flatMap((m) =>
      m.end <= head ? [m] : m.start >= end ? [{ ...m, start: m.start + shift, end: m.end + shift }] : [],
    ),
  }
}

// Put the element where the caret is, with a space on either side when the neighbours need one.
// Picking an element that is already in the sentence only moves the caret behind it.
export function insert(draft, area, caret) {
  const text = draft?.text || ''
  const picks = picksOf({ ...draft, text })
  const known = picks.find((m) => same(m.area, area))
  if (known) return { draft: { ...draft, text, picks }, caret: known.end }
  let at = Number.isInteger(caret) ? Math.max(0, Math.min(text.length, caret)) : text.length
  const inside = picks.find((m) => at > m.start && at < m.end)
  if (inside) at = inside.end
  const before = text.slice(0, at)
  const after = text.slice(at)
  const lead = before && !/\s$/.test(before) ? ' ' : ''
  const token = mentionOf(area)
  const trail = /^\s/.test(after) ? '' : ' '
  const start = at + lead.length
  const added = lead.length + token.length + trail.length
  return {
    draft: {
      ...draft,
      text: before + lead + token + trail + after,
      picks: ordered([
        ...picks.map((m) => (m.start >= at ? { ...m, start: m.start + added, end: m.end + added } : m)),
        { start, end: start + token.length, area },
      ]),
    },
    caret: start + token.length + (trail ? 1 : /^\s/.test(after) ? 1 : 0),
  }
}

// One press of Backspace right behind an element takes the whole element out.
export function removeBefore(draft, caret) {
  const hit = picksOf(draft).find((m) => m.end === caret)
  if (!hit) return null
  const text = draft.text.slice(0, hit.start) + draft.text.slice(hit.end)
  return { draft: edit(draft, text), caret: hit.start }
}

// The sentence cut at each element, for drawing the elements behind the text.
export function segments(draft) {
  const text = draft?.text || ''
  const out = []
  let at = 0
  for (const m of picksOf(draft)) {
    if (m.start > at) out.push({ text: text.slice(at, m.start) })
    out.push({ text: text.slice(m.start, m.end), area: m.area })
    at = m.end
  }
  if (at < text.length) out.push({ text: text.slice(at) })
  return out
}
