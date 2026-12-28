import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { hash, id, record, scopeOf, signature, isChecklist, analyze } from './analyze.mjs'
import { secret } from './discovery.mjs'
import { infer } from './agent.mjs'
import { designData } from './prototype.mjs'
import { renderedBox, visual } from './layout.mjs'

const output = { ux: 'designs', behavior: 'flows', audit: 'reviews' }
const batchSize = 3
const text = (value) =>
  typeof value === 'string' && !secret.test(value) ? value.trim().slice(0, 400) : ''
const done = (job) => job.state === 'done'
const pending = (job) => job.state === 'waiting'
function fingerprint(p, f, scan = p.scan) {
  const scope = scopeOf(p, f, scan)
  const files = (scope.all ? Object.keys(scan.files) : Object.keys(scope.hashes))
    .filter((k) => !isChecklist.test(k))
    .sort()
  return hash(
    JSON.stringify([
      f.title,
      f.condition,
      f.layout.label,
      f.destination,
      f.screen,
      f.check,
      p.goal,
      signature(files, scan),
    ]),
  )
}

export function prepareQueue(p) {
  if (!p.agents) return
  const pool = p.agents
  const previous = new Map(pool.jobs.map((j) => [j.id, j]))
  pool.jobs = []
  for (const f of p.features) {
    if (
      !f.prototype ||
      !f.layout ||
      !visual(f) ||
      f.unplaced ||
      f.retired ||
      f.manualDesign ||
      (!f.planKey && !f.agentCandidate) ||
      renderedBox(f, p.screens.find((s) => s.id === f.screen)?.pic)
    )
      continue
    const key = fingerprint(p, f)
    const current = previous.get(f.id)
    if (current?.key === key) {
      pool.jobs.push(current)
      continue
    }
    const job = { id: f.id, key, state: 'waiting', attempts: {}, feedback: '', round: 0 }
    if (!text(f.condition) || secret.test(f.condition) || secret.test(f.layout.label)) {
      job.state = 'failed'
      job.excluded = true
      job.error = '민감 정보가 포함된 요구사항은 제외했어요.'
    }
    pool.jobs.push(job)
  }
  if (!pool.jobs.some((j) => j.id === pool.priority && pending(j))) delete pool.priority
}
export function startQueue(p, provider) {
  p.agents = { provider, jobs: [], paused: false, limit: 2, log: [], revision: 0 }
  prepareQueue(p)
}
export function manageQueue(p, op) {
  const pool = p.agents
  if (!pool) throw Error('자동 분석에서 설계를 시작하세요.')
  if (op === 'pause') pool.paused = true
  else if (op === 'resume' || op === 'retry') {
    pool.paused = false
    delete pool.reason
    if (op === 'retry')
      for (const j of pool.jobs)
        if (j.state === 'failed' && !j.excluded) {
          j.state = 'waiting'
          j.attempts = {}
          j.round = 0
          delete j.error
        }
  } else throw Error('지원하지 않는 작업입니다.')
}
function nextBatch(pool, active) {
  const waiting = pool.jobs.filter(pending)
  if (!waiting.length) return
  const busy = new Set(active.flatMap((b) => b.jobs.map((j) => b.role + j.id)))
  function ready(j, role) {
    if (busy.has(role + j.id)) return false
    if (role === 'audit') return !!(j.ux && j.behavior)
    return !j[role] && (role !== 'behavior' || !!j.ux)
  }
  const urgent = waiting.find((j) => j.id === pool.priority)
  for (const group of urgent ? [[urgent], waiting] : [waiting]) {
    const ordered = [
      'audit',
      ...['ux', 'behavior'].sort(
        (a, b) => active.filter((t) => t.role === a).length - active.filter((t) => t.role === b).length,
      ),
    ]
    for (const role of ordered) {
      const jobs = group.filter((j) => ready(j, role)).slice(0, batchSize)
      if (jobs.length) return { role, jobs }
    }
  }
}
function instruction(p, role, jobs) {
  const features = new Map(p.features.map((f) => [f.id, f]))
  return JSON.stringify({
    goal: text(p.goal),
    framework: text(p.scan.framework),
    context: p.features
      .filter((f) => !f.planKey)
      .slice(0, 16)
      .map((f) => text(f.title)),
    plannedUI: jobs.map((j) => {
      const f = features.get(j.id)
      const s = p.screens.find((s) => s.id === f.screen)
      return {
        id: j.id,
        kind: f.destination || f.prototype.kind,
        label: f.layout.label,
        requirement: f.condition,
        screen: text(s?.title),
        navigation: s?.pic?.nodes
          ?.filter((n) => n.nav != null)
          .map((n) => text(n.label))
          .slice(0, 20),
        feedback: j.feedback,
        previous: role === 'ux' ? j.previous : undefined,
        design: j.ux,
        flow: j.behavior,
      }
    }),
  })
}
function reject(j, role, message) {
  j.error = message
  j.attempts[role] = (j.attempts[role] || 0) + 1
  if (j.attempts[role] >= 2) j.state = 'failed'
}
function accept(p, j, role, item) {
  const f = p.features.find((f) => f.id === j.id)
  if (!item) return reject(j, role, '누락되거나 중복된 응답이에요.')
  if (role === 'ux') {
    const design = designData(item.design)
    if (
      !design ||
      design.kind !== (f.destination || f.prototype.kind) ||
      secret.test(JSON.stringify(design))
    )
      return reject(j, role, '화면 유형 또는 내용이 요구사항과 달라요.')
    j.ux = design
  } else if (role === 'behavior') {
    const flow = {
      action: text(item.action),
      result: text(item.result),
      exception: text(item.exception),
    }
    if (!Object.values(flow).every(Boolean)) return reject(j, role, '동작 설계 내용이 비어 있어요.')
    j.behavior = flow
  } else {
    if (!text(item.note)) return reject(j, role, '검토 사유가 없습니다.')
    j.feedback = text(item.note)
    if (item.verdict !== 'accept') {
      j.previous = { design: j.ux, flow: j.behavior }
      delete j.ux
      delete j.behavior
      if (++j.round >= 2) {
        j.state = 'failed'
        j.error = j.feedback
      }
      return
    }
    f.prototype = { ...j.ux, provider: p.agents.provider }
    f.flow = j.behavior
    f.designReview = j.feedback
    record(p, f, '화면·동작 설계 검토 완료', { note: j.feedback })
    j.state = 'done'
    delete j.previous
    if (p.agents.priority === j.id) delete p.agents.priority
    delete j.ux
    delete j.behavior
  }
  delete j.error
}
async function specialist({ role, query, provider, signal }) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-agent-'))
  try {
    return await infer({ mode: role, query, provider, data, progress: () => {}, signal })
  } finally {
    fs.rmSync(data, { recursive: true, force: true })
  }
}
// Each call owns an isolated CLI process. Only the coordinator publishes results,
// on the same serial boundary as foreground commands. A restart keeps completed
// stages and reschedules only missing stages, never restoring process handles.
export class AgentPool {
  constructor(wake, execute = specialist) {
    this.wake = wake
    this.execute = execute
    this.active = new Map()
  }
  close() {
    for (const b of this.active.values()) b.control.abort()
    this.active.clear()
  }
  pump(p, provider, save) {
    const pool = p?.agents
    const stopped = !pool || p.offline || pool.paused || provider !== pool.provider
    let changed = false
    for (const [key, b] of this.active) {
      if (stopped || b.p !== p || !b.jobs.some((j) => pool.jobs.includes(j) && pending(j))) {
        b.control.abort()
        this.active.delete(key)
        changed = true
        continue
      }
      if (!b.ready) continue
      this.active.delete(key)
      changed = true
      const { jobs, role, error, response } = b
      const limited = /한도|quota|limit/i.test(error || '')
      if (limited) {
        pool.paused = true
        pool.reason = '사용 한도에 도달해 일시정지했어요.'
      }
      if (error) pool.limit = 1
      else if (Date.now() - b.at < 60000) pool.limit = Math.min(3, pool.limit + 1)
      else pool.limit = Math.max(1, pool.limit - 1)
      let count = 0
      for (const j of jobs) {
        if (limited || !pool.jobs.includes(j) || !pending(j)) continue
        const f = p.features.find((f) => f.id === j.id)
        if (!f || f.manualDesign || j.key !== fingerprint(p, f)) continue
        if (
          b.scan &&
          (fingerprint(p, f, b.scan) !== j.key ||
            f.planSources?.some((s) => b.scan.files[s.file]?.hash !== s.digest))
        ) {
          pool.awaitScan = true
          continue
        }
        if (error) {
          reject(j, role, error)
          continue
        }
        const matches = response[output[role]].filter((item) => item.id === j.id)
        accept(p, j, role, matches.length === 1 ? matches[0] : null)
        if (!j.error && (role !== 'audit' || done(j))) count++
      }
      pool.log.unshift({ role, count, size: jobs.length, at: Date.now(), elapsed: Date.now() - b.at })
      pool.log.length = Math.min(pool.log.length, 80)
    }
    if (!pool) return
    const blocked = provider !== pool.provider
    if (pool.blocked !== blocked) {
      pool.blocked = blocked
      changed = true
    }
    while (!stopped && !pool.paused && !pool.awaitScan && this.active.size < pool.limit) {
      const b = nextBatch(pool, [...this.active.values()])
      if (!b) break
      changed = true
      const key = id()
      Object.assign(b, { p, at: Date.now(), control: new AbortController() })
      this.active.set(key, b)
      const query = instruction(p, b.role, b.jobs)
      this.execute({ role: b.role, query, provider, signal: b.control.signal })
        .then(async (response) => {
          if (!b.control.signal.aborted) {
            b.scan = await analyze(p.root)
            b.response = response
          }
        })
        .catch((err) => {
          b.error = err.message || '설계 요청 실패'
        })
        .finally(() => {
          if (this.active.has(key)) {
            b.ready = true
            this.wake()
          }
        })
    }
    const running = [...this.active.values()].map((b) => ({
      role: b.role,
      ids: b.jobs.map((j) => j.id),
      at: b.at,
    }))
    if (changed || JSON.stringify(running) !== JSON.stringify(pool.running)) {
      pool.running = running
      pool.revision++
      save()
    }
  }
}
