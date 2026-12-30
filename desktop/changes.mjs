// Source snapshots for undo and proposals still under review. They stay in the
// private app profile and never enter the shared project record.
import { sameCondition } from './condition-rules.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { id, readText, safeName, sourcePath } from './analyze.mjs'
import { load, save } from './store.mjs'

const keep = 20
const validChange = (c) =>
  safeName(c?.file) && (c.before === null || typeof c.before === 'string') && typeof c.after === 'string'
const valid = (v) => Array.isArray(v?.applied) && Array.isArray(v?.pending)
const current = (root, file) => (fs.existsSync(path.join(root, file)) ? readText(root, file) : null)
// The one rule for whether a change still fits the file it was written for, and whether the
// file is still the one the change left behind.
export const unchangedSince = (root, c) => current(root, c.file) === c.before
export const stillApplied = (root, c) => current(root, c.file) === c.after
const undoRequest =
  /^(?:방금\s*)?(?:적용(?:한|했던)?\s*)?(?:(?:코드|변경\s*(?:안|사항)?|수정\s*사항|구현)(?:을|를)?\s*)?(?:(?:다시\s*)?(?:되돌려|(?:원래대로|이전으로)\s*(?:돌려|되돌려|해))\s*(?:놔|놓아)?\s*(?:줘|주세요|줘요)?|적용\s*취소(?:해\s*(?:줘|주세요))?)[.!]*$/u
export const undoes = (text) => undoRequest.test(text.trim())

const stateOf = ({ id: feature, status, issues, effort }) =>
  structuredClone({ feature, status, issues, effort })

export class ChangeBook {
  constructor(folder) {
    this.folder = folder
    this.cache = new Map()
  }
  file(key) {
    return path.join(this.folder, key + '.changes.json')
  }
  open(key) {
    if (!this.cache.has(key)) {
      let data = { applied: [], pending: [] }
      if (fs.existsSync(this.file(key)))
        try {
          data = load(this.file(key), valid).value
        } catch {
          /* A damaged backup only disables undo for earlier changes. */
        }
      this.cache.set(key, data)
    }
    return this.cache.get(key)
  }
  write(key) {
    save(this.file(key), this.open(key), valid)
  }
  latest(key) {
    const entry = this.open(key).applied[0]
    if (!entry) return
    const { changes, states, revisions, added, ...rest } = entry
    return { ...rest, files: changes.map((c) => c.file) }
  }
  // The conditions the last applied change implemented.
  recent(key) {
    const { states = [], added = [] } = this.open(key).applied[0] || {}
    return [...states.map((s) => s.feature), ...added.map((a) => a.id)]
  }
  // Called before the project files change. A failed apply removes its entry again.
  remember(key, f, changes, revisions = [], others = []) {
    const data = this.open(key)
    const entry = {
      id: id(),
      at: Date.now(),
      feature: f.id,
      title: f.title,
      changes: changes.map(({ file, before, after }) => ({ file, before, after })),
      revisions,
      states: [f, ...others].map(stateOf),
    }
    data.applied = [entry, ...data.applied].slice(0, keep)
    this.write(key)
    return entry
  }
  // Conditions that came with the change leave with it.
  added(key, entry, list) {
    entry.added = list.map(({ id, condition }) => ({ id, condition }))
    this.write(key)
  }
  forget(key, entry) {
    const data = this.open(key)
    data.applied = data.applied.filter((e) => e.id !== entry.id)
    this.write(key)
  }
  revert(p, key) {
    const entry = this.open(p.id).applied[0]
    if (!entry || entry.id !== key) throw Error('되돌릴 변경을 찾을 수 없어요.')
    if (!entry.changes.every(validChange)) throw Error('보관한 원본을 확인할 수 없어요.')
    for (const c of entry.changes)
      if (!stillApplied(p.root, c))
        throw Error('적용한 뒤 파일이 다시 바뀌어 되돌리지 않았어요. ' + c.file)
    const written = []
    const put = (c, text) => {
      const file = sourcePath(p.root, c.file, { create: true })
      if (text === null) return fs.unlinkSync(file)
      const tmp = file + '.' + id() + '.tmp'
      try {
        const mode = fs.existsSync(file) ? fs.statSync(file).mode & 0o777 : 0o644
        fs.writeFileSync(tmp, text, { flag: 'wx', mode })
        fs.renameSync(tmp, file)
      } finally {
        fs.rmSync(tmp, { force: true })
      }
    }
    try {
      for (const c of entry.changes) {
        put(c, c.before)
        written.push(c)
      }
    } catch (error) {
      for (const c of written) put(c, c.after)
      throw error
    }
    this.forget(p.id, entry)
    return entry
  }
  savePending(key, pending) {
    const data = this.open(key)
    if (JSON.stringify(data.pending) === JSON.stringify(pending)) return
    data.pending = pending
    this.write(key)
  }
  // Only proposals that still match both their condition and the files survive a restart.
  pending(p) {
    return this.open(p.id).pending.filter((entry) => {
      const f = p.features.find((x) => x.id === entry.feature)
      return (
        f &&
        sameCondition(f, entry) &&
        Array.isArray(entry.changes) &&
        entry.changes.length > 0 &&
        entry.changes.every((c) => {
          try {
            return validChange(c) && unchangedSince(p.root, c)
          } catch {
            return false
          }
        })
      )
    })
  }
}
