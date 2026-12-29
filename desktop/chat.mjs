import { saveScreenPlan } from './screen-plans.mjs'
import { reviewKind } from './review.mjs'
import { collectionsFor } from './collections.mjs'
import { analyze, id, proof, record } from './analyze.mjs'
import { revision, picture, stamp, caseOf, beyondUnit, unitSummary } from './automation.mjs'
import { inspectTests } from './checks.mjs'
import { prepare } from './agent.mjs'
import { collectRevisions } from './revisions.mjs'
import { fitBox, inside, layoutFor, occupiedFor, visual } from './layout.mjs'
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

function draftFor(p, s, prev, out, query) {
  const title = clean(out.title, 80) || prev?.title || clean(out.layout.label, 55) || clean(query, 55)
  const plan = clean(out.plan, 2000) || prev?.plan || ''
  const next = out.criteria
    .filter((c) => c.title.trim() && c.condition.trim())
    .slice(0, 12)
    .map((c) => ({
      title: clean(c.title, 90),
      condition: clean(c.condition),
      check: clean(c.check, 1200),
    }))
  const criteria = next.length ? next : prev?.criteria || []
  const place = layoutFor(
    { title, plan, layout: out.layout, status: 'build', condition: criteria[0]?.condition || title },
    s,
    out.action === 'move' ? [] : occupiedFor(p, s),
    query,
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
    const { anchor, ...layout } = prev?.layout || place.layout
    return {
      ...(prev || { id: id(), title, plan, criteria }),
      box,
      layout: { ...layout, kind: 'card', collection },
    }
  }
  if (prev && out.action === 'move') {
    const { anchor, collection, ...layout } = prev.layout
    return { ...prev, box: place.box, layout }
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
      box: rows.length ? null : draft.box,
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
  first.messages = s.messages.slice(-30)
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
function observable(f, test) {
  if (reviewKind(f)) return false
  if (!test?.key || !test.label.trim() || test.label.length > 65 || test.steps.length > 4) return false
  if (
    ![...test.steps, test].every(
      (x) => /^(?:#[\w가-힣:-]+|[a-z][a-z0-9-]*)$/.test(x.key) && x.label.trim() && x.label.length <= 65,
    )
  )
    return false
  // "저장된 기록이 없으면 …" names the empty state every preview starts in, not a save whose
  // result the page cannot show. A stored value the preview would have to be given stays out.
  const stored = /저장(?:된|한|해 둔|되어 있는|돼 있는)/g
  const condition = /저장(?:된|한|해 둔|되어 있는|돼 있는)[^.,·]{0,24}없/.test(f.condition)
    ? f.condition.replace(stored, '')
    : f.condition
  if (
    /다운로드|업로드|결제|회원가입|로그인|저장|전송|재생|음량|소리(?:가|를)|음질|애니메이션|서버|새로고침|유지된다|persist|audio|payment|database/i.test(
      condition,
    )
  )
    return false
  if (test.kind === 'toggle')
    return (
      test.steps.length === 2 &&
      test.steps.every((x) => x.key === test.key) &&
      test.steps[0].label === test.label &&
      test.steps[1].label !== test.label &&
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
const testFile = /^[\w./-]+\.(?:test|spec)\.[cm]?[jt]sx?$/
function linkable(f, units) {
  return (
    units.length > 0 &&
    units.length <= 4 &&
    !f.autoTest &&
    (!f.supplement || f.supplement.kind === 'unit') &&
    !reviewKind(f) &&
    !beyondUnit.test(f.title + ' ' + f.condition) &&
    units.every(
      (u) =>
        testFile.test(u.file) &&
        !/^[-/]|(?:^|\/)\.\.?(?:\/|$)/.test(u.file) &&
        u.name.trim() &&
        u.name.length <= 240,
    )
  )
}
export function checksFor(p, features, tests, fromDraft = false, units = []) {
  return features.map((v, i) => {
    const number = fromDraft ? i + 1 : p.features.indexOf(v) + 1
    const saved = v.chatCheck
    const test =
      tests.find((t) => t.number === number) ||
      (saved?.condition === v.condition && saved.check === v.check ? saved.test : null)
    const named = units.filter((u) => u.number === number)
    const linked =
      v.supplement?.kind === 'unit' && v.supplement.stamp === stamp(v)
        ? v.supplement.cases || [v.supplement]
        : []
    const chosen = (named.length ? named : linked).map(({ file, name }) => ({ file, name }))
    return {
      id: v.id,
      test: observable(v, test) ? test : null,
      units: linkable(v, chosen) ? chosen : [],
      condition: v.condition,
      check: v.check,
    }
  })
}
export async function runChecks(service, checks, signal, messages, afterApply = false) {
  const p = service.p
  const results = []
  const selected = p.features.find((v) => v.id === p.focus)
  const started = Date.now()
  let attempts = 0
  // A path the automated run could not open either is a limit of this Mac that its result
  // already states. A path missing only now may be what the check depends on.
  const known = new Set(p.automation?.unavailable || [])
  const blocked = new Set()
  let held = 0
  const observe = async (f, c, t, page, base) => {
    const steps = [
      ...(page.auto ? page.steps || [] : []),
      ...t.steps.map(({ key, label }) => ({ type: 'click', key, label })),
    ]
    const meta = await service.preview.probe(p, base, steps, signal, true)
    const hits = (m) => m?.nodes?.filter((n) => n.key === t.key && n.label === t.label).length
    const gaps = meta.unavailable || []
    if (gaps.some((k) => !known.has(k))) {
      held++
      for (const k of gaps) blocked.add(k)
      return
    }
    if (hits(meta) > 1 || (t.steps.length && (!meta.before || hits(meta.before)))) return
    const target = meta.nodes.find((n) => n.key === t.key && n.label === t.label)
    let pass = !!target
    const last = t.steps.at(-1)
    let detail = ''
    const match = (m, step) => m?.nodes?.find((n) => n.key === step.key && n.label === step.label)
    if (t.kind === 'toggle') {
      const initial = match(page.pic, t)
      const middle = match(meta.before, last)
      if (
        typeof initial?.pressed !== 'boolean' ||
        typeof middle?.pressed !== 'boolean' ||
        typeof target?.pressed !== 'boolean'
      )
        return
      pass =
        initial.pressed !== middle.pressed && middle.pressed !== target.pressed && !match(meta, last)
      detail =
        ' · 눌림 상태 ' + [initial, middle, target].map((n) => (n.pressed ? '켬' : '끔')).join(' → ')
    }
    if (t.kind === 'return') {
      const entry = page.steps?.[0]
      if (
        !page.auto ||
        entry?.type !== 'click' ||
        !match(meta.before, last) ||
        match(meta.before, entry) ||
        !match(base.pic, t)
      )
        return
      pass = target?.tag === 'h1' && !!match(meta, entry) && !match(meta, last)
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
    const note = [
      ...t.steps.map((v) => '「' + v.label + '」 클릭'),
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
      check: c,
      steps,
      example: pass && t.steps.length ? picture(meta, id()) : null,
    }
  }
  // Each named test has to be one the app can read and run by itself, and to import the code
  // the condition is linked to. Anything else stays unverified, with the reason.
  let units
  const refused = new Set()
  const unitResult = async (f, c) => {
    try {
      units ??= await inspectTests(p, signal)
    } catch {
      units = []
    }
    const cases = c.units.map((u) => units.find((x) => x.file === u.file && x.name === u.name))
    const reason = !cases.every(Boolean)
      ? '그 이름의 테스트를 읽지 못했어요(최상위 선언, 고정된 이름, 한 줄 120자 이내의 단언이 필요해요)'
      : cases.some((x) => x.mocked)
        ? '모의 객체나 전역 객체를 쓰는 테스트 파일이에요'
        : !cases.every((x) => x.asserts && x.imports.some((k) => f.files.includes(k)))
          ? '조건에 연결된 구현 파일을 직접 불러오지 않아요'
          : !cases.every((x) => ['pass', 'fail'].includes(x.status))
            ? '격리 환경에서 실행하지 못했어요'
            : ''
    if (reason) {
      refused.add(c.units[0].file + ' · ' + reason)
      return
    }
    return {
      f,
      pass: cases.every((x) => x.status === 'pass'),
      note: cases
        .map(
          (x) =>
            x.file +
            ' ' +
            x.line +
            '행 · ' +
            x.name +
            ' (' +
            (x.status === 'pass' ? '통과' : '실패') +
            ')',
        )
        .join(' / '),
      check: c,
      unit: cases,
    }
  }
  try {
    if (!afterApply) await service.refresh(true, signal, true)
    const start = revision(p)
    for (const c of checks) {
      const f = p.features.find((v) => v.id === c.id)
      if (!f || f.condition !== c.condition || f.check !== c.check || signal.aborted) continue
      if (
        p.automation &&
        (f.autoTest || f.supplement) &&
        f.proof?.at >= started &&
        ['verified', 'failed'].includes(f.status)
      ) {
        results.push({ f, existing: true, pass: f.status === 'verified' })
        continue
      }
      const t = c.test
      const page = p.screens.find((x) => x.id === f.screen)
      const base = page?.auto ? p.screens.find((x) => x.id === page.auto.base) : page
      let result
      if (t && base && !base.scene && !p.origin && base.kind === 'html' && attempts < 30) {
        attempts++
        service.progress('실행 검사 · ' + f.title)
        try {
          result = await observe(f, c, t, page, base)
        } catch {
          /* Blocked, ambiguous and unavailable actions remain unverified. */
        }
      }
      if (!result && c.units?.length && !signal.aborted) {
        service.progress('단위 테스트 실행 · ' + f.title)
        result = await unitResult(f, c)
      }
      if (result) results.push(result)
    }
    if (
      signal.aborted ||
      (results.some((r) => !r.existing) && revision({ ...p, scan: await analyze(p.root) }) !== start)
    ) {
      guide(messages, '검사가 중지됐거나 소스가 바뀌어 결과를 저장하지 않았어요. 다시 검증해 주세요.')
      return
    }
    for (const r of results)
      if (!r.existing) {
        if (r.unit) {
          // The test and what it imports belong to the proof: editing either makes it stale.
          const cases = r.unit.map(caseOf)
          const added = r.unit.flatMap((u) => [u.file, ...u.imports]).filter((k) => p.scan.files[k])
          r.f.files = [...new Set([...r.f.files, ...added])]
          r.f.supplement = { kind: 'unit', ...cases[0], cases, stamp: stamp(r.f) }
          delete r.f.pendingReason
        }
        proof(p, r.f, r.pass, r.note, r.unit ? '격리 단위 테스트' : '채팅 실행 검사')
        r.f.chatCheck = r.check
        delete r.f.chatReplay
      }
    for (const r of results)
      if (r.example) {
        const replay = {
          owner: r.f.id,
          ownerVersion: r.f.proof.version,
          steps: r.steps,
          example: r.example,
        }
        r.f.chatReplay = { ...replay, version: r.f.proof.version }
        if (
          selected?.chatGroup &&
          selected.chatGroup === r.f.chatGroup &&
          selected.status === 'verified' &&
          results.some((x) => x.f === selected && x.pass)
        )
          selected.chatReplay = { ...replay, version: selected.proof.version }
      }
    const passed = results.filter((r) => r.pass).length
    const pending = checks.length - results.length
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
        ' · 미확인 ' +
        pending +
        results
          .slice(0, 6)
          .map(
            (r) =>
              '\n' + (r.pass ? '✓ ' : '× ') + (r.unit ? '단위 테스트 · ' : '') + (r.note || r.f.title),
          )
          .join('') +
        (pending ? '\n재현할 수 없거나 화면만으로 판단하기 어려운 조건은 미확인으로 남겼어요.' : '') +
        (held
          ? '\n그중 ' +
            held +
            '개는 이 Mac에서 열 수 없는 경로(' +
            [...blocked].slice(0, 2).join(', ') +
            (blocked.size > 2 ? ' 외 ' + (blocked.size - 2) + '개' : '') +
            ') 때문에 화면 검사를 마치지 못했어요.'
          : '') +
        (refused.size ? '\n근거로 쓰지 못한 단위 테스트: ' + [...refused].slice(0, 2).join(' / ') : ''),
      pointers(results.map((r) => r.f)),
    )
    if (p.automation && units?.length && results.some((r) => r.unit))
      p.automation.audit = { ...p.automation.audit, ...unitSummary(units) }
    if (pending) messages.at(-1).pending = unresolved
  } catch (e) {
    guide(messages, '검사를 마치지 못했어요. ' + clean(e.message, 160))
  }
}

export async function converse(service, p, f, s, out, query, selection, name, signal, add) {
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
      .slice(0, 600),
  })
  if (action !== 'record' && out.reply.trim())
    messages.push({
      who: 'ai',
      text: out.reply,
      ...(out.places?.length && { places: out.places }),
      provider: name,
      ...(service.connections?.model ? { model: service.connections.model } : {}),
    })
  const result = { chatAction: focus && action === 'answer' ? 'focus' : action }
  if (action === 'answer' || action === 'image') return result
  if (action === 'cancel') {
    if (f) service.proposals.delete(f.id)
    else delete s.chatDraft
    guide(messages, '등록한 조건과 파일은 그대로 두었어요.')
    return result
  }
  if (action === 'verify') {
    const targets = out.remaining
      ? p.features.filter((v) => v.status !== 'verified')
      : f
        ? group(p, f)
        : p.features.filter((v) => v.screen === s.id)
    if (!targets.length) guide(messages, '현재 검사할 완료 조건이 없어요.')
    else await runChecks(service, checksFor(p, targets, out.tests, false, out.units), signal, messages)
    return result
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
    const plan = clean(out.plan, 4000)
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
      if (f.status === 'verified') f.status = 'stale'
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
    const d = (s.chatDraft = draftFor(p, s, s.chatDraft, out, query))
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
      created = true
      messages = f.messages
      guide(messages, '완료 조건 ' + group(p, f).length + '개를 등록했어요.', pointers(group(p, f)))
    } else return result
  }
  if (!created && action === 'plan') {
    p.focus = null
    s.messages = [...(s.messages || []), ...messages.slice(-2)]
    s.chatDraft = draftFor(p, s, null, out, query)
    if (inside(f.box)) s.chatDraft.box = f.box
    return result
  }
  if (!created && ['design', 'move'].includes(action)) {
    if (!visual(f)) {
      guide(messages, '이미 구현된 영역이에요. 새 기능으로 제안하거나 코드 변경을 요청해 주세요.')
      return result
    }
    service.proposals.delete(f.id)
    const preset = draftFor(p, s, null, out, query)
    if (!f.layout) f.layout = preset.layout
    if (!f.box || action === 'move') f.box = preset.box
    if (action === 'move') {
      delete f.layout.anchor
      if (preset.layout.collection) f.layout.collection = preset.layout.collection
      else delete f.layout.collection
    }
    if (action === 'design') designFor(f, out, name)
    record(p, f, action === 'design' ? '화면 시안 생성' : '목표 위치 변경', { note: out.reply })
  }
  if (action === 'implement') {
    service.proposals.delete(f.id)
    if (out.edits.length)
      try {
        const changes = prepare(p.root, out.edits)
        // One request can finish several conditions. Each is recorded and checked on its own.
        const related = group(p, f)
        const others = created
          ? []
          : [...new Set(out.resolves)]
              .map((n) => p.features[n - 1])
              .filter((v) => v && !related.includes(v))
              .slice(0, 8)
        const checks = [
          ...checksFor(p, related, out.tests, created, out.units),
          ...checksFor(p, others, out.tests, false, out.units).map((c) => ({ ...c, resolved: true })),
        ]
        service.chatChecks.set(changes, checks)
        const revisions = created ? [] : collectRevisions(p, f, out.revisions)
        if (revisions.length) service.revisions.set(changes, revisions)
        service.proposals.set(f.id, changes)
        guide(messages, '변경안을 검토한 뒤 “적용해줘”라고 하면 저장하고 실행 검사까지 진행해요.')
      } catch (e) {
        messages.push({ who: 'error', text: e.message })
      }
    else guide(messages, '적용할 코드 변경안이 없어요.')
  }
  return result
}
