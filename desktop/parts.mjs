import { maxText } from './limits.mjs'
import { inventory, sourceFiles, secret } from './discovery.mjs'
import { withoutKeys } from './passwords.mjs'
import { policyTables } from './policies.mjs'
import { observations, checkStop } from './explore.mjs'
import { canonical } from './planned.mjs'
import { hash, readText } from './analyze.mjs'
import { followUpFor, projectActions } from './actions.mjs'
import { assignViews, coverage, nameOf, oversized, partition } from './partition.mjs'
import { infer } from './agent.mjs'

const atOnce = 3
const reviewBudget = 150000
const limited = /한도/

// The decision is measured, not asked: how much source one request would leave out.
export function projectSize(p) {
  const files = sourceFiles(p)
  const single = coverage(p, files, [...inventory(p, true).ranges.values()])
  if (!oversized(single)) return { ...single, files: files.length, parts: null }
  const parts = partition(p, single.sizes)
  return { ...single, files: files.length, parts: parts.length > 1 ? parts : null }
}

export function prepareParts(p, parts, analysis, input) {
  const all = observations(analysis)
  const assigned = assignViews(p, parts, analysis.views)
  const sources = sourceFiles(p).map((file) => {
    const text = readText(p.root, file)
    if (hash(text) !== p.scan.files[file].hash)
      throw Error('분석 중 소스가 바뀌었어요. 자동 설정을 다시 시작하세요.')
    return { file, text: withoutKeys(text) }
  })
  const tables = policyTables(p, sources, analysis.views)
  const groups = parts.map((part) => ({ ...part, name: nameOf(p, part) }))
  let offset = 0
  return groups.map((part, i) => {
    const { request, ranges, planDocs } = inventory(p, true, null, { ...part, offset })
    offset += request.snippets.length
    const refs = new Set(assigned[i].map((v) => v.ref))
    const own = (x) => refs.has(x.ref)
    return {
      name: part.name,
      actions: projectActions(p, [...part.own]),
      ranges,
      planDocs,
      snippets: request.snippets,
      tables: tables.filter((t) => part.own.has(t.file)),
      request: {
        part: {
          number: i + 1,
          total: groups.length,
          files: [...part.own].slice(0, 200),
          others: groups.filter((g) => g !== groups[i]).map((g) => g.name),
        },
        ...request,
        ownPages: p.screens
          .filter((s) => !s.scene && part.own.has(s.file) && request.pages.includes(s.url))
          .map(({ url, file }) => ({ url, file })),
        plannedUI: input.plans.length,
        knownMismatches: input.request.knownMismatches,
        policyTables: tables.filter((t) => part.own.has(t.file)),
        unitTests: input.units
          .filter((u) => u.imports.some((f) => part.own.has(f)))
          .slice(0, 100)
          .map(({ digest, print, lines, ...unit }) => unit),
        extraChecks: (input.request.extraChecks || []).filter(own),
        savedValues: (input.request.savedValues || []).filter((v) => part.own.has(v.file)),
        sourceFacts: (input.request.sourceFacts || []).filter((v) => part.own.has(v.file)),
        externalActions: all.externalActions.filter(own),
        views: all.views.filter(own),
        nearbyViews: all.views
          .filter((v) => !own(v))
          .map(({ ref, route, state, elements }) => ({
            ref,
            route,
            state,
            elements: elements.slice(0, 6),
          })),
        traces: all.traces.filter((t) => refs.has(t.to)),
      },
    }
  })
}

const provable = (f) => !!f.trace || /\bU\d/.test(f.evidence)
const strength = (f) =>
  (f.support === 'direct' ? 4 : 0) + (f.trace ? 2 : 0) + (/\bU\d/.test(f.evidence) ? 1 : 0)
// Exact repeats need no AI. Near repeats are left for the reviewer.
export function mergeParts(outs) {
  const features = []
  const queues = outs.map((o) => [...o.features])
  // Take turns, so that a limit never drops the last screens entirely.
  while (queues.some((q) => q.length))
    for (const q of queues) {
      const f = q.shift()
      if (!f) continue
      const same = features.findIndex(
        (x) =>
          canonical(x.title) === canonical(f.title) ||
          canonical(x.condition) === canonical(f.condition) ||
          (f.trace && x.trace === f.trace),
      )
      if (same < 0) features.push(f)
      else if (strength(f) > strength(features[same])) features[same] = f
    }
  return {
    goal: outs[0].goal,
    reply: outs[0].reply,
    prototypes: [],
    scenes: outs.flatMap((o) => o.scenes),
    features,
    mismatches: outs.flatMap((o) => o.mismatches),
    policies: outs.flatMap((o) => o.policies),
  }
}

const refsOf = (value) =>
  (Array.isArray(value) ? value : String(value || '').split(/[,\s]+/)).filter((r) => /^S\d+$/.test(r))
export function reviewRequest(out, snippets, planned) {
  const byId = new Map(snippets.map((s) => [s.id, s]))
  const shown = new Set()
  let room = reviewBudget
  const cite = (evidence) => {
    const refs = refsOf(evidence)
    for (const ref of refs) {
      const s = byId.get(ref)
      if (!s || shown.has(ref) || s.code.length > room) continue
      room -= s.code.length
      shown.add(ref)
    }
    return { evidence: refs, complete: refs.length > 0 && refs.every((r) => shown.has(r)) }
  }
  const number = (list, pick) => list.map((x, i) => ({ number: i + 1, ...pick(x), ...cite(x.evidence) }))
  const request = {
    mismatches: number(out.mismatches, ({ title, quote, actual, condition }) => ({
      title,
      quote,
      actual,
      condition,
    })),
    features: number(out.features, ({ title, condition, screen, support }) => ({
      title,
      condition,
      screen,
      support,
    })),
    policies: number(out.policies, ({ title, rule, screen }) => ({ title, rule, screen })),
    goals: planned,
  }
  request.snippets = [...shown].map((r) => ({ id: r, file: byId.get(r).file, code: byId.get(r).code }))
  return request
}

const lists = { feature: 'features', mismatch: 'mismatches', policy: 'policies' }
// The reviewer can only remove or weaken. It never adds a condition or a pass.
export function applyReview(out, request, review) {
  const removed = new Map(),
    weakened = [],
    notes = []
  const keyOf = (kind, n) => kind + n
  for (const c of review.changes) {
    const list = lists[c.kind]
    const item = out[list][c.number - 1]
    const key = keyOf(c.kind, c.number)
    const note = String(c.note || '').trim()
    if (!item || removed.has(key) || !note || secret.test(note)) continue
    const target = c.verdict === 'mismatch' ? 'mismatch' : c.kind
    if (c.verdict === 'unsupported') {
      // Without every cited snippet in view, the reviewer cannot rule on it.
      if (!request[list][c.number - 1].complete) continue
      if (c.kind === 'feature') {
        if (item.support !== 'direct') continue
        weakened.push(item)
      } else removed.set(key, item)
    } else {
      const kept = out[lists[target]][c.of - 1]
      if (!kept || kept === item || removed.has(keyOf(target, c.of))) continue
      if (c.verdict === 'mismatch' && c.kind !== 'feature') continue
      // Of two equal conditions, keep the one that can be run.
      const swap = c.kind === target && c.kind === 'feature' && provable(item) && !provable(kept)
      if (swap) {
        removed.set(keyOf(target, c.of), kept)
        notes.push({
          kind: c.kind,
          verdict: c.verdict,
          title: kept.title.slice(0, maxText.title),
          note: note.slice(0, maxText.partNote),
        })
        continue
      }
      removed.set(key, item)
    }
    notes.push({
      kind: c.kind,
      verdict: c.verdict,
      title: item.title.slice(0, maxText.title),
      note: note.slice(0, maxText.partNote),
    })
  }
  const gone = new Set(removed.values())
  const left = (list) => list.filter((x) => !gone.has(x))
  return {
    out: {
      ...out,
      goal: review.goal || out.goal,
      reply: review.reply || out.reply,
      features: left(out.features).map((f) => (weakened.includes(f) ? { ...f, support: 'partial' } : f)),
      mismatches: left(out.mismatches),
      policies: left(out.policies),
    },
    notes,
  }
}

export async function analyzeParts(p, parts, analysis, input, options) {
  const { provider, data, signal, progress, execute = infer } = options
  const jobs = prepareParts(p, parts, analysis, input)
  const quiet = () => {}
  const outs = []
  const failed = []
  let next = 0,
    done = 0,
    stopped
  let last = jobs.reduce((n, job) => n + job.snippets.length, 0)
  const asked = { actions: 0, features: 0 }
  // The first answer of a part names the main features. What a user can do beyond them is
  // asked for by name. Without an answer the part keeps what it has.
  async function complete(job, out) {
    const more = followUpFor(p, job, out.features, job.actions, () => ++last)
    if (!more || stopped) return
    try {
      const query = JSON.stringify(more.request)
      const answer = await execute({ p, provider, data, signal, progress: quiet, mode: 'part', query })
      job.snippets.push(...more.snippets)
      out.features.push(...answer.features)
      asked.actions += more.request.missedActions.length
      asked.features += answer.features.length
    } catch (error) {
      checkStop(signal)
      if (limited.test(error.message)) stopped = error
    }
  }
  const report = () =>
    progress(
      '프로젝트가 커서 화면별로 나눠 분석하고 있어요 · ' + done + ' / ' + jobs.length + '개 묶음 완료',
    )
  report()
  async function worker() {
    while (next < jobs.length && !stopped) {
      const i = next++
      const job = jobs[i]
      for (let attempt = 1; ; attempt++) {
        checkStop(signal)
        try {
          const query = JSON.stringify(job.request)
          outs[i] = await execute({ p, provider, data, signal, progress: quiet, mode: 'part', query })
          await complete(job, outs[i])
          break
        } catch (error) {
          checkStop(signal)
          if (limited.test(error.message)) stopped = error
          if (!stopped && attempt < 2) continue
          failed.push({ name: job.name, error: error.message })
          break
        }
      }
      done++
      report()
    }
  }
  await Promise.all(Array.from({ length: Math.min(atOnce, jobs.length) }, worker))
  checkStop(signal)
  const answered = jobs.filter((_, i) => outs[i])
  for (const [i, job] of jobs.entries())
    if (!outs[i] && !failed.some((f) => f.name === job.name))
      failed.push({ name: job.name, error: stopped?.message || '' })
  // Half a project would look like a complete one.
  if (answered.length <= jobs.length / 2) throw stopped || Error(failed[0].error)
  const merged = mergeParts(outs.filter(Boolean))
  const snippets = answered.flatMap((j) => j.snippets)
  let result = { out: merged, notes: [] }
  let reviewed = false
  if (!stopped)
    try {
      progress('나눠 분석한 결과의 중복과 근거를 검토하고 있어요')
      const request = reviewRequest(
        merged,
        snippets,
        outs.filter(Boolean).map((o) => o.goal),
      )
      const review = await execute({
        p,
        provider,
        data,
        signal,
        progress: quiet,
        mode: 'review',
        query: JSON.stringify(request),
      })
      result = applyReview(merged, request, review)
      reviewed = true
    } catch (error) {
      checkStop(signal)
      result.error = error.message
    }
  const ranges = new Map(answered.flatMap((j) => [...j.ranges]))
  return {
    out: result.out,
    input: {
      ...input,
      ranges,
      planDocs: answered[0].planDocs,
      request: { ...input.request, snippets, policyTables: answered.flatMap((j) => j.tables) },
      // Every part may name twenty, and the answers about left out actions come on top.
      limits: { features: Math.max(80, result.out.features.length), mismatches: 60, policies: 90 },
    },
    summary: {
      count: jobs.length,
      names: jobs.map((j) => j.name),
      failed: failed.map((f) => f.name),
      reviewed,
      ...(asked.actions && { followUp: asked }),
      changes: result.notes,
    },
  }
}
