import { maxText, maxCount, pageLimits, patterns } from './limits.mjs'
import { heightOf } from './targets.mjs'
import { answerLapsed, builtInExample, sameCondition } from './condition-rules.mjs'
import { reviewIntent } from './review.mjs'
import { reviewChat } from './review-chat.mjs'
import { ObservationBook } from './observations.mjs'
import { stableJobs } from './impact.mjs'
import { ensureSpecs } from './specs.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {
  analyze,
  applyScan,
  expireEvidence,
  scopeOf,
  projectFrom,
  feature,
  proof,
  id,
  record,
  states,
  readText,
  safeName,
  hash,
  needsRecheck,
} from './analyze.mjs'
import { editMilestone } from './journey.mjs'
import { prepareModules } from './compiler.mjs'
import { restorePortable, savePortable } from './portable.mjs'
import { codeElements } from './code-elements.mjs'
import { screenPlans, saveScreenPlan } from './screen-plans.mjs'
import { planningDocuments } from './planning-documents.mjs'
import { startQueue, manageQueue, prepareQueue } from './orchestrator.mjs'
import {
  automate,
  rediscoverScenes,
  addScenes,
  findScenes,
  syncPlans,
  recheck,
  verifiedExample,
  holdTest,
  relinkTest,
  revision as projectRevision,
  picture,
} from './automation.mjs'
import { discover, discoveryKey, found } from './discovery.mjs'
import { startChecks } from './first-check.mjs'
import { addMismatch, mergeMismatches, resolveMismatch, syncMismatches } from './mismatch.mjs'
import { planLines } from './compare.mjs'
import { demoProject, decide, installRetry, demoCheck } from './demo.mjs'
import { approves, checksFor, converse, runChecks } from './chat.mjs'
import { hashOf, screenAddress, screenNamed, withoutHash } from './hash-routes.mjs'
import { addAskedScreens, addHashScreens } from './hash-screens.mjs'
import { changedBoxes, outcomeOf, unseenNote } from './outcome.mjs'
import { recordedEntry } from './chat-steps.mjs'
import { documentList, readPlaces, withoutMarks } from './places.mjs'
import { applyChanges, prepare, infer } from './agent.mjs'
import {
  cancelNote,
  changedFiles,
  ChangeBook,
  conditionsMoved,
  restoreState,
  undoes,
} from './changes.mjs'
import { checkServer, unreachable } from './reach.mjs'
import { applyRevisions, collectRevisions, undoRevisions } from './revisions.mjs'
import { applyRequested, removeRequested, reviewRequested } from './requested.mjs'
import { originOf } from './locations.mjs'
import { gitInfo } from './git.mjs'
import { label } from './providers.mjs'
import { describeImage, createImage, applyImage, removeDraft, retarget } from './images.mjs'

import {
  reviewed,
  sizes,
  applicableWeights,
  estimates,
  saveEffort,
  advance,
  completed,
  valuesOf,
  weightsOf,
  score,
  screenLeft,
  screenMade,
  unfinished,
} from './progress.mjs'
import {
  reportFor,
  recordImplementation,
  sourceRange,
  observedControl,
  citationFor,
  pin,
} from './evidence.mjs'
import { designData, prototypeFor } from './prototype.mjs'
import {
  selectionBox,
  layoutFor,
  occupiedFor,
  inside,
  reconcileControl,
  replaceGuesses,
  visual,
  renderedBox,
} from './layout.mjs'
import { save, load } from './store.mjs'
import { syncThread, editThread } from './threads.mjs'
const validIndex = (index) =>
  Array.isArray(index?.list) && (index.disconnected === undefined || Array.isArray(index.disconnected))
const validProject = (p) =>
  !!(
    p?.id &&
    p.root &&
    p.scan?.files &&
    Array.isArray(p.features) &&
    p.screens?.some?.((s) => s.id === p.selected)
  )
const trim = (x, n = 4000) =>
  String(x ?? '')
    .trim()
    .slice(0, n)
function row(arr, key) {
  const value = arr.find((r) => r.id === key)
  if (!value) throw Error('대상을 찾을 수 없어요. 다시 선택하세요.')
  return value
}
function screenOf(p, input) {
  const url = trim(input, 350) || '/'
  if (!screenAddress.test(url))
    throw Error('화면 경로는 / 로 시작하고 쿼리를 포함하지 않아야 해요. 예: /shop, /#/shop')
  const match = p.screens.find((s) => !s.scene && s.url === url)
  if (match) return match
  const s = {
    id: id(),
    title: trim(input, maxText.pageTitle),
    url,
    kind: 'web',
    file: '',
    w: 1280,
    h: 760,
  }
  // A route after '#' opens in the file of its page.
  const base = hashOf(url) && p.screens.find((x) => !x.scene && x.url === withoutHash(url))
  if (base) Object.assign(s, { kind: base.kind, file: base.file, w: base.w, h: base.h })
  p.screens.push(s)
  return s
}
function valuesFor(p, a) {
  const title = trim(a.title, maxText.title),
    condition = trim(a.condition, maxText.condition) || title
  if (!title) throw Error('기능 이름을 입력하세요.')
  const s = row(p.screens, a.screen)
  const box =
    Array.isArray(a.box) &&
    a.box.length === 4 &&
    a.box.every((x, i) => Number.isFinite(x) && x >= 0 && x <= (i % 2 ? pageLimits.lowest : 1))
      ? a.box
      : null
  return {
    title,
    condition,
    // The scan already bounds this set. A truncated list would keep a prior pass
    // current when a linked file outside the display limit changes.
    files: [
      ...new Set((a.files || []).filter((k) => safeName(k, true) && Object.hasOwn(p.scan.files, k))),
    ],
    screen: s.id,
    box,
    issues: states.slice(0, 5).filter((k) => a.issues?.includes(k) && k !== a.status),
    plan: trim(a.plan),
    check: trim(a.check, maxText.check),
    status: states.slice(0, 7).includes(a.status) ? a.status : 'unknown',
  }
}
function add(p, v) {
  const f = feature(valuesFor(p, v))
  p.features.push(f)
  p.focus = f.id
  p.selected = f.screen
  record(p, f, '이번 목표에 추가됨', { note: f.condition })
  return f
}
function select(p, sid, fid) {
  const screen = row(p.screens, sid)
  const selected = fid ? row(p.features, fid) : null
  if (selected && selected.screen !== sid && !selected.links?.some((link) => link.screen === sid))
    throw Error('선택한 화면에 연결된 조건을 선택하세요.')
  if (p.focus !== selected?.id || p.selected !== screen.id) delete p.reviewSession
  p.selected = screen.id
  p.focus = selected?.id ?? null
}
// A check made for a condition the change rewords is replaced by the one for its new wording.
function reword(checks = [], revisions) {
  for (const c of checks) {
    const revised = revisions.find((r) => r.id === c.id)
    if (revised) Object.assign(c, revised.after, c.revised)
  }
}
function activity(p, f, text, detail) {
  record(p, f, text, { note: detail })
  f.messages.push({ who: 'guide', text })
}
// Adds what an analysis found, and says how many features are new.
function registerFound(p) {
  if (!p.discovery?.items.length) return 0
  const { selected, focus } = p
  const rows = found(p)
  if (!p.goal && rows.length) {
    p.goal = trim(p.discovery.goal, maxText.goal) || p.name
    record(p, null, '목표 설정 · ' + p.goal)
  }
  for (const { q, old, pin, screen } of rows) {
    const target =
      old ||
      add(p, {
        title: q.title,
        condition: q.condition,
        check: q.check,
        screen: screen.id,
        files: screen.file ? [screen.file] : [],
        status: 'unknown',
        plan: q.reason,
      })
    if (pin) recordImplementation(p, target, pin)
  }
  Object.assign(p, { selected, focus })
  p.discovery.items = []
  return rows.filter((x) => !x.old).length
}
const appliedText = ({ query, repairing, revisions }) =>
  [
    repairing
      ? '검사에서 찾은 문제를 고쳐 저장했어요.'
      : query
        ? '요청한 변경을 저장했어요. “되돌려줘”라고 하면 이전 코드로 돌아가요.'
        : '검토한 변경안을 적용했어요.',
    ...(query && revisions.length
      ? ['새 동작에 맞춰 바꾼 완료 조건', ...revisions.map((r) => '· ' + r.after.condition)]
      : []),
  ].join('\n')
export class Projects {
  constructor(folder, example, preview, progress, connections = { provider: 'codex' }) {
    this.folder = folder
    this.observations = new ObservationBook(folder)
    this.changes = new ChangeBook(folder)
    this.example = example
    this.preview = preview
    this.progress = progress
    this.connections = connections
    this.index = path.join(folder, 'index.json')
    this.all = { list: [] }
    this.threadChanges = new Map()
    this.proposals = new Map()
    // Proposals the user applied, discarded or asked to replace. Any other loss is explained.
    this.closed = new Set()
    this.madeFor = new WeakMap()
    this.forecasts = new WeakMap()
    this.chatChecks = new WeakMap()
    this.revisions = new WeakMap()
    this.requested = new WeakMap()
    this.drawings = new WeakMap()
    this.edits = new WeakMap()
    this.outcomes = new WeakMap()
    this.renderRevisions = new WeakMap()
  }
  file(key) {
    if (!patterns.id.test(key)) throw Error('저장된 프로젝트를 확인할 수 없어요.')
    return path.join(this.folder, key + '.json')
  }
  view() {
    const scan = this.p.scan
    if (!this.renderRevisions.has(scan)) this.renderRevisions.set(scan, projectRevision(this.p))
    return {
      p: this.p,
      codeElements: codeElements(
        this.p,
        this.p.screens.find((s) => s.id === this.p.selected),
      ),
      screenPlans: screenPlans(
        this.p,
        this.p.screens.find((s) => s.id === this.p.selected),
      ),
      renderRevision: this.renderRevisions.get(scan),
      observations: this.observations.view(this.p),
      list: this.all.list,
      // Two records of one folder have to be told apart, so each comes with when it was left.
      disconnected: this.all.disconnected || [],
      report: reportFor(this.p),
      example: this.shownScene(),
      made: this.madeView(),
      applied: this.changes.latest(this.p.id),
      ...this.review(this.p.focus),
    }
  }
  // The screen a change was applied to, for as long as the code is what the change left.
  madeScene() {
    const f = this.p.features.find((x) => x.id === this.p.focus)
    const scan = this.p.scan
    if (!f?.made || f.screen !== this.p.selected || f.made.screen !== f.screen) return null
    if (!this.renderRevisions.has(scan)) this.renderRevisions.set(scan, projectRevision(this.p))
    return f.made.revision === this.renderRevisions.get(scan) ? f.made : null
  }
  madeView() {
    const made = this.madeScene()
    return made && { screen: made.screen, boxes: made.boxes, pressed: made.pressed }
  }
  // The scene to show in place of the page: a proven one, or the state the new part shows in.
  shownScene() {
    const proven = verifiedExample(this.p)
    const made = !proven && this.madeScene()
    const page = made && this.p.screens.find((s) => s.id === made.screen)
    if (!made?.pic || !page?.pic || page.error || page.outdated) return proven
    return { ...page, pic: made.pic, steps: made.steps, example: this.p.focus, made: true }
  }
  // The page with a proposal on it, made once for a proposal and the files around it.
  outcome(focus, diffKey) {
    const { p } = this
    const key = this.openProposal(focus)
    const f = p.features.find((x) => x.id === key)
    const changes = this.proposals.get(key)
    if (!f || !changes || (diffKey !== undefined && this.review(key).diffKey !== diffKey)) return null
    const known = this.outcomes.get(changes)
    if (known?.scan === p.scan && known.screen === f.screen) return known.made
    const made = outcomeOf(p, f, changes, {
      preview: this.preview,
      checks: [...(this.chatChecks.get(changes) || []), ...(this.requested.get(changes) || [])],
    })
    // A failure is told to whoever asks. Without a reader it must not end the app.
    made.catch(() => {})
    this.outcomes.set(changes, { scan: p.scan, screen: f.screen, made })
    return made
  }
  // The wording a proposal was made for, kept from the first time it is seen.
  conditionOf(key, changes) {
    const f = this.p.features.find((x) => x.id === key)
    if (f && !this.madeFor.has(changes))
      this.madeFor.set(changes, { condition: f.condition, check: f.check })
    return this.madeFor.get(changes) || {}
  }
  // The proposal this conversation waits on. Looking at another page or condition does not put it
  // away. Work started there afterwards does, and then it stays with its own condition.
  openProposal(focus) {
    if (this.proposals.has(focus)) return focus
    const { p } = this
    const key = [...this.proposals.keys()].at(-1)
    const f = p.features.find((x) => x.id === key)
    if (!f) return undefined
    const asked = (owner) => owner.messages?.findLast((m) => m.who === 'user' && m.order)?.order ?? 0
    const other = p.features.find((x) => x.id === focus)
    const page = p.screens.find((s) => s.id === p.selected)
    const begun = other ? unfinished(other) && other : page?.chatDraft && page
    return begun && asked(begun) > asked(f) ? undefined : key
  }
  closeProposal(key) {
    this.proposals.delete(key)
    this.closed.add(key)
  }
  // Every way a proposal can go away passes through here: a changed file, also while the app
  // was closed, an edited condition, another AI or an operation that replaced the plan.
  explainDropped(reason) {
    const p = this.p
    // A checklist edited on disk can reword the condition a proposal was made for.
    const stale = (key, changes) =>
      changedFiles(p.root, changes).length > 0 ||
      !sameCondition(p.features.find((f) => f.id === key) || {}, this.conditionOf(key, changes)) ||
      conditionsMoved(p, {
        checks: this.chatChecks.get(changes),
        revisions: this.revisions.get(changes),
      })
    for (const [key, changes] of this.proposals) if (stale(key, changes)) this.proposals.delete(key)
    for (const entries of this.threadChanges.values())
      for (const [key, entry] of entries) if (stale(key, entry.changes)) entries.delete(key)
    for (const entry of this.changes.dropped(p.id, this.pendingChanges())) {
      const f = p.features.find((x) => x.id === entry.feature)
      const active = entry.thread === p.activeThread
      const other = p.threads?.find((t) => t.id === entry.thread)?.saved
      if (!f || (active && this.closed.has(entry.feature)) || (!active && !other)) continue
      const messages = active ? f.messages : (other.messages[f.id] ??= [])
      messages.push({ who: 'guide', text: cancelNote(p, entry, reason) })
    }
    this.closed.clear()
  }
  // The proposals were written by the AI in use, which is about to be another one.
  cancelProposals(reason) {
    this.threadChanges.clear()
    this.proposals.clear()
    return this.persist(reason)
  }
  // Retain the local record by id so a folder or Git reconnect can resume it.
  // Only connected projects are visible to the renderer and eligible at boot.
  get knownProjects() {
    return this.all.list.concat(this.all.disconnected || [])
  }
  saveIndex(index) {
    save(this.index, index, validIndex)
    this.all = index
  }
  disconnect(id) {
    const project = row(this.all.list, id)
    if (project.demo) throw Error('기본 예제는 연결한 프로젝트가 아니에요.')
    const list = this.all.list.filter((m) => m.id !== id)
    const next = {
      list,
      disconnected: [{ ...project, detached: Date.now() }, ...(this.all.disconnected || [])],
    }
    // Load the replacement before committing the removal. A failed load leaves the list intact.
    if (this.p.id === id) return this.open(list[0]?.id, next)
    this.saveIndex(next)
    return this.view()
  }
  persist(reason, index = this.all) {
    const p = this.p
    if (!p.offline) this.explainDropped(reason)
    if (!p.offline && !p.codeOnly) addHashScreens(p)
    syncThread(p)
    if (!p.offline) {
      expireEvidence(p)
      syncMismatches(p)
    }
    savePortable(p)
    save(this.file(p.id), p, validProject)
    // A folder that is out of reach says nothing about its files.
    if (!p.offline) this.changes.savePending(p.id, this.pendingChanges())
    const disconnected = index.disconnected?.filter((m) => m.id !== p.id)
    this.saveIndex({
      ...(disconnected?.length && { disconnected }),
      list: [
        { id: p.id, root: p.root, name: p.name, demo: p.demo, git: p.git },
        ...index.list.filter((t) => t.id !== p.id && (!p.demo || !t.demo)),
      ],
    })
    return this.view()
  }
  pendingChanges() {
    const p = this.p
    const rows = (thread, entries) =>
      [...entries].flatMap(([key, { changes, revision }]) => {
        const f = p.features.find((x) => x.id === key)
        return f
          ? [
              {
                thread,
                feature: key,
                revision,
                ...this.conditionOf(key, changes),
                changes,
                forecast: this.forecasts.get(changes),
                checks: this.chatChecks.get(changes),
                revisions: this.revisions.get(changes),
                requested: this.requested.get(changes),
                drawings: [...(this.drawings.get(changes) || [])],
              },
            ]
          : []
      })
    return [
      ...rows(
        p.activeThread,
        [...this.proposals].map(([key, changes]) => [key, { changes }]),
      ),
      ...[...this.threadChanges].flatMap(([thread, entries]) => rows(thread, entries)),
    ]
  }
  restoreChanges() {
    for (const {
      thread,
      feature,
      revision,
      condition,
      check,
      changes,
      forecast,
      checks,
      revisions,
      requested,
      drawings,
    } of this.changes.pending(this.p)) {
      this.madeFor.set(changes, { condition, check })
      if (forecast) this.forecasts.set(changes, forecast)
      if (checks) this.chatChecks.set(changes, checks)
      if (revisions) this.revisions.set(changes, revisions)
      if (requested) this.requested.set(changes, requested)
      if (drawings?.length) this.drawings.set(changes, new Map(drawings))
      if (thread === this.p.activeThread) this.proposals.set(feature, changes)
      else {
        if (!this.threadChanges.has(thread)) this.threadChanges.set(thread, new Map())
        this.threadChanges.get(thread).set(feature, { changes, revision })
      }
    }
  }
  // Older workspaces can have a compiled entry but no capture at all. Recover
  // it once, without leaving an active condition, draft or saved scene.
  async recoverCanvas(p) {
    if (p.origin || p.automation || p.pendingSetup || p.screens.some((s) => s.pic)) return
    const entry = p.screens.find((s) => !s.scene && s.file === 'index.html' && s.kind === 'html')
    if (!entry || !['Vite', 'React', 'Vue'].includes(p.scan.framework)) return
    const selected = p.screens.find((s) => s.id === p.selected)
    const legacy =
      entry.title === 'Sideflow' &&
      p.scan.screens.some((s) => s.file === entry.file && s.title === 'Aide')
    if (legacy) entry.title = 'Aide'
    if (selected !== entry && (!legacy || p.focus || selected?.chatDraft || selected?.scene)) return
    try {
      await this.preview.capture(p, entry)
      delete entry.error
      if (selected !== entry) select(p, entry.id)
    } catch (error) {
      entry.error = error.message
    }
  }
  async open(key, index = this.all) {
    const meta = key ? row(this.knownProjects, key) : null
    let registered = 0
    if (!meta) this.p = await demoProject(this.folder, this.example, this.preview)
    else {
      const { value: p, recovered } = load(
        this.file(key),
        (v) => validProject(v) && v.id === key && v.root === meta.root,
      )
      delete p.reviewSession
      p.recovered = recovered || this.indexRecovered
      this.indexRecovered = false
      let changed = 0
      this.progress('프로젝트 파일을 읽고 있어요')
      try {
        const scan = await analyze(p.root)
        changed = applyScan(p, scan, stableJobs(p, scan))
        if (!p.demo) p.git = await gitInfo(p.root)
        p.offline = false
        ensureSpecs(p)
      } catch {
        p.offline = true
      }
      if (!p.offline && !p.demo && !p.codeOnly) {
        this.progress('화면을 준비하고 있어요')
        await prepareModules(p, projectRevision(p))
        await checkServer(p)
        await this.recoverCanvas(p)
      }
      // Proposals an earlier version left for a review are part of the project now.
      if (!p.offline) registered = registerFound(p)
      // The workspace opens with the last results. The first scan repeats what is out of date.
      // A first check that was cut short goes on in the background instead.
      this.unchecked =
        !p.offline &&
        (changed > 0 ||
          (!!p.automation &&
            !p.automation.checking &&
            !p.codeOnly &&
            (p.automation.revision !== projectRevision(p) || p.features.some((f) => f.recheck))) ||
          p.screens.some((s) => s.outdated && !s.error))
      replaceGuesses(p)
      for (const f of p.features) {
        if (f.planSources && f.layout && visual(f) && !f.prototype)
          f.prototype = prototypeFor({
            ...f.layout,
            type: f.layout.anchor ? 'menu' : f.layout.kind,
            text: f.condition,
          })
      }
      if (!p.offline && p.agents && this.unchecked && p.automation) p.agents.awaitScan = true
      else if (!p.offline && p.agents) {
        delete p.agents.awaitScan
        syncPlans(p)
        prepareQueue(p)
      }
      this.p = p
    }
    this.threadChanges.clear()
    this.proposals.clear()
    if (!this.p.offline) this.restoreChanges()
    this.observations.open(this.p)
    const reconnect = index.disconnected?.some((item) => item.id === key)
    const result = { ...this.persist(undefined, index), ...(registered && { found: registered }) }
    if (!reconnect) return result
    // The folder may have more records. The newest one is open, and the page lists the others.
    const others = result.disconnected.filter((item) => item.root === this.p.root).length
    return { ...result, reconnected: true, others }
  }
  // `force` repeats every check. Otherwise only what the changed files can affect is repeated.
  async refresh(capture = false, signal, force = capture) {
    const p = this.p
    this.unchecked = false
    const changed = await this.refreshProject(capture, signal, force)
    if (p.codeOnly) return changed
    const replayed = await this.observations.recheck(p, this.preview, signal, this.progress)
    return changed || Number(replayed)
  }
  async refreshProject(capture, signal, force) {
    const p = this.p
    const scan = await analyze(p.root)
    const changed = applyScan(p, scan, stableJobs(p, scan))
    if (!p.demo) p.git = await gitInfo(p.root)
    if (p.offline) {
      p.offline = false
      this.restoreChanges()
    }
    ensureSpecs(p)
    if (p.codeOnly) return changed
    // A stopped server must not turn saved screens and results into failures.
    if (!(await checkServer(p, signal))) return changed
    if (p.automation) {
      // The first check goes on in the background, with these files from the start if any changed.
      const { checking } = p.automation
      const checked =
        !checking && (await recheck(p, this.preview, { progress: this.progress, signal }, force))
      if (p.agents && (checked || changed || p.agents.awaitScan)) {
        delete p.agents.awaitScan
        syncPlans(p)
        prepareQueue(p)
        if (!checking || !capture) return changed || 1
      }
      if (checked) return changed || 1
      if (!capture) return changed
    }
    if (!p.demo && (!p.automation || p.automation.checking)) await prepareModules(p, projectRevision(p))
    if (capture) {
      const s = row(p.screens, p.selected)
      if ((!s.scene || s.outdated) && (s.kind === 'html' || p.origin)) {
        try {
          await this.preview.capture(p, s, signal)
          delete s.error
        } catch (e) {
          if (signal?.aborted) throw e
          s.error = e.message
          if (s.pic) s.outdated = true
        }
      }
    }
    return changed
  }
  review(focus) {
    const key = this.openProposal(focus)
    const fileChanges = this.proposals.get(key)
    const forecast = this.forecasts.get(fileChanges)
    const revisions = this.revisions.get(fileChanges)
    const requested = reviewRequested(this.requested.get(fileChanges), this.chatChecks.get(fileChanges))
    return {
      fileChanges,
      proposedFor: key ?? null,
      forecast,
      revisions,
      requested,
      diffKey: fileChanges ? hash(JSON.stringify([fileChanges, forecast, revisions, requested])) : null,
    }
  }
  async updated(f, changes, label, signal) {
    const p = this.p
    const s = row(p.screens, p.selected)
    const before = s.pic,
      old = before?.src,
      knownBefore = !!before?.nodes && !s.outdated && !s.error
    const edited = changes.map((c) => c.file)
    f.files = Array.from(new Set([...f.files, ...edited]))
    const forecast = this.forecasts.get(changes)
    if (forecast) Object.assign(f, reviewed(f, forecast))
    else advance(f, f.issues?.shift() || 'check')
    p.focus = f.id
    this.progress('코드를 저장했어요 · 화면을 갱신하고 있어요')
    const { progress } = this
    this.progress = (text) => progress('코드를 저장했어요 · ' + text)
    try {
      await this.refresh(true, signal, false)
    } finally {
      this.progress = progress
    }
    if (this.chatChecks.has(changes)) screenMade(f)
    const control = reconcileControl(f, s, before)
    let evidence = knownBefore ? observedControl(p, f, s, control) : undefined
    if (
      p.demo &&
      f === p.features[1] &&
      edited.includes('retry.js') &&
      s.pic?.nodes?.some((n) => n.key === '#retry') &&
      !s.error &&
      !s.outdated
    ) {
      const info = sourceRange(p, { file: 'retry.js', start: 1, end: 6 })
      evidence = pin(p, f, {
        kind: 'code',
        file: info.file,
        start: info.start,
        end: info.end,
        digest: info.digest,
        method: '예제 코드와 실행 화면',
        note: '재시도 링크가 생성되어 주문 정보와 함께 연결됩니다.',
        screen: s.id,
        box: f.box,
        src: s.pic.src,
      })
    }
    delete f.suggestion
    if (!evidence)
      for (const c of changes) {
        if (!c.after || !p.scan.files[c.file]) continue
        const lines = c.after.split('\n')
        const prior = new Set((c.before || '').split('\n'))
        const quote = lines.find((l) => l.trim().length >= 6 && !prior.has(l))
        const candidate = citationFor(p, { file: c.file, quote }, '적용된 변경안')
        if (candidate) {
          f.suggestion = candidate
          break
        }
      }
    record(p, f, label, {
      ...(control && { observedBox: control }),
      ...(evidence && { evidence: { ...evidence } }),
      files: edited,
      ...(forecast && {
        progress: { values: valuesOf(f), weights: weightsOf(f) },
        note: forecast.reason,
      }),
      before: old,
      after: s.error ? undefined : s.pic?.src,
    })
    f.messages.push({
      who: 'guide',
      text:
        '변경 사항을 적용했어요. ' +
        (s.error ? '미리보기를 다시 연결하고 동작을 확인하세요.' : '이제 실제 동작을 확인해 보세요.'),
      links: [{ kind: 'condition', id: f.id }],
    })
  }
  // Links the other conditions of an applied change to its files and checks all of them.
  async checkApplied({ f, changes, checks, requested, earlier, signal, said }) {
    if (!checks) return []
    const { p } = this
    checks.push(...requested.added)
    // What passed before and is open again because of this change is pressed once more.
    const edited = new Set(changes.map((c) => c.file))
    const again = p.features
      .filter(
        (v) =>
          v.chatCheck &&
          v.status !== 'verified' &&
          (earlier.settled.has(v.id) ||
            (v.chatCheck.observed && v.files.some((file) => edited.has(file)))),
      )
      .filter((v) => !checks.some((c) => c.id === v.id) && sameCondition(v, v.chatCheck))
    checks.push(...again.slice(0, 12).map((v) => ({ ...v.chatCheck, id: v.id, regress: true })))
    for (const c of checks) {
      const v = p.features.find((x) => x.id === c.id)
      if (!v || v === f || c.regress || (!c.resolved && v.chatGroup !== f.chatGroup)) continue
      v.files = [...new Set([...v.files, ...changes.map((c) => c.file)])]
      if (unfinished(v)) advance(v, 'check')
      screenMade(v)
      record(p, v, c.resolved ? '함께 구현한 변경안 적용' : '같은 기획의 변경안 적용', {
        files: changes.map((c) => c.file),
      })
    }
    // The check results below list every condition of this change.
    delete f.messages.at(-1).links
    f.messages.at(-1).text = said
    this.persist()
    return runChecks(this, checks, signal, f.messages, true, requested.list, earlier)
  }
  // Moves the planned area to what the change made. The place is part of what a result was
  // recorded for, so it moves before the checks and never under evidence that still counts.
  placeApplied(f, before) {
    const page = this.p.screens.find((s) => s.id === f.screen)
    if (before?.imported) return
    if (!before?.nodes || !page?.pic || page.error || page.outdated || renderedBox(f, page.pic)) return
    if (f.implementation && !f.implementation.expired) return
    const [box] = changedBoxes(before, page.pic)
    if (box) f.box = box
  }
  // Shows the screen the change made, with what is new on it.
  async settleScene(f, before, changes, checks, signal) {
    const { p } = this
    const page = p.screens.find((s) => s.id === f.screen)
    if (!page?.pic || page.error || page.outdated || !p.features.includes(f)) return
    const seen = before?.imported ? [] : changedBoxes(before, page.pic)
    // Something that opens only after a press is shown in that state. The files are already
    // written, so the page before the change is the one that is made again from memory.
    const outcome =
      (!seen.length || recordedEntry(page).length || checks?.some((c) => c.test?.steps?.length)) &&
      before?.nodes &&
      this.preview?.probe
        ? await outcomeOf(p, f, changes, { preview: this.preview, checks, applied: true, signal }).catch(
            () => null,
          )
        : null
    if (signal?.aborted) return
    if (outcome?.compared && !outcome.boxes.length)
      f.messages.push({ who: 'guide', text: unseenNote(outcome) })
    const opened = outcome?.pressed.length && outcome.boxes.length ? outcome : null
    const boxes = opened ? opened.boxes : before?.nodes ? seen : []
    f.made = {
      screen: page.id,
      revision: projectRevision(p),
      boxes,
      ...(opened && { pic: opened.pic, steps: opened.steps, pressed: opened.pressed }),
    }
  }
  // Writes the proposal this conversation waits on, checks it and shows the result.
  // `query` is the request it was made for, when it is applied right away.
  async applyProposal(p, a, signal, { consent, query, repairing } = {}) {
    const f = p.features.find((v) => v.id === this.openProposal(p.focus))
    const changes = this.proposals.get(f?.id)
    if (!changes || a.diffKey !== this.review(f.id).diffKey) throw Error('변경안을 다시 요청하세요.')
    const checks = this.chatChecks.get(changes)
    const keep = a.keepConditions === true
    const revisions = keep ? [] : this.revisions.get(changes) || []
    if (conditionsMoved(p, { checks, revisions })) {
      this.persist()
      throw Error('완료 조건이 바뀌었어요. 구현을 다시 요청하세요.')
    }
    const view = p.screens.find((s) => s.id === f.screen)
    const shown = view?.outdated || view?.error ? null : view?.pic
    const screenBefore = new Map(
      p.screens
        .filter((s) => s.pic && !s.outdated && !s.error && !s.scene && !s.pic.imported)
        .map((s) => [s.id, s.pic]),
    )
    const errors = query ? await this.errorsOn(p, view, signal) : []
    this.progress(query ? '변경한 코드를 저장하고 있어요' : '검토한 코드를 저장하고 있어요')
    const settled = new Set(p.features.filter((v) => v.status === 'verified').map((v) => v.id))
    const backup = this.changes.remember(
      p.id,
      f,
      changes,
      revisions,
      p.features.filter((v) => v !== f && checks?.some((c) => c.id === v.id)),
      p.features.filter((v) => v.proof && v.files.some((k) => changes.some((c) => c.file === k))),
      p.root,
    )
    try {
      applyChanges(p.root, changes)
    } catch (error) {
      this.changes.forget(p.id, backup)
      // The chat says so as well, before the proposal stops being offered.
      if (changedFiles(p.root, changes).length) this.persist()
      throw error
    }
    if (consent) f.messages.push({ who: 'user', text: consent })
    this.closeProposal(f.id)
    if (p.focus !== f.id) select(p, f.screen, f.id)
    applyRevisions(p, revisions)
    reword(checks, revisions)
    const requested = applyRequested(p, this.requested.get(changes), changes, keep)
    const earlier = { changes, settled, pictures: this.drawings.get(changes), screenBefore }
    this.changes.added(p.id, backup, requested.added)
    // The files are written by now. Whatever ends the check, the conditions and the undo have
    // to say so.
    try {
      await this.updated(f, changes, label(this.connections.provider) + ' 변경안 적용', signal)
      if (query) await this.followRoute(f, [...checks, ...requested.added], query, changes, signal)
      this.placeApplied(f, shown)
      const failed = await this.checkApplied({
        f,
        changes,
        checks,
        requested,
        earlier,
        signal,
        said: appliedText({ query, repairing, revisions }),
      })
      await this.settleScene(f, shown, changes, checks, signal)
      const broken = query ? await this.newErrors(p, f, errors, signal) : []
      if (broken.length)
        f.messages.push({
          who: 'guide',
          text: '화면을 여는 동안 코드 오류가 났어요.\n' + broken.map((x) => '× ' + x).join('\n'),
        })
      if (query && (failed.length || broken.length) && !signal?.aborted) {
        if (repairing) this.tellLeft(f, failed, broken)
        else await this.repair(f, { failed, broken, checks, requested, query, signal })
      }
    } catch (error) {
      try {
        applyScan(p, await analyze(p.root))
      } catch {
        /* The conditions of this change are open already. */
      }
      for (const v of p.features)
        if (v.status === 'verified' && v.files.some((k) => changes.some((c) => c.file === k)))
          needsRecheck(v)
      f.messages.push({
        who: 'guide',
        text:
          '코드는 저장했지만 검사를 끝내지 못했어요. ' +
          (signal?.aborted ? '요청을 중지했어요. ' : error.message + ' ') +
          '다시 검증하거나 적용 전으로 되돌릴 수 있어요.',
        links: [{ kind: 'condition', id: f.id }],
      })
    } finally {
      this.changes.settle(p, backup)
    }
  }
  // Applies what was just asked for. A file that changed meanwhile is read again, so the request
  // does not have to be repeated.
  async applyNow(p, query, signal, extra) {
    const key = this.openProposal(p.focus)
    const f = p.features.find((v) => v.id === key)
    let changes = this.proposals.get(key)
    try {
      if (changedFiles(p.root, changes).length) {
        const next = prepare(p.root, this.edits.get(changes))
        for (const kept of [
          this.chatChecks,
          this.revisions,
          this.requested,
          this.drawings,
          this.madeFor,
        ])
          if (kept.has(changes)) kept.set(next, kept.get(changes))
        this.proposals.set(key, (changes = next))
      }
      await this.applyProposal(p, { diffKey: this.review(key).diffKey }, signal, { query })
      extra.chatAction = 'applied'
    } catch (error) {
      if (this.proposals.get(key) === changes) this.closeProposal(key)
      f.messages.push({ who: 'error', text: '변경을 저장하지 못했어요. ' + error.message })
    }
  }
  // The screen a message names is opened before the request is read.
  async goToNamed(p, f, query, signal) {
    const page = screenNamed(p, query)
    const now = p.screens.find((s) => s.id === p.selected)
    if (!page || page.url === now.url || this.proposals.size) return f
    p.selected = page.id
    p.focus = null
    if (!page.pic || page.outdated)
      try {
        await this.preview.capture(p, page, signal)
        delete page.error
      } catch (error) {
        if (signal?.aborted) throw error
        page.error = error.message
      }
    return undefined
  }
  // A new screen is where its own conditions belong, once the change has made it.
  async followRoute(f, checks, query, changes, signal) {
    const { p } = this
    addHashScreens(p)
    addAskedScreens(p, query, changes)
    const page = screenNamed(p, query)
    const from = f.screen
    const now = p.screens.find((s) => s.id === from)
    if (!page || page === now || page.url === now?.url) return
    for (const v of p.features)
      if (v === f || checks.some((c) => c.id === v.id && v.screen === from && !v.proof)) {
        v.screen = page.id
        v.box = null
      }
    select(p, page.id, f.id)
    if (page.pic && !page.outdated && !page.error) return
    try {
      await this.preview.capture(p, page, signal)
      delete page.error
    } catch (error) {
      if (signal?.aborted) throw error
      page.error = error.message
    }
  }
  // What the code of a page fails at while it opens.
  async errorsOn(p, page, signal) {
    if (!this.preview?.probe || p.origin || p.offline || page?.kind !== 'html') return []
    const base = page.auto ? p.screens.find((s) => s.id === page.auto.base) || page : page
    try {
      return (await this.preview.probe(p, base, page.steps || [], signal)).errors || []
    } catch (error) {
      if (signal?.aborted) throw error
      return error.errors?.length ? error.errors : ['화면이 열리지 않아요. ' + error.message]
    }
  }
  async newErrors(p, f, before, signal) {
    const plain = (text) => text.replace(/ \d+행$/, '')
    const known = before.map(plain)
    const page = p.screens.find((s) => s.id === f.screen)
    return (await this.errorsOn(p, page, signal)).filter((x) => !known.includes(plain(x)))
  }
  tellLeft(f, failed, broken, tried = true) {
    const titles = failed.map(({ id, note }) => {
      const v = this.p.features.find((x) => x.id === id)
      return '× ' + (v ? v.title + ' · ' : '') + note
    })
    f.messages.push({
      who: 'guide',
      text:
        (tried
          ? '자동으로 한 번 고쳤지만 아직 남은 문제가 있어요.\n'
          : '자동으로 고칠 곳을 찾지 못했어요. 남은 문제예요.\n') +
        [...titles, ...broken.map((x) => '× ' + x)].join('\n') +
        '\n실행 화면에서 이 동작을 확인한 뒤 어떻게 보여야 하는지 알려 주거나, 되돌려 달라고 말해 주세요.',
    })
  }
  // A change whose own check failed is corrected once without being asked. It never loosens the
  // conditions, and what is left after it is told.
  async repair(f, { failed, broken, checks, requested, query, signal }) {
    const { p } = this
    this.progress('검사에서 찾은 문제를 고치고 있어요')
    const lines = [
      ...failed.map(({ id, note }) => {
        const v = p.features.find((x) => x.id === id)
        return '조건 ' + (p.features.indexOf(v) + 1) + ' “' + v.condition + '” 실패: ' + note
      }),
      ...broken.map((x) => '코드 오류: ' + x),
    ]
    let out
    let problem
    try {
      out = await infer({
        provider: this.connections.provider,
        model: this.connections.model || '',
        where: { docs: [], recent: this.changes.recent(p.id) },
        p,
        mode: 'chat',
        query:
          '방금 적용한 변경을 앱이 실제로 실행해 다음 문제를 찾았습니다.\n' +
          lines.join('\n') +
          '\n원래 요청: ' +
          query +
          '\n실제 코드에서 원인을 찾아 implement로 고치세요. hold=false입니다. 완료 조건이나 테스트의 기대값을 낮추지 말고 requested, revisions, resolves, agreements는 빈 배열로 두세요. 코드는 맞고 검사의 조작이나 문구가 실제 화면과 달랐다면 edits 없이 verify로 tests만 바로잡으세요.',
        f,
        data: this.folder,
        signal,
        progress: this.progress,
      })
      if (out.action === 'implement' && out.edits.length) {
        const changes = prepare(p.root, out.edits)
        const features = checks.map((c) => p.features.find((v) => v.id === c.id)).filter(Boolean)
        const named = checksFor(p, features, out.tests, false, out.units, out.pictures)
        this.chatChecks.set(
          changes,
          named.map((c) => {
            const old = checks.find((x) => x.id === c.id)
            return {
              ...c,
              test: c.test || old.test,
              units: c.units.length ? c.units : old.units,
              resolved: true,
            }
          }),
        )
        this.requested.set(
          changes,
          (requested.list || []).map((r) => ({ ...r, kind: r.id ? 'existing' : 'none' })),
        )
        this.edits.set(changes, out.edits)
        this.proposals.set(f.id, changes)
        const { diffKey } = this.review(f.id)
        await this.applyProposal(p, { diffKey }, signal, { query, repairing: true })
        this.changes.join(p.id)
        return
      }
      if (out.tests.length || out.units.length) {
        const features = failed.map(({ id }) => p.features.find((v) => v.id === id)).filter(Boolean)
        // What failed on the screen passes only on the screen. A unit test alone never replaces it.
        const named = checksFor(p, features, out.tests, false, out.units, out.pictures).filter(
          (c) => c.test || !checks.find((x) => x.id === c.id)?.test,
        )
        const kept = failed.filter(({ id }) => !named.some((c) => c.id === id))
        if (named.length) failed = [...kept, ...(await runChecks(this, named, signal, f.messages))]
      }
    } catch (error) {
      if (signal?.aborted) throw error
      problem = error.message
    }
    if (!failed.length && !broken.length) return
    if (problem) f.messages.push({ who: 'guide', text: '자동으로 고치지 못했어요. ' + problem })
    else this.tellLeft(f, failed, broken, false)
  }
  async ai(p, f, a, signal) {
    const provider = this.connections.provider
    const name = label(provider)
    if (a.provider !== undefined && a.provider !== provider)
      throw Error('사용할 AI가 변경됐어요. 다시 시도하세요.')
    const mode = a.mode,
      query = trim(a.text, maxText.message)
    if (
      mode === 'prototype' &&
      (!f?.prototype ||
        a.feature !== f.id ||
        a.version !== f.version ||
        !visual(f) ||
        renderedBox(f, row(p.screens, f.screen).pic))
    )
      throw Error('시안이 변경됐어요. 다시 열어 주세요.')
    if (!['chat', 'ask', 'plan', 'edit', 'assess', 'prototype'].includes(mode) || !query)
      throw Error('메시지를 입력하세요.')
    if (!f && ['edit', 'assess'].includes(mode))
      throw Error('구현할 완료 조건을 먼저 선택하거나 추가하세요.')
    // Several elements named in one message arrive as lists of the same length, in the order
    // they stand in the sentence. Anything else is read as the single selection it was before.
    // The sentence is short enough to bound them. This only keeps a forged request small.
    const list = (v) => (Array.isArray(v) ? v.slice(0, maxCount.mentions) : [])
    // Without a picked element, the address in the message says which screen it is about.
    if (mode === 'chat' && !trim(a.selection)) f = await this.goToNamed(p, f, query, signal)
    const names = list(a.selections).map((v) => trim(v, 150))
    const boxes = list(a.areas)
    const bottom = heightOf(row(p.screens, p.selected).pic)
    const marks = list(a.mentions).map((v) => trim(v, maxText.mark))
    const many =
      names.length > 1 &&
      names.length === boxes.length &&
      names.every(Boolean) &&
      boxes.every((box) => selectionBox(box, bottom))
    const selection = many ? names : trim(a.selection, 150)
    const picked = many ? trim(names.join(' · '), maxText.selection) : selection
    if (mode === 'edit') this.closeProposal(f.id)
    // Saved projects from earlier versions have no offscreen inventory.
    if (mode === 'chat' && !p.origin && this.preview?.probe) {
      for (const page of new Set([row(p.screens, p.selected), p.screens[0]])) {
        if (!page.pic || page.pic.shell?.collections || page.scene || page.kind !== 'html') continue
        try {
          const meta = await this.preview.probe(p, page, [], signal)
          if (meta.shell?.collections) (page.pic.shell ??= {}).collections = meta.shell.collections
        } catch {
          if (signal.aborted) throw Error('요청을 중지했어요.')
        }
      }
    }
    const model = this.connections.model || ''
    // Only requests sent from the chat composer opt into priority usage.
    const fast = a.fast === true
    if (a.fast !== undefined && a.fast !== Boolean(this.connections.fast))
      throw Error('패스트 모드 설정이 변경됐어요. 연결을 다시 확인하세요.')
    // Numbers in the reply refer to this list, so it is read once for the question and the answer.
    const docs = ['chat', 'ask', 'edit'].includes(mode) ? documentList(planningDocuments(p)) : []
    const ask = (text) =>
      infer({
        provider,
        model,
        fast,
        where: { docs, recent: this.changes.recent(p.id) },
        p,
        mode,
        query: text,
        f,
        selection,
        area: many ? boxes : selectionBox(a.area, bottom) ? a.area : undefined,
        mentions: many && marks.length === names.length ? marks : undefined,
        data: this.folder,
        signal,
        progress: this.progress,
      })
    let out = await ask(query)
    if (signal.aborted) throw Error('요청을 중지했어요.')
    // Rebuild a rejected batch from the latest source before registering conditions or writing.
    const unusable = (made) => {
      if (!['chat', 'edit'].includes(mode) || !made.edits?.length) return
      if (mode === 'chat' && made.action !== 'implement') return
      try {
        prepare(p.root, made.edits)
      } catch (error) {
        return error
      }
    }
    let wrong = unusable(out)
    for (let attempt = 0; wrong?.retry && attempt < 2; attempt++) {
      this.progress('변경안을 다시 정리하고 있어요')
      out = await ask(
        query +
          '\n\n[앱 안내] 방금 만든 변경안은 다음 이유로 쓰지 못했습니다: ' +
          wrong.message +
          (wrong.editHint ? '\n위치 검사 결과: ' + JSON.stringify(wrong.editHint) : '') +
          '\n관련 파일의 최신 원문을 다시 읽으세요. 같은 파일의 여러 변경이 서로의 찾을 문장을 바꾸면 해당 함수나 이어진 구간을 한 번만 교체하세요. 각 find가 그 변경 직전 문자열에 정확히 한 번 나오는지 확인하고, 기존 합의와 검사 기대값을 유지해 같은 요청의 전체 변경안을 다시 작성하세요.',
      )
      if (signal.aborted) throw Error('요청을 중지했어요.')
      wrong = unusable(out)
    }
    if (wrong && mode === 'chat')
      out = {
        ...out,
        action: 'answer',
        reply: '안전하게 저장할 위치를 확인하지 못했어요. ' + wrong.message,
        target: 0,
        agreements: [],
      }
    else if (wrong) out.reply = '저장할 위치를 확인하지 못했어요. ' + wrong.message
    if (['chat', 'ask', 'edit'].includes(mode)) {
      const { text, places } = readPlaces(p, out.reply.slice(0, maxText.message), docs)
      Object.assign(out, { reply: text, places })
      for (const key of ['title', 'plan', 'reason']) if (out[key]) out[key] = withoutMarks(out[key])
    }
    const picks = (many ? boxes : selectionBox(a.area, bottom) ? [a.area] : []).map((box) => ({ box }))
    if (mode === 'chat')
      return converse(
        this,
        p,
        f,
        row(p.screens, p.selected),
        out,
        query,
        selection,
        name,
        signal,
        add,
        picks,
      )
    if (mode === 'prototype') {
      const updated = designData(out.design)
      if (!updated) throw Error('수정된 시안의 내용을 확인할 수 없어요.')
      this.proposals.delete(f.id)
      f.manualDesign = true
      delete f.designReview
      f.previousPrototype = f.prototype
      f.prototype = { ...updated, kind: f.layout?.anchor ? 'page' : updated.kind, provider }
      record(p, f, '화면 시안 수정', { note: trim(out.reply, 500) })
    }
    if (mode === 'assess') {
      const values = estimates(out.completion)
      const page = row(p.screens, f.screen)
      const suggestion = layoutFor(
        { ...f, layout: out.layout, status: screenLeft(values) ? 'build' : f.status },
        page,
        occupiedFor(p, page, f.id),
        query,
      )
      return {
        assessment: {
          id: f.id,
          version: f.version,
          values,
          excluded: out.excluded,
          citation: citationFor(p, out.citation, name),
          reason: trim(out.reply, 1400),
          ...suggestion,
        },
      }
    }
    if (mode === 'plan') {
      const placed = []
      p.proposals = out.features
        .filter((v) => v.title && v.condition)
        .map((v) => {
          const { completion, layout, citation, design, ...content } = v
          const route = screenAddress.test(v.route) ? v.route : '/'
          const page =
            p.screens.find((s) => s.url === route && s.id === p.selected) ||
            p.screens.find((s) => s.url === route)
          const occupied = occupiedFor(p, page).concat(
            placed.filter((q) => q.route === route).map((q) => q.box),
          )
          const preset = layoutFor(v, page, occupied, query)
          const q = {
            ...content,
            id: id(),
            route,
            ...(page?.scene ? { screen: page.id } : {}),
            files: v.files.filter((k) => Object.hasOwn(p.scan.files, k)),
            ...preset,
            ...(preset.layout && {
              prototype: prototypeFor(
                {
                  ...preset.layout,
                  type: preset.layout.anchor || !page?.file ? 'page' : preset.layout.kind,
                  text: v.condition,
                },
                design,
                provider,
              ),
            }),
            values: estimates(completion, v.status),
            suggestion: citationFor(p, citation, name),
          }
          if (q.box) placed.push(q)
          return q
        })
      p.advice = out.reply
      p.advisor = name
      return
    }
    const messages = f ? f.messages : (row(p.screens, p.selected).messages ??= [])
    messages.push(
      { who: 'user', text: query, selection: picked },
      {
        who: 'ai',
        text: out.reply,
        provider: name,
        ...(model ? { model } : {}),
        ...(out.places?.length && { places: out.places }),
      },
    )
    if (mode === 'edit' && out.edits.length) {
      try {
        const changes = prepare(p.root, out.edits)
        const values = estimates(out.completion)
        if (values)
          this.forecasts.set(changes, { values, excluded: out.excluded, reason: trim(out.reason, 650) })
        this.proposals.set(f.id, changes)
        const revisions = collectRevisions(p, f, out.revisions, true)
        if (revisions.length) this.revisions.set(changes, revisions)
        return { fileChanges: changes }
      } catch (e) {
        messages.push({ who: 'error', text: e.message })
      }
    }
  }
  // Reads the project again before a person's answer is kept, and refuses one that was given
  // about another version of the condition or its code.
  async answered(p, f, { pass, version, scope, bound }) {
    const seen = scope || (bound ? scopeOf(p, f).key : undefined)
    await this.refresh()
    if (pass && builtInExample(p, f)) throw Error('기본 예제는 실행 검사로 확인해 주세요.')
    const lapsed = answerLapsed(p, f, { version, scope: seen }, scopeOf(p, f).key, pass)
    if (lapsed)
      throw Error(
        {
          condition: '조건이 바뀌었어요. 다시 확인하세요.',
          files: '확인하는 동안 연결 파일이 변경됐어요. 다시 분석한 뒤 동작을 확인하세요.',
          missing: '연결한 파일을 찾을 수 없어요. 기획 탭에서 파일 연결을 먼저 수정하세요.',
        }[lapsed],
      )
  }
  async request(op, a, signal) {
    if (op === 'boot') {
      if (this.p) return this.view()
      if (fs.existsSync(this.index) || fs.existsSync(this.index + '.bak')) {
        const loaded = load(this.index, validIndex)
        this.all = loaded.value
        this.indexRecovered = loaded.recovered
      }
      return this.open(this.all.list[0]?.id)
    }
    const p = this.p
    if (a.project !== p.id) throw Error('현재 프로젝트가 변경됐어요.')
    if (op === 'planningDocuments') return { documents: planningDocuments(p) }
    if (op === 'disconnect') return this.disconnect(a.id)
    if (op === 'switch') {
      row(this.knownProjects, a.id)
      return this.open(a.id)
    }
    if (op === 'reset' && p.demo) return this.open()
    if (op === 'connect') {
      const root = fs.realpathSync(a.root)
      const match = this.knownProjects.find((m) => m.root === root)
      const codeOnly = a.codeOnly === true && a.automate === true
      if (match && !codeOnly && a.fresh !== true) return this.open(match.id)
      this.progress('소스와 화면을 찾고 있어요')
      const fresh = projectFrom(root, await analyze(root))
      if (codeOnly) fresh.codeOnly = true
      if (match) fresh.name += ' · ' + (1 + this.knownProjects.filter((m) => m.root === root).length)
      fresh.git = await gitInfo(root)
      this.progress('코드에서 입력과 상태 전환을 찾고 있어요')
      ensureSpecs(fresh)
      const restored = !codeOnly && a.fresh !== true && restorePortable(fresh)
      if (!a.automate || restored) await prepareModules(fresh, projectRevision(fresh))
      const s = fresh.screens[0]
      if (
        (!a.automate || restored) &&
        s.kind === 'html' &&
        (fresh.scan.framework === 'HTML' || s.file === 'index.html')
      ) {
        try {
          await this.preview.capture(fresh, s)
        } catch (e) {
          s.error = e.message
        }
      }
      this.threadChanges.clear()
      this.proposals.clear()
      if (restored) {
        // Finding the saved screens again runs the pages on this Mac and asks no AI.
        await rediscoverScenes(fresh, this.preview, { signal, progress: this.progress })
        for (const f of fresh.features) {
          if (f.screen !== s.id || !f.layout || !visual(f) || !s.pic) continue
          const position = layoutFor(f, s)
          if (position.layout?.anchor || !f.box) Object.assign(f, position)
        }
      }
      if (a.automate && !restored) fresh.pendingSetup = true
      this.p = fresh
      return this.persist()
    }
    const s = row(p.screens, p.selected)
    const f = p.features.find((v) => v.id === p.focus)
    const needsFeature = [
      'update',
      'unlink',
      'remove',
      'decide',
      'demoEdit',
      'demoCheck',
      'proof',
      'record',
      'effort',
    ]
    if (needsFeature.includes(op) && !f) throw Error('먼저 완료 조건을 선택하세요.')
    if (p.offline && !['scan', 'select', 'thread', 'switch', 'reset', 'connect'].includes(op))
      throw Error('프로젝트 폴더를 찾을 수 없어요. 다시 연결하세요.')
    let extra = {}
    let consent
    if (op === 'ai' && a.model !== undefined && a.model !== (this.connections.model || ''))
      throw Error('사용할 모델이 변경됐어요. 다시 시도하세요.')
    if (op === 'ai' && a.mode === 'chat') {
      if (a.feature !== f?.id || a.version !== f?.version)
        throw Error('대상이 변경됐어요. 다시 선택하세요.')
      if (a.provider !== undefined && a.provider !== this.connections.provider)
        throw Error('사용할 AI가 변경됐어요. 다시 시도하세요.')
      const direct = reviewIntent(p, f, String(a.text || ''))
      if (direct) {
        await reviewChat(this, p, f, direct, a.text, signal)
        return {
          ...this.persist(),
          ...this.review(p.focus),
          chatAction: 'verify',
          direct: direct.action,
        }
      }
      if (approves(String(a.text || ''))) {
        if (!this.openProposal(p.focus)) {
          const left = p.features.findLast((v) => this.proposals.has(v.id))
          throw Error(
            left
              ? '변경안은 「' + left.title + '」 조건에 남아 있어요. 그 조건을 고른 뒤 적용하세요.'
              : '적용할 변경안이 없어요. 먼저 구현을 요청하세요.',
          )
        }
        consent = a.text.trim()
        op = 'apply'
        extra.chatAction = 'applied'
      } else if (undoes(String(a.text || ''))) {
        const latest = this.changes.latest(p.id)
        if (!latest) throw Error('되돌릴 적용 내역이 없어요.')
        consent = a.text.trim()
        a = { ...a, id: latest.id }
        op = 'revert'
        extra.chatAction = 'reverted'
      }
    }
    switch (op) {
      case 'agents':
        manageQueue(p, a.action)
        break
      case 'milestone':
        editMilestone(p, reportFor(p), a, id())
        break
      case 'thread': {
        const previous = p.activeThread
        editThread(p, a)
        if (previous !== p.activeThread) {
          if (this.proposals.size) {
            const pending = new Map()
            for (const feature of p.features)
              if (this.proposals.has(feature.id))
                pending.set(feature.id, {
                  changes: this.proposals.get(feature.id),
                  revision: feature.history[0]?.id,
                })
            this.threadChanges.set(previous, pending)
          }
          this.proposals = new Map()
          for (const [key, entry] of this.threadChanges.get(p.activeThread) || []) {
            const feature = p.features.find((f) => f.id === key)
            if (feature && feature.history[0]?.id === entry.revision)
              this.proposals.set(key, entry.changes)
          }
          this.threadChanges.delete(p.activeThread)
        }
        if (a.action === 'remove') this.threadChanges.delete(a.id)
        break
      }
      case 'select':
        select(p, a.screen, a.focus)
        if (p.agents?.jobs.some((j) => j.id === a.focus && j.state === 'waiting'))
          p.agents.priority = a.focus
        break
      case 'automate': {
        if (a.provider !== this.connections.provider) throw Error('설정에서 사용할 AI를 확인하세요.')
        await this.refresh()
        if (!p.codeOnly && p.originDown) throw Error(unreachable(p.origin))
        const work = structuredClone(p)
        await automate(work, this.preview, {
          online: a.online === true,
          provider: a.provider,
          progress: this.progress,
          signal,
        })
        if (!work.codeOnly) {
          startQueue(work, a.provider)
          startChecks(work)
        }
        delete work.pendingSetup
        savePortable(work)
        this.p = work
        break
      }
      case 'discover': {
        if (p.demo) throw Error('실제 프로젝트를 연결하세요.')
        const provider = this.connections.provider
        if (provider !== a.provider) throw Error('설정에서 사용할 AI를 확인하세요.')
        await this.refresh()
        const revision = discoveryKey(p)
        const options = { progress: this.progress, signal }
        const scenes = await findScenes(p, this.preview, options)
        const batch = await discover(p, { provider, ...options })
        await this.refresh()
        if (signal.aborted) throw Error('요청을 중지했어요.')
        if (discoveryKey(p) !== revision) throw Error('분석 중 파일이 바뀌었어요. 다시 분석하세요.')
        const { mismatches, comparison, ...rest } = batch
        mergeMismatches(p, mismatches)
        p.comparison = comparison
        p.discovery = rest
        extra.mismatched = mismatches.length
        extra.found = registerFound(p)
        extra.scenes = addScenes(p, scenes)
        break
      }
      case 'resolveMismatch': {
        if (p.demo) throw Error('실제 프로젝트를 연결하세요.')
        await this.refresh()
        if (signal.aborted) throw Error('요청을 중지했어요.')
        syncMismatches(p)
        const m = resolveMismatch(p, a, { add, select })
        if (m.feature) this.proposals.delete(m.feature)
        break
      }
      case 'addMismatch': {
        if (p.demo) throw Error('실제 프로젝트를 연결하세요.')
        await this.refresh()
        extra.mismatch = addMismatch(p, a, planLines(p)).id
        break
      }
      case 'goal':
        if (!trim(a.name, maxText.goal)) throw Error('목표를 입력하세요.')
        p.goal = trim(a.name, maxText.goal)
        p.proposals = []
        p.advice = ''
        record(p, null, '목표 변경 · ' + p.goal)
        break
      case 'screen': {
        const t = screenOf(p, a.url)
        const title = trim(a.title, maxText.pageTitle)
        if (title) t.title = title
        select(p, t.id, null)
        break
      }
      case 'add':
        add(p, a)
        break
      case 'link': {
        const linked = row(p.features, a.id)
        const v = valuesFor(p, { ...linked, screen: s.id, box: a.box })
        if (!v.box) throw Error('영역을 다시 선택하세요.')
        if (linked.screen === s.id) linked.box = v.box
        else
          linked.links = [
            ...(linked.links || []).filter((x) => x.screen !== s.id),
            { screen: s.id, box: v.box },
          ]
        if (s.file && p.scan.files[s.file] && !linked.files.includes(s.file)) linked.files.push(s.file)
        needsRecheck(linked, { passOnly: true })
        record(p, linked, '화면 영역 연결', { note: s.title + ' · ' + s.url })
        p.focus = linked.id
        break
      }
      case 'unlink': {
        if (!f.links?.some((x) => x.screen === a.screen))
          throw Error('해제할 화면 연결을 찾을 수 없어요.')
        const page = row(p.screens, a.screen)
        f.links = f.links.filter((x) => x.screen !== a.screen)
        needsRecheck(f, { passOnly: true })
        p.selected = f.screen
        record(p, f, '추가 화면 연결 해제', { note: page.title })
        break
      }
      case 'undoPrototype': {
        if (!f?.previousPrototype || f.id !== a.feature || f.version !== a.version || !visual(f))
          throw Error('이전 시안을 확인할 수 없어요.')
        this.proposals.delete(f.id)
        f.manualDesign = true
        delete f.designReview
        f.prototype = f.previousPrototype
        delete f.previousPrototype
        record(p, f, '이전 화면 시안 복원')
        f.messages.push({ who: 'guide', text: '수정 전 시안으로 돌아왔어요.' })
        break
      }
      case 'discard':
        this.closeProposal(this.openProposal(p.focus))
        break
      case 'update': {
        if (builtInExample(p, f)) throw Error('기본 예제 조건은 수정할 수 없어요.')
        // The form displays uneditable proof states as "check" until the user picks a new state.
        const obj = valuesFor(p, {
            ...a,
            status: ['verified', 'failed', 'stale'].includes(a.status) ? 'check' : a.status,
          }),
          old = f.condition,
          before = [f.title, f.condition, f.check, f.plan, f.screen].join('\n')
        // A plan that grew past the form by recorded decisions is kept whole.
        obj.plan = String(a.plan ?? '').trim()
        if (obj.plan.length > Math.max(maxText.plan, (f.plan || '').length))
          throw Error('기획이 너무 길어 저장하지 않았어요. 내용을 줄여 주세요.')
        if (['verified', 'stale'].includes(f.status) && obj.status === 'check') obj.status = 'stale'
        f.links = f.links?.filter((x) => x.screen !== obj.screen) || []
        if (f.status !== obj.status || String(f.issues) !== String(obj.issues)) completed(f)
        // It stays without a screen until one is chosen for it.
        if (a.unplaced !== true || obj.screen !== f.screen) delete f.unplaced
        Object.assign(f, obj)
        holdTest(f, old)
        // Moving a condition to another place does not change what its code has to do.
        if (
          f.implementation &&
          obj.status !== 'verified' &&
          before !== [f.title, f.condition, f.check, f.plan, f.screen].join('\n')
        )
          f.implementation.expired = true
        if (!obj.box) {
          delete f.layout
          delete f.prototype
          delete f.previousPrototype
        }
        delete f.suggestion
        this.proposals.delete(f.id)
        p.selected = f.screen
        record(p, f, '완료 조건 수정', {
          note: [old !== f.condition ? old + ' → ' + f.condition : f.condition, f.plan, f.check]
            .filter(Boolean)
            .join('\n'),
        })
        break
      }
      case 'relinkTest': {
        const target = row(p.features, a.id)
        if (a.version !== target.version) throw Error('조건이 바뀌었어요. 다시 확인하세요.')
        const held = relinkTest(target, p)
        if (target.status === 'unknown') target.status = 'check'
        needsRecheck(target)
        record(p, target, '자동 검사 다시 연결', { note: held.note })
        this.progress('수정한 조건을 다시 검사하고 있어요')
        await this.refresh(false, signal)
        break
      }
      case 'sourceRange':
        return { range: sourceRange(p, a) }
      case 'size':
      case 'evidence': {
        const target = row(p.features, a.id)
        if (a.version !== target.version) throw Error('조건이 바뀌었어요. 다시 확인하세요.')
        if (op === 'size') {
          if (!sizes.includes(a.size)) throw Error('작업 규모를 선택하세요.')
          const previous = target.size || 1
          if (previous !== a.size) {
            target.size = a.size
            record(p, target, '작업 규모 조정', { note: previous + '점 → ' + a.size + '점' })
          }
        } else {
          const before = scopeOf(p, target)
          await this.refresh()
          if (
            before.key !== scopeOf(p, target).key ||
            a.version !== target.version ||
            (a.scope && a.scope !== before.key)
          )
            throw Error('파일이나 조건이 변경됐어요. 다시 분석한 뒤 확인하세요.')
          recordImplementation(p, target, a)
          this.proposals.delete(target.id)
        }
        break
      }
      case 'effort': {
        if (f.id !== a.id || f.version !== a.version) throw Error('조건이 바뀌었어요. 다시 확인하세요.')
        const reposition = a.box !== undefined
        const demo = builtInExample(p, f)
        const page = p.screens.find((x) => x.id === f.screen)
        if (reposition && (!inside(a.box, heightOf(page?.pic)) || demo))
          throw Error('시안 위치를 다시 확인하세요.')
        const previous = score(f)
        saveEffort(f, a, demo)
        if (a.assessed) {
          delete f.suggestion
          if (a.citation) {
            const { file, start, end, digest } = a.citation
            try {
              const candidate = sourceRange(p, { file, start, end, digest })
              if (candidate.valid && candidate.digest === digest)
                f.suggestion = {
                  file,
                  start,
                  end,
                  digest,
                  method: label(this.connections.provider),
                  note: trim(a.citation.note, maxText.note),
                }
            } catch {
              /* stale references are dropped */
            }
          }
        }
        if (reposition) {
          f.box = [...a.box]
          if (a.layout) f.layout = layoutFor({ ...f, status: 'build', layout: a.layout }, s).layout
          needsRecheck(f, { passOnly: true })
        }
        this.proposals.delete(f.id)
        record(p, f, '단계별 진척과 배점 저장', {
          note:
            '계획 추정 · 집계 제외　' +
            Math.round(previous) +
            '% → ' +
            Math.round(score(f)) +
            '% · ' +
            (f.effort.reason || '배점 조정'),
          progress: { weights: weightsOf(f), values: valuesOf(f) },
        })
        break
      }
      case 'recordElementPlan': {
        if (p.offline || a.screen !== s.id) throw Error('화면을 다시 선택하세요.')
        await this.refresh()
        const page = row(p.screens, p.selected)
        const element = codeElements(p, page).find((el) => el.key === a.key)
        if (page.id !== a.screen || !element) throw Error('코드 요소가 바뀌었어요. 다시 선택하세요.')
        const plan = String(a.plan ?? '').trim()
        if (!plan || plan.length > maxText.plan) throw Error('기획 내용을 확인하세요.')
        saveScreenPlan(p, page, { title: element.label + ' · 사용자 기획', plan }, null, element.key)
        break
      }
      case 'record':
        {
          const said = String(a.text ?? '').trim()
          if (!said) throw Error('기록할 내용을 입력하세요.')
          const plan = [f.plan, said].filter(Boolean).join('\n')
          // Nothing is stored in part: what does not fit stays in the box.
          if (said.length > maxText.message || plan.length > maxText.planLog)
            throw Error('기록이 너무 길어 저장하지 않았어요. 내용을 나누거나 줄여 주세요.')
          f.plan = plan
        }
        this.proposals.delete(f.id)
        needsRecheck(f, { passOnly: true })
        if (f.status === 'plan' && !(p.demo && f === p.features[1])) advance(f, 'build')
        activity(p, f, '기획에 결정을 저장했어요.', trim(a.text, maxText.message))
        break
      case 'remove':
        if (builtInExample(p, f)) throw Error('기본 예제 조건은 제외할 수 없어요.')
        this.proposals.delete(f.id)
        record(p, f, '목표에서 제외됨')
        ;(p.archived ??= []).push(f)
        p.features = p.features.filter((v) => v.id !== f.id)
        p.focus = null
        break
      case 'restore': {
        const saved = row(p.archived || [], a.id)
        p.archived = p.archived.filter((x) => x.id !== saved.id)
        needsRecheck(saved, { passOnly: true })
        if (saved.implementation) saved.implementation.expired = true
        p.features.push(saved)
        select(p, saved.screen, saved.id)
        record(p, saved, '목표에 다시 추가됨')
        break
      }
      case 'approve': {
        const v = row(p.proposals, a.id)
        const known = p.screens.find((x) =>
          v.screen ? x.id === v.screen : !x.scene && x.url === v.route,
        )
        if (a.box !== undefined && !inside(a.box, heightOf(known?.pic)))
          throw Error('시안 위치를 다시 확인하세요.')
        const t = v.screen ? row(p.screens, v.screen) : screenOf(p, v.route)
        if (t.title === t.url) t.title = v.title
        const newFeature = add(p, { ...v, box: a.box || v.box, screen: t.id, plan: v.reason })
        if (v.layout) {
          newFeature.layout = v.layout
          newFeature.prototype =
            v.prototype ||
            prototypeFor({
              ...v.layout,
              type: v.layout.anchor || !t.file ? 'page' : v.layout.kind,
              text: v.condition,
            })
        }
        if (v.values)
          newFeature.effort = {
            values: v.values,
            weights: applicableWeights(weightsOf(newFeature), v.excluded),
            reason: trim(v.reason, 1400),
          }
        if (v.suggestion) newFeature.suggestion = v.suggestion
        if (!t.pic && (p.origin || t.kind === 'html')) {
          try {
            await this.preview.capture(p, t)
            delete t.error
          } catch (e) {
            t.error = e.message
          }
        }
        p.proposals = p.proposals.filter((o) => o.id !== v.id)
        break
      }
      case 'reject':
        p.proposals = p.proposals.filter((o) => o.id !== a.id)
        break
      case 'scan':
        extra.changed = await this.refresh(!!a.capture, signal, !!a.manual)
        if (!extra.changed && !a.capture && !a.manual)
          return {
            ...this.view(),
            ...extra,
            ...this.review(p.focus),
          }
        break
      case 'origin':
        if (p.demo) throw Error('예제는 자체 화면을 사용합니다.')
        p.origin = originOf(a.origin)
        for (const page of p.screens) {
          if (page.scene) {
            page.outdated = true
            continue
          }
          delete page.pic
          delete page.error
        }
        delete p.originDown
        // Preview settings requests one capture at the chosen size after switching origin.
        await this.refresh()
        break
      case 'capture':
        if (s.scene && Array.isArray(s.steps) && s.kind === 'html' && !p.origin) {
          const size = [390, 768, 1280].includes(a.width) ? a.width : s.w
          const h = size === s.w ? s.h : size === 390 ? 794 : 800
          const next = { ...s, w: size, h }
          await this.preview.capture(p, next, signal)
          Object.assign(s, { w: size, h, pic: next.pic })
          delete s.outdated
          delete s.error
          expireEvidence(p)
          break
        }
        if (s.scene) throw Error('저장한 장면을 갱신하려면 실행에서 같은 상태로 이동하세요.')
        if (!p.demo && [390, 768, 1280].includes(a.width)) {
          s.w = a.width
          s.h = a.width === 390 ? 794 : 800
          // A result seen at another width is not one for this width.
          expireEvidence(p)
        }
        if (p.automation && !p.automation.checking && !p.codeOnly)
          await this.refresh(false, signal, true)
        else {
          if (!(await checkServer(p, signal))) throw Error(unreachable(p.origin))
          await this.preview.capture(p, s, signal)
          delete s.error
        }
        break
      case 'live':
        if (!(await checkServer(p, signal))) throw Error(unreachable(p.origin))
        await this.preview.open(p, s, a.bounds)
        return { originDown: false }
      case 'saveScene':
      case 'keep': {
        const adding = op === 'saveScene'
        const target = await this.preview.keep(p, {
          scene: adding,
          title: trim(a.title, maxText.pageTitle),
          replace: !adding && !!s.scene && a.replace === true,
        })
        if (!adding) select(p, target.id, target === s ? f?.id : null)
        else extra.savedScene = { id: target.id, title: target.title }
        delete target.error
        break
      }
      case 'proof':
        if (!trim(a.note)) throw Error('확인한 결과를 작성하세요.')
        if (a.id !== undefined && a.id !== f.id) throw Error('조건이 바뀌었어요. 다시 확인하세요.')
        await this.answered(p, f, {
          pass: !!a.pass,
          version: a.id === undefined ? undefined : a.version,
          scope: a.scope,
          bound: a.pass || a.id !== undefined,
        })
        delete p.reviewSession
        proof(p, f, !!a.pass, trim(a.note), '직접 확인')
        break
      case 'confirmPicture': {
        // The answer is about the picture in the conversation, not the condition in focus.
        const owner = row(p.features, a.id)
        // A message can be kept under more than one condition of the same conversation.
        const copies = [...p.features, ...p.screens]
          .flatMap((x) => x.messages || [])
          .flatMap((m) => m.shown || [])
          .filter((x) => x.id === a.id && x.after.src === a.src && !x.answer)
        const shown = copies.at(-1)
        if (!shown) throw Error('결과 그림을 다시 확인하세요.')
        await this.answered(p, owner, { pass: !!a.pass, version: shown.version, scope: shown.scope })
        delete p.reviewSession
        const seen = '결과 그림을 보고 ' + (a.pass ? '통과로 확인함' : '실패로 확인함')
        proof(p, owner, !!a.pass, [seen, shown.checked].filter(Boolean).join(' · '), '직접 확인')
        for (const x of copies) x.answer = a.pass ? 'pass' : 'fail'
        break
      }
      case 'decide':
        decide(p, f, a.kind)
        break
      case 'demoEdit':
        await this.updated(f, installRetry(p, f), '재시도 버튼 구현')
        break
      case 'demoCheck':
        await this.refresh()
        await demoCheck(p, f, this.preview)
        break
      case 'imageTarget':
        return { target: describeImage(this.folder, p, s, a.anchor) }
      case 'imageCreate':
        extra = { image: await createImage(this, s, f, a, signal) }
        break
      case 'imageRetarget':
        extra = { image: retarget(this, s, a) }
        break
      case 'imageApply':
        extra = await applyImage(this, s, a)
        break
      case 'imageDiscard':
        removeDraft(s, a.id)
        break
      case 'ai':
        extra = await this.ai(p, f, a, signal)
        if (extra?.apply) {
          delete extra.apply
          await this.applyNow(p, trim(a.text, maxText.message), signal, extra)
        }
        break
      case 'moveDraft':
        if (!s.chatDraft || a.id !== s.chatDraft.id || !inside(a.box, heightOf(s.pic)))
          throw Error('제안 영역을 다시 확인하세요.')
        s.chatDraft.box = a.box
        if (s.chatDraft.layout.collection) s.chatDraft.layout.collection.manual = true
        delete s.chatDraft.layout.anchor
        break
      case 'apply':
        await this.applyProposal(p, a, signal, { consent })
        break
      case 'revert': {
        const entry = this.changes.revert(p, a.id)
        const target = p.features.find((x) => x.id === entry.feature)
        this.progress('이전 코드로 되돌리고 있어요')
        undoRevisions(p, entry.revisions)
        removeRequested(p, entry.added)
        const exists = (file) =>
          entry.changes.find((c) => c.file === file)?.before !== null &&
          Object.hasOwn(p.scan.files, file)
        for (const state of entry.states) {
          const f = [...p.features, ...(p.archived || [])].find((x) => x.id === state.feature)
          // The scan below ends whatever does not fit the restored files.
          if (f && !restoreState(f, state, exists)) needsRecheck(f)
        }
        if (target) select(p, target.screen, target.id)
        await this.refresh(true, signal, false)
        const files = entry.changes.map((c) => c.file)
        record(p, target, '적용한 코드 되돌리기', { files, note: files.join(', ') })
        const messages = target ? target.messages : (row(p.screens, p.selected).messages ??= [])
        if (consent) messages.push({ who: 'user', text: consent })
        messages.push({
          who: 'guide',
          text: '적용하기 전 코드로 되돌렸어요. ' + files.join(', '),
          ...(target && { links: [{ kind: 'condition', id: target.id }] }),
        })
        break
      }
      case 'source': {
        if (!p.scan.files[a.file] || p.scan.files[a.file].type === 'asset')
          throw Error('소스 파일만 확인할 수 있어요.')
        const text = readText(p.root, a.file)
        if (Number.isSafeInteger(a.line) && a.line > 0) {
          const lines = text.split(/\r?\n/)
          if (a.line > lines.length) throw Error('지정한 줄을 찾지 못했어요. 코드를 다시 분석하세요.')
          const start = Math.max(0, a.line - 12)
          return {
            text: lines
              .slice(start, a.line + 18)
              .map((row, i) => start + i + 1 + '  ' + row.slice(0, 1400))
              .join('\n'),
            highlight: a.line - start,
          }
        }
        return { text: text.slice(0, 45000) }
      }
      default:
        throw Error('지원하지 않는 동작입니다.')
    }
    if (this.p.agents && !['select', 'thread', 'agents', 'automate'].includes(op)) prepareQueue(this.p)
    return {
      ...this.persist(),
      ...extra,
      ...this.review(p.focus),
    }
  }
}
