import { maxText, maxCount, patterns } from './limits.mjs'
import { enoughUnits, filesPresent, unitProves, unitVerdict } from './condition-rules.mjs'
import { codeElements, uniqueElement } from './code-elements.mjs'
import { applyPolicies } from './policies.mjs'
import { collectMismatches, mergeMismatches, openMismatches, repeats } from './mismatch.mjs'
import { unrelatedSources } from './relevance.mjs'
import { purpose, anchorFor, sharing } from './review.mjs'
import { affected, runOf, runStands } from './impact.mjs'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {
  analyze,
  id,
  feature,
  record,
  proof,
  hash,
  applyScan,
  importsFor,
  readText,
  scopeOf,
} from './analyze.mjs'
import { pin, sourceRange, observedControl } from './evidence.mjs'
import { leftByTest, leftNote, opens } from './covers.mjs'
import { keptRequest, keptValues, missingSwitches } from './kept.mjs'
import { missingSignals, shownSignals, signalRequest, signalsOf } from './signals.mjs'
import { destination, prototypeFor } from './prototype.mjs'
import { canonical, samePlan } from './planned.mjs'
import { layoutFor, occupiedFor, reconcileControl, navPosition, visibleControl } from './layout.mjs'
import { prepareModules } from './compiler.mjs'
import { inspectTests, testCases } from './checks.mjs'
import { analyzeParts, projectSize } from './parts.mjs'
import { coverage } from './partition.mjs'
import { publicOrigin, probeList } from './public-check.mjs'
import { inventory, checklistPlans, sourceFiles } from './discovery.mjs'
import { followUpFor, projectActions } from './actions.mjs'
import { resolveReference } from './references.mjs'
import { declaredRoutes, drawsScreen } from './routes.mjs'
import { unusedFiles } from './unused.mjs'
import { comparePlan } from './compare.mjs'
import { account, label } from './providers.mjs'
import { infer } from './agent.mjs'
import { lanes, sideBySide } from './lanes.mjs'
import { ensureSpecs } from './specs.mjs'
import {
  identity,
  sceneKey,
  checkStop,
  explore,
  externalActions,
  observations,
  describe,
  judge,
  widely,
} from './explore.mjs'
import { isBlocked } from './runtime.mjs'

const clean = (x, max = 100) =>
  String(x || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, max)
export const revision = (p) =>
  hash(
    JSON.stringify([
      p.origin,
      Object.entries(p.scan.files)
        .map(([name, f]) => [name, f.hash])
        .sort(),
    ]),
  )
export const stamp = (f) => hash(JSON.stringify([f.title, f.condition, f.check, f.plan, f.screen]))
const testNote = ({ steps, rules, cases, name, kind }) => {
  const note = rules
    ? (steps.map((s) => s.label).join(' → ') || '첫 화면 열기') + ' → ' + rules.map(describe).join(' · ')
    : kind === 'unit'
      ? (cases || [{ name }]).map((c) => c.name).join(' / ')
      : kind === 'list'
        ? '공개 API와 화면 목록 대조'
        : '이미지 생성 검사'
  return note.slice(0, maxText.testNote)
}
// A test keeps proving the sentence it was made for. After an edit it waits until the user
// confirms that it also proves the new one. Restoring the sentence restores the test.
export function holdTest(f, condition) {
  const key = f.autoTest ? 'autoTest' : f.supplement ? 'supplement' : null
  if (key && f[key].stamp !== stamp(f)) {
    f.previousTest = { key, test: f[key], condition, note: testNote(f[key]) }
    delete f[key]
    delete f.pendingReason
  } else if (!key && f.previousTest?.test.stamp === stamp(f)) relinkTest(f)
}
export const caseOf = ({ file, digest, name, line, print }) => ({ file, digest, name, line, print })
// What an isolated test cannot stand for: a success that needs an account, a server or a device.
export const beyondUnit = RegExp(
  sharing +
    '|로그인|인증|등록|서버|다운로드|결제|외부|API|네트워크|클립보드|(?:^|\\s)기기(?:에서|로|의|\\s|$)',
  'i',
)
// A test edited together with the code keeps its name or, once renamed, its place in the file.
function currentCases(p, cases) {
  return cases.map((c) => {
    const tests = p.scan.files[c.file] ? testCases(p, c.file) : []
    const found =
      tests.find((t) => t.name === c.name) || tests.find((t) => c.line && Math.abs(t.line - c.line) <= 1)
    if (!found)
      throw Error(
        '기존 테스트가 바뀌어 다시 연결할 수 없어요. AI 기능 분석을 실행하거나 직접 확인하세요.',
      )
    return caseOf(found)
  })
}
export function relinkTest(f, p) {
  const held = f.previousTest
  if (!held) throw Error('다시 연결할 자동 검사가 없어요.')
  if (p && held.test.kind === 'unit') {
    const cases = currentCases(p, held.test.cases || [held.test])
    held.test = { ...held.test, ...cases[0], cases }
    held.note = testNote(held.test)
  }
  const { equivalent, dependencies, example, ...test } = held.test
  // The user has read the new sentence next to the test, so the test speaks for all of it.
  if (p) {
    delete test.covers
    test.whole = true
  }
  f[held.key] = { ...test, stamp: stamp(f) }
  delete f.previousTest
  delete f.pendingReason
  f.recheck = true
  return held
}
const measure = (m, selector) => {
  const nodes = m?.nodes?.filter((n) => n.key === selector)
  if (nodes?.length !== 1 || nodes[0].canvas) return null
  return nodes[0].box.map((v, i) => v / (i % 2 ? m.h : m.w))
}
export function picture(meta, key) {
  const { nodes, w, h, title, state, at, shell } = meta
  return { nodes, w, h, title, state, at, shell, src: 'code-' + key }
}
const pageFor = (base) => ({
  id: id(),
  url: base.url,
  file: base.file,
  kind: base.kind,
  portrait: base.portrait,
  w: base.w,
  h: base.h,
  scene: true,
})
function place(p, views, scenes) {
  const version = revision(p)
  const byRef = new Map()
  for (const v of views) {
    const { ref, steps, base, meta } = v
    let page = base
    if (steps.length) {
      page = pageFor(base)
      p.screens.push(page)
    }
    page.title =
      clean(scenes.find((s) => s.ref === ref)?.title, maxText.sceneTitle) ||
      meta.state ||
      meta.title ||
      base.url
    page.steps = steps
    page.auto = { base: base.id, state: meta.state }
    // The same name the check gives this picture, so that an open canvas is not drawn again.
    page.pic = picture(meta, hash(JSON.stringify([version, page.id, steps])))
    delete page.outdated
    delete page.error
    byRef.set(ref, page)
  }
  return byRef
}
function discoveredRoutes(analysis, pages) {
  return analysis.traces.flatMap((t) => {
    const from = pages.get(t.from?.ref),
      to = pages.get(t.to?.ref)
    const source = identity(t.from?.meta),
      destination = identity(t.to?.meta)
    if (!from || !to || !source || !destination || !t.steps?.length) return []
    return [{ from: from.id, to: to.id, source, destination, step: t.steps.at(-1) }]
  })
}
// A project that had features before its first automatic setup was only ever read. Its screens are
// opened on a copy, so that a stopped or failed analysis leaves the project as it was.
export async function findScenes(p, preview, options) {
  if (p.codeOnly || p.automation || p.offline || p.originDown || !preview.probe) return null
  return explore(structuredClone(p), preview, { ...options, wide: !!projectSize(p).parts })
}
// Adds the scenes the project does not have yet. Names, pictures and scenes the user saved stay.
export function addScenes(p, analysis) {
  const pages = new Map()
  let added = 0
  for (const {
    ref,
    base: { id: at },
    steps,
    meta,
  } of analysis?.views || []) {
    const base = p.screens.find((s) => s.id === at)
    if (!base) continue
    const seen = identity(meta)
    const path = JSON.stringify(steps)
    const scenes = p.screens.filter((s) => s.scene && s.url === base.url)
    let page = steps.length ? scenes.find((s) => JSON.stringify(s.steps) === path) : base
    // The same view reached another way is there already.
    if (!page && scenes.some((s) => s.pic && identity(s.pic) === seen)) continue
    if (!page) {
      page = pageFor(base)
      page.title =
        clean(steps.map((x) => x.label).join(' › '), maxText.sceneTitle) || meta.state || base.title
      p.screens.push(page)
      added++
    }
    page.steps = steps
    page.auto = { base: base.id, state: meta.state }
    if (!page.pic || page.outdated || page.error) {
      page.pic = picture(meta, id())
      page.dependencies = meta.dependencies
      delete page.outdated
      delete page.error
    }
    pages.set(ref, page)
  }
  if (pages.size) p.localRoutes = discoveredRoutes(analysis, pages).map((r) => ({ ...r, current: true }))
  return added
}
// Never replay instructions from the repository. Match titles only to screens
// reached by this run of the local explorer, with no imported verification credit.
export async function rediscoverScenes(p, preview, options) {
  const known = new Map(p.screens.filter((s) => s.sceneKey).map((s) => [s.sceneKey, s]))
  if (!known.size || p.origin || p.offline || !preview.probe) return
  const analysis = await explore(p, preview, options)
  const matches = analysis.views.flatMap((v) => {
    const saved = known.get(sceneKey(v.base.url, v.steps, v.meta))
    if (
      !saved ||
      (v.steps.length &&
        !known.has(
          sceneKey(
            v.base.url,
            [],
            analysis.views.find((x) => x.base === v.base && !x.steps.length)?.meta,
          ),
        ))
    )
      return []
    return [{ page: saved, view: v }]
  })
  const pages = new Map()
  for (const { page, view } of matches) {
    page.steps = view.steps
    page.auto = { base: view.base.id, state: view.meta.state }
    page.pic = picture(view.meta, id())
    delete page.outdated
    delete page.error
    pages.set(view.ref, page)
  }
  p.localRoutes = discoveredRoutes(analysis, pages).map((r) => ({ ...r, current: true }))
}
// Preserve discovered first arrivals and resumes when a planner spends its
// budget on additional rules. Only real transitions with an observable state
// and a second stable UI signal are eligible. All of them must be replayed.
export function coverTransitions(analysis, out, limit = 30) {
  const features = out.features.slice(0, limit)
  for (const action of externalActions(analysis.views || [])) {
    if (
      features.length >= limit + 5 ||
      features.some((f) => action.pattern.test(f.title + ' ' + f.condition))
    )
      continue
    features.push({
      title: action.label + ' 동작 확인',
      screen: action.ref,
      target: action.key,
      trace: '',
      expect: [],
      condition: action.label + ' 선택 후 ' + action.kind + ' 동작이 완료된다.',
      check: action.label + ' 선택 후 실제 환경에서 처리 결과를 확인하세요.',
      reason: '버튼을 발견했지만 외부 동작은 실행하지 않았습니다. 코드와 동작 확인이 필요합니다.',
      support: 'none',
      evidence: '',
      missingUI: '',
    })
  }
  const used = new Set(features.map((f) => f.trace))
  const covered = new Set(analysis.traces.filter((t) => used.has(t.id)).map((t) => t.to.ref))
  for (const t of analysis.traces) {
    if (features.length >= limit + 6) break
    const action = t.steps.at(-1)
    if (!t.from || t.to === t.from || action?.type !== 'click' || used.has(t.id)) continue
    const resume = /계속|재개|resume|continue/i.test(action.label)
    if (!resume && (covered.has(t.to.ref) || JSON.stringify(t.steps) !== JSON.stringify(t.to.steps)))
      continue
    const state = t.rules.findIndex((r) => r.kind === 'state')
    const second = t.rules.findIndex(
      (r) => r.kind === 'visible' || (r.kind === 'text' && r.key.startsWith('#') && !/\d/.test(r.value)),
    )
    const name = clean(out.scenes.find((s) => s.ref === t.to.ref)?.title, 45)
    if (state < 0 || second < 0 || !name) continue
    const title = resume ? action.label + ' · ' + name : name + ' 열기'
    features.push({
      title,
      screen: t.to.ref,
      target: t.rules[second].key,
      trace: t.id,
      expect: [state + 1, second + 1],
      check: action.label + ' → ' + describe(t.rules[second]),
      condition: action.label + ' 선택 후 ' + name + ' 화면이 표시된다.',
      support: 'none',
      reason: '탐색에서 확인한 화면 전환과 요소를 다시 검사합니다.',
      evidence: '',
      missingUI: '',
    })
    covered.add(t.to.ref)
  }
  return features
}
function attachPlans(p, pages, plans, designs, provider) {
  const screens = [...pages.values()]
  const manyButtons = plans.filter((x) => x.kind === 'button').length > 2
  let position = 0
  for (const [index, plan] of plans.entries()) {
    const { label, type, kind, text, sources } = plan
    const layout = { label, kind }
    // Multiple unanchored actions share a compact grid below the page's controls.
    if (kind === 'button' && manyButtons && !patterns.between.test(text)) {
      const n = position++
      Object.assign(layout, {
        x: 8 + 29 * (n % 3),
        y: 44 + 11 * (Math.floor(n / 3) % 5),
        width: 26,
        height: 8,
      })
    }
    const anchored = screens.find((s) => navPosition(s.pic, text, label))
    const screen =
      anchored || screens.find((s) => visibleControl(s.pic, layout)) || screens[0] || p.screens[0]
    const slot = navPosition(screen.pic, text, label)
    const present = slot ? slot.existing : visibleControl(screen.pic, layout)
    const files = [
      ...new Set([screen.file, ...sources.map((x) => x.file)].filter((k) => p.scan.files[k])),
    ]
    const f = feature({
      title: label + ' ' + type,
      condition: text,
      screen: screen.id,
      files,
      check: label + ' ' + type + '의 위치와 선택 후 결과를 실행 화면에서 확인하세요.',
      plan: present
        ? '현재 화면에 같은 요소가 있습니다. 동작은 별도 확인이 필요합니다.'
        : slot
          ? '실행 화면에서 ‘' +
            slot.left +
            '’과 ‘' +
            slot.right +
            '’ 사이에 ‘' +
            label +
            '’ 항목이 없습니다.'
          : '체크리스트에 남아 있는 예정 항목입니다. 실제 구현 여부를 확인하세요.',
      status: present ? 'check' : 'build',
    })
    f.planSources = sources
    f.planKey = kind + ':' + canonical(label)
    f.destination = destination(plan)
    if (present) {
      f.box = present.box.map((n, i) => n / (i % 2 ? screen.pic.h : screen.pic.w))
      f.layout = layout
    } else if (!slot && patterns.between.test(text)) {
      f.unplaced = true
      f.status = 'unknown'
    } else Object.assign(f, layoutFor({ ...f, layout }, screen, occupiedFor(p, screen)))
    if (!present && f.layout) {
      const drafts = designs.filter((x) => x.id === 'P' + (index + 1))
      f.prototype = prototypeFor(plan, drafts.length === 1 ? drafts[0].design : null, provider)
    }
    p.features.push(f)
    const note = sources.map((s) => s.file + ':' + s.line).join(', ')
    if (slot && !present)
      pin(p, f, { kind: 'missing', method: '체크리스트와 실행 화면 대조', note: f.plan + ' · ' + note })
    record(p, f, '체크리스트에서 예정 항목 연결', { note })
  }
}
function reaches(scan, from, to) {
  const imports = importsFor(scan)
  const seen = new Set([from])
  for (const file of seen) {
    if (file === to) return true
    for (const next of imports.get(file) || []) seen.add(next)
  }
  return false
}
// Where a condition belongs when the app could not be opened there: the address the analysis
// named, or the only screen that draws the cited code. Several candidates decide nothing.
function screenFor(p, address, sources) {
  const pages = p.screens.filter((s) => !s.scene)
  const named = pages.filter((s) => s.url === address)
  if (named.length === 1) return named[0]
  if (pages.length < 2) return
  // The file that only lists the addresses draws none of them in particular.
  // The page that starts the app loads all of it. Only its routes say what belongs where.
  const lists = new Set(routerFiles(p))
  for (const s of pages)
    if (/\.html?$/i.test(s.file) && [...routerFiles(p)].some((f) => reaches(p.scan, s.file, f)))
      lists.add(s.file)
  const files = [...new Set(sources.map((s) => s.file))]
  const direct = pages.filter((s) => files.includes(s.file) && !lists.has(s.file))
  if (direct.length) return direct.length === 1 ? direct[0] : undefined
  const frames = framesOf(p)
  let users
  for (const file of files) {
    if (lists.has(file) || frames.some((frame) => reaches(p.scan, frame, file))) return
    const found = pages.filter((s) => reaches(p.scan, s.file, file))
    if (found.length) users = users ? users.filter((s) => found.includes(s)) : found
  }
  if (users?.length === 1 && !lists.has(users[0].file)) return users[0]
}
const textFrom = (p, file) => {
  try {
    return readText(p.root, file)
  } catch {
    return ''
  }
}
const once = (make) => {
  const known = new WeakMap()
  return (p) => {
    if (!known.has(p.scan)) known.set(p.scan, make(p))
    return known.get(p.scan)
  }
}
const routerFiles = once((p) => {
  const read = (from, spec) => {
    const file = resolveReference(p.scan.files, from, spec, p.scan.aliases)
    return file && { file, source: patterns.script.test(file) ? textFrom(p, file) : undefined }
  }
  return new Set(
    p.screens
      .map((s) => s.file)
      .filter(
        (f) => p.scan.files[f] && declaredRoutes(f, textFrom(p, f), read).some((r) => r.module !== f),
      ),
  )
})
// What shows a component without being a screen or a frame around one.
const aside =
  /\.(?:stories|story|cy|config)\.|(?:^|\/)(?:emails?|stories|playground|mocks?|examples?|demos?)\/|(?:^|\/)(?:loading|error|global-error|not-found|(?:opengraph|twitter)-image|icon|apple-icon)\d*\.\w+$/i
// Layouts and other frames are drawn around several screens without being one.
const framesOf = once((p) => {
  const screens = new Set(p.screens.map((s) => s.file))
  const loaded = new Set((p.scan.edges || []).map(([, to]) => to))
  const unused = unusedFiles(p)
  return Object.keys(p.scan.files).filter(
    (f) =>
      p.scan.files[f].type === 'code' &&
      /\.(?:[jt]sx|vue|svelte|astro)$/i.test(f) &&
      !screens.has(f) &&
      !unused.has(f) &&
      (!aside.test(f) || /(?:^|\/)(?:layout|template)\.\w+$/.test(f)) &&
      (!loaded.has(f) || /(?:^|\/)__root\.\w+$/.test(f)) &&
      (!patterns.script.test(f) ||
        /(?:^|\/)(?:layout|template|(?:__)?root|_app)\.\w+$/.test(f) ||
        drawsScreen(textFrom(p, f))),
  )
})
export function adopt(p, analysis, input, out, provider) {
  const pages = place(p, analysis.views, out.scenes)
  const plans = input.plans || []
  attachPlans(p, pages, plans, out.prototypes || [], provider)
  const picked = new Set()
  const used = new Set()
  const name = label(provider)
  const differences = collectMismatches(p, input, out.mismatches || [], {
    provider,
    screenOf: (raw) => (pages.get(raw.screen) || screenFor(p, raw.screen, []))?.id,
    compared: input.compared?.items,
  })
  if (input.compared) p.comparison = input.compared.comparison
  mergeMismatches(p, differences.items)
  const described = coverTransitions(analysis, out, input.limits?.features)
  const switches = input.kept ? missingSwitches(p, input.kept, described, input.ranges) : []
  for (const { name, ...item } of switches) {
    // It belongs to the screen that has the control.
    const view = analysis.views.find((v) => v.meta.nodes?.some((n) => n.label?.includes(name)))
    described.push({ ...item, screen: view?.ref || analysis.views[0]?.ref || '' })
  }
  if (input.signals) {
    // A number the code and the plan disagree on waits for the user's decision instead.
    const said = differences.items.map((m) => ({
      title: m.title,
      condition: m.actual + ' ' + m.planned,
    }))
    for (const item of missingSignals(p, input.signals, [...described, ...said], input.ranges))
      described.push({ ...item, screen: item.screen || analysis.views[0]?.ref || '' })
  }
  for (const raw of described) {
    const title = clean(raw.title, maxText.title),
      condition = clean(raw.condition, maxText.condition),
      check = clean(raw.check, maxText.check)
    if (
      plans.some((plan) => samePlan(plan, raw)) ||
      repeats(differences.items, raw) ||
      !title ||
      !condition ||
      !check ||
      p.features.some((f) => f.title === title || f.condition === condition)
    )
      continue
    const trace = analysis.traces.find((t) => t.id === raw.trace)
    const expected = [...new Set(raw.expect)]
    const rules = expected.map((i) => trace?.rules[i - 1])
    const refs = [...new Set(raw.evidence.split(/[,\s]+/).filter(Boolean))]
    const kind = purpose(title, condition, refs)
    const external = refs.some((k) => /^H:/.test(k))
    const valid =
      !external &&
      !kind &&
      trace &&
      !picked.has(trace.id) &&
      !raw.missingUI &&
      rules.length > 0 &&
      rules.length <= 3 &&
      rules.every(Boolean)
    const sources = refs.filter((k) => /^S/.test(k)).map((k) => input.ranges.get(k))
    const extra =
      !external &&
      input.extra?.find(
        (x) =>
          refs.includes(x.id) &&
          !used.has(x.id) &&
          !raw.trace &&
          raw.screen === x.ref &&
          !/로그인|등록|기기 공유|결제|서버 저장|디스크에 저장/.test(condition) &&
          (x.kind === 'download'
            ? /PNG|이미지|다운로드/i
            : /목록|조회|순위|리스트|랭킹|응답|list/i
          ).test(title + condition),
      )
    const unitIds = refs.filter((k) => /^U\d+$/.test(k))
    const units = unitIds.map((k) => input.units?.find((u) => u.id === k))
    const assigned =
      pages.get(valid ? trace.to.ref : extra?.ref || raw.screen) ||
      screenFor(p, raw.screen, sources.filter(Boolean))
    let screen = assigned || p.screens[0]
    let anchor
    if (kind && !valid && !raw.missingUI && !extra) {
      anchor = anchorFor(screen, kind, raw.target, title)
      if (!anchor) {
        const options = [...pages.values()]
          .map((page) => ({ page, anchor: anchorFor(page, kind, raw.target, title) }))
          .filter((x) => x.anchor)
        if (options.length === 1) {
          screen = options[0].page
          anchor = options[0].anchor
        }
      }
    }
    const note = clean(raw.reason, 600)
    const missing = clean(raw.missingUI, 58)
    const complete =
      sources.length > 0 &&
      sources.length <= maxCount.evidence &&
      sources.every((r) => r && sourceRange(p, r).valid)
    const candidate = !missing && complete && note ? sources[0] : null
    const code =
      candidate &&
      raw.support === 'direct' &&
      !/보이지 않|제공되지 않|발췌 (범위 )?밖|코드.{0,9}(없|확인되지 않)/.test(note) &&
      !unrelatedSources(p, sources, { title, condition })
        ? { ...candidate, related: sources.slice(1) }
        : null
    const local =
      !raw.trace &&
      !missing &&
      candidate &&
      !kind &&
      !external &&
      raw.support === 'direct' &&
      enoughUnits(units) &&
      units.every((unit) =>
        unitProves(
          unit,
          sources.map((r) => r.file),
        ),
      ) &&
      !beyondUnit.test(title + ' ' + condition)
    const files = [
      ...new Set(
        [
          ...(code ? sources.map((x) => x.file) : []),
          ...(local
            ? [...units.flatMap((u) => [u.file, ...u.imports]), ...sources.map((r) => r.file)]
            : []),
          screen.file,
        ].filter((k) => k && p.scan.files[k]),
      ),
    ]
    const box = assigned ? measure(screen.pic, raw.target) : null
    const f = feature({
      title,
      condition,
      check,
      screen: screen.id,
      files,
      box,
      plan: note,
      status: missing ? 'build' : code ? 'check' : 'unknown',
    })
    if (code && assigned && !valid && raw.target && !pages.has(raw.screen)) {
      const element = uniqueElement(codeElements(p, assigned), raw.target)
      if (element) f.codeElement = element.key
    }
    if (!assigned && !anchor && (!missing || p.screens.filter((s) => !s.scene).length > 1))
      f.unplaced = true
    if (kind && !valid && !missing && !extra) {
      f.reviewKind = kind
      f.reviewTarget = anchor?.key
      f.box = anchor?.box || null
    }
    if (!valid && !missing && extra) {
      used.add(extra.id)
      f.supplement = { kind: extra.kind, origin: extra.origin, path: extra.path, stamp: stamp(f) }
    } else if (local) {
      const cases = units.map((u) => ({
        ...caseOf(u),
        ...(raw.covers && { covers: raw.covers.filter((c) => u.lines?.includes(c.assert.trim())) }),
      }))
      f.supplement = { kind: 'unit', ...cases[0], cases, stamp: stamp(f) }
    }
    if (missing && visibleControl(screen.pic, { label: missing, kind: 'button' })) continue
    if (missing)
      Object.assign(
        f,
        layoutFor({ ...f, layout: { kind: 'button', label: missing } }, screen, occupiedFor(p, screen)),
      )
    if (missing && f.layout) f.agentCandidate = true
    if (missing && f.layout)
      f.prototype = prototypeFor({
        label: missing,
        type: f.layout.anchor ? 'menu' : 'button',
        text: condition,
        kind: f.layout.kind,
      })
    if (valid) {
      picked.add(trace.id)
      f.autoTest = {
        steps: trace.steps,
        base: trace.to.base.id,
        rules,
        // Rules since 1.27 tell rows, amounts and the text people see apart.
        precise: true,
        // Amounts such as 5만원 are kept in full.
        scaled: true,
        ...(raw.covers && {
          covers: raw.covers.map((c) => ({ text: c.text, rule: expected.indexOf(Number(c.assert)) })),
        }),
        stamp: stamp(f),
        target: raw.target,
      }
      const from = pages.get(trace.from?.ref)
      const action = trace.steps.at(-1)
      if (from && from !== screen && action?.key) {
        const b = measure(from.pic, action.key)
        if (b) f.links.push({ screen: from.id, box: b })
      }
    }
    p.features.push(f)
    record(p, f, name + ' · 완료 조건 자동 설정', { note: condition })
    if (candidate && !code) f.suggestion = { ...candidate, method: name + ' 부분 근거', note }
    if (code) {
      const evidence = pin(p, f, { ...code, kind: 'code', method: name + ' 코드 분석', note })
      record(p, f, '구현 코드 자동 연결', { note, evidence: { ...evidence } })
    }
  }
  const policies = applyPolicies(p, pages, input, out.policies)
  if (!p.features.length && !openMismatches(p).length && !policies.count)
    throw Error('확인 가능한 완료 조건을 찾지 못했어요. 목표나 소스 파일을 확인해 주세요.')
  p.goal ||= clean(out.goal, maxText.goal) || p.name
  p.selected =
    p.features.find((f) => f.planSources && f.layout?.anchor)?.screen ||
    pages.values().next().value?.id ||
    (p.codeOnly && p.screenPlans?.find((n) => n.sources && n.elements.length)?.screenId) ||
    p.screens[0].id
  p.focus = null
  p.automation = {
    provider,
    planned: Date.now(),
    policies,
    checklistPlans: plans.length,
    mismatches: { count: differences.items.length, skipped: differences.skipped },
    summary: clean(out.reply, 800),
    explored: analysis.runs,
    scenes: pages.size,
    attempts: analysis.traces.length,
    routes: discoveredRoutes(analysis, pages),
    warnings: analysis.issues.length,
    tests: p.features.filter((f) => f.autoTest).length,
  }
  record(p, null, name + (p.codeOnly ? ' · 코드 요소 및 기획 분석' : ' · 화면 탐색 및 완료 조건 설정'))
}

function jobsFor(p) {
  const jobs = new Map()
  function job(base, steps) {
    const key = JSON.stringify([base, steps])
    if (!jobs.has(key))
      jobs.set(key, {
        base: p.screens.find((s) => s.id === base),
        steps,
        pages: [],
        features: [],
        paths: [],
      })
    return jobs.get(key)
  }
  for (const page of p.screens) {
    if (page.auto) job(page.auto.base, page.steps).pages.push(page)
    else if (!page.scene && (p.origin || page.kind === 'html') && jobs.size < 12)
      job(page.id, []).pages.push(page)
  }
  for (const f of p.features) {
    const t = f.autoTest
    if (t && stamp(f) === t.stamp) job(t.base, t.steps).features.push(f)
  }
  for (const route of p.automation?.routes || []) {
    const from = p.screens.find((s) => s.id === route.from)
    if (from?.auto) job(from.auto.base, [...from.steps, route.step]).paths.push(route)
  }
  return [...jobs.values()]
}
// Nothing a read-only preview shows is the result of an action.
export const isReadOnly = (meta) => !!(meta?.readOnly || meta?.before?.readOnly)
export const doubts = {
  number: '조건에 없는 수치가 분석할 때와 달라졌어요. 지금 값이 맞는지 확인해 주세요.',
  older:
    '이전 버전에서 만든 검사라 같은 이름의 항목이나 보이는 문구를 구분하지 못해요. 직접 확인하거나 다시 분석해 주세요.',
  long: '길어서 뒷부분을 함께 기록하지 못한 문구예요. 직접 확인하거나 다시 분석해 주세요.',
  row: '검사를 만들 때 본 항목이 지금 화면에 없어요. 직접 확인해 주세요.',
  readOnly: '읽기 전용 화면이라 조작 결과를 확인할 수 없어요. 직접 확인해 주세요.',
}
function resultNote(f, meta, error) {
  const t = f.autoTest
  const path = t.steps.map((s) => s.label).join(' → ') || '첫 화면 열기'
  const expected = t.rules.map(describe).join(' · ')
  if (!meta) return { pass: false, note: path + ' → 실행 실패 · ' + error + ' / 기대 ' + expected }
  const condition = [f.title, f.condition].join('\n')
  const answers = t.rules.map((r) =>
    judge(r, widely(meta.before), widely(meta), { condition, precise: !!t.precise, scaled: !!t.scaled }),
  )
  const failed = t.rules.filter((_, i) => answers[i] === 'fail')
  const open = answers.find((v) => v !== 'pass' && v !== 'fail')
  const readOnly = isReadOnly(meta)
  const values = t.rules
    .filter((r) => r.kind === 'increase' || r.kind === 'decrease')
    .map((r) => {
      const value = (m) => widely(m)?.nodes.find((n) => n.key === r.key)?.label ?? '없음'
      return r.key + ' ' + value(meta.before) + ' → ' + value(meta)
    })
    .join(', ')
  return {
    pass: !failed.length,
    ...((readOnly || (!failed.length && open)) && { doubt: doubts[readOnly ? 'readOnly' : open] }),
    note:
      path +
      ' → ' +
      (failed.length
        ? '확인 실패 · ' +
          failed.map(describe).join(', ') +
          ' / 관찰 ' +
          (meta.state || meta.title || '다른 화면')
        : expected) +
      (values ? ' (' + values + ')' : ''),
  }
}
// A check that proved only a part leaves the condition open and says which part is left.
function holdPart(f, how, rest) {
  f.pendingReason = leftNote(how, rest)
  if (f.proof) f.status = 'stale'
}
export function unitSummary(units) {
  return {
    units: units.length,
    passed: units.filter((t) => t.status === 'pass').length,
    failed: units.filter((t) => t.status === 'fail').length,
    unavailable: units.filter((t) => t.status === 'unavailable').length,
    mocked: units.filter((t) => t.mocked).length,
  }
}
const partKey = (base, steps) => hash(JSON.stringify([base?.id, steps]))
const extrasOf = (p) => p.features.filter((f) => f.supplement && f.supplement.stamp === stamp(f))
// The features an automatic check decides.
export const tested = (p) => {
  const extras = extrasOf(p)
  const jobs = new Set(jobsFor(p).flatMap((j) => j.features))
  return p.features.filter((f) => jobs.has(f) || extras.includes(f))
}
// The first check of a new project in small parts, those that decide a feature first.
export function checkParts(p, done = []) {
  const extras = extrasOf(p)
  const jobs = jobsFor(p)
    .map((j) => ({
      key: partKey(j.base, j.steps),
      features: [
        ...j.features,
        ...extras.filter((f) => f.supplement.kind !== 'unit' && j.pages.some((s) => s.id === f.screen)),
      ].map((f) => f.id),
    }))
    .sort((a, b) => !a.features.length - !b.features.length)
  const placed = new Set(jobs.flatMap((j) => j.features))
  // Tests run together in one process, and so do checks no screen was found for.
  const others = extras.map((f) => f.id).filter((id) => !placed.has(id))
  const left = jobs.filter((j) => !done.includes(j.key))
  const parts = []
  for (let i = 0; i < left.length; i += lanes) {
    const some = left.slice(i, i + lanes)
    parts.push({ keys: some.map((j) => j.key), features: some.flatMap((j) => j.features) })
  }
  if (others.length && !done.includes('extras')) parts.push({ keys: ['extras'], features: others })
  return parts
}
const sameScene = (a, b) => JSON.stringify({ ...a, at: 0 }) === JSON.stringify({ ...b, at: 0 })
// `part` limits a run to some checks. The project counts as checked once all parts are through.
export async function recheck(p, preview, { progress, signal }, force = false, part) {
  if (!p.automation || p.offline) return false
  const version = revision(p)
  await prepareModules(p, version)
  const lapsed = (f) => f.autoTest && f.status === 'stale' && f.proof?.run && !runStands(p, f.proof.run)
  if (!force && version === p.automation.revision && !p.features.some((f) => f.recheck || lapsed(f)))
    return false
  const full = force || !p.automation.revision || !!p.origin
  const all = jobsFor(p)
  const extras = extrasOf(p)
  const needsCheck = (f) => {
    if (full || f.recheck) return true
    if (f.pendingReason && f.retryScope === scopeOf(p, f).key) return false
    return f.status === 'stale' || !f.proof || !!f.pendingReason
  }
  const supplemental = extras.filter(
    (f) =>
      (!part || part.features.includes(f.id)) &&
      (needsCheck(f) ||
        (f.supplement.kind === 'unit' &&
          (f.supplement.cases || [f.supplement]).some((u) => u.digest !== p.scan.files[u.file]?.hash))),
  )
  const jobs = []
  const untouched = []
  for (const j of all) {
    if (part && !part.keys.includes(partKey(j.base, j.steps))) {
      untouched.push(...j.features)
      continue
    }
    const features = j.features.filter(
      (f) => needsCheck(f) || (f.autoTest.dependencies && affected(p, f.autoTest.dependencies).length),
    )
    untouched.push(...j.features.filter((f) => !features.includes(f)))
    const pages = j.pages.filter(
      (s) =>
        full ||
        !s.pic ||
        s.error ||
        s.outdated ||
        supplemental.some((f) => f.screen === s.id) ||
        (s.dependencies && affected(p, s.dependencies).length),
    )
    const paths = j.paths.filter(
      (r) => full || !r.dependencies?.length || affected(p, r.dependencies).length,
    )
    if (pages.length || features.length || paths.length) jobs.push({ ...j, pages, features, paths })
  }
  untouched.push(...extras.filter((f) => !supplemental.includes(f)))
  await sideBySide(
    jobs,
    async (j, left) => {
      progress('코드 재실행 및 검증 · 남은 검사 ' + left() + ' / ' + jobs.length)
      try {
        if (!j.base || (j.steps.length && p.origin)) throw Error('실행 환경이 달라졌어요.')
        j.meta = await preview.probe(p, j.base, j.steps, signal, true)
      } catch (err) {
        j.error = clean(err.message, 140)
        // A button nobody can press is a result. An overlay waiting for an API is not.
        j.blocked = isBlocked(err) && !err.unavailable?.length
        j.readOnly = isReadOnly(err)
      }
    },
    signal,
  )
  checkStop(signal)
  const units = supplemental.some((f) => f.supplement.kind === 'unit')
    ? await inspectTests(p, signal)
    : []
  const results = []
  for (const f of supplemental) {
    const t = f.supplement
    const page = p.screens.find((s) => s.id === f.screen)
    const job = jobs.find((j) => j.pages.includes(page))
    let result
    if (t.kind === 'unit') {
      const cases = (t.cases || [t]).map((c) =>
        units.find(
          (x) =>
            x.file === c.file &&
            // Editing another test of the file does not change what this one proves.
            (x.digest === c.digest || (c.print && x.print === c.print)) &&
            x.name === c.name &&
            unitProves(x, f.files),
        ),
      )
      const verdict = unitVerdict(cases)
      if (verdict) {
        t.cases = cases.map((u, i) => ({ ...t.cases?.[i], ...caseOf(u) }))
        Object.assign(t, caseOf(cases[0]))
        result = { ...verdict, method: '격리 단위 테스트', rest: leftByTest(f, { units: cases }) }
      }
    } else if (job?.meta && !isReadOnly(job.meta)) {
      const observed =
        t.kind === 'download'
          ? job.meta.download
          : await probeList(
              p,
              preview,
              { base: job.base, steps: job.steps, meta: job.meta },
              t.origin,
              t.path,
              signal,
            )
      const { links } = observed || {}
      // A link that opens something else is a failure of the condition that promises it.
      const broken = opens.test(f.condition) && links?.some((x) => x.opens && !x.same)
      if (observed)
        result = {
          pass: !broken,
          rest: leftByTest(f, { links }),
          method: t.kind === 'list' ? '공개 API 및 목록 대조' : '이미지 생성 검사',
          note: observed.note,
        }
    }
    results.push({ f, result })
  }
  checkStop(signal)
  const scan = await analyze(p.root)
  checkStop(signal)
  if (revision({ ...p, scan }) !== version) {
    applyScan(p, scan)
    p.automation.revision = null
    return false
  }
  for (const j of jobs)
    for (const r of j.paths) {
      r.current = identity(j.meta?.before) === r.source && identity(j.meta) === r.destination
      r.dependencies = j.meta?.dependencies
    }
  let waiting = 0
  let passed = 0,
    failed = 0
  for (const f of untouched) {
    if (f.status === 'verified') passed++
    else if (f.status === 'failed') failed++
    else waiting++
  }
  const previous = new Map(p.screens.map((s) => [s.id, s.pic]))
  for (const j of jobs) {
    for (const page of j.pages) {
      if (!j.meta || (page.auto?.state && page.auto.state !== j.meta.state)) {
        page.error = j.error || '기대했던 장면까지 이동하지 못했어요.'
        page.outdated = true
        delete page.pic
        continue
      }
      page.dependencies = j.meta.dependencies
      const pic = picture(j.meta, hash(JSON.stringify([version, page.id, j.steps])))
      // The user may be looking at this scene, so the same picture is not replaced by its copy.
      if (!part || !page.pic || !sameScene(page.pic, pic)) page.pic = pic
      delete page.error
      delete page.outdated
    }
  }
  for (const j of jobs) {
    for (const f of j.features) {
      const t = f.autoTest
      delete t.equivalent
      t.dependencies = j.meta?.dependencies
      const page = p.screens.find((s) => s.id === f.screen)
      if (t.target && page?.pic) f.box = measure(page.pic, t.target)
      const verdict = j.readOnly ? { doubt: doubts.readOnly } : resultNote(f, j.meta, j.error)
      if (verdict.doubt) {
        waiting++
        f.pendingReason = verdict.doubt
        if (f.proof) f.status = 'stale'
        delete t.example
        continue
      }
      if (
        (!j.meta && !j.blocked) ||
        (!verdict.pass && j.meta?.unavailable?.some((k) => k.startsWith('/api/')))
      ) {
        waiting++
        f.pendingReason = '로컬 환경에서 화면 또는 API를 확인할 수 없어요. 검증 대기 중입니다.'
        if (f.proof) f.status = 'stale'
        delete t.example
        continue
      }
      const rest = verdict.pass ? leftByTest(f) : []
      if (rest.length) {
        waiting++
        holdPart(f, '화면 검사', rest)
        delete t.example
        continue
      }
      delete f.pendingReason
      const pass = verdict.pass && filesPresent(p, f)
      if (pass) passed++
      else failed++
      delete t.example
      if (pass && page?.pic && JSON.stringify(j.steps) !== JSON.stringify(page.steps)) {
        t.example = picture(j.meta, hash(JSON.stringify([version, f.id, t.steps])))
      }
      proof(
        p,
        f,
        pass,
        verdict.pass && !pass ? '근거 파일이 사라졌어요.' : verdict.note,
        '자동 실행 검사',
        j.meta && runOf(p, j.base, j.meta),
      )
    }
  }
  for (const { f, result } of results) {
    if (!result || !filesPresent(p, f)) {
      waiting++
      f.pendingReason = '현재 실행 환경에서 추가 검사를 완료하지 못했어요. 검증 대기 중입니다.'
      if (f.proof) f.status = 'stale'
      continue
    }
    if (result.pass && result.rest.length) {
      waiting++
      holdPart(f, result.method, result.rest)
      continue
    }
    delete f.pendingReason
    if (result.pass) passed++
    else failed++
    proof(p, f, result.pass, result.note, result.method)
  }
  for (const f of p.features) {
    if (!f.layout || f.autoTest || f.status !== 'build' || !previous.get(f.screen)) continue
    const page = p.screens.find((s) => s.id === f.screen)
    const box = page && reconcileControl(f, page, previous.get(f.screen))
    const evidence = box && observedControl(p, f, page, box)
    if (evidence)
      record(p, f, '코드 변경 후 새 요소 확인', { note: evidence.note, evidence: { ...evidence } })
  }
  for (const f of [...jobs.flatMap((j) => j.features), ...supplemental]) {
    if (f.pendingReason) f.retryScope = scopeOf(p, f).key
    else delete f.retryScope
  }
  if (!part) for (const f of p.features) delete f.recheck
  if (units.length) p.automation.audit = { ...p.automation.audit, ...unitSummary(units) }
  const before = part ? p.automation : {}
  Object.assign(p.automation, {
    ...(!part && { revision: version, at: Date.now() }),
    replayed: (before.replayed || 0) + jobs.length,
    retained: untouched.length,
    passed,
    failed,
    tests: passed + failed,
    waiting,
    unavailable: [
      ...new Set([...(before.unavailable || []), ...jobs.flatMap((j) => j.meta?.unavailable || [])]),
    ].slice(0, 12),
    scenes: p.screens.filter((s) => s.pic && !s.error).length,
  })
  if (!part) record(p, null, '자동 검증 · 통과 ' + passed + '개 · 실패 ' + failed + '개')
  return true
}

export function verifiedExample(p) {
  const f = p.features.find((x) => x.id === p.focus)
  const replay = f?.chatReplay
  if (
    // Records before 1.27 could hold the scene of another condition of the same request.
    replay &&
    replay.owner === f.id &&
    !p.origin &&
    f.screen === p.selected &&
    f.proof?.pass &&
    f.status === 'verified' &&
    f.proof.version === replay.version
  ) {
    const page = p.screens.find((s) => s.id === p.selected)
    if (page?.pic && !page.error && !page.outdated)
      return { ...page, pic: replay.example, steps: replay.steps, example: f.id }
  }
  const t = f?.autoTest
  if (
    !t?.example ||
    f.screen !== p.selected ||
    f.status !== 'verified' ||
    !f.proof?.pass ||
    stamp(f) !== t.stamp
  )
    return null
  const page = p.screens.find((s) => s.id === p.selected)
  if (!page?.pic || page.error || page.outdated) return null
  return { ...page, pic: t.example, steps: t.steps, example: f.id }
}

// What a user can do in the code and no condition speaks of is asked for once more, by name.
async function completeTour(p, input, analysis, out, options) {
  const { request, ranges } = input
  const actions = projectActions(p, sourceFiles(p))
  const seen = { request: { ...request, ...observations(analysis) }, ranges }
  let last = request.snippets.length
  const more = followUpFor(p, seen, out.features, actions, () => ++last)
  if (!more) return
  options.progress('빠진 사용자 동작을 코드에서 다시 확인하고 있어요')
  try {
    const answer = await infer({ p, ...options, mode: 'tour', query: JSON.stringify(more.request) })
    const known = Math.min(out.features.length, 30)
    out.features = [...out.features.slice(0, known), ...answer.features]
    input.limits = { ...input.limits, features: out.features.length }
  } catch {
    // The first answer is complete in itself.
    checkStop(options.signal)
  }
}

export async function automate(p, preview, { provider, progress, signal, online = false }) {
  if (p.demo || p.features.length || p.automation)
    throw Error('이미 분석한 프로젝트예요. AI로 다시 분석해 새 기능을 찾으세요.')
  if (!provider || !(await account(provider)).ready)
    throw Error('설정에서 AI를 연결한 뒤 다시 시도하세요.')
  const version = revision(p)
  ensureSpecs(p)
  if (!p.codeOnly) await prepareModules(p, version)
  const size = projectSize(p)
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-tour-'))
  // Comparing the plan needs only the files, so it runs while the screens are explored.
  const ended = new AbortController()
  let waiting = false,
    compareStep = ''
  const comparing = p.codeOnly
    ? Promise.resolve(undefined)
    : comparePlan(p, {
        provider,
        data: temp,
        signal: AbortSignal.any([signal, ended.signal]),
        parts: size.parts,
        onProgress(done, count) {
          compareStep = ' · ' + done + ' / ' + count
          if (waiting) progress('기획 문장을 하나씩 코드와 대조하고 있어요' + compareStep)
        },
      })
  // A stopped or failed exploration must not leave an unhandled rejection behind.
  comparing.catch(() => {})
  try {
    const analysis = p.codeOnly
      ? { views: [], traces: [], runs: 0, issues: [] }
      : await explore(p, preview, { signal, progress, wide: !!size.parts })
    progress('코드의 선택지별 수치와 조건을 화면에 연결하고 있어요')
    const input = inventory(p, true, analysis.views)
    if (!p.codeOnly) progress('기존 테스트와 실행 화면을 대조하고 있어요')
    input.units = p.codeOnly ? [] : await inspectTests(p, signal)
    input.extra = []
    const origin = !p.codeOnly && online && publicOrigin(p)
    const checked = new Set()
    for (const view of analysis.views) {
      const add = (x) => input.extra.push({ ...x, id: 'X' + (input.extra.length + 1), ref: view.ref })
      if (view.meta.download) add(view.meta.download)
      for (const path of view.meta.requests || []) {
        if (!origin || checked.has(path) || checked.size >= 3) continue
        checked.add(path)
        progress('공개 API 응답과 로컬 목록을 대조하고 있어요')
        const result = await probeList(p, preview, view, origin, path, signal)
        if (result) add(result)
      }
    }
    // Only the count goes to the source analyst. Specialists receive every plan in batches.
    input.request.plannedUI = input.plans.length
    input.request.unitTests = input.units.slice(0, 100).map(({ digest, print, lines, ...unit }) => unit)
    input.request.extraChecks = input.extra.map(({ id, kind, ref, count, links }) => ({
      id,
      kind,
      ref,
      count,
      links,
    }))
    if (!input.request.snippets.length && !input.request.docs.length && !analysis.views.length)
      throw Error('분석할 소스 또는 실행 화면이 필요해요.')
    waiting = true
    if (!p.codeOnly) progress('기획 문장을 하나씩 코드와 대조하고 있어요' + compareStep)
    input.compared = await comparing
    waiting = false
    checkStop(signal)
    input.kept = keptValues(p)
    input.request.savedValues = keptRequest(input.kept)
    input.signals = shownSignals(signalsOf(p), analysis.views)
    input.request.sourceFacts = signalRequest(input.signals)
    input.request.knownMismatches = (input.compared?.items || []).map(({ planned, title, actual }) => ({
      quote: planned,
      title,
      actual,
    }))
    let result
    if (size.parts)
      result = await analyzeParts(p, size.parts, analysis, input, {
        provider,
        data: temp,
        signal,
        progress,
      })
    else {
      progress(
        p.codeOnly
          ? 'AI가 코드에서 화면 요소와 기획·정책을 연결하고 있어요'
          : 'AI가 ' +
              analysis.views.length +
              '개 화면과 소스에서 정책, 완료 조건과 검증 절차를 찾고 있어요',
      )
      const out = await infer({
        p,
        provider,
        data: temp,
        signal,
        progress,
        mode: 'tour',
        query: JSON.stringify({ ...input.request, ...observations(analysis) }),
      })
      await completeTour(p, input, analysis, out, { provider, data: temp, signal, progress })
      result = { out, input }
    }
    checkStop(signal)
    if (revision({ ...p, scan: await analyze(p.root) }) !== version)
      throw Error('분석 중 소스가 바뀌었어요. 다시 시도하세요.')
    const { ranges } = result.input
    const { share } = coverage(p, [...size.sizes.keys()], [...ranges.values()])
    adopt(p, analysis, result.input, result.out, provider)
    p.automation.source = { files: size.files, share, parts: result.summary }
    p.automation.audit = {
      ...unitSummary(input.units),
      publicReads: checked.size,
      observations: input.request.extraChecks,
    }
  } finally {
    ended.abort()
    await comparing.catch(() => {})
    fs.rmSync(temp, { recursive: true, force: true })
  }
}

// Match a changed checklist by control identity, not by document digest or row.
export function syncPlans(p) {
  if (!p.agents || !p.automation) return
  const { controls } = checklistPlans(p)
  p.automation.checklistPlans = controls.size
  const pages = new Map(p.screens.filter((s) => s.pic && !s.error).map((s) => [s.id, s]))
  for (const f of p.features) {
    if (!f.planKey) continue
    const plan = controls.get(f.planKey)
    if (!plan) {
      if (!f.retired && f.status === 'build') {
        f.retired = true
        f.status = 'unknown'
        record(p, f, '체크리스트에서 제외됨 · 구현 확인 필요')
      }
      continue
    }
    controls.delete(f.planKey)
    const old = f.planSources[0]?.text
    f.planSources = plan.sources
    if (f.retired) {
      delete f.retired
      f.status = 'build'
    }
    if (old === plan.text || old !== f.condition) continue
    f.condition = plan.text
    f.destination = destination(plan)
    if (f.proof) f.status = 'stale'
    if (f.layout && f.status === 'build') {
      const page = p.screens.find((s) => s.id === f.screen)
      const next = layoutFor(
        { ...f, layout: { label: plan.label, kind: plan.kind } },
        page,
        occupiedFor(p, page, f.id),
      )
      if (patterns.between.test(plan.text) && !next.layout?.anchor) f.unplaced = true
      else {
        delete f.unplaced
        Object.assign(f, next)
      }
    }
    record(p, f, '체크리스트 요구사항 변경')
  }
  const added = [...controls.values()].filter((plan) => !p.features.some((f) => samePlan(plan, f)))
  if (added.length) attachPlans(p, pages, added, [], p.automation.provider)
}
