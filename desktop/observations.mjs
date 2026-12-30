import { maxCount } from './limits.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { picture } from './automation.mjs'
import { id, hash, analyze, readText } from './analyze.mjs'
import { affected, impactScope } from './impact.mjs'
import { cleanObservation, observationFile } from './portable.mjs'
import { save } from './store.mjs'
import { pendingSpecs, predict, waitForSpec } from './specs.mjs'
import { canTouch } from './runtime.mjs'
import { sideBySide } from './lanes.mjs'

const kind = 'aide-observations'
const stamp = (value) => hash(JSON.stringify(value))
const scene = (s) => stamp([s.url, s.file, s.steps || [], s.w, s.h])
const control = (n) => stamp([n.key, n.tag, n.label])
const keyFor = (s, node, gesture, point) => stamp([scene(s), control(node), gesture, point])
const version = (p) =>
  stamp(
    Object.entries(p.scan.files)
      .map(([f, v]) => [f, v.hash])
      .sort(),
  )
const warning = '관찰 기록을 저장하지 못했어요. 기록 폴더 권한과 다른 창의 변경을 확인하세요.'
function locate(p, item) {
  const screens = p.screens.filter((s) => scene(s) === item.scene)
  const s = screens.find((t) => t.id === item.screen) || (screens.length === 1 ? screens[0] : null)
  const nodes = (s?.pic?.nodes || []).filter((n) => canTouch(n) && control(n) === item.control)
  const node = nodes.length === 1 ? nodes[0] : null
  return { s, node, index: node ? s.pic.nodes.indexOf(node) : -1 }
}
// Keep a one-way anchor for the source location, never the implementation text.
// A change in an unrelated function can move an otherwise valid line.
function anchors(p, refs, cache = new Map()) {
  return refs.flatMap((ref) => {
    const { file, line, anchor } = ref
    const digest = p.scan.files[file]?.hash
    if (digest === ref.digest && anchor) return [ref]
    if (!digest || (!anchor && digest !== ref.digest)) return []
    if (!cache.has(file)) {
      let lines = []
      try {
        const text = readText(p.root, file)
        if (hash(text) === digest) lines = text.split(/\r?\n/)
      } catch {}
      cache.set(file, lines)
    }
    const lines = cache.get(file)
    const at = lines[line - 1]
    if (!anchor) return at ? [{ ...ref, anchor: hash(at) }] : [ref]
    if (at && hash(at) === anchor) return [{ ...ref, digest }]
    const matches = lines.flatMap((v, i) => (hash(v) === anchor ? [i + 1] : []))
    if (matches.length !== 1) return []
    const offset = matches[0] - line
    return [
      {
        ...ref,
        digest,
        line: matches[0],
        start: Math.max(1, ref.start + offset),
        end: Math.min(lines.length, ref.end + offset),
      },
    ]
  })
}
function summary(i) {
  const text = (x) => (typeof x === 'string' ? x.slice(0, 160) : '')
  const changes = i.result?.changes
  return cleanObservation({
    id: i.id,
    title: text(i.title),
    label: text(i.label),
    at: Number.isSafeInteger(i.at) ? i.at : null,
    description: Array.isArray(changes) ? changes.slice(0, 3).map(text).join(' · ') : '',
  })
}
function snapshot(p, s, node, gesture, point, raw, previous, files = []) {
  const { dependencies, ...result } = raw
  result.refs = anchors(p, result.refs || [])
  const observedAt = Date.now()
  const prior = previous?.result
  const outcome = (r) =>
    stamp([
      r.changes,
      r.events,
      r.hint,
      r.checks?.map((c) => [c.kind, c.expected, c.status]),
      r.ellipse,
      (r.timing || []).map((t) =>
        t.replace(/실측 [\d.]+초 후/, '실측 후').replace(/약 [\d.]+초 시점/, '관찰 시점'),
      ),
    ])
  const changed = !!prior && outcome(prior) !== outcome(result)
  const history = prior
    ? [
        { at: previous.at, changes: prior.changes, timing: prior.timing, files: previous.files },
        ...previous.history,
      ].slice(0, 20)
    : []
  return cleanObservation({
    id: keyFor(s, node, gesture, point),
    scene: scene(s),
    screen: s.id,
    title: s.title,
    control: control(node),
    label: node.label,
    box: node.box,
    gesture,
    point,
    at: observedAt,
    files,
    changed,
    history,
    result,
    dependencies,
  })
}
// Never use executable steps from the project directory. Only locally observed,
// unmodified records can replay, against a unique current screen and DOM control.
export class ObservationBook {
  constructor(folder) {
    this.folder = folder
    this.items = []
  }
  open(p) {
    if (this.project === p && this.offline === p.offline) return
    this.offline = p.offline
    this.project = p
    this.raw = undefined
    this.items = []
    this.last = null
    this.warning = null
    this.trusted = new Set()
    this.local = path.join(this.folder, 'observations-' + p.id + '.json')
    if (p.demo || p.offline) return
    try {
      const raw = observationFile(p)?.read()
      if (!raw) return
      const value = JSON.parse(raw)
      if (
        value.format !== kind ||
        value.version !== 1 ||
        !Array.isArray(value.items) ||
        value.items.length > maxCount.observations
      )
        throw Error()
      this.raw = raw
      const known = fs.existsSync(this.local) ? JSON.parse(fs.readFileSync(this.local, 'utf8')) : {}
      if (
        new Set(value.items.map((i) => i.id)).size !== value.items.length ||
        !value.items.every((i) => /^[a-f0-9]{20}$/.test(i?.id))
      )
        throw Error()
      this.items = value.items
      this.trusted = new Set(this.items.filter((i) => known[i.id] === stamp(i)).map((i) => i.id))
      if (value.last && known.last === stamp(value.last)) this.last = value.last
    } catch {
      this.warning = warning
    }
  }
  commit(items, updated, last = this.last) {
    const p = this.project
    try {
      if (this.warning || items.length > maxCount.observations) throw Error()
      const body = JSON.stringify({ format: kind, version: 1, items, last }, null, 2) + '\n'
      const trust = new Set([...this.trusted, ...updated])
      const known = Object.fromEntries(items.filter((i) => trust.has(i.id)).map((i) => [i.id, stamp(i)]))
      known.last = stamp(last)
      observationFile(p, true).write(body, this.raw)
      this.raw = body
      this.items = items
      this.last = last
      this.trusted = trust
      save(this.local, known)
      return true
    } catch {
      this.warning = warning
      return false
    }
  }
  async sample(p, preview, signal, progress) {
    if (p.demo || p.origin || p.offline || !preview.interaction) return
    const queue = new Map()
    for (const s of p.screens) {
      if (!s.auto || !s.pic || s.kind !== 'html' || s.outdated || s.error) continue
      const actions = p.automation.routes.filter((r) => r.from === s.id && r.current).map((r) => r.step)
      for (const node of s.pic.nodes.filter(canTouch)) {
        if (s.pic.nodes.filter((n) => control(n) === control(node)).length !== 1) continue
        if (!node.inDialog && s.pic.nodes.some((n) => n.tag === 'dialog')) continue
        for (const gesture of node.canvas ? ['tap', 'hold'] : ['tap']) {
          const rules = predict(p, s, node, gesture)
          const explored = actions.some(
            (a) => a.type === 'click' && a.key === node.key && a.label === node.label,
          )
          if (!rules.length && !explored) continue
          queue.set(keyFor(s, node, gesture), {
            s,
            node,
            gesture,
            priority: rules.length + waitForSpec(rules),
          })
        }
      }
    }
    const jobs = [...queue.values()].sort((a, b) => b.priority - a.priority).slice(0, 24)
    const items = []
    await sideBySide(
      jobs,
      async ({ s, node, gesture }, left) => {
        progress?.('코드 명세와 실행 비교 · 남은 검사 ' + left() + ' / ' + jobs.length)
        try {
          const result = await preview.interaction(
            p,
            s,
            node,
            signal || new AbortController().signal,
            gesture,
          )
          if (result?.observed) {
            if (!result.dependencies?.length) result.dependencies = impactScope(p, s)
            items.push(snapshot(p, s, node, gesture, undefined, result))
          }
        } catch (e) {
          if (signal?.aborted) throw e
        }
      },
      signal,
    )
    if (signal?.aborted) throw Error('자동 설정을 중단했어요.')
    if (!items.length) return
    if (version({ scan: await analyze(p.root) }) !== version(p) || signal?.aborted)
      throw Error('비교 중 프로젝트가 변경됐어요. 다시 분석해 주세요.')
    return items
  }
  saveSamples(p, items) {
    if (!items?.length) return
    this.open(p)
    const ids = new Set(items.map((i) => i.id))
    this.commit([...items.sort((a, b) => b.at - a.at), ...this.items.filter((i) => !ids.has(i.id))], ids)
  }
  remember(p, s, node, gesture, point, result) {
    this.open(p)
    if (!result.observed || p.demo || p.offline || p.origin) return false
    if (s.pic.nodes.filter((n) => canTouch(n) && control(n) === control(node)).length !== 1) return false
    const id = keyFor(s, node, gesture, point)
    const prior = this.items.find((i) => i.id === id)
    if (!result.dependencies?.length) result.dependencies = impactScope(p, s)
    const item = snapshot(p, s, node, gesture, point, result, this.trusted.has(id) ? prior : null)
    return this.commit([item, ...this.items.filter((i) => i.id !== id)], [id])
  }
  view(p) {
    this.open(p)
    const entries = [],
      external = [],
      cache = new Map()
    for (const item of this.items) {
      if (!this.trusted.has(item.id)) {
        external.push(summary(item))
        continue
      }
      const { s, index } = locate(p, item)
      const stale =
        item.error ||
        (!s || index < 0 || s.outdated || s.error || p.origin || p.offline
          ? '화면을 다시 확인해 주세요.'
          : affected(p, item.dependencies).length
            ? '코드가 바뀌어 재검증이 필요해요.'
            : null)
      const refs = stale ? [] : anchors(p, item.result.refs || [], cache)
      const checks = stale
        ? []
        : item.result.checks?.map((c) => {
            const old = item.result.refs?.find((r) => r.file === c.file && r.line === c.line)
            const current =
              old &&
              refs.find((r) => r.file === c.file && r.anchor === old.anchor && r.role === old.role)
            return current ? { ...c, line: current.line } : c
          })
      entries.push({
        id: item.id,
        screen: s?.id,
        title: item.title,
        index,
        label: item.label,
        point: item.point,
        gesture: item.gesture,
        ...item.result,
        checks,
        refs,
        observedAt: item.at,
        files: item.files,
        history: item.history,
        changed: item.changed,
        stale,
        saved: true,
      })
    }
    return {
      entries,
      planned: cleanObservation(pendingSpecs(p, entries)),
      last: this.last,
      warning: this.warning,
      imported: external.length,
      external,
    }
  }
  async recheck(p, preview, signal, progress) {
    this.open(p)
    if (!this.trusted.size || this.warning || p.offline || p.origin || p.demo) return false
    const initial = this.raw
    const items = this.items.slice(),
      jobs = []
    const scan = version(p)
    const pages = new Set(items.filter((i) => this.trusted.has(i.id)).map((i) => locate(p, i).s))
    const late = [...pages].filter(
      (s) =>
        s?.outdated &&
        !(s.auto && p.automation) &&
        s.kind === 'html' &&
        (!s.scene || Array.isArray(s.steps)),
    )
    await sideBySide(
      late,
      async (s) => {
        try {
          const meta = await preview.probe(p, s, s.steps || [], signal, true)
          if (signal?.aborted) return
          s.pic = picture(meta, id())
          s.dependencies = meta.dependencies
          delete s.outdated
          delete s.error
        } catch {
          /* The page stays outdated and its records wait for the next check. */
        }
      },
      signal,
    )
    if (signal?.aborted) return false
    for (const [i, item] of items.entries()) {
      if (!this.trusted.has(item.id)) continue
      const { s, node } = locate(p, item)
      const files = affected(p, item.dependencies)
      const unavailable = !node || s.outdated || s.error
      if (item.error && item.attempt === scan && unavailable) continue
      if (!files.length && !item.error && !unavailable && stamp(node.box) === stamp(item.box)) continue
      if (item.error && item.attempt === scan && item.missing === !!unavailable) continue
      jobs.push({ s, node, i, item, files: files.length ? files : ['화면 영역'] })
    }
    if (!jobs.length) return false
    // The longest waits start first, so none is left running alone at the end.
    const waits = new Map(
      jobs.map((j) => [j, j.node ? waitForSpec(predict(p, j.s, j.node, j.item.gesture)) : 0]),
    )
    await sideBySide(
      [...jobs].sort((a, b) => waits.get(b) - waits.get(a)),
      async ({ s, node, i, item, files }, left) => {
        progress?.('동작 재검증 · ' + item.label + ' · 남은 검사 ' + left() + ' / ' + jobs.length)
        let result
        if (
          node &&
          !s.outdated &&
          !s.error &&
          s.kind === 'html' &&
          (!item.point || stamp(node.box) === stamp(item.box))
        ) {
          try {
            result = await preview.interaction(
              p,
              s,
              node,
              signal || new AbortController().signal,
              item.gesture,
              item.point,
            )
          } catch {}
        }
        if (signal?.aborted) return
        if (result?.observed) {
          if (!result.dependencies?.length) result.dependencies = impactScope(p, s)
          items[i] = snapshot(p, s, node, item.gesture, item.point, result, item, files)
        } else
          items[i] = {
            ...item,
            attempt: scan,
            missing: !!(!node || s.outdated || s.error),
            error: result?.message || '요소를 다시 확인할 수 없어 이전 결과를 보존했어요.',
          }
      },
      signal,
    )
    if (signal?.aborted) return false
    if (
      this.project !== p ||
      signal?.aborted ||
      version({ scan: await analyze(p.root) }) !== scan ||
      signal?.aborted ||
      initial !== this.raw
    )
      return false
    const last = {
      at: Date.now(),
      kept: this.trusted.size - jobs.length,
      results: jobs.map(({ i, item, files }) => ({
        id: item.id,
        label: item.label,
        files,
        status: items[i].error ? 'pending' : items[i].changed ? 'changed' : 'checked',
      })),
    }
    return this.commit(
      items,
      jobs.map((j) => j.item.id),
      last,
    )
  }
}
