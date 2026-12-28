import path from 'node:path'
import { readText } from './analyze.mjs'

// One analysis request holds about 157,000 characters of code. Parts stay below
// that, leaving room for the shared modules their files import.
const target = 110000
const maxParts = 6
const enough = 0.85

function readable(p, file) {
  const lines = readText(p.root, file).split(/\r?\n/)
  return lines.map((l) => (l.trim() && l.length <= 900 ? l.length + 1 : 0))
}
// The share of source text the given line ranges contain.
export function coverage(p, files, ranges) {
  const byFile = new Map()
  for (const r of ranges) byFile.set(r.file, [...(byFile.get(r.file) || []), r])
  let total = 0,
    sent = 0
  const sizes = new Map()
  for (const file of files) {
    const own = byFile.get(file) || []
    let size = 0
    for (const [i, n] of readable(p, file).entries()) {
      size += n
      if (n && own.some((r) => r.start <= i + 1 && r.end >= i + 1)) sent += n
    }
    sizes.set(file, size)
    total += size
  }
  return { total, sent, share: total ? sent / total : 1, sizes }
}
export const oversized = ({ share, sizes }) => share < enough && sizes.size > 1

function reach(edges, start) {
  const found = new Set([start])
  for (const file of found) for (const to of edges.get(file) || []) found.add(to)
  return found
}
const folder = (file) => path.posix.dirname(file).split('/').slice(0, 3).join('/')

// Follow imports from every screen. An entry that leads to most of the app is
// opened up until its branches fit, so a single-page app also splits by screen.
export function partition(p, sizes) {
  const files = [...sizes.keys()]
  const edges = new Map(files.map((f) => [f, []]))
  for (const [from, to] of p.scan.edges || [])
    if (edges.has(from) && edges.has(to)) edges.get(from).push(to)
  const sizeOf = (list) => [...list].reduce((n, f) => n + sizes.get(f), 0)
  const roots = new Set(),
    seen = new Set(),
    branches = []
  const queue = [...new Set(p.screens.map((s) => s.file))].filter((f) => edges.has(f))
  while (queue.length) {
    const file = queue.shift()
    if (seen.has(file)) continue
    seen.add(file)
    const found = reach(edges, file)
    if (sizeOf(found) > target && edges.get(file).length) {
      roots.add(file)
      queue.push(...edges.get(file))
    } else branches.push(found)
  }
  const owners = new Map(files.map((f) => [f, []]))
  for (const [i, found] of branches.entries())
    for (const file of found) if (!roots.has(file)) owners.get(file).push(i)
  const units = new Map()
  for (const file of files) {
    const own = owners.get(file)
    // Code used by several screens, or by none, is read once with its folder.
    const key = own.length === 1 ? 'screen:' + own[0] : 'folder:' + folder(file)
    units.set(key, [...(units.get(key) || []), file])
  }
  const total = sizeOf(files)
  const count = Math.min(maxParts, Math.max(2, Math.ceil(total / target)))
  const room = (total / count) * 1.05
  // A screen larger than one part is cut between files that are next to each other.
  const pieces = [...units.values()].flatMap((list) => {
    const cut = [[]]
    for (const file of list.sort()) {
      if (cut.at(-1).length && sizeOf([...cut.at(-1), file]) > room) cut.push([])
      cut.at(-1).push(file)
    }
    return cut
  })
  // Fill the emptiest part with the largest remaining piece.
  const parts = Array.from({ length: count }, () => [])
  for (const list of pieces.sort((x, y) => sizeOf(y) - sizeOf(x) || x[0].localeCompare(y[0]))) {
    const sizesNow = parts.map(sizeOf)
    parts[sizesNow.indexOf(Math.min(...sizesNow))].push(...list)
  }
  return parts
    .filter((own) => own.length)
    .map((own) => {
      const mine = new Set(own)
      // The entry shows every part how its screens are opened.
      const near = new Set([...roots, ...own.flatMap((f) => edges.get(f))].filter((f) => !mine.has(f)))
      return { own: mine, near, roots }
    })
}

// A scene of a single-page app belongs to the part whose code contains its text.
export function assignViews(p, parts, views) {
  // The entry and its menu name every screen, so they cannot tell screens apart.
  const texts = parts.map(({ own, roots }) =>
    [...own]
      .filter((f) => !roots.has(f))
      .map((f) => readText(p.root, f))
      .join('\n'),
  )
  const result = parts.map(() => [])
  for (const view of views) {
    const file = view.base.file
    const owner = parts.findIndex((part) => part.own.has(file))
    let best = Math.max(0, owner)
    if (owner < 0 || parts[owner].roots.has(file)) {
      const words = [
        ...new Set(
          view.meta.nodes
            .filter((n) => n.nav == null)
            .flatMap((n) => [n.key?.startsWith('#') ? n.key.slice(1) : '', n.label || '']),
        ),
      ].filter((w) => w.length > 1 && w.length < 80)
      // Text found in every part, such as the menu, says nothing about ownership.
      const hits = words.map((w) => texts.map((t) => t.includes(w)))
      const telling = hits.filter((row) => row.some(Boolean) && !row.every(Boolean))
      const score = texts.map((_, i) => telling.filter((row) => row[i]).length)
      const top = Math.max(...score)
      if (top > 0) best = score.indexOf(top)
    }
    result[best].push(view)
  }
  return result
}
export function nameOf(p, { own, roots }) {
  const titles = p.screens
    .filter((s) => !s.scene && own.has(s.file) && !roots.has(s.file))
    .map((s) => s.title || s.url)
  const folders = [...new Set([...own].map(folder))]
  return [...new Set(titles.length ? titles : folders)].slice(0, 2).join(', ').slice(0, 80)
}
