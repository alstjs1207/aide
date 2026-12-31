import { elementRequest } from './code-elements.mjs'
import { maxText, patterns } from './limits.mjs'
import { policyTables } from './policies.mjs'
import { collectMismatches, repeats } from './mismatch.mjs'
import fs from 'node:fs'
import { archivedHTML } from './static-paths.mjs'
import os from 'node:os'
import path from 'node:path'
import { plannedControls, canonical } from './planned.mjs'
import { hash, id, readText, isChecklist, checklist } from './analyze.mjs'
import { sourceRange, judgment } from './evidence.mjs'
import { lineRange, settled, sourceEligible } from './condition-rules.mjs'
import { account, label } from './providers.mjs'
import { infer } from './agent.mjs'
import { comparePlan } from './compare.mjs'
import { projectSize } from './parts.mjs'
import { references, resolveReference } from './references.mjs'
import { projectActions } from './actions.mjs'
import { linkedEntries } from './entries.mjs'
import { unusedFiles } from './unused.mjs'
import { withoutKeys } from './passwords.mjs'
import { redact, secret } from './workspace.mjs'

const clean = (v, max = 320) =>
  typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : ''
const key = (s) => canonical(clean(s, 800))
export { secret }
const excluded =
  /(?:^|\/)(?:examples?|fixtures?|samples?|mocks?|__mocks__|snapshots?|generated|\.?env|certs?|secrets?|credentials?)(?:\/|\.|$)|(?:^|[./_-])(?:config|lock|credentials?|secrets?|auth[_-]?keys?|passwords?|tokens?|private[-_]?key)(?:[./_-]|$)|\.(?:css|scss|sass|less|d\.ts|json)$/i
// Root-level build scripts often dominate small web apps. Keep runtime modules
// when the page or another source actually references them.
const eligible = (p, k) =>
  sourceEligible(p.scan, k) &&
  !archivedHTML(k) &&
  !excluded.test(k) &&
  (!/^scripts\//i.test(k) || p.scan.edges?.some(([, to]) => to === k))
const isPlan = (p, k) =>
  p.scan.files[k].type === 'doc' &&
  !excluded.test(k) &&
  (isChecklist.test(k) ||
    /^(?:readme|qa|기획|요구사항|spec|prd|docs\/(?:readme|qa|기획|요구사항|spec|prd))(?:$|[-_. ])/i.test(
      k.replace(/\.(?:mdx?|txt)$/i, ''),
    ) ||
    // Specification folders, such as openspec/changes/<name>/specs/<name>/spec.md.
    (!/(?:^|\/)(?:archive|archived|node_modules|templates?)\//i.test(k) &&
      (/(?:^|\/)(?:specs?|requirements?|prd|기획|기획서|명세|요구사항)\/.+\.(?:mdx?|txt)$/i.test(k) ||
        /(?:^|\/)(?:spec|specification|prd|requirements?|기획서?|명세서?|요구사항)(?:[-_. ][^/]*)?\.(?:mdx?|txt)$/i.test(
          k,
        ))))
// Requirements come before a general introduction when the share is limited.
const general = (k) => Number(/(?:^|\/)(?:readme|qa)/i.test(k))
export const planFiles = (p) =>
  Object.keys(p.scan.files)
    .filter((k) => isPlan(p, k) && !secret.test(k))
    .sort((a, b) => general(a) - general(b) || a.localeCompare(b))
export const pagesOf = (p) => [
  ...new Set(p.screens.filter((s) => !archivedHTML(s.file || s.url)).map((s) => s.url)),
]
export function discoveryKey(p) {
  return hash(
    JSON.stringify([
      'discovery-2',
      p.goal,
      pagesOf(p),
      p.features.map((f) => [f.id, f.title, f.condition, f.version]),
      Object.entries(p.scan.files)
        .filter(([k]) => eligible(p, k) || isPlan(p, k))
        .map(([k, v]) => [k, v.hash])
        .sort(),
    ]),
  )
}
function chunks(text, extended) {
  // Keep the surrounding call when its final argument is a runtime session
  // property. Never pass the property or a credential literal to the model.
  const lines = text
    .split(/\r?\n/)
    .map((line) =>
      extended
        ? line.replace(
            /,\s*[a-zA-Z_$][\w$]*\.(?:access_token|accessToken)(?=\s*\)\s*;?\s*$)/g,
            ', [REDACTED]',
          )
        : line,
    )
  const maxLine = extended ? 900 : 500
  const groups = []
  let start = 0
  while (start < lines.length) {
    while (
      start < lines.length &&
      (!lines[start].trim() || secret.test(lines[start]) || lines[start].length > maxLine)
    )
      start++
    let end = start,
      length = 0
    while (
      end < lines.length &&
      end - start < (extended ? 28 : 10) &&
      lines[end].length <= maxLine &&
      !secret.test(lines[end]) &&
      length + lines[end].length < (extended ? 1850 : 920)
    )
      length += lines[end++].length + 1
    if (end > start) {
      const code = lines.slice(start, end).join('\n')
      const body = code
        .split('\n')
        .filter((l) => !/^\s*(?:$|import\b|export\s*\{|[{}()[\];,]+$|\/\/|\/\*|\*|#\s|<!--)/.test(l))
        .join('\n')
      const score = (
        body.match(
          /(?:function\s+\w+|(?:async\s+)?\w+\([^)]*\)\s*\{|=>|case\s+['"]|on[A-Z]\w+=|\.on(?:click|submit)\s*=|<button|<input|return |[\uac00-\ud7a3]{2,})/g,
        ) || []
      ).length
      if (/[\p{L}$_]/u.test(body)) groups.push({ start: start + 1, end, code, score })
    }
    start = Math.max(start + 1, end)
  }
  return groups.sort((a, b) => b.score - a.score || a.start - b.start)
}

// Bound the first pass. Only visible, inspected snippets get IDs that the model can cite.
export function checklistPlans(
  p,
  plans = Object.keys(p.scan.files).filter((k) => isPlan(p, k) && !secret.test(k)),
) {
  const controls = new Map()
  const excerpts = []
  for (const file of plans.filter((k) => isChecklist.test(k))) {
    const text = readText(p.root, file)
    const digest = p.scan.files[file].hash
    if (hash(text) !== digest) throw Error('분석 중 체크리스트가 바뀌었어요. 다시 분석하세요.')
    for (const item of checklist(file, withoutKeys(text), Infinity).pending) {
      if (secret.test(item.text)) continue
      excerpts.push(file + ':' + item.line + ' ' + item.text)
      for (const control of plannedControls(item.text)) {
        const key = control.kind + ':' + canonical(control.label)
        if (!controls.has(key)) controls.set(key, { ...control, text: item.text, sources: [] })
        controls.get(key).sources.push({ file, digest, ...item })
      }
    }
  }
  return { controls, excerpts }
}
export const sourceFiles = (p) =>
  Object.keys(p.scan.files).filter((k) => eligible(p, k) && !secret.test(k) && !unusedFiles(p).has(k))
// A part of a large project reads its own files first and the modules they import
// with the room left. IDs continue across parts so that results can be merged.
export function inventory(p, extended = false, views, part) {
  const docs = [],
    planDocs = []
  const names = Object.keys(p.scan.files)
  const plans = p.codeOnly ? [] : planFiles(p)
  const written = plans.filter((k) => !isChecklist.test(k))
  let share = extended ? 30000 : 15000
  for (const k of written.slice(0, extended ? 10 : 5)) {
    const text = readText(p.root, k)
    if (hash(text) !== p.scan.files[k].hash)
      throw Error('분석 중 기획 문서가 바뀌었어요. 다시 분석하세요.')
    const lines = []
    let room = Math.min(share, 6000)
    for (const [i, line] of withoutKeys(text).split(/\r?\n/).entries()) {
      if (secret.test(line) || line.length > 400) continue
      if (line.length + 1 > room) break
      room -= line.length + 1
      share -= line.length + 1
      lines.push({ line: i + 1, text: line })
    }
    if (!lines.some((l) => l.text.trim())) continue
    docs.push(lines.map((l) => l.text).join('\n'))
    // Past inspection notes describe a result, not what the product should do.
    if (!/(?:^|\/)qa/i.test(k)) planDocs.push({ file: k, digest: p.scan.files[k].hash, lines })
  }
  // Keep unverified follow-ups visible even at the end of a long change log.
  // The scan preview and the prompt are bounded independently of local plan extraction.
  const { controls, excerpts } = checklistPlans(p, plans)
  const pending = excerpts.join('\n').slice(0, 1500)
  if (pending) docs.push('문서에 남아 있는 확인 항목 (현재 코드와 대조 필요)\n' + pending)
  const near = (k) => Number(!!part && !part.own.has(k))
  const files = sourceFiles(p).filter((k) => !part || part.own.has(k) || part.near.has(k))
  const rank = (k) =>
    /^(?:src|app|desktop|pages|lib|components|api|server)\/|^(?:index|main|app)\./i.test(k) ? 0 : 1
  files.sort((a, b) => near(a) - near(b) || rank(a) - rank(b) || a.localeCompare(b))
  const groups = []
  let bytes = 0
  // A cap of one hundred files left out the end of the alphabet, not the least useful files.
  for (const file of files.slice(0, 400)) {
    const text = readText(p.root, file)
    if (hash(text) !== p.scan.files[file].hash)
      throw Error('분석 중 소스가 바뀌었어요. 다시 분석하세요.')
    bytes += text.length
    if (bytes > 4000000) break
    const safe = withoutKeys(text)
    groups.push({ file, text: safe, blocks: chunks(safe, extended).slice(0, extended ? 35 : 14) })
  }
  const existing = p.features
    .slice(0, 80)
    .map((f, i) => ({
      number: i + 1,
      title: clean(f.title, maxText.title),
      condition: clean(f.condition, 180),
    }))
    .filter((x) => !secret.test(x.title + ' ' + x.condition))
  // Spend a bounded share on complete handlers before ranking general context.
  // A label match helps order the prompt, but cannot establish evidence.
  const safeLine = (line) => line.length <= 500 && !secret.test(line)
  const entries = linkedEntries(groups, safeLine).filter(
    ({ file, entry }) => !near(file) && !/^(?:예제|(?:demo|example|sample)\b)/i.test(entry.label),
  )
  for (const { entry } of entries) {
    const words = entry.label.split(/\s+/).map(key).filter(Boolean)
    const matches = existing.filter(
      (x) =>
        key(x.title) === key(entry.label) ||
        (words.length >= 2 && words.every((w) => key(x.title).includes(w))),
    )
    if (matches.length === 1) entry.existing = matches[0].number
  }
  const priority = (b) => Number(!!b.entry.existing) * 2 + Number(b.entry.primary)
  entries.sort((a, b) => priority(b) - priority(a))
  let remaining = (extended ? 157000 : 60000) - 2
  const snippets = [],
    ranges = new Map()
  function include({ file, start, end, code, entry, related }, budget = remaining) {
    const ref = 'S' + ((part?.offset || 0) + snippets.length + 1)
    const item = { id: ref, file, code }
    if (entry) item.entry = entry
    if (related) item.related = related
    const size = JSON.stringify(item).length + Number(snippets.length > 0)
    if (size > budget) return
    remaining -= size
    snippets.push(item)
    ranges.set(ref, { file, start, end, digest: p.scan.files[file].hash })
  }
  const included = (file, start, end) =>
    [...ranges.values()].some((x) => x.file === file && x.start <= start && x.end >= end)
  for (const block of entries.filter((b) => priority(b) > 0).slice(0, 12))
    include(block, remaining - 44000)
  // A dependency change may expire the verdict without changing this file.
  // Re-read eligible text from the current scan. Never send stored notes or trust old line numbers on a changed file.
  const byFile = new Map(groups.map((g) => [g.file, g]))
  for (const { number } of existing) {
    const feature = p.features[number - 1]
    const pin = feature.implementation
    if (pin?.kind !== 'code' || !feature.files?.includes(pin.file)) continue
    const { file, start, end, digest } = pin
    const group = byFile.get(file)
    if (!group || digest !== p.scan.files[file].hash || included(file, start, end)) continue
    if (!lineRange(pin)) continue
    const rows = (group.lines ??= group.text.split(/\r?\n/)).slice(start - 1, end)
    if (rows.length !== end - start + 1 || !rows.every(safeLine)) continue
    const code = rows.join('\n')
    if (code.length <= 2000) include({ file, start, end, code, related: number }, remaining - 44000)
  }
  for (const block of entries.filter((b) => !priority(b))) {
    if (snippets.length >= 12) break
    include(block, remaining - 44000)
  }
  if (extended) {
    // Prioritize modules exercised by tests and their direct dependencies.
    const targets = new Set()
    for (const file of names
      .filter((k) => p.scan.files[k].type === 'test' && patterns.testFile.test(k))
      .slice(0, 60)) {
      try {
        for (const to of references(file, readText(p.root, file)))
          targets.add(resolveReference(p.scan.files, file, to, p.scan.aliases))
      } catch {}
    }
    for (const { file, text } of groups.filter((g) => targets.has(g.file) && !near(g.file))) {
      for (const b of chunks(text, true)) {
        if (!included(file, b.start, b.end)) include({ ...b, file }, remaining - 49000)
      }
    }
  }
  // For a guarded button, include the declaration and its enabling condition
  // in the same bounded source budget, even deep in a large component.
  const elements = extended ? elementRequest(p, part) : []
  if (p.codeOnly) {
    const reserve = remaining - 16000
    for (const { file, line, guard } of elements) {
      if (!guard || near(file)) continue
      const group = byFile.get(file)
      if (!group) continue
      const blocks = group.blocks
      for (const b of blocks.filter(
        (b) => (b.start <= line && line <= b.end) || b.code.includes('const ' + guard + ' '),
      )) {
        if (!included(file, b.start, b.end))
          include({ ...b, file }, Math.min(remaining, remaining - reserve))
      }
    }
  }
  const selected = [...ranges.values()]
  // One block of every file leaves the server half of a page out. Files people act in give
  // three blocks for each one of the others.
  const acting = new Set(
    extended
      ? projectActions(
          p,
          groups.map((g) => g.file),
        ).map((a) => a.file)
      : [],
  )
  for (const g of groups) g.turn = acting.has(g.file) ? 3 : 1
  for (const shared of part ? [0, 1] : [0])
    for (let i = 0; i < (extended ? 35 : 14) && remaining > 80; i++) {
      for (const { file, blocks, turn } of groups) {
        if (near(file) !== shared) continue
        for (const b of blocks.slice(i * turn, (i + 1) * turn)) {
          if (selected.some((x) => x.file === file && b.start >= x.start && b.end <= x.end)) continue
          include({ ...b, file })
        }
      }
    }
  const request = {
    goal: clean(redact(p.goal || ''), maxText.goal),
    pages: pagesOf(p)
      .filter((u) => !secret.test(u) && !excluded.test(u))
      .slice(0, 100),
    existing,
    docs,
    snippets,
  }
  if (extended) {
    request.codeElements = elements
      .map((el) => ({ ...el, routes: el.routes.filter((u) => request.pages.includes(u)) }))
      .filter((el) => el.routes.length)
    if (p.codeOnly) request.codeOnly = true
  }
  if (extended && views && !part) request.policyTables = policyTables(p, groups, views)
  return {
    request,
    ranges,
    planDocs,
    plans: [...controls.values()],
    available: files.length,
    used: new Set(snippets.map((s) => s.file)).size,
  }
}
function duplicate(features, title, condition) {
  return features.find((f) => key(f.title) === key(title) || key(f.condition) === key(condition))
}
const stale = '소스 또는 완료 조건이 바뀌었어요. 다시 분석하고 검토하세요.'
export async function discover(p, { provider, progress, signal }) {
  if (!provider || !(await account(provider)).ready)
    throw Error('설정에서 사용할 AI를 연결한 뒤 다시 분석하세요.')
  if (signal.aborted) throw Error('요청을 중지했어요.')
  progress('기능별 코드 근거를 모으고 있어요')
  const input = inventory(p)
  const { request, ranges, available, used } = input
  if (!request.snippets.length && !request.docs.length)
    throw Error('분석할 소스나 기획 문서가 없어요. 직접 조건을 추가하거나 파일을 확인하세요.')
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-inventory-'))
  const name = label(provider)
  const items = []
  const priority = new Set(
    request.snippets.filter((s) => s.entry?.primary || s.entry?.existing).map((s) => s.id),
  )
  const ask = (input) =>
    infer({
      p,
      provider,
      data: temp,
      signal,
      progress,
      mode: 'discover',
      query: JSON.stringify(input),
    })
  function collect(response, input) {
    const offered = new Set(input.snippets.map((s) => s.id))
    for (const raw of response.features.slice(0, 48)) {
      const title = clean(raw.title, maxText.title),
        condition = clean(raw.condition, maxText.condition),
        check = clean(raw.check, maxText.check)
      if (!key(title) || !key(condition) || !check || repeats(mismatches, raw)) continue
      const known =
        duplicate(p.features, title, condition) ||
        (input.existing.some((q) => q.number === raw.existing) ? p.features[raw.existing - 1] : null)
      const same =
        duplicate(items, title, condition) || (known && items.find((x) => x.match === known.id))
      const route = p.screens.find((s) => s.url === raw.route)?.url || p.screens[0].url
      const ref = clean(raw.evidence, 12)
      const range = offered.has(ref) && ranges.get(ref)
      const reason = clean(raw.reason, 550)
      let candidate = null
      if (range && reason && sourceRange(p, range).valid)
        candidate = { ...range, method: name, note: reason }
      // The second pass can only supply evidence it was shown. A model omission
      // is never filled from a local heuristic or the previous project's pins.
      if (input.followUp && !candidate) continue
      const row = {
        id: id(),
        title,
        condition,
        check,
        reason,
        route,
        match: known?.id || '',
        candidate,
        reference: candidate ? ref : null,
        analysisRound: input.followUp ? 2 : 1,
      }
      if (same) {
        if (!same.candidate && candidate && same.match === row.match) items[items.indexOf(same)] = row
      } else items.push(row)
    }
  }
  let mismatches = [],
    compared,
    response,
    passes = 1,
    notice = ''
  try {
    progress('AI가 기능과 완료 조건을 정리하고 기획 문장을 코드와 대조하고 있어요')
    ;[response, compared] = await Promise.all([
      ask(request),
      comparePlan(p, { provider, data: temp, signal, parts: projectSize(p).parts }),
    ])
    if (signal.aborted) throw Error('요청을 중지했어요.')
    for (const m of compared.items) m.existing = duplicate(p.features, m.title, m.condition)?.id || null
    mismatches = collectMismatches(p, input, response.mismatches, {
      provider,
      screenOf: (raw) => p.screens.find((s) => !s.scene && s.url === raw.screen)?.id,
      existingOf: (raw) =>
        (request.existing.some((q) => q.number === raw.existing)
          ? p.features[raw.existing - 1]
          : duplicate(p.features, raw.title, raw.condition)
        )?.id,
      compared: compared.items,
    }).items
    collect(response, request)
    const missing = request.snippets
      .filter((s) => priority.has(s.id) && !items.some((x) => x.reference === s.id))
      .slice(0, 8)
    if (missing.length) {
      progress('빠진 화면과 주요 동작의 코드 근거를 다시 검토하고 있어요')
      passes++
      const followUp = { ...request, followUp: true, docs: [], snippets: missing }
      let supplement
      try {
        supplement = await ask(followUp)
      } catch {
        notice = '누락 후보 추가 검토를 마치지 못해 첫 분석 결과만 표시합니다.'
      }
      if (signal.aborted) throw Error('요청을 중지했어요.')
      if (supplement) collect(supplement, followUp)
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
  if (signal.aborted) throw Error('요청을 중지했어요.')
  if (items.length > 24) {
    const rank = (x) => Number(!!x.match) + 2 * Number(priority.has(x.reference))
    items.sort((a, b) => rank(b) - rank(a))
    items.length = 24
  }
  const proposals = items.filter((q) => !q.match || !mismatches.some((m) => m.existing === q.match))
  return {
    id: id(),
    at: Date.now(),
    provider,
    name,
    key: discoveryKey(p),
    goal: clean(response.goal, maxText.goal),
    summary: [clean(response.reply, 510), notice].filter(Boolean).join(' '),
    passes,
    available,
    used,
    count: proposals.length,
    items: proposals,
    mismatches,
    comparison: compared.comparison,
  }
}

// Resolve and validate the whole selection before the first write. Titles, rows and
// quotes from the renderer alone cannot establish evidence or a passing test.
export function decisions(p, a) {
  const batch = p.discovery
  if (!batch || batch.id !== a.batch || batch.key !== discoveryKey(p)) throw Error(stale)
  if (!Array.isArray(a.rows) || !a.rows.length || a.rows.length > batch.items.length)
    throw Error('제안을 선택하세요.')
  const seen = new Set(),
    targets = new Set(),
    newFeatures = []
  return a.rows.map((choice) => {
    const q = batch.items.find((x) => x.id === choice?.id)
    if (!q || seen.has(q.id)) throw Error('이미 처리한 항목이에요. 목록을 다시 확인하세요.')
    seen.add(q.id)
    if (choice.skip === true) return { q, skip: true }
    if (choice.accept !== true) throw Error('확정할 조건을 선택하세요.')
    const old = choice.match ? p.features.find((f) => f.id === choice.match) : null
    if (choice.match && !old) throw Error(stale)
    const title = clean(choice.title, maxText.title),
      condition = clean(choice.condition, maxText.condition),
      check = clean(choice.check, maxText.check)
    const screen = p.screens.find((s) =>
      choice.screen ? s.id === choice.screen : s.url === choice.route,
    )
    if (!old && (!key(title) || !key(condition) || !check || !screen))
      throw Error('기능 이름과 완료 조건, 화면, 확인 방법을 입력하세요.')
    if (!old && duplicate([...p.features, ...newFeatures], title, condition))
      throw Error('같은 이름이나 완료 조건이 있어요. 기존 조건에 연결하거나 내용을 구분하세요.')
    if (old) {
      const status = judgment(p, old)
      if (targets.has(old.id) || settled(status) || choice.code !== true)
        throw Error('기존 판정을 유지합니다. 근거가 필요한 조건 하나에만 코드를 연결하세요.')
      targets.add(old.id)
    } else newFeatures.push({ title, condition })
    let pin = null
    if (choice.code === true) {
      if (!q.candidate || q.candidate.digest !== choice.digest)
        throw Error('코드 원문을 확인하고 연결하세요.')
      const { file, start, end, digest, valid } = sourceRange(p, q.candidate)
      if (!valid || digest !== q.candidate.digest) throw Error(stale)
      pin = { kind: 'code', file, start, end, digest, note: q.candidate.note }
    }
    return { q, old, title, condition, check, screen, pin }
  })
}
