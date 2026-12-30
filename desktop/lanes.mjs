import os from 'node:os'

// Every check opens its own hidden page and mostly waits for it, so several run side by side.
// Half of the processors stay free for the app and for whatever else the user runs.
export const lanes = Math.max(3, Math.min(6, Math.floor(os.availableParallelism() / 2)))
export async function sideBySide(jobs, work, signal) {
  let next = 0,
    done = 0
  const lane = async () => {
    while (next < jobs.length && !signal?.aborted) {
      await work(jobs[next++], () => jobs.length - done)
      done++
    }
  }
  await Promise.all(Array.from({ length: Math.min(lanes, jobs.length) }, lane))
}
