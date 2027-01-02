import { hashOf } from './hash-routes.mjs'
import { maxText } from './limits.mjs'
import { summarize } from './progress.mjs'

// A route is identified by its entry point and its exact sequence of inputs.
// In particular, the same selector may perform several different actions.
const pathKey = (base, steps) => JSON.stringify([base, steps])
const usable = (s) => !!s.pic && !s.error && !s.outdated
const fromTest = (f, rows) =>
  f.autoTest && f.proof?.method === '자동 실행 검사' && rows.get(f.id)?.verified
const edgeKey = (from, to) => JSON.stringify([from, to])
function routes(p) {
  const paths = new Map()
  for (const s of p.screens) {
    if (!s.auto || !usable(s)) continue
    const key = pathKey(s.auto.base, s.steps || [])
    paths.set(key, paths.has(key) ? null : s)
  }
  return (base, steps) => paths.get(pathKey(base, steps))
}

export function transitions(p, report) {
  const rows = new Map(report.rows.map((r) => [r.id, r]))
  const find = routes(p)
  const pages = new Map(p.screens.map((s) => [s.id, s]))
  const pairs = new Map()
  function connect(a, b, kind, label, feature) {
    if (!a || !b || a === b) return
    const id = edgeKey(a.id, b.id)
    let edge = pairs.get(id)
    if (!edge) {
      edge = { from: a.id, to: b.id, kind, actions: [] }
      pairs.set(id, edge)
    }
    if (kind === 'run' && feature) edge.kind = 'run'
    if (
      kind === edge.kind &&
      !edge.actions.some((action) => action.label === label && action.feature === feature)
    )
      edge.actions.push({ label, feature })
  }
  for (const f of p.features) {
    if (!fromTest(f, rows)) continue
    const t = f.autoTest
    const previous = find(t.base, t.steps.slice(0, -1))
    const current = pages.get(f.screen)
    if (t.steps.length && current?.auto?.base === t.base && usable(current))
      connect(previous, current, 'run', t.steps.at(-1).label, f.id)
  }
  for (const page of p.screens) {
    const steps = page.steps
    if (!steps?.length || !usable(page)) continue
    if (page.auto) {
      const before = find(page.auto.base, steps.slice(0, -1))
      if (before && !pairs.has(edgeKey(before.id, page.id)))
        connect(before, page, 'run', steps.at(-1).label)
    } else if (page.scene) {
      const before = p.screens.find((s) => !s.scene && s.url === page.url)
      connect(before, page, 'record', steps.map((t) => t.label).join(' → ') || '저장된 조작')
    }
  }
  // Returning to an existing screen need not be a separate completion criterion.
  for (const r of p.automation?.routes || p.localRoutes || []) {
    const a = pages.get(r.from),
      b = pages.get(r.to)
    if (r.current && a && b && usable(a) && usable(b) && !pairs.has(edgeKey(a.id, b.id)))
      connect(a, b, 'run', r.step.label)
  }
  const files = new Map(
    p.screens.filter((s) => s.file && !s.scene && !hashOf(s.url)).map((s) => [s.file, s]),
  )
  for (const [a, b] of p.scan.edges) {
    if (/\.html?$/i.test(a) && /\.html?$/i.test(b))
      connect(files.get(a), files.get(b), 'source', 'HTML 참조')
  }
  // A shared condition need not represent navigation. Use a dotted, undirected line.
  for (const f of p.features)
    for (const link of f.links || []) {
      const other = pairs.get(edgeKey(f.screen, link.screen))
      if (!other) connect(pages.get(link.screen), pages.get(f.screen), 'shared', f.title, f.id)
    }
  return Array.from(pairs.values())
}

export function defaultGroups(p) {
  const saved = p.roadmap || []
  const byId = new Map(saved.map((x) => [x.id, x]))
  const owners = new Map(saved.flatMap((x) => x.items.map((id) => [id, x.id])))
  const lists = new Map()
  for (const item of p.features) {
    const id = owners.get(item.id) || (item.unplaced ? 'unplaced' : item.screen)
    if (!lists.has(id)) lists.set(id, [])
    lists.get(id).push(item)
  }
  const screens = new Set(p.screens.map((s) => s.id))
  const basis = [
    ...p.screens,
    ...(lists.has('unplaced') && !byId.has('unplaced')
      ? [{ id: 'unplaced', title: '화면 미지정' }]
      : []),
    ...saved.filter((x) => !screens.has(x.id)),
  ]
  return basis.flatMap((s) => {
    if (!lists.has(s.id)) return []
    const edit = byId.get(s.id)
    return [
      {
        id: s.id,
        title: edit?.title || s.title,
        items: lists.get(s.id),
        custom: !screens.has(s.id),
        edit,
      },
    ]
  })
}

// Match previous steps in recorded tests, never a return trip. Keep a failed
// prerequisite visible as waiting, without attributing any completion to it.
export function milestones(p, report, strict = false) {
  const rows = new Map(report.rows.map((r) => [r.id, r]))
  const tested = new Map()
  for (const f of p.features) {
    if (f.proof?.method !== '자동 실행 검사' || !f.autoTest?.steps?.length) continue
    const { base, steps } = f.autoTest
    tested.set(pathKey(base, steps), f)
  }
  const goals = defaultGroups(p)
  const groupOf = new Map(goals.flatMap((g) => g.items.map((f) => [f.id, g])))
  const pages = new Map(p.screens.map((s) => [s.id, s]))
  const all = new Map(p.features.map((f) => [f.id, f]))
  function parentOf(g) {
    const s = pages.get(g.id)
    if (g.edit?.before !== undefined) return all.get(g.edit.before)
    if (!s?.auto) return
    for (let n = (s.steps?.length || 0) - 1; n > 0; n--) {
      const f = tested.get(pathKey(s.auto.base, s.steps.slice(0, n)))
      if (f && groupOf.get(f.id) !== g && f.screen !== s.id) return f
    }
  }
  for (const goal of goals) {
    goal.summary = summarize(goal.items.map((f) => rows.get(f.id)))
    goal.before = parentOf(goal)
    goal.manual = goal.edit?.before !== undefined
    goal.orphan = goal.manual && !!goal.edit.before && !goal.before
  }
  // Apply explicit links first. Refuse a circular edit before mutating the record.
  const parents = new Map()
  for (const g of [...goals].sort((a, b) => Number(b.manual) - Number(a.manual))) {
    if (!g.before) continue
    const parent = groupOf.get(g.before.id)
    let cur = parent
    while (cur && cur !== g) cur = parents.get(cur)
    if (cur === g) {
      if (strict) throw Error('선행 조건이 순환해요. 다른 목표의 조건을 선택하세요.')
      g.before = null
      g.orphan = true
      continue
    }
    parents.set(g, parent)
    g.parent = parent.id
    g.ready = !!rows.get(g.before.id)?.verified
  }
  return goals
}

export function editMilestone(p, report, args, newId) {
  const groups = defaultGroups(p)
  const current = groups.find((g) => g.id === args.id)
  if (args.id && !current) throw Error('수정할 목표가 사라졌어요.')
  const id = current?.id || newId
  const entries = (p.roadmap || []).filter((x) => x.id !== id)
  if (args.reset && current) {
    p.roadmap = entries
    return
  }
  const title = String(args.title || '').trim()
  if (!title || title.length > maxText.milestone)
    throw Error('목표 이름을 ' + maxText.milestone + '자 이내로 입력하세요.')
  const allowed = new Set(p.features.map((f) => f.id))
  const items = [...new Set(args.items || [])]
  if (!items.length || items.some((k) => !allowed.has(k)))
    throw Error('이 목표에 포함할 조건을 골라 주세요.')
  if (args.before && !allowed.has(args.before)) throw Error('선행 조건을 다시 선택하세요.')
  const moved = new Set(items)
  const custom = !current || current.custom
  if (!custom && current.items.some((f) => f.screen === id && !moved.has(f.id)))
    throw Error('기준 화면의 조건은 다른 목표에서 가져올 수 있어요.')
  const next = entries.map((x) => ({ ...x, items: x.items.filter((k) => !moved.has(k)) }))
  next.push({ id, title, items, ...(args.before === undefined ? {} : { before: args.before || null }) })
  milestones({ ...p, roadmap: next }, report, true)
  p.roadmap = next.filter((x) => x.items.length || p.screens.some((s) => s.id === x.id))
}
