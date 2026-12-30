import { summarize } from '../desktop/progress.mjs'
import { milestones, transitions } from '../desktop/journey.mjs'

const index = (arr) => new Map(arr.map((n) => [n.id, n]))
export const leaf = (path) => path.split('/').at(-1)
export const codeTypes = {
  entry: '화면',
  code: '모듈',
  server: '서버',
  tool: '도구',
  test: '테스트',
  asset: '리소스',
  doc: '문서',
}
export function fileType(file, files) {
  const t = files[file].type
  if (t !== 'code') return t
  if (/^(scripts?|tools?|bin)\//.test(file)) return 'tool'
  if (/\.(html?|[sp]?css)$/i.test(file)) return 'entry'
  return 'code'
}

// Project direct references onto folder boundaries. For flat code directories,
// split on high fan-in / fan-out files and assign their immediate dependencies first.
export function moduleGraph(scan) {
  const { files } = scan
  const links = scan.edges.filter(
    ([a, b]) => a !== b && Object.hasOwn(files, a) && Object.hasOwn(files, b),
  )
  const joined = new Set(links.flat())
  const incoming = new Map(),
    outgoing = new Map()
  const append = (m, k, v) => {
    if (!m.has(k)) m.set(k, [])
    m.get(k).push(v)
  }
  for (const [a, b] of links) {
    append(incoming, b, a)
    append(outgoing, a, b)
  }
  const buckets = new Map()
  for (const file of joined) {
    const type = fileType(file, files)
    const dir = file.includes('/') ? file.split('/')[0] : ''
    append(buckets, JSON.stringify([dir, type]), file)
  }
  const nodes = [],
    owner = new Map()
  function add(id, title, kind, list) {
    const n = { id, title, kind, files: list, internal: [], inCount: 0, outCount: 0 }
    nodes.push(n)
    for (const file of list) owner.set(file, n)
  }
  for (const [key, list] of buckets) {
    const [dir, kind] = JSON.parse(key)
    const order = (k) => (outgoing.get(k)?.length || 0) + (incoming.get(k)?.length || 0)
    list.sort((a, b) => order(b) - order(a) || a.localeCompare(b))
    const hubs =
      kind === 'code' && list.length >= 8
        ? list
            .filter((f) => (outgoing.get(f)?.length || 0) >= 3 || (incoming.get(f)?.length || 0) >= 5)
            .slice(0, 7)
        : []
    if (hubs.length < 2) {
      add(key, dir ? dir + '/' : leaf(list[0]), kind, list)
      continue
    }
    const members = new Set(list)
    const queue = hubs.sort((a, b) => (outgoing.get(a)?.length || 0) - (outgoing.get(b)?.length || 0))
    for (const h of queue) add('module:' + h, leaf(h), kind, [h])
    for (let i = 0; i < queue.length; i++) {
      const file = queue[i]
      for (const dep of outgoing.get(file) || []) {
        if (!members.has(dep) || owner.has(dep)) continue
        const n = owner.get(file)
        n.files.push(dep)
        owner.set(dep, n)
        queue.push(dep)
      }
    }
    const rest = list.filter((k) => !owner.has(k))
    if (rest.length) add(key, dir ? dir + '/' : leaf(rest[0]), kind, rest)
  }
  const pairs = new Map()
  for (const [a, b] of links) {
    const from = owner.get(a),
      to = owner.get(b)
    if (from === to) {
      from.internal.push([a, b])
      continue
    }
    const id = JSON.stringify([from.id, to.id])
    if (!pairs.has(id)) pairs.set(id, { from: from.id, to: to.id, refs: [] })
    pairs.get(id).refs.push([a, b])
    from.outCount++
    to.inCount++
  }
  nodes.sort(
    (a, b) => b.outCount - a.outCount || b.inCount - a.inCount || a.title.localeCompare(b.title),
  )
  return {
    nodes,
    edges: [...pairs.values()],
    incoming,
    outgoing,
    owner,
    other: Object.keys(files).filter((k) => !joined.has(k)),
    count: links.length,
  }
}

export function around(file, scan, mod) {
  const keys = new Set([file, ...(mod.incoming.get(file) || []), ...(mod.outgoing.get(file) || [])])
  const nodes = [...keys].map((id) => ({
    id,
    title: leaf(id),
    kind: fileType(id, scan.files),
    files: [id],
    file: true,
    rank: id === file ? 1 : mod.incoming.get(file)?.includes(id) ? 0 : 2,
    inCount: mod.incoming.get(id)?.length || 0,
    outCount: mod.outgoing.get(id)?.length || 0,
  }))
  const edges = scan.edges
    .filter(([a, b]) => (a === file || b === file) && keys.has(a) && keys.has(b))
    .map(([from, to]) => ({ from, to, refs: [[from, to]] }))
  return { nodes, edges }
}

export function screenGraph(p, report) {
  const edges = transitions(p, report)
  const rows = index(report.rows)
  const nodes = p.screens.map((page, i) => ({
    id: page.id,
    no: i + 1,
    title: page.title,
    page,
    items: [],
  }))
  const screens = index(nodes)
  for (const f of p.features) {
    // A condition no screen was found for is on none, not on the one it was filed under.
    for (const id of new Set([!f.unplaced && f.screen, ...(f.links || []).map((l) => l.screen)]))
      screens.get(id)?.items.push(f)
  }
  for (const n of nodes) n.summary = summarize(n.items.map((f) => rows.get(f.id)))
  return { nodes, edges }
}

export const rootId = 'project-goal'
export function goalGraph(p, report) {
  const groups = milestones(p, report)
  const root = { id: rootId, root: true, title: p.goal || p.name, summary: report }
  const edges = groups.map((g) => ({
    from: g.parent || rootId,
    to: g.id,
    kind: g.orphan || g.ready === false ? 'waiting' : 'branch',
    label: g.before?.title,
  }))
  return { nodes: [root, ...groups], edges }
}

// Rank by the longest directed path. A return to an earlier scene does not
// duplicate its node. Break other cycles deterministically, retaining every arrow.
export function layers(nodes, edges) {
  const ranks = new Map(),
    seen = new Set(),
    children = new Map(),
    parents = new Map()
  for (const n of nodes) {
    children.set(n.id, [])
    parents.set(n.id, [])
  }
  const graph = index(nodes)
  for (const e of edges) {
    if (!graph.has(e.from) || !graph.has(e.to)) continue
    if (
      graph.get(e.from).page?.auto &&
      graph.get(e.to).page?.auto &&
      graph.get(e.from).page.steps.length >= graph.get(e.to).page.steps.length
    )
      continue
    children.get(e.from).push(e.to)
    parents.get(e.to).push(e.from)
  }
  const left = new Map(nodes.map((n) => [n.id, parents.get(n.id).length]))
  const ready = nodes.filter((n) => !left.get(n.id)).map((n) => n.id)
  let pos = 0,
    first = 0
  while (seen.size < nodes.length) {
    if (pos === ready.length) {
      while (seen.has(nodes[first].id)) first++
      ready.push(nodes[first].id)
    }
    const key = ready[pos++]
    if (seen.has(key)) continue
    seen.add(key)
    const rank = graph.get(key).rank ?? (ranks.get(key) || 0)
    ranks.set(key, rank)
    for (const child of children.get(key)) {
      if (seen.has(child)) continue
      ranks.set(child, Math.max(rank + 1, ranks.get(child) || 0))
      left.set(child, left.get(child) - 1)
      if (!left.get(child)) ready.push(child)
    }
  }
  const levels = []
  for (const n of nodes) (levels[ranks.get(n.id)] ??= []).push(n)
  let result = levels.filter(Boolean)
  if (result.length === 1 && nodes.length > 3 && !edges.length) {
    const size = Math.ceil(Math.sqrt(nodes.length))
    result = []
    for (let i = 0; i < nodes.length; i += size) result.push(nodes.slice(i, i + size))
  }
  const posns = new Map()
  for (const col of result) {
    const center = (n) => {
      const xs = parents
        .get(n.id)
        .filter((k) => posns.has(k))
        .map((k) => posns.get(k))
      return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0
    }
    const next = (n) => children.get(n.id).length
    col.sort((a, b) => center(a) - center(b) || next(b) - next(a))
    // Keep the longest continuation near the centre of a fan-out.
    if (col.length > 2 && center(col[0]) === center(col.at(-1)) && next(col[0]) > next(col.at(-1))) {
      col.splice(Math.floor((col.length - 1) / 2), 0, col.shift())
    }
    col.forEach((n, i) => posns.set(n.id, i - (col.length - 1) / 2))
  }
  return result
}

export function arrange(model, config) {
  const { w, h, dx, dy, vertical, wrap } = config
  const cols = layers(model.nodes, model.edges)
  const out = new Map()
  let depth = 0
  for (const col of cols) {
    // Nine goals side by side, or nineteen screens stacked in one rank, shrink the graph
    // until no label is legible. Past the limit a rank continues on the next line, with
    // room between its cards for the links that pass through.
    const lines = wrap && col.length > wrap ? Math.ceil(col.length / wrap) : 1
    const per = Math.ceil(col.length / lines)
    const across =
      (vertical ? w : h) + (lines > 1 ? Math.max(vertical ? dx : dy, 44) : vertical ? dx : dy)
    const along = vertical ? h + dy : w + dx
    for (let line = 0; line < lines; line++) {
      const row = col.slice(line * per, (line + 1) * per)
      row.forEach((n, i) => {
        const offset = (i - (row.length - 1) / 2) * across
        out.set(
          n.id,
          vertical ? { x: offset, y: depth * along, w, h } : { x: depth * along, y: offset, w, h },
        )
      })
      depth++
    }
  }
  return out
}
