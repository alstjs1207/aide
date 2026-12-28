import fs from 'node:fs'
import path from 'node:path'
import { save, load } from './store.mjs'

const day = (at) => {
  const d = new Date(at)
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()]
    .map((n) => String(n).padStart(2, '0'))
    .join('-')
}
const valid = (v) => !!v && typeof v.days === 'object' && !Array.isArray(v.days)
const count = (n) => (Number.isFinite(n) && n > 0 ? Math.round(n) : 0)
const empty = () => ({ calls: 0, background: 0, input: 0, output: 0 })
export const limits = [0, 10, 30, 100]

// Only counters are stored: never a prompt, an answer or an account.
export class Usage {
  constructor() {
    this.data = { days: {}, limit: 30 }
  }
  use(folder) {
    this.path = path.join(folder, 'usage.json')
    if (fs.existsSync(this.path))
      try {
        const { days, limit } = load(this.path, valid).value
        this.data = { days, limit: limits.includes(limit) ? limit : 30 }
      } catch {
        /* Counting restarts when the file cannot be read. */
      }
    return this
  }
  store() {
    if (!this.path) return
    try {
      save(this.path, this.data, valid)
    } catch {
      /* A full disk must not fail the AI answer being counted. */
    }
  }
  start(background, at = Date.now()) {
    const entry = (this.data.days[day(at)] ??= empty())
    entry.calls++
    if (background) entry.background++
    const known = Object.keys(this.data.days).sort()
    for (const old of known.slice(0, -31)) delete this.data.days[old]
    this.store()
    return (tokens) => {
      entry.input += count(tokens?.input)
      entry.output += count(tokens?.output)
      this.store()
    }
  }
  setLimit(limit) {
    if (!limits.includes(limit)) throw Error('자동 설계 한도를 선택하세요.')
    this.data.limit = limit
    this.store()
  }
  today(at = Date.now()) {
    return { ...empty(), ...this.data.days[day(at)], limit: this.data.limit }
  }
  exhausted(at = Date.now()) {
    return this.today(at).background >= this.data.limit
  }
}
export const usage = new Usage()
// Providers name the same counters differently.
export function tokensOf(u) {
  if (!u) return
  const claude = 'cache_read_input_tokens' in u || 'cache_creation_input_tokens' in u
  return {
    input:
      count(u.input_tokens) +
      (claude ? count(u.cache_read_input_tokens) + count(u.cache_creation_input_tokens) : 0),
    output: count(u.output_tokens),
  }
}
