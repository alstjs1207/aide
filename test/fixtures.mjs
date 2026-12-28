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
