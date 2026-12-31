// Planning estimates never feed the project metrics. See evidence.mjs for scoring.
export const sizes = [1, 2, 3, 5, 8]
export const metrics = { implemented: '구현율', verified: '검증률', unknown: '확인 필요' }
export const phases = ['plan', 'design', 'build', 'backend', 'connect']
// What a condition's state says: a test ended it, the stage left to make, the screen left to make.
export const hasResult = (f) => ['verified', 'failed'].includes(f.status)
export const unfinished = (f) => phases.includes(f.status)
export const unbuilt = (f) => phases.slice(0, 3).includes(f.status)
export const labels = ['기획', '디자인', '프론트엔드', '백엔드', '연동', '테스트']
export const standard = [10, 15, 25, 25, 15, 10]
// A stage is done, and all weights together are, at this value.
export const full = 100
const valid = (a, n) =>
  Array.isArray(a) &&
  a.length === n &&
  Array.from(a).every((v) => Number.isInteger(v) && v >= 0 && v <= full)
export const validWeights = (a) => valid(a, 6) && a.reduce((s, n) => s + n, 0) === full
export const validValues = (a) => valid(a, phases.length)
// The screen itself still has to be made.
export const screenLeft = (values) => values[phases.indexOf('build')] < full
export const weightsOf = (f) => (validWeights(f.effort?.weights) ? f.effort.weights : standard)
export function estimates(completion, status) {
  if (!completion) return
  const values = phases.map((k) => Math.max(0, Math.min(full, Math.round(completion[k]))))
  if (!validValues(values)) return
  const at = phases.indexOf(status)
  if (at >= 0 && values[at] === full) values[at] = 0
  return values
}
export function valuesOf(f) {
  if (f.status === 'verified') return [100, 100, 100, 100, 100]
  if (validValues(f.effort?.values)) return f.effort.values
  // Existing 1.x projects store just the first unresolved step and optional other issues.
  const start = phases.indexOf(f.status)
  const n = start >= 0 ? start : ['check', 'failed', 'stale'].includes(f.status) ? 5 : 0
  return phases.map((k, i) => (i < n && !f.issues?.includes(k) ? 100 : 0))
}
export function points(weights, values, verified) {
  return [...values, verified ? 100 : 0].reduce((s, v, i) => s + v * weights[i], 0) / 100
}
export const score = (f) => points(weightsOf(f), valuesOf(f), f.status === 'verified')
export const percent = (n) => (n >= 100 ? 100 : Math.min(99, Math.round(n)))
// Project and per-screen views use the same evidence rows and weights.
export function summarize(rows) {
  const total = rows.length,
    done = rows.filter((r) => r.verified).length
  const weight = rows.reduce((n, r) => n + r.weight, 0)
  const result = { rows, total, done, weight }
  for (const key of ['implemented', 'verified', 'unknown']) {
    const set = rows.filter((r) => r[key]),
      sum = set.reduce((n, r) => n + r.weight, 0)
    result[key] = { sum, count: set.length, value: weight ? percent((sum * 100) / weight) : null }
  }
  return result
}
// Redistribute only the remaining planning weights. An excluded phase earns no points.
export function applicableWeights(initial, excluded = []) {
  const kept = initial.map((v, i) => (excluded.includes(phases[i]) ? 0 : v))
  const sum = kept.reduce((a, b) => a + b, 0)
  if (!sum) return [0, 0, 0, 0, 0, 100]
  const result = kept.map((v) => Math.floor((v * 100) / sum))
  let remaining = 100 - result.reduce((a, b) => a + b, 0)
  for (const i of kept
    .map((_, i) => i)
    .sort((a, b) => ((kept[b] * 100) % sum) - ((kept[a] * 100) % sum))) {
    if (!remaining) break
    result[i]++
    remaining--
  }
  return result
}
export function saveEffort(f, { values, weights, reason, assessed }, locked = false) {
  if (!validWeights(weights)) throw Error('단계별 배점은 0~100 사이의 정수이고 합계가 100이어야 해요.')
  if (!validValues(values)) throw Error('진척은 0~100 사이의 정수로 입력하세요.')
  const changed = values.some((v, i) => v !== valuesOf(f)[i])
  if (changed && locked) throw Error('예제 진척은 실행 결과로 갱신합니다.')
  const reweighted = weights.some((w, i) => (w === 0) !== (weightsOf(f)[i] === 0))
  if (changed || (!locked && f.status !== 'verified' && (assessed || (reweighted && unfinished(f))))) {
    const gaps = phases.filter((k, i) => weights[i] > 0 && values[i] < full)
    // Planning edits alone cannot replace a recorded test result.
    if (!hasResult(f)) {
      f.status = gaps[0] || 'check'
      f.issues = gaps.slice(1)
    }
    f.effort = {
      weights: [...weights],
      values: [...values],
      reason: String(reason || '직접 조정').slice(0, 1600),
    }
  } else f.effort = { ...f.effort, weights: [...weights] }
}
export function advance(f, next) {
  const from = phases.indexOf(f.status)
  if (from >= 0 && validValues(f.effort?.values)) {
    const values = [...f.effort.values]
    values[from] = 100
    f.effort = { ...f.effort, values, reason: '작업 반영 후 추정' }
    if (next === 'check') {
      const pending = phases.find((_, i) => values[i] < full && weightsOf(f)[i] > 0)
      if (pending) next = pending
    }
  }
  f.status = next
}
// The code of the screen has been written, so its mock-up is over. What is left on the server or
// in the connection stays open, and nothing here counts as checked.
export function screenMade(f) {
  const made = phases.slice(0, 3)
  f.issues = (f.issues || []).filter((k) => !made.includes(k))
  if (validValues(f.effort?.values))
    f.effort = { ...f.effort, values: f.effort.values.map((v, i) => (i < 3 ? full : v)) }
  if (!unbuilt(f)) return
  const values = f.effort?.values
  const left = validValues(values)
    ? phases.find((_, i) => values[i] < full && weightsOf(f)[i] > 0)
    : undefined
  f.status = left || f.issues.shift() || 'check'
}
export function reviewed(f, estimate) {
  const next = { ...f, status: 'check' }
  saveEffort(next, {
    ...estimate,
    weights: applicableWeights(weightsOf(f), estimate.excluded),
    assessed: true,
  })
  return { status: next.status, issues: next.issues, effort: next.effort }
}
export function completed(f) {
  if (f.effort) f.effort = { weights: weightsOf(f) }
}
