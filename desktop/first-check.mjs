import { analyze, hash, record } from './analyze.mjs'
import { checkParts, recheck, revision, stamp, syncPlans, tested } from './automation.mjs'
import { prepareQueue } from './orchestrator.mjs'

// The setup opens the canvas as soon as the features are found. What they do is checked here,
// a few at a time on a copy of the project, while the user already works with it.
// Results are only written between two requests of the user, never during one.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// Results belong to these files, at this address and in these window sizes.
export const checkKey = (p) =>
  hash(JSON.stringify([revision(p), p.screens.map((s) => [s.id, s.w, s.h])]))

export function startChecks(p) {
  p.automation.checking = { key: checkKey(p), done: [] }
  p.automation.checking.left = waitingFor(p)
}
const waitingFor = (p, done) => [...new Set(checkParts(p, done).flatMap((part) => part.features))]

// Copies onto the open project only what the check changed.
function carry(target, before, after) {
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (same(before[key], after[key])) continue
    if (Object.hasOwn(after, key)) target[key] = after[key]
    else delete target[key]
  }
}
export function merge(p, before, after, checked) {
  const rows = (list) => new Map(list.map((x) => [x.id, x]))
  const [features, screens] = [rows(before.features), rows(before.screens)]
  for (const next of after.features) {
    const old = features.get(next.id)
    const f = p.features.find((x) => x.id === next.id)
    if (!f || !old || same(old, next)) continue
    // An edit or a result recorded by hand while the check ran is newer than the check.
    if (f.version !== old.version || stamp(f) !== stamp(old)) {
      if (!f.proof && checked.includes(f.id)) f.recheck = true
      continue
    }
    carry(f, old, next)
  }
  for (const next of after.screens) {
    const old = screens.get(next.id)
    const s = p.screens.find((x) => x.id === next.id)
    if (s && old) carry(s, old, next)
  }
  const { checking } = p.automation
  carry(p.automation, before.automation, after.automation)
  p.automation.checking = checking
  const known = new Set(before.activity.map((x) => JSON.stringify(x)))
  p.activity = [...after.activity.filter((x) => !known.has(JSON.stringify(x))), ...p.activity].slice(
    0,
    60,
  )
}

export class FirstCheck {
  constructor(wake) {
    this.wake = wake
    this.active = null
    this.tries = new Map()
    // The files as they were when a check found others on disk. The next scan replaces them.
    this.outdated = null
  }
  close() {
    this.active?.control.abort()
    this.active = null
  }
  // Called on the same serial boundary as the background designs. `save` runs after a change.
  pump(service, save) {
    const { p } = service
    const checking = p?.automation?.checking
    const idle = !checking || p.offline || p.originDown
    const key = idle ? null : checkKey(p)
    let changed = false
    if (this.active && (idle || this.active.project !== p.id || this.active.key !== key)) this.close()
    if (idle) return
    if (checking.key !== key) {
      this.tries.clear()
      Object.assign(checking, { key, done: [] })
      checking.left = waitingFor(p)
      changed = true
    }
    if (this.active?.ready) {
      changed = this.publish(service) || changed
      this.active = null
    }
    if (p.automation.checking && !this.active && this.outdated !== p.scan) this.next(service, key)
    if (changed) save()
  }
  publish(service) {
    const { p } = service
    const { part, before, after, samples, error, stale } = this.active
    const { checking } = p.automation
    if (stale) {
      this.outdated = p.scan
      return false
    }
    if (error) {
      const id = p.id + (part ? part.keys.join() : 'end')
      this.tries.set(id, (this.tries.get(id) || 0) + 1)
      if (this.tries.get(id) < 2) return false
      for (const f of p.features)
        if (part?.features.includes(f.id) && !f.proof)
          f.pendingReason = '동작 확인을 마치지 못했어요. 변경 사항 분석을 눌러 다시 확인하세요.'
    } else if (after) merge(p, before, after, part.features)
    if (part) {
      checking.done.push(...part.keys)
      checking.left = waitingFor(p, checking.done)
      return true
    }
    if (samples) service.observations.saveSamples(p, samples)
    delete p.automation.checking
    p.automation.revision = revision(p)
    p.automation.at = Date.now()
    // Counted from the features themselves, which may have been edited while the checks ran.
    const count = (status) => tested(p).filter((f) => f.status === status).length
    const [passed, failed] = [count('verified'), count('failed')]
    Object.assign(p.automation, { passed, failed, tests: passed + failed })
    p.automation.waiting = tested(p).length - passed - failed
    record(p, null, '자동 검증 · 통과 ' + passed + '개 · 실패 ' + failed + '개')
    if (p.agents) {
      syncPlans(p)
      prepareQueue(p)
    }
    return true
  }
  next(service, key) {
    const { p, preview, observations } = service
    const part = checkParts(p, p.automation.checking.done)[0]
    const control = new AbortController()
    const { signal } = control
    const before = structuredClone(p)
    const work = structuredClone(p)
    const job = (this.active = { project: p.id, key, part, control })
    const options = { progress: () => {}, signal }
    const run = async () => {
      if (part) {
        if (await recheck(work, preview, options, true, part))
          Object.assign(job, { before, after: work })
        else job.stale = true
        return
      }
      job.samples = await observations.sample(work, preview, signal, options.progress).catch(() => {})
      if (revision({ ...work, scan: await analyze(work.root) }) !== revision(work)) job.stale = true
    }
    run()
      .catch((error) => {
        job.error = error
      })
      .finally(() => {
        if (this.active !== job) return
        job.ready = true
        this.wake(!!job.stale)
      })
  }
}
