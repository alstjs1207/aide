import { archivedHTML } from './static-paths.mjs'
import { hash } from './analyze.mjs'
import { secret } from './discovery.mjs'
import { compareMovement, compareRest, compareText, dated, movement } from './readings.mjs'

const clean = (value) => !secret.test(value) && !/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(value)
const allowedNode = (n) =>
  !['input', 'select', 'textarea', 'form'].includes(n.tag) &&
  clean(n.key) &&
  clean(n.label) &&
  clean(n.text || '')
const important = (n) =>
  ['button', 'h1', 'h2', 'h3', 'a', 'output'].includes(n.tag) || n.key.startsWith('#')
export function identity(m) {
  if (!m?.nodes) return null
  if (m.state)
    return (
      'state:' +
      m.state +
      ':' +
      m.nodes
        .filter((n) => n.tag === 'dialog')
        .map((n) => n.key)
        .join(',')
    )
  return hash(
    JSON.stringify(
      m.nodes
        .filter((n) => ['h1', 'h2', 'button', 'section', 'a'].includes(n.tag))
        .map((n) => [n.key, n.label])
        .sort(),
    ),
  )
}
// The portable project carries only a fingerprint, never the input instructions.
export const sceneKey = (url, steps, meta) => hash(JSON.stringify([url, steps, identity(meta)]))
function controls(m, wide) {
  const menu = new Set(m.nodes.filter((n) => n.nav != null).map((n) => n.label))
  const groups = new Map()
  for (const c of m.controls) {
    if (c.blocked || !clean(c.key) || !clean(c.label) || /소리|음소거|mute|sound|audio/i.test(c.label))
      continue
    if (!groups.has(c.group)) groups.set(c.group, [])
    groups.get(c.group).push(c)
  }
  // Repeated list items are equivalent branches. Prefer an alternative to the preselected first row.
  const clicks = [...groups.values()]
    .flatMap((g) => {
      // A few differently named buttons sharing a style are separate actions, not list rows.
      const named = [...new Map(g.map((c) => [c.label, c])).values()]
      // Every menu entry of a large app is a screen of its own.
      if (wide && named.length > 1 && named.every((c) => menu.has(c.label))) return named.slice(0, 16)
      return named.length > 1 && named.length <= 3 ? named : [g[1] || g[0]]
    })
    .sort((a, b) => priority(b) - priority(a))
    .slice(0, wide ? 18 : 6)
  const keys =
    m.nodes.some((n) => n.canvas) && m.nodes.some((n) => n.role === 'progressbar')
      ? [
          { type: 'tap', label: '스페이스 짧게 두 번' },
          { type: 'long', label: '스페이스 길게 한 번' },
          { type: 'hold', label: '스페이스 길게 반복' },
        ]
      : []
  return [...keys, ...clicks.map(({ type, key, label }) => ({ type, key, label }))]
}
function priority(c) {
  if (
    /뒤로|돌아|처음|닫기|back|close|소리|sound|음소거|mute|삭제|취소|초기화|delete|cancel|reset/i.test(
      c.label,
    )
  )
    return -1
  if (/시작|개시|다음|보기|선택$|start|next|▶|play|계속|일시정지/i.test(c.label)) return 1
  return 0
}
const named = (n) => n.label && n.label !== n.tag
// The amount an element shows. A label such as "라이프 3개 남음" moves like a bare number.
function moved(before, after) {
  const change = movement(before.label, after.label)
  // The text people see has to move along with the accessible name.
  if (!change || before.text === undefined || after.text === undefined) return change
  const shown = movement(before.text, after.text)
  return shown && shown.up === change.up && shown.by === change.by ? change : undefined
}
// Elements without an ID share a key, so three rows of a list are three times "li". Rows are
// told apart by their place among the rows that say the same, before and after the action.
const rowsOf = (m, key) =>
  (m?.nodes || []).filter((n) => n.key === key).sort((a, b) => (a.row || 0) - (b.row || 0))
const placeAmong = (rows, n) => {
  const same = rows.filter((x) => x.label === n.label && x.more === n.more)
  return same.length > 1 ? same.indexOf(n) + 1 : undefined
}
const alike = (a, b) => a.label === b.label && a.text === b.text && a.more === b.more
function changesOf(before, after) {
  const result = []
  if (after.state && clean(after.state) && before?.state !== after.state)
    result.push({ kind: 'state', value: after.state })
  const nodes = after.nodes
    .filter(allowedNode)
    .sort((a, b) => Number(important(b)) - Number(important(a)))
  for (const n of nodes) {
    const rows = rowsOf(after, n.key)
    const earlier = rowsOf(before, n.key)
    const said = (list) => list.filter((x) => alike(x, n)).length
    const old = earlier.length === rows.length ? earlier[rows.indexOf(n)] : undefined
    if (old && alike(old, n)) continue
    // The same rows in another order, or with one more of another kind, say nothing new here.
    if (said(earlier) && said(rows) <= said(earlier)) continue
    const nth = placeAmong(rows, n)
    const was = old && placeAmong(earlier, old)
    const place = {
      ...(nth && { nth }),
      ...(was && { was: { label: old.label, nth: was, at: earlier.indexOf(old) } }),
      // A new number or word does not say whose it is. The words that were there before do.
      ...(!was &&
        old?.label &&
        earlier.length > 1 && {
          was: { label: old.label, at: earlier.indexOf(old) },
        }),
      // Rows came or went as well, so which one this was cannot be told.
      ...(!old && earlier.length > 0 && { apart: true }),
      ...(n.text !== undefined && { shown: n.text }),
      ...(n.more && { more: n.more }),
    }
    const change = old && moved(old, n)
    if (change)
      result.push({
        kind: change.up ? 'increase' : 'decrease',
        key: n.key,
        by: change.by,
        to: change.to,
        ...place,
      })
    else if (
      n.key.startsWith('#') &&
      !earlier.length &&
      (!n.label || n.tag === 'section' || n.tag === 'canvas')
    )
      result.push({ kind: 'visible', key: n.key })
    else if (named(n)) result.push({ kind: 'text', key: n.key, value: n.label, ...place })
  }
  return result
}
export const differences = (before, after) => changesOf(before, after).slice(0, 12)

// Whether a change happened to the row the check was made for. Without an answer the list holds
// other things today, such as the days from now on.
function samePlace(rule, x, before) {
  if ((rule.nth || 1) !== (x.nth || 1) || (rule.was?.nth || 1) !== (x.was?.nth || 1)) return false
  if (!rule.was) return true
  if (x.apart) return false
  if (!x.was) return true
  // Tomorrow is the first of a list of days when tomorrow comes.
  if (rule.was.label === x.was.label)
    return rule.was.at === undefined || rule.was.at === x.was.at || !dated.test(x.was.label) || undefined
  const rows = rowsOf(before, rule.key).map((n) => n.label)
  const near = compareText(rule.was.label, x.was.label) !== 'other'
  // Checks made before 1.27.1 kept no place.
  if (rule.was.at === undefined) return near && !rows.includes(rule.was.label)
  // Order 1001 is another order than 1002 as long as it is where it was.
  if (rows[rule.was.at] === rule.was.label) return false
  if (near) return rule.was.at === x.was.at || undefined
  return rows.includes(rule.was.label) ? undefined : false
}
// 1.27.0 kept the 2 of "3만원 → 5만원". The same step on the page now tells the whole amount.
function inFull(rule, x, before, after) {
  if (rule.by === undefined) return rule
  const texts = (m) => rowsOf(m, rule.key).map((n) => n.label)
  const [was, now] = [texts(before), texts(after)]
  const steps = now.map((label, i) => [label, movement(was[i], label), movement(was[i], label, String)])
  if (steps.every(([, full, plain]) => full?.by === plain?.by && full?.to === plain?.to)) return rule
  const same = steps.some(
    ([, full, plain]) => full?.by === x.by && plain?.by === rule.by && plain.to === rule.to,
  )
  return same ? { ...rule, by: x.by, to: x.to } : undefined
}
// 'pass' and 'fail' are verdicts. Any other answer says why the check decides nothing.
// `condition` is the sentence the rule stands for: it tells which numbers matter.
export function judge(rule, before, after, { condition = '', precise = true, scaled = true } = {}) {
  if (!after) return 'fail'
  const all = changesOf(before, after)
  if (rule.kind === 'state' || rule.kind === 'visible') {
    if (all.some((x) => x.kind === rule.kind && x.key === rule.key && x.value === rule.value))
      return 'pass'
    // Checks made before 1.27 kept no wording for a text with a number in it.
    const now = !precise && rule.kind === 'visible' && all.find((x) => x.key === rule.key)
    return now ? (/\p{L}/u.test(now.value || '') ? 'older' : 'pass') : 'fail'
  }
  const own = all.filter((x) => x.kind === rule.kind && x.key === rule.key)
  // A check that never saw the value before the action knows only what it is afterwards.
  const older = (!precise || !rule.was) && rule.kind === 'text' && !own.length
  if (older && all.some((x) => x.key === rule.key && x.by !== undefined))
    return rowsOf(after, rule.key).some((n) => n.label === rule.value) ? 'pass' : 'fail'
  // 1.27.0 took a button that scrolled into view for a result. Both views show it now.
  const there = (m) => rowsOf(m, rule.key).some((n) => n.label === rule.value)
  if (!scaled && rule.kind === 'text' && !own.length && there(before) && there(after)) return 'older'
  // The row the check was made for can be gone, such as when the page holds other data today.
  const gone =
    rule.kind === 'text' &&
    rule.was &&
    !rule.was.nth &&
    !rowsOf(before, rule.key).some((n) => compareText(rule.was.label, n.label) !== 'other')
  const answers = own.map((x) => {
    const base = scaled ? rule : inFull(rule, x, before, after)
    if (!base) return 'older'
    const said =
      rule.kind === 'text'
        ? compareText(rule.value, x.value, condition)
        : compareMovement(base, x, condition, after.nodes.find((n) => n.key === rule.key)?.label)
    if (said === 'other') return 'fail'
    const shown =
      rule.shown === undefined || x.shown === undefined
        ? rule.shown === x.shown
          ? 'same'
          : 'other'
        : compareText(rule.shown, x.shown, condition)
    if (!precise && (x.nth || x.was || x.shown !== undefined)) return 'older'
    // Checks made before 1.27.1 kept no fingerprint of a long text.
    if (rule.kind === 'text' && !rule.more && x.more) return 'long'
    const rest = compareRest(rule.more, x.more)
    if (gone && shown !== 'other' && rest !== 'other') return 'row'
    const place = samePlace(rule, x, before)
    if (place === false || shown === 'other' || (rule.kind === 'text' && rest === 'other')) return 'fail'
    if (place === undefined) return 'row'
    return said === 'number' || shown === 'number' || (rule.kind === 'text' && rest === 'number')
      ? 'number'
      : 'pass'
  })
  const verdict = ['pass', 'number', 'older', 'long', 'row'].find((v) => answers.includes(v))
  return verdict || (namedSince(rule, all, before, after) ? 'pass' : 'fail')
}
// A plain 'h2' that was given an id since the check was made is still the same heading. It counts
// when the very same text appears in one element of that tag, and that element has an id.
function namedSince(rule, all, before, after) {
  if (rule.kind !== 'text' || rule.was || rule.nth || !/^[a-z][a-z\d]*$/.test(rule.key)) return false
  const same = all.filter(
    (x) =>
      x.kind === 'text' &&
      x.value === rule.value &&
      x.shown === rule.shown &&
      compareRest(rule.more, x.more) === 'same' &&
      !x.was &&
      x.key.startsWith('#') &&
      after.nodes.some((n) => n.key === x.key && n.tag === rule.key),
  )
  return same.length === 1 && !before?.nodes.some((n) => n.key === same[0].key)
}
export const meets = (rule, before, after, condition) =>
  judge(rule, before, after, { condition }) === 'pass'
export function describe(rule) {
  const row = rule.was
    ? ' ‘' + rule.was.label + '’' + (rule.was.nth ? ' 중 ' + rule.was.nth + '번째' : '')
    : rule.nth
      ? ' 중 ' + rule.nth + '번째'
      : ''
  if (rule.kind === 'state') return '화면 상태 ' + rule.value
  if (rule.kind === 'text')
    return (
      rule.key +
      row +
      '에 ‘' +
      rule.value +
      '’ 표시' +
      (rule.shown === undefined ? '' : ' (보이는 문구 ‘' + rule.shown + '’)')
    )
  if (rule.kind === 'visible') return rule.key + ' 표시'
  return (
    rule.key +
    row +
    (rule.kind === 'increase' ? ' 수치 증가' : ' 수치 감소') +
    (rule.by === undefined ? '' : ' ' + rule.by)
  )
}
// A reading together with what is around a button that was scrolled to.
export const widely = (meta) => (meta?.wide ? { ...meta, nodes: meta.wide } : meta)
export function checkStop(signal) {
  if (signal?.aborted) throw Error('요청을 중지했어요.')
}
// A large project has more screens to reach, so several hidden pages open at once.
export async function explore(p, preview, { signal, progress, wide = false }) {
  const limit = wide
    ? { pages: 18, views: 30, runs: 60, at: 3 }
    : { pages: 6, views: 12, runs: 22, at: 1 }
  const views = [],
    traces = [],
    issues = []
  let runs = 0
  const inspect = async (base, steps) => {
    checkStop(signal)
    progress('실행 탐색 · 화면 ' + views.length + '개 발견 · ' + ++runs + '번째 실행')
    try {
      return { meta: await preview.probe(p, base, steps, signal) }
    } catch (error) {
      checkStop(signal)
      const issue = error.message.slice(0, 120)
      issues.push(issue)
      return { issue }
    }
  }
  function visit(base, steps, meta, from = null) {
    const key = base.id + identity(meta)
    let view = views.find((v) => v.key === key)
    if (!view) {
      view = { ref: 'V' + (views.length + 1), key, base, steps, meta }
      views.push(view)
      for (const c of meta.controls || [])
        if (c.blocked && clean(c.label))
          issues.push(c.label + ' 버튼이 가려져 있거나 입력을 받지 않아 누를 수 없어요.')
    }
    if (meta.readOnly) return
    const rules = differences(widely(meta.before || from?.meta), widely(meta))
    if (rules.length) traces.push({ id: 'T' + (traces.length + 1), from, to: view, steps, meta, rules })
  }
  const pages = p.screens
    .filter((s) => !s.scene && !archivedHTML(s.file || s.url) && (p.origin || s.kind === 'html'))
    .slice(0, limit.pages)
  for (let i = 0; i < pages.length; i += limit.at) {
    const opened = pages.slice(i, i + limit.at)
    const found = await Promise.all(opened.map((base) => inspect(base, [])))
    for (const [n, base] of opened.entries()) {
      if (found[n].meta) visit(base, [], found[n].meta)
      else base.error = found[n].issue
    }
  }
  const start = Date.now()
  const queue = []
  for (let v = 0; v < views.length || queue.length;) {
    checkStop(signal)
    if (views.length >= limit.views || runs >= limit.runs || Date.now() - start > 60000) break
    if (v < views.length) {
      const from = views[v++]
      if (from.steps.length >= 6 || p.origin || from.meta.nodes.some((n) => n.tag === 'dialog')) continue
      for (const action of controls(from.meta, wide)) queue.push({ action, from })
      // Explore sibling destinations before spending the view budget on
      // repeated pause/back states from a single branch.
      queue.sort(
        (a, b) => a.from.steps.length - b.from.steps.length || priority(b.action) - priority(a.action),
      )
    }
    if (!queue.length) continue
    const next = queue.splice(0, limit.at).map(({ action, from }) => ({
      from,
      steps: from.steps.concat(action),
    }))
    const found = await Promise.all(next.map(({ from, steps }) => inspect(from.base, steps)))
    for (const [n, { from, steps }] of next.entries())
      if (found[n].meta) visit(from.base, steps, found[n].meta, from)
  }
  checkStop(signal)
  return { views, traces, runs, issues }
}
// Non-mutating exploration deliberately skips these buttons. Keep their
// intent visible to the planner, without treating visibility as success.
export function externalActions(views) {
  const kinds = [
    ['공유', /공유|\bshare\b/i],
    ['로그인', /로그인|sign[ -]?in|log[ -]?in/i],
    ['결제', /결제|checkout|\bpay\b/i],
    ['업로드', /업로드|upload/i],
    ['구독', /구독하기|subscribe/i],
  ]
  const actions = new Map()
  for (const v of views) {
    for (const n of v.meta.nodes) {
      if (!['button', 'a'].includes(n.tag) || !allowedNode(n)) continue
      const match = kinds.find(([, pattern]) => pattern.test(n.label))
      if (match && !actions.has(match[0]))
        actions.set(match[0], {
          ref: v.ref,
          key: n.key,
          label: n.label,
          kind: match[0],
          pattern: match[1],
        })
    }
  }
  return [...actions.values()]
}
export function observations({ views, traces }) {
  return {
    externalActions: externalActions(views).map(({ pattern, ...action }) => action),
    views: views.map((v) => ({
      ref: v.ref,
      route: v.base.url,
      readOnly: !!v.meta.readOnly,
      unavailable: v.meta.unavailable || [],
      state: clean(v.meta.state) ? v.meta.state : '',
      elements: v.meta.nodes
        .filter((n) => allowedNode(n) && important(n))
        .slice(0, 32)
        .map((n) => [n.key, n.label]),
    })),
    traces: traces.map((t) => ({
      id: t.id,
      from: t.from?.ref || '',
      to: t.to.ref,
      action: t.steps.at(-1)?.label || '열기',
      observed: t.rules.map((r, i) => [i + 1, describe(r)]),
    })),
  }
}
