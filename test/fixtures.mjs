import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'

export function fixture(t, prefix = 'aide-unit-') {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const file = (name) => path.join(root, name)
  const write = (name, value) => {
    fs.mkdirSync(path.dirname(file(name)), { recursive: true })
    fs.writeFileSync(file(name), value)
    return file(name)
  }
  return { root, file, write, read: (name) => fs.readFileSync(file(name), 'utf8') }
}

// Every path of a project with its mode and text. Aide keeps its own records under .aide, and
// a repository its own under .git.
export function tree(root) {
  const found = {}
  const visit = (folder) => {
    for (const item of fs.readdirSync(path.join(root, folder), { withFileTypes: true })) {
      const name = path.posix.join(folder, item.name)
      if (['.aide', '.git', 'node_modules'].includes(name)) continue
      const full = path.join(root, name)
      const mode = (fs.lstatSync(full).mode & 0o777).toString(8)
      if (item.isDirectory()) {
        found[name + '/'] = mode
        visit(name)
      } else found[name] = mode + ' ' + (item.isSymbolicLink() ? fs.readlinkSync(full) : hex(full))
    }
  }
  visit('')
  return found
}
// Readable text as it is, so that a failure shows what was written. Anything a UTF-8 reading
// would change, such as EUC-KR, is compared byte by byte: two broken letters look the same.
export const hex = (file) => {
  const data = fs.readFileSync(file)
  const text = data.toString()
  return data.includes(0) || !Buffer.from(text).equals(data) ? 'base64:' + data.toString('base64') : text
}
const made = (mode) => (mode & ~process.umask()).toString(8)
// What the project holds once exactly these files have these texts. `null` removes a file.
export function after(before, files) {
  const next = { ...before }
  for (const [name, text] of Object.entries(files)) {
    if (text === null) {
      delete next[name]
      continue
    }
    next[name] = (before[name]?.split(' ')[0] || made(0o666)) + ' ' + text
    const parts = name.split('/').slice(0, -1)
    parts.forEach((_, i) => (next[parts.slice(0, i + 1).join('/') + '/'] ??= made(0o777)))
  }
  return next
}
// The paths one step changed, added or removed.
export async function changedPaths(root, act) {
  const before = tree(root)
  await act()
  const now = tree(root)
  return [...new Set([...Object.keys(before), ...Object.keys(now)])]
    .filter((name) => before[name] !== now[name])
    .sort()
}
// Runs one step and compares the whole project, not only the files the step was about.
// `edits` are the ones the proposal holds; without them nothing may change.
export async function changesOnly(root, edits, act) {
  const before = tree(root)
  const files = {}
  for (const { file, find, replace } of edits) {
    const old = files[file] ?? before[file]?.slice(before[file].indexOf(' ') + 1)
    files[file] = old === undefined ? replace : old.replace(find, () => replace)
  }
  const result = await act()
  assert.deepEqual(tree(root), after(before, files))
  return result
}

// The CLI substitute only exists in the disposable folder. No real credentials are needed.
export function fakeCodex(folder) {
  const bin = path.join(folder, 'test-bin')
  fs.mkdirSync(bin, { recursive: true })
  for (const key of ['codex', 'claude']) {
    const executable = path.join(bin, key)
    fs.copyFileSync(new URL('./fixtures/' + key + '.cjs', import.meta.url), executable)
    fs.chmodSync(executable, 0o700)
  }
  const set = (next) => fs.writeFileSync(path.join(bin, 'scenario.json'), JSON.stringify(next))
  set({})
  return {
    set,
    env: {
      PATH: [bin, path.dirname(process.execPath), process.env.PATH].join(path.delimiter),
      CODEX_HOME: path.join(folder, 'fake-codex-home'),
      CLAUDE_CONFIG_DIR: path.join(folder, 'fake-claude-home'),
    },
    last: () => JSON.parse(fs.readFileSync(path.join(bin, 'request.json'), 'utf8')),
  }
}

export function localRepository(root, url = 'https://example.invalid/group/sample.git') {
  const git = (...args) =>
    execFileSync('/usr/bin/git', ['-c', 'core.hooksPath=/dev/null', ...args], {
      cwd: root,
      encoding: 'utf8',
    })
  git('init', '--quiet', '--template=', '--initial-branch=main')
  git('remote', 'add', 'origin', url)
  return git
}
