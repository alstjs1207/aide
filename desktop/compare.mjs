import { maxCount, maxText, patterns } from './limits.mjs'
import { hash, isChecklist, readText } from './analyze.mjs'
import { inventory, pagesOf, planFiles, secret } from './discovery.mjs'
import { redact, REDACTED } from './workspace.mjs'
import { canonical } from './planned.mjs'
import { keyFor, mismatchFrom, plain, sentences, sourcesFor } from './mismatch.mjs'
import { checkStop } from './explore.mjs'
import { infer } from './agent.mjs'

const atOnce = 3
export const verdicts = ['match', 'differs', 'missing', 'unclear', 'skip']
const notes = /(?:^|\/)qa(?:$|[-_./ ])/i
const bullet = /^\s*(?:[-*+]|\d+[.)])\s+/
const situation = /^(?:WHEN|GIVEN|IF|AND WHEN|전제|조건|상황)\b/i

// Every sentence of the plan that can be compared, with the place it was read from. An analysis
// that picks sentences on its own finds different ones each time, and none it was never shown.
export function requirementsOf(p) {
  const list = []
  const seen = new Set()
  for (const file of planFiles(p)) {
    // Past inspection notes describe a result, not what the product should do.
    if (isChecklist.test(file) || notes.test(file)) continue
    const text = readText(p.root, file)
    const digest = p.scan.files[file].hash
    if (hash(text) !== digest) throw Error('분석 중 기획 문서가 바뀌었어요. 다시 분석하세요.')
    // Before the marks go: without its underscore MAP_KEY is no longer a name for a key.
    const lines = redact(text).split(/\r?\n/)
    const headings = []
    let given = [],
      columns = '',
      block = [],
      fence = ''
    const add = (rows, context) => {
      const body = rows.map((r) => r.text).join(' ')
      let at = 0
      for (const planned of sentences(body)) {
        // Lines run on into one paragraph. Point to the one where this sentence starts.
        at = body.indexOf(planned, at)
        let end = 0
        const { line } = rows.find((r) => (end += r.text.length + 1) > at)
        at += planned.length
        const found = { file, line, digest, planned: planned.slice(0, maxText.planned) }
        const key = keyFor(found)
        if (canonical(planned).length < 6 || secret.test(planned) || seen.has(key)) continue
        if (planned.includes(REDACTED)) continue
        seen.add(key)
        list.push({
          ...found,
          key,
          section: headings.filter(Boolean).slice(-2).join(' › '),
          given: context,
        })
      }
    }
    const flush = () => {
      // A line that was struck out is no part of the sentence below it.
      const lines = block.map((l) => ({ ...l, text: plain(l.text) })).filter((l) => l.text)
      if (lines.length) add(lines, given.join(' '))
      block = []
    }
    for (const [i, raw] of lines.entries()) {
      const mark = /^\s*(```|~~~)/.exec(raw)?.[1]
      if (mark || fence) {
        flush()
        if (mark && (!fence || fence === mark)) fence = fence ? '' : mark
        continue
      }
      const line = i + 1
      const heading = /^(#{1,6})\s+(.+)/.exec(raw)
      if (heading) {
        flush()
        headings.length = heading[1].length
        headings[heading[1].length - 1] = plain(heading[2]).slice(0, maxText.title)
        given = []
        columns = ''
        continue
      }
      if (!raw.trim() || /^\s*(?:<!--|!\[|https?:\/\/\S+$|[-*_=]{3,}\s*$)/.test(raw)) {
        flush()
        if (!raw.trim()) columns = ''
        continue
      }
      if (/^\s*\|/.test(raw)) {
        flush()
        if (/^[\s|:-]+$/.test(raw)) continue
        if (/^[\s|:-]+$/.test(lines[i + 1] || '') && /-/.test(lines[i + 1])) columns = plain(raw)
        else if (/[\p{L}\p{N}]/u.test(plain(raw))) add([{ line, text: plain(raw) }], columns)
        continue
      }
      if (patterns.openItem.test(raw)) {
        flush()
        continue
      }
      if (bullet.test(raw)) {
        flush()
        const body = plain(raw)
        // The situation belongs to the results listed after it.
        if (situation.test(body)) {
          if (!/^AND\b/i.test(body)) given = []
          given.push(body.slice(0, 300))
          continue
        }
      }
      block.push({ line, text: raw })
      // A sentence is found again on at most four lines.
      if (block.length === 4) flush()
    }
    flush()
  }
  return list
}

// The whole text of the plan, to find a sentence the user points at.
export const planLines = (p) =>
  planFiles(p).map((file) => ({
    file,
    digest: p.scan.files[file].hash,
    lines: redact(readText(p.root, file))
      .split(/\r?\n/)
      .map((text, i) => ({ line: i + 1, text })),
  }))

// One request compares neighbouring sentences, so a cause they share is reported once.
export function batchesOf(list, size) {
  const batches = []
  for (const item of list) {
    const last = batches.at(-1)
    if (!last || last.length >= size || (last.length >= size * 0.7 && last.at(-1).file !== item.file))
      batches.push([item])
    else last.push(item)
  }
  return batches
}

// Asks for a verdict on every number. What was left out is asked for once more.
async function ask(batch, code, execute) {
  const answers = new Map()
  for (let attempt = 0; attempt < 2; attempt++) {
    const left = batch.map((r, i) => ({ r, number: i + 1 })).filter((x) => !answers.has(x.number))
    if (!left.length) break
    const query = JSON.stringify({
      requirements: left.map(({ r, number }) => ({
        number,
        document: r.file,
        section: r.section,
        ...(r.given && { given: r.given }),
        text: r.planned,
      })),
      pages: code.pages,
      snippets: code.snippets,
    })
    let results
    try {
      ;({ results } = await execute(query))
    } catch (error) {
      if (!attempt) throw error
      break
    }
    const asked = new Set(left.map((x) => x.number))
    for (const v of results) if (asked.has(v.number) && !answers.has(v.number)) answers.set(v.number, v)
  }
  return answers
}
const rank = { differs: 4, match: 3, unclear: 2, missing: 1, skip: 0 }
const short = (text, max) =>
  String(text || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, max)

// Taking the first sentences would leave whole documents out. Every section gives one in turn,
// and the chosen ones keep the order of the plan.
export function spread(list, limit) {
  if (list.length <= limit) return list
  const sections = new Map()
  for (const r of list) {
    const key = r.file + '\n' + r.section
    sections.set(key, [...(sections.get(key) || []), r])
  }
  const chosen = new Set()
  for (let i = 0; chosen.size < limit; i++)
    for (const rows of sections.values()) if (rows[i] && chosen.size < limit) chosen.add(rows[i])
  return list.filter((r) => chosen.has(r))
}
// The parts whose code speaks of the same things. Asking about every sentence in every part
// would use up the room for the other sentences.
const wordsOf = (text) =>
  new Set(
    (text.match(/[가-힣]{2,}|[A-Za-z]{3,}|\d{2,}/g) || []).map((w) =>
      /[가-힣]/.test(w) ? w.slice(0, 2) : w.toLowerCase(),
    ),
  )
export function nearest(batch, codes, count) {
  if (codes.length <= count) return codes
  const texts = codes.map(
    (c) => (c.words ??= wordsOf(c.snippets.map((s) => s.file + '\n' + s.code).join('\n'))),
  )
  const asked = [...wordsOf(batch.map((r) => r.section + ' ' + r.planned).join('\n'))]
  // A word every part has tells nothing about where the sentence belongs.
  const weights = asked.map((w) => 1 - texts.filter((t) => t.has(w)).length / texts.length)
  const scores = texts.map((t) => asked.reduce((n, w, i) => n + (t.has(w) ? weights[i] : 0), 0))
  return codes
    .map((code, i) => ({ code, i }))
    .sort((a, b) => scores[b.i] - scores[a.i] || a.i - b.i)
    .slice(0, count)
    .map((x) => x.code)
}

// Compares the plan with the code of the project, or of each part of a large one.
export async function compare(p, { provider, data, signal, parts, execute = infer, onProgress }) {
  const all = requirementsOf(p)
  const documents = [...new Set(all.map((r) => r.file))]
  const base = { at: Date.now(), provider, documents, total: all.length, items: [] }
  if (!all.length) return { items: [], comparison: base }
  const chosen = spread(all, parts ? maxCount.comparedWide : maxCount.compared)
  const pages = pagesOf(p).slice(0, 50)
  const codes = (parts || [null]).map((part) => {
    const { request, ranges } = inventory(p, true, null, part || undefined)
    return {
      snippets: request.snippets.map(({ id, file, code }) => ({ id, file, code })),
      ranges,
      pages,
    }
  })
  if (!codes.some((c) => c.snippets.length)) return { items: [], comparison: base }
  const batches = batchesOf(chosen, parts ? 100 : 60)
  const jobs = batches.flatMap((batch) =>
    nearest(batch, codes, parts ? 3 : 1).map((code) => ({ batch, code })),
  )
  const best = new Map()
  const failed = []
  let next = 0,
    done = 0
  const worker = async () => {
    while (next < jobs.length) {
      checkStop(signal)
      const { batch, code } = jobs[next++]
      try {
        const answers = await ask(batch, code, (query) =>
          execute({ p, provider, data, signal, progress: () => {}, mode: 'compare', query }),
        )
        for (const [number, v] of answers) {
          const r = batch[number - 1]
          const sources = sourcesFor(p, code.ranges, v.evidence)
          // A verdict about code has to show that code.
          const verdict =
            ['match', 'differs'].includes(v.verdict) && !sources.length ? 'unclear' : v.verdict
          const before = best.get(r.key)
          if (!before || rank[verdict] > rank[before.verdict])
            best.set(r.key, { ...v, verdict, sources, same: v.same > 0 ? batch[v.same - 1]?.key : null })
        }
      } catch (error) {
        checkStop(signal)
        failed.push(error)
      }
      onProgress?.(++done, jobs.length)
    }
  }
  await Promise.all(Array.from({ length: Math.min(atOnce, jobs.length) }, worker))
  checkStop(signal)
  if (failed.length === jobs.length) throw failed[0]
  return { ...collect(p, chosen, best, provider), comparison: summary(base, chosen, best) }
}
// The analysis goes on without the comparison. The user is told that it is missing.
export async function comparePlan(p, options) {
  try {
    return await compare(p, options)
  } catch (error) {
    checkStop(options.signal)
    const { provider } = options
    const comparison = { at: Date.now(), provider, documents: [], total: 0, items: [] }
    return { items: [], comparison: { ...comparison, error: error.message.slice(0, 200) } }
  }
}
function summary(base, chosen, best) {
  return {
    ...base,
    items: chosen.flatMap((r) => {
      const v = best.get(r.key)
      if (!v) return []
      return [
        {
          key: r.key,
          file: r.file,
          line: r.line,
          text: r.planned,
          section: r.section,
          verdict: v.verdict,
          note: secret.test(v.actual + '\n' + v.note) ? '' : short(v.actual || v.note, 400),
          sources: v.sources,
        },
      ]
    }),
  }
}
function collect(p, chosen, best, provider) {
  const items = new Map()
  const rows = new Map(chosen.map((r) => [r.key, r]))
  const differing = chosen.filter((r) => best.get(r.key)?.verdict === 'differs')
  const causeOf = (key, seen = new Set()) => {
    const to = best.get(key)?.same
    if (!to || seen.has(key) || best.get(to)?.verdict !== 'differs' || !rows.has(to)) return key
    return causeOf(to, seen.add(key))
  }
  for (const r of differing) {
    if (causeOf(r.key) !== r.key) continue
    const v = best.get(r.key)
    const m = mismatchFrom(p, { raw: v, doc: r, sources: v.sources, provider })
    if (m) items.set(r.key, m)
  }
  for (const r of differing) {
    const cause = causeOf(r.key)
    if (cause === r.key) continue
    const v = best.get(r.key)
    const m = items.get(cause)
    if (m) (m.also ??= []).push({ key: r.key, planned: r.planned, file: r.file, line: r.line })
    else {
      const own = mismatchFrom(p, { raw: v, doc: r, sources: v.sources, provider })
      if (own) items.set(r.key, own)
    }
  }
  return { items: [...items.values()] }
}
