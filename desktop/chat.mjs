import { hasResult } from './progress.mjs'
import { maxText, patterns } from './limits.mjs'
import { heightOf } from './targets.mjs'
import { enoughUnits, sameCondition, unitProves, unitVerdict } from './condition-rules.mjs'
import { saveScreenPlan } from './screen-plans.mjs'
import { reviewKind } from './review.mjs'
import { collectionsFor } from './collections.mjs'
import { analyze, id, needsRecheck, proof, record, scopeOf } from './analyze.mjs'
import { canonical } from './planned.mjs'
import {
  revision,
  picture,
  stamp,
  caseOf,
  beyondUnit,
  unitSummary,
  doubts,
  isReadOnly,
} from './automation.mjs'
import { widely } from './explore.mjs'
import { compareText, movedAgainst, movedAsSaid, movement } from './readings.mjs'
import { isBlocked } from './runtime.mjs'
import { recordedEntry, testScope, testSteps, validTestSteps } from './chat-steps.mjs'
import { bundlePicture, inspectEarlier, inspectTests } from './checks.mjs'
import { runOf } from './impact.mjs'
import { prepare } from './agent.mjs'
import { collectRevisions } from './revisions.mjs'
import { collectRequested } from './requested.mjs'
import {
  acted,
  beyondClicks,
  leftNote,
  leftOver,
  provedByScreen,
  provedByUnits,
  requiresBrowser,
} from './covers.mjs'
import { keepAgreements } from './agreements.mjs'
import { fitBox, inside, layoutFor, nearFor, occupiedFor, sized, visual } from './layout.mjs'
import { prototypeFor } from './prototype.mjs'

const clean = (v, n = 800) => v?.trim().slice(0, n) || ''
const group = (p, f) =>
  p.features.filter((v) => v === f || (f?.chatGroup && v.chatGroup === f.chatGroup))
const pointers = (features) => features.map(({ id }) => ({ kind: 'condition', id }))
const guide = (messages, text, links = []) =>
  messages.push({ who: 'guide', text, ...(links.length && { links }) })
const approval =
  /^(?:(?:이|해당|지금|그대로|검토한)\s*)?(?:(?:변경안|변경\s*사항|코드|수정안)(?:을|를)?\s*)?적용(?:하고\s*(?:실행\s*)?(?:검증|확인|테스트)(?:까지|도)?)?(?:해\s*(?:줘|주세요|줘요)?|하자|해주세요)?[.!]*$/u
export const approves = (text) => approval.test(text.trim())
// Asked to see the change first. Said in so many words, this holds whatever the AI made of it.
const hold =
  /(?:변경안|수정안|코드|초안)(?:만|부터|을|를)?\s*(?:먼저\s*)?(?:보여|제안|작성만|만들기만)|적용(?:은|는|하지)?\s*(?:말고|마[.!]?$|마세요)|적용\s*(?:전에|하기 전에)\s*(?:먼저\s*)?(?:보여|확인|검토)/u
export const holds = (text) => hold.test(text)

// The place next to the element the answer or the user pointed at, or else the estimate.
function placeFor(p, s, q, out, query, picked) {
  const place = layoutFor(q, s, out.action === 'move' ? [] : occupiedFor(p, s), query)
  if (place.layout?.anchor || !place.layout) return place
  const found = nearFor(s, { ...out.layout, ...place.layout }, out.anchor, picked)
  if (found) return { box: found.box, layout: { ...place.layout, near: found.near } }
  return sized(out.layout) ? place : { ...place, guessed: true }
}
function draftFor(p, s, prev, out, query, picked) {
  const title = clean(out.title, 80) || prev?.title || clean(out.layout.label, 55) || clean(query, 55)
  const plan = clean(out.plan, 2000) || prev?.plan || ''
  const next = out.criteria
    .filter((c) => c.title.trim() && c.condition.trim())
    .slice(0, 12)
    .map((c) => ({
      title: clean(c.title, maxText.title),
      condition: clean(c.condition),
      check: clean(c.check, maxText.check),
    }))
  const criteria = next.length ? next : prev?.criteria || []
  const place = placeFor(
    p,
    s,
    { title, plan, layout: out.layout, status: 'build', condition: criteria[0]?.condition || title },
    out,
    query,
    picked,
  )
  if (out.collection && (!prev || ['propose', 'move'].includes(out.action))) {
    const selected = collectionsFor(p)[out.collection - 1]
    if (!selected || selected.page !== s) throw Error('목록을 다시 선택해 주세요.')
    const { index, count, columns, fingerprint, x, y, width, height } = selected.group
    const position = out.position || count + 1
    if (position < 1 || position > count + 1) throw Error('목록 범위 안에서 위치를 지정해 주세요.')
    const collection = { index, count, columns, fingerprint, position }
    const box = fitBox([
      x / s.pic.w,
      Math.min(y / s.pic.h, 0.92 - height / s.pic.h),
      width / s.pic.w,
      height / s.pic.h,
    ])
    const { anchor, near, ...layout } = prev?.layout || place.layout
    return {
      ...(prev || { id: id(), title, plan, criteria }),
      box,
      layout: { ...layout, kind: 'card', collection },
    }
  }
  if (prev && out.action === 'move') {
    const { anchor, collection, near, ...layout } = prev.layout
    const { guessed, ...rest } = prev
    if (place.layout.near) layout.near = place.layout.near
    return { ...rest, box: place.box, layout, ...(place.guessed && { guessed: true }) }
  }
  if (prev && out.action !== 'propose')
    return {
      ...prev,
      plan,
      criteria:
        prev.criteria.length && ['design', 'register', 'implement'].includes(out.action)
          ? prev.criteria
          : criteria,
    }
  return { id: id(), title, plan, criteria, ...place }
}
function register(p, s, draft, add) {
  const criteria = draft.criteria.length
    ? draft.criteria
    : [{ title: draft.title, condition: draft.plan || draft.title, check: '' }]
  const rows = []
  for (const c of criteria) {
    const existing = p.features.find(
      (v) => v.screen === s.id && v.condition.trim() === c.condition.trim(),
    )
    if (existing) continue
    const f = add(p, {
      ...c,
      screen: s.id,
      plan: draft.plan,
      // A place nobody named is not drawn as if the work belonged there.
      box: rows.length || draft.guessed ? null : draft.box,
      status: 'build',
    })
    f.chatGroup = draft.id
    if (!rows.length) {
      f.layout = draft.layout
      if (draft.prototype) f.prototype = draft.prototype
    }
    rows.push(f)
  }
  if (!rows.length) return
  const first = rows[0]
  first.messages = (s.messages || []).slice(-30)
  p.focus = first.id
  delete s.chatDraft
  return first
}
function designFor(target, out, provider) {
  if (target.prototype) target.previousPrototype = target.prototype
  target.prototype = prototypeFor(
    {
      ...target.layout,
      type: target.layout.anchor ? 'page' : target.layout.kind,
      text: target.condition || target.plan || target.title,
    },
    out.design,
    provider,
  )
  target.manualDesign = true
  delete target.designReview
}

// The assistant can only nominate literal observations. It cannot submit a pass,
// a selector, executable code, or a request to write a file through this path.
function visibleClaim(text) {
  // "저장된 기록이 없으면 …" names the empty state every preview starts in, not a save whose
  // result the page cannot show. A stored value the preview would have to be given stays out.
  const stored = /저장(?:된|한|해 둔|되어 있는|돼 있는)/g
  const condition = /저장(?:된|한|해 둔|되어 있는|돼 있는)[^.,·]{0,24}없/.test(text)
    ? text.replace(stored, '')
    : text
  if (
    /다운로드|업로드|결제|회원가입|로그인|저장|전송|재생|음량|소리(?:가|를)|음질|애니메이션|서버|새로고침|유지된다|persist|audio|payment|database/i.test(
      condition,
    )
  )
    return false
  return true
}
function observable(f, test) {
  if (reviewKind(f) || !test?.key || !validTestSteps(test)) return false
  if (
    !visibleClaim(f.condition) &&
    !test.covers?.some((part) => f.condition.includes(part) && visibleClaim(part))
  )
    return false
  if (test.kind === 'toggle')
    return (
      test.steps.length === 2 &&
      test.steps.every((x) => x.key === test.key && x.type !== 'input') &&
      test.steps[0].label === test.label &&
      /토글|켜고|반대|끄기|전환|toggle/i.test(f.title + ' ' + f.condition)
    )
  if (test.kind === 'return')
    return (
      test.steps.length === 1 && /목록|돌아|뒤로|복귀|return|back/i.test(f.title + ' ' + f.condition)
    )
  if (
    !test.steps.length &&
    /클릭|누르|눌러|선택하면|선택 시|탭하|전환|열리|변경|바뀌|click|press/i.test(f.condition)
  )
    return false
  return f.condition.includes(test.label) || f.check.includes(test.label)
}
// A named test is a nomination as well. The app finds it, runs it in isolation and decides,
// under the rules the automated setup applies to the tests it links.
function linkable(f, units) {
  return (
    enoughUnits(units) &&
    !f.autoTest &&
    (!f.supplement || f.supplement.kind === 'unit') &&
    !reviewKind(f) &&
    !beyondUnit.test(f.title + ' ' + f.condition) &&
    units.every(
      (u) =>
        /^[\w./-]+$/.test(u.file) &&
        patterns.testFile.test(u.file) &&
        !/^[-/]|(?:^|\/)\.\.?(?:\/|$)/.test(u.file) &&
        u.name.trim() &&
        u.name.length <= maxText.testName,
    )
  )
}
const drawing = (v) => typeof v === 'string' && v.trim() && v.length <= 6000 && /\bimport\b/.test(v)
export function checksFor(p, features, tests, fromDraft = false, units = [], pictures = []) {
  return features.map((v, i) => {
    const number = fromDraft ? i + 1 : p.features.indexOf(v) + 1
    const saved = v.chatCheck
    const test =
      tests.find((t) => t.number === number) || (saved && sameCondition(v, saved) ? saved.test : null)
    const named = units.filter((u) => u.number === number)
    const linked =
      v.supplement?.kind === 'unit' && v.supplement.stamp === stamp(v)
        ? v.supplement.cases || [v.supplement]
        : []
    // Evidence linked by the automated setup was read against the whole condition there.
    const chosen = (named.length ? named : linked).map(({ file, name, covers }) => ({
      file,
      name,
      ...(covers && { covers }),
    }))
    const kept = v.chatPicture && sameCondition(v, v.chatPicture) ? v.chatPicture.code : null
    const code = pictures.find((x) => x.number === number)?.code || kept
    return {
      id: v.id,
      test: observable(v, test) ? test : null,
      units: linkable(v, chosen) ? chosen : [],
      ...(drawing(code) && !reviewKind(v) && { picture: code }),
      ...(test === saved?.test && saved?.startState && { startState: saved.startState }),
      condition: v.condition,
      check: v.check,
    }
  })
}
// The verdict on each thing the user asked for comes first, with what was looked at or why
// nothing could be. A pass of a condition that was there before never stands in for it.
function requestLines(requested, results, why) {
  if (!requested.length)
    return [
      '요청한 내용을 확인할 조건이 없어 기존 조건만 검사했어요. 요청한 내용은 직접 확인하거나 완료 조건으로 추가해 주세요.',
    ]
  return [
    '요청한 내용',
    ...requested.map((item) => {
      const r = item.id && results.find((x) => x.f.id === item.id)
      if (r)
        return (r.pass ? '✓ ' : '× ') + item.title + (r.pass ? ' · 통과 · ' : ' · 실패 · ') + noteOf(r)
      return (
        '? ' +
        item.title +
        ' · 확인 필요 · ' +
        (item.skipped
          ? '완료 조건에 넣지 않고 적용해 검사하지 않았어요.'
          : !item.id
            ? '확인할 조건을 만들지 못했어요.'
            : why.get(item.id) || '검사하지 못했어요. 다시 검증해 주세요.')
      )
    }),
  ]
}
const noteOf = (r) => (r.unit ? '단위 테스트 · ' : '') + (r.note || r.f.proof?.note || r.f.title)
// Draws the result of every check that has a drawing. Before a change is applied the same code
// draws the project as it is, so the user can compare the two.
export async function drawResults(service, checks, signal) {
  const { p } = service
  const drawn = new Map()
  // Why a drawing did not work, so the user hears about it.
  drawn.failed = new Map()
  // Any page of the project will do. The setup marks the pages it visited, so they count too.
  const s = p.screens.find((x) => x.kind === 'html' && !x.scene)
  if (!s || p.origin || p.offline) return drawn
  // Conditions that share a drawing share the picture.
  const made = new Map()
  for (const c of checks) {
    if (!c.picture || signal?.aborted || (!made.has(c.picture) && made.size >= 4)) continue
    if (!made.has(c.picture)) {
      service.progress?.('결과 그림을 그리고 있어요')
      try {
        const code = await bundlePicture(p, c.picture)
        made.set(c.picture, await service.preview.picture(p, s, code, signal))
      } catch (error) {
        // The condition is left to the other ways of checking.
        made.set(c.picture, String(error?.message || error).slice(0, maxText.error))
      }
    }
    const image = made.get(c.picture)
    if (typeof image === 'string') drawn.failed.set(c.id, image)
    else drawn.set(c.id, image)
  }
  return drawn
}
// What a check proved and what is left of the condition, when the check says so itself.
function partsOf(f, c, r) {
  if (!r.pass) return []
  if (r.unit) {
    if (requiresBrowser(f.title + ' ' + f.condition)) return ['브라우저에서 조작하거나 확인한 결과']
    if (r.old?.length === r.unit.length) return [f.condition]
    const rest = c.units.some((u) => !u.covers)
      ? []
      : leftOver(
          f.condition,
          provedByUnits(
            c.units.flatMap((u) => u.covers),
            r.unit,
            r.old,
          ),
        )
    return rest.length || !acted.test(f.condition) ? rest : ['화면에서 직접 조작한 결과']
  }
  const rest = c.test?.covers
    ? leftOver(f.condition, provedByScreen(f.condition, c.test).filter(visibleClaim), visibleClaim)
    : []
  const condition = c.test?.steps.some((step) => step.type === 'input')
    ? f.condition.replace(/(?:입력|작성|기입)(?:한|했|하고|하면|하여|해)|\b(?:typed|typing)\b/gi, '')
    : f.condition
  return rest.length || !beyondClicks.test(condition)
    ? rest
    : ['직접 입력하거나 키보드·포인터로 조작한 결과']
}
export async function runChecks(
  service,
  checks,
  signal,
  messages,
  afterApply = false,
  requested,
  { pictures: before, changes, settled, screenBefore } = {},
) {
  const p = service.p
  const results = []
  const started = Date.now()
  let attempts = 0
  // A path the automated run could not open either is a limit of this Mac that its result
  // already states. A path missing only now may be what the check depends on.
  const known = new Set(p.automation?.unavailable || [])
  const blocked = new Set()
  let held = 0
  // Why a condition stays unverified, by its ID.
  const why = new Map()
  const changedStarts = new Set()
  // Conditions a check confirmed only in part.
  const partial = new Map()
  const pressed = (meta) =>
    (widely(meta)?.nodes || []).filter((n) => n.key?.startsWith('#') && typeof n.pressed === 'boolean')
  const defaults = (meta) => pressed(meta).filter((n) => !n.inDialog)
  const observe = async (f, c, t, page, base, entry) => {
    const steps = [...entry, ...testSteps(t)]
    const scope = testScope(t)
    const probeOptions = { scope, startAt: entry.length }
    const within = (n) => !scope || n.scoped
    const same = (n) =>
      within(n) &&
      n.key === t.key &&
      (n.label === t.label || (t.kind === 'visible' && n.text === t.label))
    const testStart = (meta) => {
      if (!meta) return
      const now = pressed(meta)
      const expected = t.initial?.length
        ? t.initial
        : c.regress
          ? c.startState || defaults(screenBefore?.get(page.id))
          : []
      return expected.find((n) => {
        const found = now.find((item) => item.key === n.key)
        return found ? found.pressed !== n.pressed : !!t.initial?.length
      })
    }
    const newStart = (changed) => ({
      undecided:
        '검사 시작 상태가 달라졌어요. ' +
        changed.key +
        '의 초기 상태가 이 검사에 필요한 값과 달라요. 현재 상태에 맞는 조작 경로를 확인해 주세요.',
      changedStart: true,
    })
    const verdict = (pass, note) => ({ f, pass, note, check: c, steps, example: null })
    let meta
    try {
      const seek = t.kind === 'visible' ? { key: t.key, label: t.label } : undefined
      meta = await service.preview.probe(p, base, steps, signal, true, undefined, seek, probeOptions)
    } catch (error) {
      // What nobody can press does not work, unless an API this Mac cannot reach is in the way.
      if (isReadOnly(error)) return { undecided: doubts.readOnly }
      const firstStep = t.steps[0]
      if (
        !entry.length &&
        recordedEntry(page).length &&
        firstStep &&
        /찾지 못했어요/.test(error.message) &&
        !widely(error.start)?.nodes.some((n) => n.key === firstStep.key && n.label === firstStep.label)
      )
        return observe(f, c, t, page, base, recordedEntry(page))
      if (!error.unavailable?.length) {
        if (error.errors?.length) return verdict(false, error.errors[0])
        const changed = testStart(error.start)
        if (changed && t.initial?.length) return newStart(changed)
        const initial = widely(error.start)?.nodes.find(same)
        const middle = widely(error.before)?.nodes.find(same)
        if (
          t.kind === 'toggle' &&
          initial &&
          middle &&
          initial.pressed === middle.pressed &&
          typeof initial.pressed === 'boolean'
        )
          return verdict(false, '「' + t.label + '」 클릭 뒤 눌림 상태가 바뀌지 않았어요.')
        if (changed && /찾지 못했어요/.test(error.message)) return newStart(changed)
      }
      if (!isBlocked(error) || error.unavailable?.length) throw error
      return verdict(false, error.message)
    }
    if (isReadOnly(meta)) return { undecided: doubts.readOnly }
    // Before it is called missing, it is looked for on the rest of the page, before the action too.
    if (t.kind !== 'visible' && t.steps.length && !widely(meta).nodes?.some(same))
      meta = await service.preview
        .probe(p, base, steps, signal, true, undefined, { key: t.key, label: t.label }, probeOptions)
        .catch(() => meta)
    const [first, seen] = [widely(meta.before), widely(meta)]
    // An accessible name that says something else than the text on the screen proves nothing.
    const hidden = (n) =>
      n.text !== undefined && compareText(t.label, n.text, f.title + '\n' + f.condition) !== 'same'
    const hits = (m) => m?.nodes?.filter(same).length
    const gaps = meta.unavailable || []
    if (gaps.some((k) => !known.has(k))) {
      held++
      for (const k of gaps) blocked.add(k)
      return
    }
    if (meta.errors?.length) return verdict(false, meta.errors[0])
    const changed = testStart(meta.start)
    if (changed && t.initial?.length) return newStart(changed)
    // A switch keeps its name and changes only its state, so it is there before the press as well.
    const switched = t.kind === 'toggle' && t.steps.at(-1).label === t.label
    if (hits(seen) > 1 || (t.steps.length && (!first || hits(first) > (switched ? 1 : 0)))) return
    let target = seen.nodes.find(same)
    let detail = ''
    if (!target && t.kind === 'visible') {
      // The same words with another number, read the way the automated check reads them.
      const near = (m) =>
        (m?.nodes || []).flatMap((n) => {
          const answer =
            within(n) && n.key === t.key
              ? compareText(t.label, n.label, f.title + '\n' + f.condition)
              : 'other'
          return answer === 'other' ? [] : [{ n, answer }]
        })
      const found = near(seen)
      const old = near(first)
      // The text was there before the action with another number, so what counts is how it moved.
      if (found.length === 1 && old.length) {
        const now = found[0].n
        const change = old.length === 1 && movement(old[0].n.label, now.label)
        if (old.length === 1 && old[0].n.label !== now.label) {
          const answer = change
            ? movedAsSaid(t.key, change, f.title + '\n' + f.condition, now.label)
            : 'number'
          if (answer === 'number') return { undecided: doubts.number }
          if (answer === 'same') target = now
          detail = ' · 관찰 「' + old[0].n.label + '」 → 「' + now.label + '」'
        }
      }
      if (found.length === 1 && !old.length) {
        if (found[0].answer === 'number') return { undecided: doubts.number }
        target = found[0].n
        detail = ' · 관찰 「' + target.label + '」'
      }
    }
    // The right number does not stand for a rise when it was reached by going down.
    if (target && t.kind === 'visible' && !detail) {
      const from = (first?.nodes || []).filter(
        (n) => within(n) && n.key === t.key && movement(n.label, target.label),
      )
      const change = from.length === 1 && movement(from[0].label, target.label)
      if (change && movedAgainst(change, f.title + '\n' + f.condition, target.label)) {
        detail = ' · 관찰 「' + from[0].label + '」 → 「' + target.label + '」'
        target = undefined
      }
    }
    if (target && hidden(target) && t.kind === 'visible')
      return {
        undecided:
          '접근성 이름은 ‘' +
          target.label +
          '’인데 화면에는 ‘' +
          target.text +
          '’라고 보여요. 직접 확인해 주세요.',
      }
    // Only the start of a long text is its label. The rest has to be what the analysis saw.
    const recorded = page.pic?.nodes?.find(same)?.more
    if (target?.more && target.more !== recorded)
      return {
        undecided:
          '‘' + target.label + '’로 시작하는 긴 문구라 뒷부분을 확인하지 못했어요. 직접 확인해 주세요.',
      }
    let pass = !!target
    const last = t.steps.at(-1)
    const match = (m, step) =>
      m?.nodes?.find((n) => within(n) && n.key === step.key && n.label === step.label)
    if (t.kind === 'toggle') {
      // The start value comes from this run, before the first action, rather than last capture.
      let initial = match(widely(meta.start), t)
      if (typeof initial?.pressed !== 'boolean') {
        const start = await service.preview.probe(
          p,
          base,
          steps.slice(0, -1),
          signal,
          true,
          undefined,
          { key: t.key, label: t.label },
          probeOptions,
        )
        initial = match(widely(start.before), t)
      }
      const middle = match(first, last)
      if (
        typeof initial?.pressed !== 'boolean' ||
        typeof middle?.pressed !== 'boolean' ||
        typeof target?.pressed !== 'boolean'
      )
        return changed ? newStart(changed) : undefined
      pass =
        initial.pressed !== middle.pressed &&
        middle.pressed !== target.pressed &&
        (switched || !match(seen, last))
      detail =
        ' · 눌림 상태 ' + [initial, middle, target].map((n) => (n.pressed ? '켬' : '끔')).join(' → ')
    }
    if (t.kind === 'return') {
      const entry = page.steps?.[0]
      if (
        !page.auto ||
        entry?.type !== 'click' ||
        !match(first, last) ||
        match(first, entry) ||
        !match(base.pic, t)
      )
        return
      pass = target?.tag === 'h1' && !!match(seen, entry) && !match(seen, last)
      detail = ' · ' + entry.label + ' 및 첫 화면 복귀'
    }
    if (pass && /왼쪽 상단|좌측 상단|좌상단/.test(f.condition))
      pass = target.box[0] < meta.w / 2 && target.box[1] < meta.h / 2
    if (pass && last && /바로 아래/.test(f.condition)) {
      const anchor = meta.nodes.find((n) => n.key === last.key && n.label === last.label)
      if (!anchor) return
      const [x, y, w, h] = anchor.box
      const [a, b, c] = target.box
      pass = b >= y + h - 2 && b <= y + h + Math.max(h, 32) && a < x + w && a + c > x
    }
    // As in the automated run, a miss while an API is out of reach decides nothing.
    if (!pass && gaps.some((k) => k.startsWith('/api/'))) {
      held++
      for (const k of gaps) blocked.add(k)
      return
    }
    if (!pass && changed) return newStart(changed)
    const note = [
      ...t.steps.map((v) => '「' + v.label + '」 ' + (v.type === 'input' ? '입력' : '클릭')),
      t.key +
        ' 「' +
        t.label +
        '」 ' +
        (pass ? '표시 확인' : target ? '기대 상태 불일치' : '표시되지 않음') +
        detail +
        (gaps.length ? ' · 이 Mac에서 열 수 없는 경로 ' + gaps.length + '개 제외' : ''),
    ].join(' → ')
    return {
      f,
      pass,
      note,
      check: {
        ...c,
        ...(meta.start && {
          startState: defaults(meta.start)
            .slice(0, 32)
            .map(({ key, pressed }) => ({ key, pressed })),
        }),
      },
      steps,
      run: runOf(p, base, meta),
      example: pass && t.steps.length ? picture(meta, id()) : null,
      missingTarget: !target && !scope && !gaps.length,
    }
  }
  // Each named test has to be one the app can read and run by itself, and to import the code
  // the condition is linked to. Anything else stays unverified, with the reason.
  let units, earlier
  const refused = new Set()
  const namedFiles = [...new Set(checks.flatMap((c) => (c.units || []).map((u) => u.file)))]
  const passedEarlier = async (cases) => {
    if (!changes?.some((c) => p.scan.files[c.file] && p.scan.files[c.file].type !== 'test')) return []
    earlier ??= await inspectEarlier(p, changes, signal, namedFiles).catch(() => [])
    return cases.filter((u) =>
      earlier.some((x) => x.file === u.file && x.name === u.name && x.status === 'pass'),
    )
  }
  const unitResult = async (f, c) => {
    try {
      units ??= await inspectTests(p, signal, namedFiles)
    } catch {
      units = []
    }
    const cases = c.units.map((u) => units.find((x) => x.file === u.file && x.name === u.name))
    const reason = !cases.every(Boolean)
      ? '그 이름의 테스트를 읽지 못했어요. 정적인 테스트 이름과 직접 확인할 수 있는 단언문이 필요해요'
      : cases.some((x) => x.mocked)
        ? '모의 객체나 전역 객체를 쓰는 테스트 파일이에요'
        : !cases.every((x) => unitProves(x, f.files))
          ? '조건에 연결된 구현 파일을 직접 불러오지 않아요'
          : !unitVerdict(cases)
            ? '격리 환경에서 실행하지 못했어요'
            : ''
    if (reason) {
      refused.add(c.units[0].file + ' · ' + reason)
      why.set(f.id, '단위 테스트를 근거로 쓰지 못했어요. ' + c.units[0].file + ' · ' + reason + '.')
      return
    }
    const verdict = unitVerdict(cases)
    // What was asked for in this change has to make a difference to one of its tests.
    const old =
      verdict.pass && requested?.some((r) => r.id === f.id) && !settled?.has(f.id)
        ? await passedEarlier(cases)
        : cases.filter((u) => {
            const kept = f.sameBefore?.stamp === stamp(f) ? f.sameBefore.cases : []
            return kept.some((x) => x.file === u.file && x.name === u.name && x.print === u.print)
          })
    // Checking again later must not take the same test for a proof.
    if (old.length) f.sameBefore = { stamp: stamp(f), cases: old.map(caseOf) }
    return { f, ...verdict, check: c, unit: cases, old }
  }
  try {
    if (!afterApply) await service.refresh(true, signal, true)
    const start = revision(p)
    for (const c of checks) {
      const f = p.features.find((v) => v.id === c.id)
      if (!f || !sameCondition(f, c) || signal.aborted) continue
      if (p.automation && (f.autoTest || f.supplement) && f.proof?.at >= started && hasResult(f)) {
        results.push({ f, existing: true, pass: f.status === 'verified' })
        continue
      }
      const t = c.test
      const page = p.screens.find((x) => x.id === f.screen)
      const base = page?.auto
        ? p.screens.find((x) => x.id === page.auto.base)
        : page?.scene && page.steps?.length
          ? p.screens.find((x) => !x.scene && x.url === page.url)
          : page
      let result
      why.set(f.id, '화면 문구나 단위 테스트로 확인할 방법이 없어요. 직접 확인해 주세요.')
      if (t) why.set(f.id, '이 화면에서는 자동 검사를 실행할 수 없어요. 직접 확인해 주세요.')
      if (t && base && !base.scene && !p.origin && base.kind === 'html' && attempts < 30) {
        attempts++
        const before = held
        service.progress('실행 검사 · ' + f.title)
        try {
          const entry = page.auto || page.scene ? page.steps || [] : []
          result = await observe(f, c, t, page, base, entry)
          if (!t.steps.length && result?.missingTarget && !entry.length && recordedEntry(page).length)
            result = await observe(f, c, t, page, base, recordedEntry(page))
        } catch {
          /* Ambiguous and unavailable actions remain unverified. */
        }
        const undecided = result?.undecided
        if (result?.changedStart) changedStarts.add(f.id)
        if (undecided) result = null
        why.set(
          f.id,
          undecided
            ? undecided
            : held > before
              ? '이 Mac에서 열 수 없는 경로 때문에 화면 검사를 마치지 못했어요.'
              : '화면에서 조작을 재현하지 못했거나 확인할 요소를 하나로 정하지 못했어요. 직접 확인해 주세요.',
        )
      }
      if (!result && c.units?.length && !signal.aborted) {
        service.progress('단위 테스트 실행 · ' + f.title)
        result = await unitResult(f, c)
      }
      const rest = result ? partsOf(f, c, result) : []
      if (rest.length) {
        const how = result.unit ? '단위 테스트' : '화면 검사'
        const unchanged = result.old?.length === result.unit?.length && result.unit
        why.set(
          f.id,
          unchanged
            ? '단위 테스트가 고치기 전 코드에서도 통과해서 이번 변경을 확인하지 못했어요. 직접 확인해 주세요.'
            : leftNote(how, rest),
        )
        partial.set(f.id, { rest, note: noteOf(result) })
        // Remember the behavior already observed even when other parts need a person.
        if (!result.unit && result.pass && t?.steps.length)
          f.chatCheck = { ...result.check, observed: true }
        result = null
      }
      if (result) results.push(result)
    }
    if (
      signal.aborted ||
      (results.some((r) => !r.existing) && revision({ ...p, scan: await analyze(p.root) }) !== start)
    ) {
      guide(messages, '검사가 중지됐거나 소스가 바뀌어 결과를 저장하지 않았어요. 다시 검증해 주세요.')
      return []
    }
    const open = checks.filter((c) => !results.some((r) => r.f.id === c.id))
    const after = await drawResults(service, open, signal)
    for (const c of open) {
      const f = p.features.find((v) => v.id === c.id)
      if (f && after.failed.has(c.id))
        why.set(c.id, (why.get(c.id) || '') + ' 결과 그림을 그리지 못해 보여 드리지 못했어요.')
      if (!f || !after.has(c.id)) continue
      f.chatPicture = { condition: f.condition, check: f.check, code: c.picture }
      why.set(
        c.id,
        [partial.has(c.id) && why.get(c.id), '아래 결과 그림을 보고 통과나 실패를 골라 주세요.']
          .filter(Boolean)
          .join(' '),
      )
    }
    for (const r of results)
      if (!r.existing) {
        if (r.unit) {
          // The test and what it imports belong to the proof: editing either makes it stale.
          const cases = r.unit.map((u, i) => ({
            ...caseOf(u),
            ...(r.check.units[i].covers && { covers: r.check.units[i].covers }),
          }))
          const added = r.unit.flatMap((u) => [u.file, ...u.imports]).filter((k) => p.scan.files[k])
          r.f.files = [...new Set([...r.f.files, ...added])]
          r.f.supplement = { kind: 'unit', ...cases[0], cases, stamp: stamp(r.f) }
          delete r.f.pendingReason
        }
        proof(p, r.f, r.pass, r.note, r.unit ? '격리 단위 테스트' : '대화 실행 검사', r.run)
        r.f.chatCheck = r.check
        delete r.f.chatReplay
      }
    for (const r of results)
      if (r.example) {
        const replay = {
          owner: r.f.id,
          steps: r.steps,
          example: r.example,
        }
        // It shows this condition only. Another one of the same request has its own scene.
        r.f.chatReplay = { ...replay, version: r.f.proof.version }
      }
    const passed = results.filter((r) => r.pass).length
    // A request without a condition of its own is one more thing nobody has checked.
    const pending = checks.length - results.length + (requested?.filter((r) => !r.id).length || 0)
    const asked = new Set(requested?.map((r) => r.id))
    const rest = results.filter((r) => !asked.has(r.f.id))
    const unresolved = checks
      .filter((c) => !results.some((r) => r.f.id === c.id))
      .map((c) => p.features.find((f) => f.id === c.id)?.title)
      .filter(Boolean)
    guide(
      messages,
      '실행 검사 · 통과 ' +
        passed +
        ' · 실패 ' +
        (results.length - passed) +
        ' · 확인 필요 ' +
        pending +
        (requested ? '\n' + requestLines(requested, results, why).join('\n') : '') +
        (requested && rest.length ? '\n함께 검사한 기존 조건' : '') +
        rest
          .slice(0, 6)
          .map((r) => '\n' + (r.pass ? '✓ ' : '× ') + (requested ? r.f.title + ' · ' : '') + noteOf(r))
          .join('') +
        checks
          .filter((c) => changedStarts.has(c.id) && !asked.has(c.id))
          .slice(0, 6)
          .map((c) => '\n? ' + p.features.find((f) => f.id === c.id)?.title + ' · ' + why.get(c.id))
          .join('') +
        (checks.some((c) => !asked.has(c.id) && !results.some((r) => r.f.id === c.id))
          ? '\n재현할 수 없거나 화면만으로 판단하기 어려운 조건은 확인 필요로 남겼어요.'
          : '') +
        (held
          ? '\n그중 ' +
            held +
            '개는 이 Mac에서 열 수 없는 경로(' +
            [...blocked].slice(0, 2).join(', ') +
            (blocked.size > 2 ? ' 외 ' + (blocked.size - 2) + '개' : '') +
            ') 때문에 화면 검사를 마치지 못했어요.'
          : '') +
        (refused.size ? '\n근거로 쓰지 못한 단위 테스트: ' + [...refused].slice(0, 2).join(' / ') : ''),
      pointers([
        ...new Set([
          ...p.features.filter((f) => asked.has(f.id) && checks.some((c) => c.id === f.id)),
          ...results.map((r) => r.f),
        ]),
      ]),
    )
    if (p.automation && units?.length && results.some((r) => r.unit))
      p.automation.audit = { ...p.automation.audit, ...unitSummary(units) }
    if (unresolved.length) messages.at(-1).pending = unresolved
    const shown = open
      .filter((c) => after.has(c.id))
      .map((c) => {
        const f = p.features.find((v) => v.id === c.id)
        const old = before?.get(c.id)
        return {
          id: f.id,
          version: f.version,
          scope: scopeOf(p, f).key,
          title: requested?.find((r) => r.id === f.id)?.title || f.title,
          condition: f.condition,
          rest: partial.get(f.id)?.rest || [],
          checked: partial.get(f.id)?.note || '',
          after: after.get(f.id),
          ...(old && { before: old, same: old.src === after.get(f.id).src }),
        }
      })
    if (shown.length) messages.at(-1).shown = shown
    return results.filter((r) => !r.pass).map((r) => ({ id: r.f.id, note: noteOf(r) }))
  } catch (e) {
    guide(messages, '검사를 마치지 못했어요. ' + clean(e.message, 160))
    return []
  }
}

export async function converse(service, p, f, s, out, query, selection, name, signal, add, picked = []) {
  // Some model versions choose plan (draft) for an explicit request to save existing rules.
  const saveRequest =
    /기획(?:서|안)?에(?:도|다가)?\s*(?:(?:정보|내용|설명|규칙|수치|이걸|이거)(?:을|를)?\s*)?(?:넣어|반영해|추가해|기록해|저장해|남겨)\s*(?:줘|주세요|줘요)[.!]*$/u.test(
      query.trim(),
    )
  const action = saveRequest && ['plan', 'answer'].includes(out.action) ? 'record' : out.action
  const target = p.features[out.target - 1]
  const focus =
    target &&
    target !== f &&
    !out.remaining &&
    ['answer', 'verify', 'design', 'implement', 'record'].includes(action)
  if (focus) {
    f = target
    s = p.screens.find((page) => page.id === f.screen)
    p.focus = f.id
    p.selected = s.id
  }
  if (action === 'propose') {
    if (out.collection) {
      const selected = collectionsFor(p)[out.collection - 1]
      if (!selected || out.position < 0 || out.position > selected.group.count + 1)
        throw Error('현재 화면에서 해당 목록 위치를 찾지 못했어요.')
      s = selected.page
      p.selected = s.id
    }
    p.focus = null
    f = null
  }
  let messages = f ? f.messages : (s.messages ??= [])
  // Several picked elements are listed in the order they were picked.
  messages.push({
    who: 'user',
    text: query,
    selection: []
      .concat(selection || [])
      .join(' · ')
      .slice(0, maxText.selection),
  })
  if (action !== 'record' && out.reply.trim())
    messages.push({
      who: 'ai',
      text: out.reply,
      ...(out.places?.length && { places: out.places }),
      provider: name,
      ...(service.connections?.model ? { model: service.connections.model } : {}),
    })
  const agreed = keepAgreements(p, out.agreements)
  if (agreed.added.length || agreed.removed.length)
    guide(
      messages,
      [
        agreed.added.length && '이 프로젝트의 합의로 기억할게요.',
        ...agreed.added.map((x) => '· ' + x.text),
        agreed.removed.length && '이제 쓰지 않는 합의예요.',
        ...agreed.removed.map((x) => '· ' + x.text),
      ]
        .filter(Boolean)
        .join('\n'),
    )
  const result = { chatAction: focus && action === 'answer' ? 'focus' : action }
  if (action === 'answer' || action === 'image') return result
  if (action === 'cancel') {
    const open = service.openProposal(f?.id)
    if (open) service.closeProposal(open)
    else if (!f) delete s.chatDraft
    guide(messages, '등록한 조건과 파일은 그대로 두었어요.')
    return result
  }
  if (action === 'verify') {
    const errors = await service.errorsOn?.(p, s, signal)
    if (errors?.length) {
      guide(
        messages,
        '실행 검사 · 화면을 여는 데 실패했어요.\n' + errors.map((error) => '× ' + error).join('\n'),
      )
      return result
    }
    const targets = out.remaining
      ? p.features.filter((v) => v.status !== 'verified')
      : f
        ? group(p, f)
        : p.features.filter((v) => v.screen === s.id)
    if (!targets.length) guide(messages, '현재 검사할 완료 조건이 없어요.')
    else
      await runChecks(
        service,
        checksFor(p, targets, out.tests, false, out.units, out.pictures),
        signal,
        messages,
      )
    return result
  }
  // Another condition can be asked for while one is selected. Only what is new is registered.
  let parked
  if (action === 'register' && f) {
    const fresh = out.criteria.filter(
      (c) => !p.features.some((v) => canonical(v.condition) === canonical(c.condition)),
    )
    if (fresh.length) {
      out = { ...out, criteria: fresh }
      parked = { draft: s.chatDraft, messages: structuredClone(messages.slice(-2)) }
      delete s.chatDraft
      f = null
    }
  }
  if (action === 'register' && f) {
    guide(
      messages,
      '이미 등록된 조건이에요. 이 조건의 시안을 만들거나 구현을 요청할 수 있어요.',
      pointers([f]),
    )
    return result
  }
  if (action === 'record') {
    const plan = clean(out.plan, maxText.plan)
    if (!plan || plan === query.trim()) {
      guide(
        messages,
        '저장할 기획 내용을 확인하지 못해 저장하지 않았어요. 어떤 규칙을 남길지 알려 주세요.',
      )
      return result
    }
    if (f && target === f) {
      service.proposals.delete(f.id)
      f.plan = [f.plan, plan].filter(Boolean).join('\n')
      needsRecheck(f, { passOnly: true })
      record(p, f, '기획에 결정을 저장했어요.', { note: plan })
      guide(messages, '「' + f.title + '」의 기획과 결정에 저장했어요.\n' + plan, pointers([f]))
    } else {
      const note = saveScreenPlan(p, s, out, selection)
      messages.push({
        who: 'guide',
        text: '기획에 저장했어요.\n기획·정책 → 서비스 기획 → ' + note.screen + ' · ' + note.title,
        screenPlanId: note.id,
        links: [{ kind: 'note', id: note.id }],
      })
    }
    return result
  }
  let created = false
  if (!f) {
    if (action === 'move' && !s.chatDraft) {
      guide(messages, '옮길 초안이 없어요. 먼저 새 기능을 이야기해 주세요.')
      return result
    }
    // Without a condition or a draft to change, what was asked for is the new feature.
    if (action === 'implement' && !out.criteria.length && !s.chatDraft?.criteria.length) {
      const own = (list) => list.map((v) => (v.number < 0 ? { ...v, number: -v.number } : v))
      out = {
        ...out,
        criteria: out.requested,
        tests: own(out.tests),
        units: own(out.units),
        pictures: own(out.pictures),
      }
    }
    const d = (s.chatDraft = draftFor(p, s, s.chatDraft, out, query, picked))
    if (action === 'propose') {
      d.criteria = []
      d.plan = ''
    }
    if (action === 'design') designFor(d, out, name)
    if (action === 'register' || action === 'implement' || (action === 'design' && out.register)) {
      f = register(p, s, d, add)
      if (!f) {
        guide(messages, '이미 등록된 조건이에요. 해당 조건을 선택해 이어가세요.')
        return result
      }
      if (parked) {
        f.messages = parked.messages
        if (parked.draft) s.chatDraft = parked.draft
      }
      created = true
      messages = f.messages
      guide(
        messages,
        '완료 조건 ' +
          group(p, f).length +
          '개를 등록했어요.' +
          (action === 'register' && /(?:확인|검증|테스트|검사)\s*(?:까지\s*)?(?:해|하|진행)/.test(query)
            ? '\n구현된 동작이면 ‘이 조건 검증해 줘’라고 요청해 검사하세요.'
            : ''),
        pointers(group(p, f)),
      )
    } else return result
  }
  if (!created && action === 'plan') {
    p.focus = null
    s.messages = [...(s.messages || []), ...messages.slice(-2)]
    s.chatDraft = draftFor(p, s, null, out, query, picked)
    if (inside(f.box, heightOf(s.pic)) && !s.chatDraft.layout.near) {
      s.chatDraft.box = f.box
      delete s.chatDraft.guessed
    }
    return result
  }
  if (!created && ['design', 'move'].includes(action)) {
    if (!visual(f)) {
      guide(messages, '이미 구현된 영역이에요. 새 기능으로 제안하거나 코드 변경을 요청해 주세요.')
      return result
    }
    service.proposals.delete(f.id)
    const preset = draftFor(p, s, null, out, query, picked)
    if (!f.layout) f.layout = preset.layout
    if (!f.box || action === 'move') f.box = preset.box
    if (action === 'move') {
      delete f.layout.anchor
      delete f.layout.near
      if (preset.layout.near) f.layout.near = preset.layout.near
      if (preset.layout.collection) f.layout.collection = preset.layout.collection
      else delete f.layout.collection
    }
    if (action === 'design') designFor(f, out, name)
    record(p, f, action === 'design' ? '화면 시안 생성' : '목표 위치 변경', { note: out.reply })
  }
  if (action === 'implement') {
    service.closeProposal(f.id)
    // A condition without a place takes the one this request points at.
    if (!created && !f.box && visual(f)) {
      const place = placeFor(
        p,
        s,
        { ...f, layout: f.layout || { ...out.layout, label: out.layout.label || f.title } },
        out,
        query,
        picked,
      )
      if (place.layout?.near) Object.assign(f, place)
    }
    if (out.edits.length)
      try {
        const changes = prepare(p.root, out.edits)
        const revisions = created ? [] : collectRevisions(p, f, out.revisions)
        const at = (list, i) => list.filter((v) => v.number === -1 - i).map((v) => ({ ...v, number: 1 }))
        const requested = created
          ? group(p, f).map(({ id, title, condition }) => ({ id, title, condition, kind: 'existing' }))
          : collectRequested(
              p,
              s.id,
              out.requested,
              revisions,
              (v, i) =>
                checksFor(p, [v], at(out.tests, i), true, at(out.units, i), at(out.pictures, i))[0],
            )
        // One request can finish several conditions. Each is recorded and checked on its own.
        const related = group(p, f)
        const others = created
          ? []
          : [
              ...new Set([
                ...out.resolves,
                ...requested.map((r) => p.features.findIndex((v) => v.id === r.id) + 1),
              ]),
            ]
              .map((n) => p.features[n - 1])
              .filter((v) => v && !related.includes(v))
              .slice(0, 8)
        // A check named for a request belongs to the condition the request was linked to.
        const owned = (list) =>
          list.map((v) => {
            const item = v.number < 0 && requested[-1 - v.number]
            const at = item ? p.features.findIndex((x) => x.id === item.id) : -1
            return at < 0 ? v : { ...v, number: at + 1 }
          })
        const tests = owned(out.tests)
        const units = owned(out.units)
        const pictures = owned(out.pictures)
        // New wording needs a check of its own. It is used only if the wording is accepted.
        const reworded = (c) => {
          const r = revisions.find((x) => x.id === c.id)
          const i = p.features.findIndex((x) => x.id === c.id)
          if (!r) return c
          const at = (list) => list.filter((v) => v.number === i + 1).map((v) => ({ ...v, number: 1 }))
          const [next] = checksFor(
            p,
            [{ ...p.features[i], ...r.after }],
            at(tests),
            true,
            at(units),
            at(pictures),
          )
          return { ...c, revised: { test: next.test, units: next.units, picture: next.picture } }
        }
        const checks = [
          ...checksFor(p, related, tests, created, units, pictures),
          ...checksFor(p, others, tests, false, units, pictures).map((c) => ({ ...c, resolved: true })),
        ].map(reworded)
        service.chatChecks.set(changes, checks)
        service.requested.set(changes, requested)
        if (revisions.length) service.revisions.set(changes, revisions)
        // The same drawing before and after the change shows what it did.
        const added = requested.filter((r) => r.kind === 'new')
        service.drawings?.set(changes, await drawResults(service, [...checks, ...added], signal))
        service.proposals.set(f.id, changes)
        service.edits?.set(changes, out.edits)
        // Asking for the change is the permission to make it. It can be undone afterwards.
        if (out.hold === false && !holds(query)) return { ...result, apply: true }
        guide(
          messages,
          '아직 파일은 그대로예요. “적용해줘”라고 하면 저장하고 실행 검사까지 진행하고, “취소해줘”라고 하면 변경안을 버려요.',
        )
      } catch (e) {
        messages.push({ who: 'error', text: e.message })
      }
    else guide(messages, '적용할 코드 변경안이 없어요.')
  }
  return result
}
