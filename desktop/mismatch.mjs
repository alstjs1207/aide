import { maxText, maxCount, patterns } from './limits.mjs'
import { hash, id, needsRecheck, readText, record, relocate } from './analyze.mjs'
import { choiceBlocked, isOpen, openMismatches } from './mismatch-rules.mjs'
import { recordImplementation, sourceRange } from './evidence.mjs'
import { canonical, formerCanonical } from './planned.mjs'
import { signedIn } from './readings.mjs'
import { secret } from './discovery.mjs'

// A plan and its code disagree. Neither side becomes a completion condition
// until the user decides which one is right.
export const mismatchStates = ['open', 'plan', 'code', 'dismissed']
export { openMismatches }

const clean = (value, max) =>
  String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, max)
// Takes the formatting away and nothing else. A mark between digits or inside a name belongs to
// what the sentence says: 1~200, 3*4, MAP_KEY. Text in backticks is kept as written.
// "2026. 1. 15." is a date, not the 2026th line of a list.
const marker = /^\s*(?:[-*+>]|\d{1,3}[.)](?!\s+\d{1,2}\.(?:\s|$))|#{1,6})\s+/
const emphasis = [
  /(?<!\*)\*\*(?=\S)(.+?)(?<=\S)\*\*(?!\*)/g,
  // __init__ is a name, not a word in bold.
  /(?<![\p{L}\p{N}_])__(?=\S)(?![a-z_]+__)(.+?)(?<=\S)__(?![\p{N}_a-z])/giu,
  /(?<!\d)~~(?=\S)(.+?)(?<=\S)~~/g,
  /(?<![\p{L}\p{N}*])\*(?=[^\s*])(.+?)(?<=[^\s*])\*(?![\p{N}*])/gu,
  /(?<![\p{L}\p{N}_])_(?=[^\s_])(.+?)(?<=[^\s_])_(?![\p{N}_a-z])/giu,
]
const crossed = /(?<!\d)~~(?=\S)(?:(?!~~).)+~~/g
export const plain = (line) => {
  const kept = []
  let text = line
    .replace(marker, '')
    .replace(/(`+)(.+?)\1/g, (_, ticks, code) => '\u0000' + (kept.push(code.trim()) - 1) + '\u0001')
  // A line that is struck out as a whole is no longer planned, unless it is ticked off as done.
  const struck = text.replace(crossed, '')
  if (struck !== text && !/[\p{L}\p{N}]/u.test(struck)) return ''
  // The same goes for a part of a line. Of a line that is done only a number is taken out.
  const left = text.replace(crossed, (part) =>
    /^\s*\[[xX]\]/.test(text) && !/\d/.test(part) ? part : ' ',
  )
  if (/[\p{L}\p{N}]/u.test(left.replace(/^\s*\[[ xX]\]/, ''))) text = left
  for (const mark of emphasis) text = text.replace(mark, '$1')
  // Half of a pair is left when a quote starts or ends inside it.
  text = text.replace(/(?<!\d)(?:\*\*|~~)|(?:\*\*|~~)(?!\d)|`/g, '')
  return text
    .replace(/\u0000(\d+)\u0001/g, (_, i) => kept[i])
    .replace(/\s+/g, ' ')
    .trim()
}
export const sentences = (body) =>
  body.split(/(?<=[!?。]|(?<!\d)\.)\s+|(?<=\d\.)(?<!\d\.\s?\d{1,2}\.)\s+(?!\d)/)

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
        if (group.some((l) => patterns.openItem.test(l.text) || (span > 1 && !l.text.trim()))) continue
        const parts = group.map((l) => plain(l.text))
        const body = parts.join(' ')
        const at = body.indexOf(wanted)
        // A match past the first line belongs to a later, tighter group.
        if (at < 0 || (span > 1 && at > parts[0].length)) continue
        let start = 0
        for (const part of sentences(body)) {
          if (at < start + part.length) {
            const planned =
              at + wanted.length <= start + part.length ? part : body.slice(start, at + wanted.length)
            return { file, line: group[0].line, digest, planned: planned.slice(0, maxText.planned) }
          }
          start += part.length + 1
        }
      }
}
export const keyFor = (found) => hash(found.file + '\n' + canonical(found.planned))
const formerKey = (found) => hash(found.file + '\n' + formerCanonical(found.planned))

// Cited code counts only while it is what the current files say.
export function sourcesFor(p, ranges, evidence) {
  const refs = [...new Set(String(evidence || '').split(/[,\s]+/))].filter(Boolean)
  if (refs.length > maxCount.evidence) return []
  return refs.flatMap((ref) => {
    const range = ranges.get(ref)
    if (!range) return []
    try {
      const { file, start, end, digest, quote, valid } = sourceRange(p, range)
      return valid ? [{ file, start, end, digest, print: hash(quote) }] : []
    } catch {
      /* The file changed while the answer was being prepared. */
      return []
    }
  })
}
// The condition a decision creates has to ask for what the plan says. A number the plan does
// not have comes from the model, so the sentence of the plan is used in its place.
function conditionFrom(doc, raw) {
  const said = signedIn([doc.planned, doc.given, doc.section].filter(Boolean).join('\n'))
  const condition = clean(raw.condition, maxText.condition)
  const check = clean(raw.check, maxText.check)
  if (signedIn(condition).every((n) => said.includes(n))) return { condition, check }
  const planned = clean(
    doc.planned.replace(/^\s*\||\|\s*$/g, '').replaceAll('|', '·'),
    maxText.condition,
  )
  return {
    condition: planned,
    check: check && clean('기획대로 동작하는지 확인: ' + planned, maxText.check),
  }
}
export function mismatchFrom(p, { raw, doc, sources, provider, screen, existing }) {
  const title = clean(raw.title, maxText.title),
    actual = clean(raw.actual, maxText.actual),
    { condition, check } = doc ? conditionFrom(doc, raw) : {}
  if (
    !doc ||
    !sources.length ||
    !canonical(title) ||
    !canonical(actual) ||
    !canonical(condition) ||
    !check ||
    secret.test([title, actual, condition, check, doc.planned].join('\n'))
  )
    return
  const { file, line, digest, planned } = doc
  return {
    id: id(),
    key: keyFor(doc),
    state: 'open',
    at: Date.now(),
    provider,
    title,
    planned,
    doc: { file, line, digest },
    actual,
    condition,
    check,
    screen: screen || p.screens[0].id,
    existing: existing || null,
    sources,
  }
}
const keysOf = (m) => [m.key, ...(m.also || []).map((x) => x.key)]

// Everything is checked against the current files before it reaches the project. What the
// sentence-by-sentence comparison found comes first; the analysis can only add to it.
export function collectMismatches(
  p,
  input,
  raws,
  { provider, screenOf, existingOf = () => null, compared = [] },
) {
  const items = [...compared]
  let skipped = 0
  for (const raw of raws.slice(0, input.limits?.mismatches || 24)) {
    const doc = locate(input.planDocs || [], raw.quote)
    const sources = sourcesFor(p, input.ranges, raw.evidence)
    const screen = screenOf(raw)
    const m = mismatchFrom(p, { raw, doc, sources, provider, screen, existing: existingOf(raw) })
    if (!m) {
      skipped++
      continue
    }
    const known = compared.find(
      (x) => keysOf(x).includes(m.key) || canonical(x.title) === canonical(m.title),
    )
    if (known) {
      // The analysis saw the running screens, which the comparison did not.
      if (screen) known.screen = screen
      known.existing ||= m.existing
      continue
    }
    const same = items.find((x) => x.key === m.key)
    if (!same) {
      items.push(m)
      continue
    }
    // One sentence can promise two things. Keep both differences on one card.
    if (!same.actual.includes(m.actual))
      same.actual = clean(same.actual + ' ' + m.actual, 2 * maxText.actual)
    if (!same.condition.includes(m.condition))
      same.condition = clean(same.condition + ' ' + m.condition, maxText.condition)
    for (const s of sources)
      if (!same.sources.some((x) => x.file === s.file && x.start === s.start)) same.sources.push(s)
  }
  return { items, skipped }
}
// The user can report a difference the comparison did not find. The plan has to say it; the
// code is cited only when the comparison already linked the sentence to it.
export function addMismatch(p, a, plans) {
  const doc = locate(plans, a.quote)
  if (!doc) throw Error('기획 문서에서 이 문장을 찾지 못했어요. 문서에 적힌 그대로 붙여 넣으세요.')
  const actual = clean(a.actual, maxText.actual)
  const condition = clean(a.condition, maxText.condition) || clean(doc.planned, maxText.condition)
  if (!canonical(actual)) throw Error('현재 어떻게 동작하는지 적어 주세요.')
  if (canonical(actual) === canonical(condition))
    throw Error('현재 동작과 기획대로 완성된 모습이 같아요. 다른 점을 적어 주세요.')
  if (secret.test([actual, condition, doc.planned].join('\n')))
    throw Error('비밀번호나 인증 키로 보이는 값을 빼고 적어 주세요.')
  const key = keyFor(doc)
  const old = (p.mismatches || []).find((m) => keysOf(m).includes(key))
  if (old) throw Error('이미 목록에 있는 기획 문장이에요. ‘' + old.title + '’ 항목을 확인하세요.')
  const row = p.comparison?.items.find((x) => x.key === key)
  const { file, line, digest, planned } = doc
  const m = {
    id: id(),
    key,
    state: 'open',
    at: Date.now(),
    manual: true,
    title: clean(a.title, maxText.title) || clean(planned, 60),
    planned,
    doc: { file, line, digest },
    actual,
    condition,
    check:
      clean(a.check, maxText.check) || clean('기획대로 동작하는지 확인: ' + condition, maxText.check),
    screen: p.screens.find((s) => s.id === a.screen)?.id || p.selected || p.screens[0].id,
    existing: null,
    sources: (row?.sources || []).filter((s) => p.scan.files[s.file] && relocate(p, s)),
  }
  p.mismatches = [m, ...(p.mismatches || [])].slice(0, maxCount.mismatches)
  record(p, null, '기획 불일치 직접 추가 · ' + m.title)
  return m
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

// Every sentence of a document under its present and its former key.
const read = new WeakMap()
function sentencesOf(p, file) {
  if (!read.has(p.scan)) read.set(p.scan, new Map())
  const files = read.get(p.scan)
  if (files.has(file)) return files.get(file)
  const found = { now: new Map(), former: new Map() }
  try {
    const lines = p.scan.files[file] ? readText(p.root, file).split(/\r?\n/).map(plain) : []
    for (let i = 0; i < lines.length; i++)
      for (let span = 1; span <= 4 && i + span <= lines.length; span++)
        for (const planned of sentences(
          lines
            .slice(i, i + span)
            .join(' ')
            .trim(),
        )) {
          const doc = { file, planned: planned.slice(0, maxText.planned) }
          if (!found.now.has(keyFor(doc))) found.now.set(keyFor(doc), doc)
          if (!found.former.has(formerKey(doc))) found.former.set(formerKey(doc), doc)
        }
  } catch {
    /* An unreadable document restores nothing. */
  }
  files.set(file, found)
  return found
}
// Older records lost the marks between digits and inside names. Find the sentence again under
// its former key. A decision about an intact sentence is carried over; one about a number that
// was damaged says something the plan never did.
function restoreSentences(p) {
  const damaged = new Set()
  for (const m of p.mismatches || [])
    for (const row of [m, ...(m.also || [])]) {
      const file = row.file || m.doc.file
      const { now, former } = sentencesOf(p, file)
      const doc = now.get(row.key) || former.get(row.key)
      if (!doc) continue
      if (row === m && signedIn(doc.planned).join() !== signedIn(row.planned).join()) damaged.add(m)
      row.planned = doc.planned
      row.key = keyFor(doc)
    }
  for (const m of damaged) {
    const f = m.state === 'plan' && p.features.find((x) => x.id === m.feature)
    if (!f) continue
    // The condition is the user's by now. Point at the original instead of rewriting it.
    needsRecheck(f)
    record(p, f, '기획 원문의 숫자와 다시 대조 필요', { note: citation(m) })
  }
  if (damaged.size) p.mismatches = p.mismatches.filter((m) => !damaged.has(m) || m.state === 'plan')
}

export function mergeMismatches(p, found) {
  restoreSentences(p)
  const kept = []
  const fresh = new Set(found)
  for (const m of p.mismatches || []) {
    const keys = keysOf(m)
    // The same cause can be reported under another sentence of the plan next time.
    const next = [...fresh].find((x) => keysOf(x).some((key) => keys.includes(key)))
    if (!isOpen(m)) {
      // A decision holds while the condition it made, or the code it accepted, is there.
      const answered =
        m.state === 'plan'
          ? p.features.some((f) => f.id === m.feature)
          : m.sources.every((s) => p.scan.files[s.file] && relocate(p, s))
      if (answered || !next) {
        kept.push(m)
        fresh.delete(next)
      }
    } else if (next) {
      kept.push({ ...next, id: m.id, at: m.at })
      fresh.delete(next)
    } else if (!m.stale) kept.push(m) // One missing answer is not proof of a fix.
  }
  p.mismatches = [...kept, ...fresh].slice(0, maxCount.mismatches)
}

// Unrelated edits only move a citation. An edited sentence or code block means
// the described difference may no longer exist.
export function syncMismatches(p) {
  restoreSentences(p)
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
  // Which sentence was compared with which code is a record of that moment.
  if (p.comparison?.items.length) {
    const names = [
      ...p.comparison.documents,
      ...p.comparison.items.flatMap((x) => x.sources.map((s) => s.file)),
    ]
    const now = hash(JSON.stringify([...new Set(names)].sort().map((k) => p.scan.files[k]?.hash || '')))
    p.comparison.files ??= now
    p.comparison.outdated = p.comparison.files !== now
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
  const blocked = choiceBlocked(m, a.choice)
  if (blocked) throw Error(blocked)
  if (a.choice === 'dismiss') {
    m.state = 'dismissed'
    m.decidedAt = Date.now()
    record(p, null, '기획 불일치 제외 · ' + m.title)
    return m
  }
  const planned = a.choice === 'plan'
  const condition = planned ? m.condition : m.actual
  const check = planned
    ? m.check
    : clean('현재 동작을 재현해 다음 결과를 확인: ' + m.actual, maxText.check)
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
    Object.assign(f, {
      condition,
      check,
      plan: [note, plan].filter(Boolean).join('\n').slice(0, maxText.plan),
    })
    f.files = [...new Set([...f.files, ...m.sources.map((s) => s.file)])]
    needsRecheck(f)
  }
  record(p, f, planned ? '기획을 기준으로 결정' : '코드를 기준으로 결정', {
    note: citation(m) + ' · 현재 코드: ' + m.actual,
  })
  if (f !== same && !m.stale) {
    if (planned) recordImplementation(p, f, { kind: 'missing', note: '기획과 다르게 동작: ' + m.actual })
    else if (m.sources.length) {
      const { file, start, end, digest } = m.sources[0]
      recordImplementation(p, f, { kind: 'code', file, start, end, digest, note: m.actual })
    }
  }
  Object.assign(m, { state: a.choice, decidedAt: Date.now(), feature: f.id, version: f.version })
  select(p, f.screen, f.id)
  return m
}
function reopen(p, m) {
  if (isOpen(m)) throw Error('아직 결정하지 않은 불일치예요.')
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
      needsRecheck(f)
      record(p, f, '기준 결정 취소')
    }
  }
  for (const key of ['feature', 'version', 'created', 'previous', 'decidedAt']) delete m[key]
  m.state = 'open'
  record(p, null, '기획 불일치 다시 검토 · ' + m.title)
  return m
}
