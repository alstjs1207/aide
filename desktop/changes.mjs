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
// The files of a proposal that are no longer what it was written for.
export const changedFiles = (root, changes) =>
  changes
    .filter((c) => {
      try {
        return !validChange(c) || !unchangedSince(root, c)
      } catch {
        return true
      }
    })
    .map((c) => String(c?.file || ''))
export const stillApplied = (root, c) => current(root, c.file) === c.after
const undoRequest =
  /^(?:방금\s*)?(?:적용(?:한|했던)?\s*)?(?:(?:코드|변경\s*(?:안|사항)?|수정\s*사항|구현)(?:을|를)?\s*)?(?:(?:다시\s*)?(?:되돌려|(?:원래대로|이전으로)\s*(?:돌려|되돌려|해))\s*(?:놔|놓아)?\s*(?:줘|주세요|줘요)?|적용\s*취소(?:해\s*(?:줘|주세요))?)[.!]*$/u
export const undoes = (text) => undoRequest.test(text.trim())

// The conditions a proposal implements, or would reword, are no longer the ones it was made for.
export const conditionsMoved = (p, { checks, revisions }) =>
  !!checks?.some((c) => !p.features.some((f) => f.id === c.id && sameCondition(f, c))) ||
  !!revisions?.some((r) => !p.features.some((f) => f.id === r.id && f.condition === r.before.condition))
// A proposal never disappears without a word: which one, why, and how to get a new one.
export function cancelNote(p, entry, reason) {
  const f = p.features.find((x) => x.id === entry.feature)
  const files = Array.isArray(entry.changes) ? changedFiles(p.root, entry.changes) : []
  const why = files.length
    ? '변경안을 만든 뒤 파일이 바뀌었어요(' + files.join(', ') + ').'
    : !sameCondition(f, entry) || conditionsMoved(p, entry)
      ? '변경안을 만든 뒤 완료 조건이 바뀌었어요.'
      : reason || '변경안을 만든 뒤 이 조건의 기획이나 상태가 바뀌었어요.'
  return (
    '적용하지 않은 변경안을 취소했어요. ' +
    why +
    ' 지금 상태에 맞춰 다시 만들려면 “같은 내용으로 다시 구현해 줘”라고 요청하세요.'
  )
}

// What applying a change and checking it afterwards can write on a condition.
const links = [
  'files',
  'proof',
  'implementation',
  'supplement',
  'chatCheck',
  'chatReplay',
  'chatPicture',
  'sameBefore',
  'pendingReason',
  'retryScope',
]
const linksOf = (f) =>
  structuredClone(Object.fromEntries(links.filter((k) => f[k] !== undefined).map((k) => [k, f[k]])))
const stateOf = (f) => {
  const { id: feature, status, issues, effort } = f
  return { ...structuredClone({ feature, status, issues, effort }), links: linksOf(f) }
}
const alike = (a, b) => JSON.stringify(a) === JSON.stringify(b)
// Puts a condition back to where it was before the change. What was linked or decided after the
// change was applied is the user's own and stays.
export function restoreState(f, { status, issues, effort, links: before, after }, exists) {
  Object.assign(f, { status, issues: issues || [], effort })
  delete f.suggestion
  const linked = f.files
  f.files = f.files.filter(exists)
  // Undo records written before 1.27 hold neither the evidence nor the linked files.
  if (!before || !after) return false
  const kept = (after.files || []).concat(before.files)
  // A file taken off the condition after the change stays off.
  const dropped = (after.files || []).filter((file) => !linked.includes(file))
  f.files = [
    ...new Set([
      ...before.files.filter((file) => !dropped.includes(file)),
      ...f.files.filter((file) => !kept.includes(file)),
    ]),
  ]
  let whole = f.files.length === before.files.length
  for (const key of links.slice(1)) {
    if (!alike(f[key], after[key])) {
      whole = false
      continue
    }
    if (before[key] === undefined) delete f[key]
    else f[key] = structuredClone(before[key])
  }
  return whole
}

// The folders a change makes, the deepest first.
function newFolders(root, changes) {
  const made = new Set()
  for (const { file, before } of changes)
    if (before === null)
      for (let at = path.posix.dirname(file); at !== '.' && at !== '/'; at = path.posix.dirname(at))
        if (!fs.existsSync(path.join(root, at))) made.add(at)
  return [...made].sort((a, b) => b.length - a.length)
}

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
    return [...states.filter((s) => !s.beside).map((s) => s.feature), ...added.map((a) => a.id)]
  }
  // Called before the project files change. A failed apply removes its entry again.
  // `beside` are other conditions proved with the same files, `root` is where the files are.
  remember(key, f, changes, revisions = [], others = [], beside = [], root) {
    const data = this.open(key)
    const entry = {
      id: id(),
      at: Date.now(),
      feature: f.id,
      title: f.title,
      changes: changes.map(({ file, before, after }) => ({ file, before, after })),
      revisions,
      states: [
        ...[f, ...others].map(stateOf),
        ...beside
          .filter((v) => v !== f && !others.includes(v))
          .map((v) => ({ ...stateOf(v), beside: true })),
      ],
      ...(root && { folders: newFolders(root, changes) }),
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
  // How the conditions stand once the change is applied and checked, to tell that apart from
  // what the user does with them later.
  settle(p, entry) {
    for (const state of entry.states) {
      const f = [...p.features, ...(p.archived || [])].find((x) => x.id === state.feature)
      if (f) state.after = linksOf(f)
    }
    this.write(p.id)
  }
  forget(key, entry) {
    const data = this.open(key)
    data.applied = data.applied.filter((e) => e.id !== entry.id)
    this.write(key)
  }
  // A correction the app made by itself belongs to the change it corrects, so one undo takes both
  // back. A file somebody edited in between keeps the two apart.
  join(key) {
    const data = this.open(key)
    const [last, first] = data.applied
    if (!first) return
    const at = new Map(first.changes.map((c) => [c.file, c]))
    const follows = ({ file, before }) => !at.has(file) || at.get(file).after === before
    if (!last.changes.every(follows)) return
    for (const c of last.changes)
      at.set(c.file, at.has(c.file) ? { ...at.get(c.file), after: c.after } : c)
    first.changes = [...at.values()]
    first.folders = [...new Set([...(first.folders || []), ...(last.folders || [])])].sort(
      (a, b) => b.length - a.length,
    )
    first.states.push(
      ...last.states.filter(
        (s) =>
          !first.states.some((x) => x.feature === s.feature) &&
          !first.added?.some((x) => x.id === s.feature),
      ),
    )
    data.applied = data.applied.filter((e) => e !== last)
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
    // Folders the change made go with it, unless something else is in them by now.
    for (const folder of entry.folders || [])
      try {
        fs.rmdirSync(path.join(p.root, folder))
      } catch {}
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
        !changedFiles(p.root, entry.changes).length
      )
    })
  }
  // Proposals saved last time that are no longer among the current ones.
  dropped(key, current) {
    return this.open(key).pending.filter(
      (entry) => !current.some((x) => x.thread === entry.thread && x.feature === entry.feature),
    )
  }
}
