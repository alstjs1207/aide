import { hashOf, screenAddress, withoutHash } from './hash-routes.mjs'
import { purposes } from './review.mjs'
import { sceneKey } from './explore.mjs'
import { validSlot } from './collections.mjs'
// Only portable, declarative data crosses the project boundary. The app profile
// still owns credentials, chats, raw evidence, captures, jobs and executable steps.
import fs from 'node:fs'
import path from 'node:path'
import { expireEvidence, feature, hash, id, safeName, states } from './analyze.mjs'
import { designData } from './prototype.mjs'
import { kinds, layoutFor, selectionBox, visual } from './layout.mjs'
import { redact } from './workspace.mjs'
import { maxCount, maxText, pageLimits } from './limits.mjs'
import { lineRange } from './condition-rules.mjs'
import { verdicts } from './compare.mjs'
import { mismatchStates, syncMismatches } from './mismatch.mjs'
import { sizes, validWeights } from './progress.mjs'

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const categories = ['planning', 'features', 'prototypes', 'decisions', 'verification']
const check = (ok) => {
  if (!ok) throw Error('프로젝트 기록 형식 또는 경로를 확인하세요.')
}
const text = (v, n = 800) => (typeof v === 'string' ? v.slice(0, n) : '')
// The same function hides values here and in every AI request. Only the value disappears, so
// another computer can still read the condition around it.
const clean = (_, v) =>
  typeof v === 'string'
    ? redact(redact(v)).replace(/(\/(?:Users|home)\/)[^/\s]+(?=\/)/g, '$1[비공개]')
    : v
const encode = (data) => JSON.stringify(data, clean, 2) + '\n'
const stat = (file) => fs.lstatSync(file, { throwIfNoEntry: false })
function directory(parent, name, create) {
  const file = path.join(parent, name)
  if (!stat(file) && create) fs.mkdirSync(file, { mode: 0o700 })
  check(stat(file)?.isDirectory() && fs.realpathSync(file) === file)
  return file
}
function read(file) {
  const entry = stat(file)
  if (!entry) return
  check(entry.isFile() && entry.size < 32 * 1024 * 1024)
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW)
  try {
    return fs.readFileSync(fd, 'utf8')
  } finally {
    fs.closeSync(fd)
  }
}
function write(file, body, previous) {
  const old = read(file)
  if (old === body) return
  check(old === previous && Buffer.byteLength(body) < 32 * 1024 * 1024)
  const tmp = path.join(path.dirname(file), '.' + id() + '.tmp')
  fs.writeFileSync(tmp, body, { flag: 'wx', mode: 0o600, flush: true })
  try {
    check(read(file) === old)
    fs.renameSync(tmp, file)
  } finally {
    fs.rmSync(tmp, { force: true })
  }
}
const ignore = '/agents/\n/local/\n*.tmp\n'
function recordFolder(root) {
  if (stat(path.join(root, '.aide'))) return '.aide'
  return stat(path.join(root, '.sideflow')) ? '.sideflow' : '.aide'
}
function open(p, create) {
  check(fs.realpathSync(p.root) === p.root)
  const name = recordFolder(p.root)
  const format = name.slice(1)
  const dir = directory(p.root, name, create)
  const file = path.join(dir, 'project.json')
  const raw = read(file)
  const manifest = raw ? JSON.parse(raw) : { format, version: 1 }
  check(
    manifest.format === format &&
      manifest.version === 1 &&
      (!manifest.latest || uuid.test(manifest.latest)),
  )
  if (!raw) check(fs.readdirSync(dir).length === 0)
  return { dir, file, raw, manifest }
}
// The other screens a condition was connected to, by the screen that holds the connection.
function linkedTo(p, s) {
  const list = [...p.features, ...(p.archived || [])].flatMap((f) =>
    (f.links || []).filter((l) => l.screen === s.id).map(({ box }) => ({ feature: f.id, box })),
  )
  return list.length ? list : undefined
}
function restoreLinks(p, s, list) {
  if (!Array.isArray(list)) return
  for (const v of list.slice(0, 500)) {
    const f = [...p.features, ...(p.archived || [])].find((x) => x.id === v?.feature)
    if (f && f.screen !== s.id && !f.links.some((l) => l.screen === s.id))
      f.links.push({ screen: s.id, box: selectionBox(v.box, pageLimits.lowest) ? v.box : null })
  }
}
// Pages someone added or renamed. The scan of another Mac does not know them.
function restorePages(p, pages) {
  for (const v of pages.slice(0, 200)) {
    const title = text(v?.title, maxText.pageTitle)
    if (!title || typeof v.url !== 'string') continue
    const known = p.screens.find((s) => !s.scene && s.url === v.url)
    if (known) known.title = title
    else if (screenAddress.test(v.url)) {
      const base = hashOf(v.url) && p.screens.find((s) => !s.scene && s.url === withoutHash(v.url))
      const { kind, file, w, h } = base || { kind: 'web', file: '', w: 1280, h: 760 }
      p.screens.push({ id: id(), title, url: v.url, kind, file, w, h })
    }
  }
}
function snapshot(p) {
  const screens = new Map(p.screens.map((s) => [s.id, s.url]))
  const features = [],
    prototypes = [],
    decisions = [],
    verification = [],
    excluded = []
  const archived = new Set(p.archived || [])
  for (const f of [...p.features, ...archived]) {
    const { id, title, condition, files, check, box, status } = f
    const layout = f.layout && {
      kind: f.layout.kind,
      label: f.layout.label,
      collection: f.layout.collection,
    }
    ;(archived.has(f) ? excluded : features).push({
      id,
      title,
      condition,
      files,
      check,
      box,
      status,
      url: screens.get(f.screen),
      size: f.size,
      weights: f.effort?.weights,
      reviewKind: f.reviewKind,
      codeElement: f.codeElement,
      unplaced: f.unplaced || undefined,
      chatGroup: f.chatGroup,
      layout,
      sources: f.planSources?.map(({ file, line }) => ({ file, line })),
      flow: f.flow && { action: f.flow.action, result: f.flow.result, exception: f.flow.exception },
    })
    if (f.prototype)
      prototypes.push({ id, design: designData(f.prototype), provider: f.prototype.provider })
    if (f.plan) decisions.push({ id, plan: f.plan })
    if (f.proof || f.portableResult)
      verification.push(
        f.proof
          ? { id, pass: !!f.proof.pass, at: f.proof.at, version: f.proof.version }
          : f.portableResult,
      )
  }
  // The list of screens, without the steps that lead there or what is on them.
  const listed = (s) => s.auto || s.scene || s.sceneKey
  const own = p.screens.filter(listed).map((s) => ({
    key: s.pic && s.steps && !s.outdated && !s.error ? sceneKey(s.url, s.steps, s.pic) : s.sceneKey,
    title: s.title,
    url: s.url,
    page: !s.scene,
    w: s.w,
    h: s.h,
    portrait: s.portrait || undefined,
    features: p.features.filter((f) => f.screen === s.id).map((f) => f.id),
    // Several screens can share an address, so an excluded condition names its own as well.
    excluded: excluded.length
      ? [...archived].filter((f) => f.screen === s.id).map((f) => f.id)
      : undefined,
    mismatches: (p.mismatches || []).filter((m) => m.screen === s.id).map((m) => m.id),
    linked: linkedTo(p, s),
  }))
  // A project restored by an older version keeps the list it was given.
  const scenes = own.length ? own : p.sharedScenes || []
  const pages = p.screens
    .filter((s) => !listed(s))
    .flatMap((s) => {
      const linked = linkedTo(p, s)
      // A page the scan does not find, or finds under another name, exists only in this record.
      const found = p.scan?.screens?.find((x) => x.url === s.url)
      const named = found?.title === s.title ? undefined : s.title
      return linked || named ? [{ url: s.url, title: named, linked }] : []
    })
  return {
    planning: {
      goal: p.goal,
      // Kept apart from the conditions, so an older version does not bring them back.
      excluded: excluded.length ? excluded : undefined,
      scenes: scenes.length ? scenes : undefined,
      linkedPages: pages.length ? pages : undefined,
      screenPlans: p.screenPlans?.length
        ? cleanObservation(
            p.screenPlans.map(({ id, screen, url, title, plan, elements, sources }) => ({
              id,
              screen,
              url,
              title,
              plan,
              elements,
              sources,
            })),
          )
        : undefined,
      mismatches: p.mismatches?.length
        ? cleanObservation(
            p.mismatches.map(
              ({
                id,
                key,
                state,
                at,
                title,
                planned,
                doc,
                actual,
                condition,
                check,
                sources,
                ...m
              }) => ({
                id,
                key,
                state,
                at,
                title,
                planned,
                doc,
                actual,
                condition,
                check,
                sources,
                url: screens.get(m.screen),
                feature: m.feature,
                existing: m.existing || undefined,
                decidedAt: m.decidedAt,
                manual: m.manual,
                also: m.also,
              }),
            ),
          )
        : undefined,
      // Which sentences of the plan were compared with which code, and how each came out.
      comparison: p.comparison && cleanObservation({ ...p.comparison, outdated: undefined }),
    },
    features,
    prototypes,
    decisions,
    verification,
  }
}
const digestOf = (v) => (/^[a-f0-9]{20}$/.test(v) ? v : undefined)
// The saved screens come back first, so every condition is where it was. Their pictures belong
// to the Mac they were taken on; a local run fills them in when it reaches the same screen.
function restoreScenes(p, scenes, features) {
  for (const v of scenes.slice(0, 400)) {
    if (!text(v?.title, maxText.pageTitle) || !Array.isArray(v.features)) continue
    const base = v.url === undefined ? p.screens[0] : p.screens.find((s) => !s.scene && s.url === v.url)
    if (!base) continue
    const size = (n, other) => (Number.isFinite(n) && n >= 200 && n <= 4000 ? n : other)
    let s = v.page === true ? base : null
    if (!s) {
      s = {
        id: id(),
        url: base.url,
        file: base.file,
        kind: base.kind,
        w: size(v.w, base.w),
        h: size(v.h, base.h),
        ...((v.portrait ?? base.portrait) && { portrait: true }),
        scene: true,
        outdated: true,
        error: '공유 기록에서 가져온 장면이에요. 실행해서 같은 상태로 이동하면 갱신할 수 있어요.',
      }
      p.screens.push(s)
    }
    s.title = text(v.title, maxText.pageTitle)
    if (digestOf(v.key)) s.sceneKey = v.key
    const members = v.features.concat(Array.isArray(v.excluded) ? v.excluded : [])
    for (const f of [...p.features, ...(p.archived || [])])
      if (members.includes(f.id) && features.has(f.id)) f.screen = s.id
    if (Array.isArray(v.mismatches))
      for (const m of p.mismatches || []) if (v.mismatches.includes(m.id)) m.screen = s.id
    s.linkedHere = v.linked
  }
  // Every condition is on its own screen by now, so none is connected to the one it is on.
  for (const s of p.screens) {
    restoreLinks(p, s, s.linkedHere)
    delete s.linkedHere
  }
}

function comparisonFrom(v) {
  if (!Number.isFinite(v.at) || !Number.isSafeInteger(v.total) || !Array.isArray(v.items)) return
  const line = (n) => Number.isSafeInteger(n) && n > 0
  const names = (list) => (Array.isArray(list) ? list.filter((k) => safeName(k)).slice(0, 200) : [])
  return {
    at: v.at,
    provider: text(v.provider, 20),
    documents: names(v.documents),
    total: v.total,
    ...(text(v.error) && { error: text(v.error, 200) }),
    ...(digestOf(v.files) && { files: v.files }),
    items: v.items.slice(0, maxCount.comparedWide).flatMap((x) =>
      digestOf(x?.key) &&
      safeName(x.file) &&
      line(x.line) &&
      text(x.text) &&
      verdicts.includes(x.verdict)
        ? [
            {
              key: x.key,
              file: x.file,
              line: x.line,
              text: text(x.text, maxText.planned),
              section: text(x.section, 200),
              verdict: x.verdict,
              note: text(x.note, 400),
              sources: (Array.isArray(x.sources) ? x.sources : [])
                .slice(0, 24)
                .filter((s) => safeName(s?.file) && digestOf(s.digest) && lineRange(s))
                .map(({ file, start, end, digest, print }) => ({
                  file,
                  start,
                  end,
                  digest,
                  ...(digestOf(print) && { print }),
                })),
            },
          ]
        : [],
    ),
  }
}
export function savePortable(p) {
  if (p.demo || p.offline || (p.pendingSetup && !p.features.length) || p.portable?.blocked) return
  try {
    const data = snapshot(p)
    // Merely opening a shared record must not replace the author's richer snapshot.
    if (p.portable?.baseline && p.portable.baseline === hash(encode(data))) return
    const { dir, file, raw, manifest } = open(p, true)
    const record = p.portable?.id || p.id
    check(uuid.test(record))
    const ignored = path.join(dir, '.gitignore')
    if (!stat(ignored)) write(ignored, ignore)
    const history = path.join(directory(dir, 'history', true), record + '.json')
    const old = read(history)
    check((old && hash(old)) === p.portable?.head)
    const previous = old && JSON.parse(old)
    const refs = {}
    for (const name of categories) {
      const body = encode(data[name])
      refs[name] = hash(body)
      write(path.join(directory(dir, name, true), refs[name] + '.json'), body)
    }
    const events = [...(previous?.events || [])]
    const known = new Set(events.map((e) => e.id))
    for (const f of [...p.features, ...(p.archived || [])])
      // Oldest first, so that events of one moment stay in the order they happened.
      for (const e of [...f.history].reverse()) {
        if (!known.has(e.id))
          events.push({ feature: f.id, id: e.id, at: e.at, label: e.label, version: e.version })
      }
    events.sort((a, b) => a.at - b.at)
    const body = encode({ refs, events })
    if (body !== old) {
      write(history, body, old)
      if (!old || !manifest.latest) write(file, encode({ ...manifest, latest: record }), raw)
    }
    p.portable = { id: record, head: hash(body), restored: p.portable?.restored }
    // This mirror contains counters only. Never hydrate jobs from a repository.
    if (p.agents && read(ignored) === ignore) {
      const checkpoint = path.join(directory(dir, 'agents', true), record + '.json')
      const existing = read(checkpoint)
      const format = manifest.format + '-jobs'
      if (existing) check(JSON.parse(existing).format === format)
      write(
        checkpoint,
        encode({
          format,
          paused: p.agents.paused,
          jobs: p.agents.jobs.map(({ id, key, state, attempts }) => ({ id, key, state, attempts })),
        }),
        existing,
      )
    }
  } catch {
    p.portable = {
      ...p.portable,
      warning: '프로젝트 기록을 쓸 수 없어 이 Mac에만 저장했어요. 기록 폴더의 권한과 충돌을 확인하세요.',
    }
  }
}
// Reconstitute only validated user-facing fields on screens discovered locally.
// An untrusted checkout cannot supply paths to open, proof, IPC, commands or jobs.
export function restorePortable(p) {
  if (!stat(path.join(p.root, recordFolder(p.root)))) return
  try {
    const { dir, manifest } = open(p, false)
    const record = manifest.latest
    if (!record) return
    const raw = read(path.join(directory(dir, 'history'), record + '.json'))
    const { refs, events } = JSON.parse(raw)
    check(Array.isArray(events))
    const data = {}
    for (const key of categories) {
      check(/^[0-9a-f]{20}$/.test(refs[key]))
      const body = read(path.join(directory(dir, key), refs[key] + '.json'))
      check(hash(body) === refs[key])
      data[key] = JSON.parse(body)
    }
    const index = (items) => new Map(items.map((i) => [i.id, i]))
    const designs = index(data.prototypes),
      plans = index(data.decisions),
      results = index(data.verification)
    const seen = new Set(),
      history = new Map()
    for (const e of events) {
      check(
        uuid.test(e.id) &&
          uuid.test(e.feature) &&
          Number.isFinite(e.at) &&
          Number.isSafeInteger(e.version),
      )
      const list = history.get(e.feature) || []
      list.push({ id: e.id, label: text(e.label, maxText.line), at: e.at, version: e.version })
      history.set(e.feature, list)
    }
    if (Array.isArray(data.planning.linkedPages)) restorePages(p, data.planning.linkedPages)
    const left = Array.isArray(data.planning.excluded) ? data.planning.excluded : []
    const features = [...data.features, ...left].map((v) => {
      check(uuid.test(v.id) && !seen.has(v.id) && text(v.title) && text(v.condition))
      seen.add(v.id)
      const placed = p.screens.find((s) => s.url === v.url)
      const s = placed || p.screens[0]
      const status = states.slice(0, 7).includes(v.status) ? v.status : 'stale'
      const f = feature({
        title: text(v.title, maxText.title),
        condition: text(v.condition, 4000),
        check: text(v.check, maxText.check),
        files: v.files.filter((k) => safeName(k, true) && Object.hasOwn(p.scan.files, k)),
        status,
        screen: s.id,
        plan: text(plans.get(v.id)?.plan, maxText.planLog),
        box: selectionBox(v.box, pageLimits.lowest) ? v.box : null,
      })
      f.id = v.id
      if (typeof v.codeElement === 'string' && /^code:[a-f0-9]{20}(?::\d+:\d+)?$/.test(v.codeElement))
        f.codeElement = v.codeElement
      if (sizes.includes(v.size)) f.size = v.size
      if (validWeights(v.weights)) f.effort = { weights: v.weights.slice() }
      if (typeof v.reviewKind === 'string' && Object.hasOwn(purposes, v.reviewKind))
        f.reviewKind = v.reviewKind
      if (v.unplaced === true || (v.url !== undefined && !placed)) f.unplaced = true
      if (uuid.test(v.chatGroup)) f.chatGroup = v.chatGroup
      // Records written before 1.27 hold the events of one moment newest first.
      f.history = (history.get(v.id) || [])
        .sort((a, b) => a.at - b.at || a.version - b.version)
        .slice(-80)
        .reverse()
      f.version = Math.max(0, ...f.history.map((e) => e.version))
      if (v.sources)
        f.planSources = v.sources
          .filter((x) => safeName(x.file) && Number.isSafeInteger(x.line))
          .map((x) => ({ file: x.file, line: x.line, text: f.condition }))
      if (v.flow)
        f.flow = {
          action: text(v.flow.action),
          result: text(v.flow.result),
          exception: text(v.flow.exception),
        }
      if (v.layout && kinds.includes(v.layout.kind) && text(v.layout.label)) {
        f.layout = {
          kind: v.layout.kind,
          label: text(v.layout.label, maxText.control),
          items: [],
          detail: f.condition,
        }
        const c = v.layout.collection
        if (validSlot(c) && Number.isSafeInteger(c.columns) && c.columns > 0 && c.columns <= c.count) {
          f.layout.collection = {
            index: c.index,
            count: c.count,
            columns: c.columns,
            fingerprint: c.fingerprint,
            position: c.position,
            ...(c.manual === true ? { manual: true } : {}),
          }
        }
        if (visual(f) && s.pic) {
          const position = layoutFor(f, s)
          if (position.layout?.anchor || !f.box) Object.assign(f, position)
        }
        const source = designs.get(v.id),
          design = designData(source?.design)
        if (design)
          f.prototype = {
            ...design,
            provider: ['codex', 'claude'].includes(source.provider) ? source.provider : '',
          }
      }
      const result = results.get(v.id)
      if (result)
        f.portableResult = {
          id: f.id,
          pass: result.pass === true,
          at: Number(result.at),
          version: Number(result.version),
        }
      return f
    })
    p.features = features.slice(0, data.features.length)
    if (left.length) p.archived = features.slice(data.features.length)
    p.goal = text(data.planning.goal, 4000)
    if (Array.isArray(data.planning.screenPlans)) {
      p.screenPlans = data.planning.screenPlans.flatMap((v) =>
        uuid.test(v?.id) &&
        text(v.screen) &&
        text(v.url) &&
        text(v.title) &&
        text(v.plan) &&
        Array.isArray(v.elements)
          ? [
              {
                id: v.id,
                screen: text(v.screen),
                url: text(v.url, 2048),
                title: text(v.title, maxText.title),
                plan: text(v.plan, maxText.plan),
                ...(Array.isArray(v.sources)
                  ? {
                      sources: v.sources
                        .slice(0, 7)
                        .flatMap((r) =>
                          safeName(r?.file) &&
                          /^[a-f0-9]{20}$/.test(r.digest) &&
                          Number.isSafeInteger(r.start) &&
                          r.start > 0 &&
                          Number.isSafeInteger(r.end) &&
                          r.end >= r.start &&
                          r.end - r.start < 500
                            ? [{ file: r.file, start: r.start, end: r.end, digest: r.digest }]
                            : [],
                        ),
                    }
                  : {}),
                elements: v.elements
                  .slice(0, maxCount.elements)
                  .map((name) => text(name, 200))
                  .filter(Boolean),
              },
            ]
          : [],
      )
    }
    if (Array.isArray(data.planning.mismatches)) {
      const digest = (v) => /^[a-f0-9]{20}$/.test(v)
      const line = (n) => Number.isSafeInteger(n) && n > 0
      p.mismatches = data.planning.mismatches.slice(0, maxCount.mismatches).flatMap((v) => {
        const sources = Array.isArray(v?.sources) ? v.sources.slice(0, 24) : []
        if (
          !uuid.test(v?.id) ||
          !digest(v.key) ||
          !mismatchStates.includes(v.state) ||
          !Number.isFinite(v.at) ||
          !['title', 'planned', 'actual', 'condition', 'check'].every((k) => text(v[k])) ||
          !safeName(v.doc?.file) ||
          !line(v.doc.line) ||
          !digest(v.doc.digest) ||
          (!sources.length && v.manual !== true) ||
          !sources.every((s) => safeName(s?.file) && digest(s.digest) && digest(s.print) && lineRange(s))
        )
          return []
        return [
          {
            id: v.id,
            key: v.key,
            state: v.state,
            at: v.at,
            title: text(v.title, maxText.title),
            planned: text(v.planned, maxText.planned),
            doc: { file: v.doc.file, line: v.doc.line, digest: v.doc.digest },
            actual: text(v.actual, 1200),
            condition: text(v.condition, maxText.condition),
            check: text(v.check, maxText.check),
            screen: (p.screens.find((s) => s.url === v.url) || p.screens[0]).id,
            existing: seen.has(v.existing) ? v.existing : null,
            sources: sources.map(({ file, start, end, digest, print }) => ({
              file,
              start,
              end,
              digest,
              print,
            })),
            ...(seen.has(v.feature) ? { feature: v.feature } : {}),
            ...(Number.isFinite(v.decidedAt) ? { decidedAt: v.decidedAt } : {}),
            ...(v.manual === true ? { manual: true } : {}),
            ...(Array.isArray(v.also)
              ? {
                  also: v.also.slice(0, 60).flatMap((x) =>
                    digest(x?.key) && text(x.planned) && safeName(x.file) && line(x.line)
                      ? [
                          {
                            key: x.key,
                            planned: text(x.planned, maxText.planned),
                            file: x.file,
                            line: x.line,
                          },
                        ]
                      : [],
                  ),
                }
              : {}),
          },
        ]
      })
    }
    if (Array.isArray(data.planning.scenes)) restoreScenes(p, data.planning.scenes, seen)
    if (Array.isArray(data.planning.linkedPages))
      for (const v of data.planning.linkedPages.slice(0, 200)) {
        const s = p.screens.find((x) => !x.scene && x.url === v?.url)
        if (s) restoreLinks(p, s, v.linked)
      }
    const compared = data.planning.comparison
    if (compared) p.comparison = comparisonFrom(compared)
    // What this Mac sees differently, such as moved lines, is not a change someone made. Only
    // what is done after opening may replace the shared record.
    expireEvidence(p)
    syncMismatches(p)
    p.portable = { id: record, head: hash(raw), restored: true, baseline: hash(encode(snapshot(p))) }
    return true
  } catch {
    p.portable = {
      blocked: true,
      warning: '기존 프로젝트 기록을 보존하고 이 Mac에만 저장합니다. 형식과 권한을 확인하세요.',
    }
  }
}

// Independent sidecar: observing a control must never change planning history or scores.
export function observationFile(p, create = false) {
  const record = p.portable?.id || p.id
  check(uuid.test(record) && !p.portable?.blocked)
  if (!create && !stat(path.join(p.root, recordFolder(p.root), 'observations'))) return
  const { dir } = open(p, create)
  const file = path.join(directory(dir, 'observations', create), record + '.json')
  return {
    read: () => read(file),
    write: (body, previous) => write(file, body, previous),
  }
}
export function cleanObservation(data) {
  return JSON.parse(
    JSON.stringify(data, (k, v) => {
      if (
        typeof v === 'string' &&
        /[\w.+-]+@[\w.-]+\.[a-z]{2,}|\bbearer\s+\S+|\b01[016789]-?\d{3,4}-?\d{4}\b/i.test(v)
      )
        return '[비공개]'
      return clean(k, v)
    }),
  )
}
