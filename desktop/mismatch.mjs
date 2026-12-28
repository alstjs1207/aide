import { hash, id, readText, record, relocate } from './analyze.mjs'
import { recordImplementation, sourceRange } from './evidence.mjs'
import { canonical } from './planned.mjs'
import { secret } from './discovery.mjs'

// A plan and its code disagree. Neither side becomes a completion condition
// until the user decides which one is right.
export const mismatchStates = ['open', 'plan', 'code', 'dismissed']
export const openMismatches = (p) => (p.mismatches || []).filter((m) => m.state === 'open')

const clean = (value, max) =>
  String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, max)
const plain = (line) =>
  line
    .replace(/^\s*(?:[-*+>]|\d+[.)]|#{1,6})\s+/, '')
    .replace(/[`*_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
const pendingItem = /^\s*(?:[-*+]|\d+[.)])\s+\[ \]/

// The model must cite text it was shown. Keep the whole sentence, so a later
// analysis quoting another part of it still refers to the same decision.
export function locate(plans, quote) {
  const wanted = String(quote || '')
    .split(/\r?\n/)
    .map(plain)
    .filter(Boolean)
    .join(' ')
  if (canonical(wanted).length < 3) return
  // A hard-wrapped paragraph puts one sentence on up to four lines.
  for (let span = 1; span <= 4; span++)
    for (const { file, digest, lines } of plans)
      for (let i = 0; i + span <= lines.length; i++) {
        const group = lines.slice(i, i + span)
        if (group.some((l) => pendingItem.test(l.text) || (span > 1 && !l.text.trim()))) continue
        const parts = group.map((l) => plain(l.text))
        const body = parts.join(' ')
        const at = body.indexOf(wanted)
        // A match past the first line belongs to a later, tighter group.
        if (at < 0 || (span > 1 && at > parts[0].length)) continue
        let start = 0
        for (const part of body.split(/(?<=[.!?。])\s+/)) {
          if (at < start + part.length) {
            const planned =
              at + wanted.length <= start + part.length ? part : body.slice(start, at + wanted.length)
            return { file, line: group[0].line, digest, planned: planned.slice(0, 400) }
          }
          start += part.length + 1
        }
      }
}
const keyOf = (found) => hash(found.file + '\n' + canonical(found.planned))

// Everything is checked against the current files before it reaches the project.
export function collectMismatches(p, input, raws, { provider, screenOf, existingOf = () => null }) {
  const items = []
  let skipped = 0
  for (const raw of raws.slice(0, input.limits?.mismatches || 24)) {
    const doc = locate(input.planDocs || [], raw.quote)
    const refs = [...new Set(String(raw.evidence || '').split(/[,\s]+/))].filter(Boolean)
    const sources = []
    if (refs.length <= 6)
      for (const ref of refs) {
        const range = input.ranges.get(ref)
        if (!range) continue
        try {
          const { file, start, end, digest, quote, valid } = sourceRange(p, range)
          if (valid) sources.push({ file, start, end, digest, print: hash(quote) })
        } catch {
          /* The file changed while the answer was being prepared. */
        }
      }
    const title = clean(raw.title, 90),
      actual = clean(raw.actual, 600),
      condition = clean(raw.condition, 800),
      check = clean(raw.check, 500)
    if (
      !doc ||
      !sources.length ||
      !canonical(title) ||
      !canonical(actual) ||
      !canonical(condition) ||
      !check ||
      secret.test([title, actual, condition, check, doc.planned].join('\n'))
    ) {
      skipped++
      continue
    }
    const { planned, ...position } = doc
    const key = keyOf(doc)
    const same = items.find((m) => m.key === key)
    if (same) {
      // One sentence can promise two things. Keep both differences on one card.
      if (!same.actual.includes(actual)) same.actual = clean(same.actual + ' ' + actual, 1200)
      if (!same.condition.includes(condition))
        same.condition = clean(same.condition + ' ' + condition, 800)
      for (const s of sources)
        if (!same.sources.some((x) => x.file === s.file && x.start === s.start)) same.sources.push(s)
      continue
    }
    items.push({
      id: id(),
      key,
      state: 'open',
      at: Date.now(),
      provider,
      title,
      planned,
      doc: position,
      actual,
      condition,
      check,
      screen: screenOf(raw) || p.screens[0].id,
      existing: existingOf(raw) || null,
      sources,
    })
  }
  return { items, skipped }
}
// The description of current behavior belongs to the mismatch, not to a second,
// passing-looking condition with the same meaning.
export const repeats = (items, { title, condition }) =>
  items.some(
    (m) =>
      canonical(m.title) === canonical(title) ||
      canonical(m.actual) === canonical(condition) ||
      canonical(m.condition) === canonical(condition),
  )

export function mergeMismatches(p, found) {
  const kept = []
  const fresh = new Map(found.map((m) => [m.key, m]))
  for (const m of p.mismatches || []) {
    const next = fresh.get(m.key)
    if (m.state !== 'open') {
      // A decision holds while the condition it made, or the code it accepted, is there.
      const answered =
        m.state === 'plan'
          ? p.features.some((f) => f.id === m.feature)
          : m.sources.every((s) => p.scan.files[s.file] && relocate(p, s))
      if (answered || !next) {
        kept.push(m)
        fresh.delete(m.key)
      }
    } else if (next) {
      kept.push({ ...next, id: m.id, at: m.at })
      fresh.delete(m.key)
    } else if (!m.stale) kept.push(m) // One missing answer is not proof of a fix.
  }
  p.mismatches = [...kept, ...fresh.values()].slice(0, 80)
}

// Unrelated edits only move a citation. An edited sentence or code block means
// the described difference may no longer exist.
export function syncMismatches(p) {
  for (const m of openMismatches(p)) {
    let stale = null
    try {
      const digest = p.scan.files[m.doc.file]?.hash
      if (digest !== m.doc.digest) {
        const lines = digest
          ? readText(p.root, m.doc.file)
              .split(/\r?\n/)
              .map((text, i) => ({ line: i + 1, text }))
          : []
        const doc = locate([{ file: m.doc.file, digest, lines }], m.planned)
        if (doc) m.doc = { file: doc.file, line: doc.line, digest }
        else stale = 'doc'
      }
      const sources = m.sources.map((s) => (p.scan.files[s.file] ? relocate(p, s) : undefined))
      if (sources.every(Boolean)) m.sources = sources
      else stale ??= 'code'
    } catch {
      stale ??= 'code'
    }
    if (stale) m.stale = stale
    else delete m.stale
  }
}
export const citation = (m) => '‘' + m.planned + '’ (' + m.doc.file + ' ' + m.doc.line + '행)'

const drop = (f) => {
  for (const key of ['autoTest', 'supplement', 'suggestion', 'pendingReason']) delete f[key]
  if (f.implementation) f.implementation.expired = true
}
// The user, never the model, decides which side is right. The original document
// and code stay untouched; only the completion condition follows the decision.
export function resolveMismatch(p, a, { add, select }) {
  const m = (p.mismatches || []).find((x) => x.id === a.id)
  if (!m) throw Error('불일치 항목을 찾을 수 없어요. 다시 분석하세요.')
  if (a.choice === 'reopen') return reopen(p, m)
  if (m.state !== 'open') throw Error('이미 처리한 불일치예요.')
  if (a.choice === 'dismiss') {
    m.state = 'dismissed'
    m.decidedAt = Date.now()
    record(p, null, '기획 불일치 제외 · ' + m.title)
    return m
  }
  if (!['plan', 'code'].includes(a.choice)) throw Error('기획과 코드 중 맞는 쪽을 선택하세요.')
  const planned = a.choice === 'plan'
  if (m.stale === 'doc' || (m.stale && !planned))
    throw Error('비교한 기획이나 코드가 바뀌었어요. 다시 분석한 뒤 선택하세요.')
  const condition = planned ? m.condition : m.actual
  const check = planned ? m.check : '현재 동작을 재현해 다음 결과를 확인: ' + m.actual.slice(0, 460)
  const plan =
    (planned ? '기획 기준 ' : '기획과 다르지만 현재 코드를 기준으로 결정 ') +
    citation(m) +
    (planned ? '\n비교 당시 코드: ' + m.actual : '')
  const linked = p.features.find((f) => f.id === m.existing)
  const same = p.features.find((f) => canonical(f.condition) === canonical(condition))
  let f = same || linked
  if (!f) {
    const screen = p.screens.find((s) => s.id === m.screen) || p.screens[0]
    f = add(p, {
      title: m.title,
      condition,
      check,
      plan,
      screen: screen.id,
      files: [...new Set([screen.file, ...m.sources.map((s) => s.file)].filter(Boolean))],
      status: 'unknown',
    })
    m.created = true
  } else if (f !== same) {
    const { title, condition: before, check: how, plan: note, status } = f
    m.previous = { title, condition: before, check: how, plan: note, status }
    drop(f)
    Object.assign(f, { condition, check, plan: [note, plan].filter(Boolean).join('\n').slice(0, 4000) })
    f.files = [...new Set([...f.files, ...m.sources.map((s) => s.file)])]
    if (['verified', 'failed', 'check'].includes(f.status)) f.status = 'stale'
  }
  record(p, f, planned ? '기획을 기준으로 결정' : '코드를 기준으로 결정', {
    note: citation(m) + ' · 현재 코드: ' + m.actual,
  })
  if (f !== same && !m.stale) {
    if (planned) recordImplementation(p, f, { kind: 'missing', note: '기획과 다르게 동작: ' + m.actual })
    else {
      const { file, start, end, digest } = m.sources[0]
      recordImplementation(p, f, { kind: 'code', file, start, end, digest, note: m.actual })
    }
  }
  Object.assign(m, { state: a.choice, decidedAt: Date.now(), feature: f.id, version: f.version })
  select(p, f.screen, f.id)
  return m
}
function reopen(p, m) {
  if (m.state === 'open') throw Error('아직 결정하지 않은 불일치예요.')
  const f = p.features.find((x) => x.id === m.feature)
  if (f && (m.created || m.previous)) {
    // Later work on the condition is the user's; never discard it silently.
    if (f.version !== m.version)
      throw Error('결정한 뒤 완료 조건이 바뀌었어요. 조건을 직접 수정하거나 제외하세요.')
    if (m.created) {
      p.features = p.features.filter((x) => x !== f)
      if (p.focus === f.id) p.focus = null
    } else {
      drop(f)
      Object.assign(f, m.previous)
      if (['verified', 'failed', 'check'].includes(f.status)) f.status = 'stale'
      record(p, f, '기준 결정 취소')
    }
  }
  for (const key of ['feature', 'version', 'created', 'previous', 'decidedAt']) delete m[key]
  m.state = 'open'
  record(p, null, '기획 불일치 다시 검토 · ' + m.title)
  return m
}
