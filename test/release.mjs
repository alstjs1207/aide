import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const version = JSON.parse(fs.readFileSync('package.json', 'utf8')).version
const target = 'Aide-darwin-arm64'
const release = path.join('release', version)
const bundle = path.join(release, target, 'Aide.app')
const resources = path.join(bundle, 'Contents/Resources/app')
const zip = 'release/Aide-' + version + '-mac-arm64.zip'
const files = [
  'package.json',
  ...['desktop', 'example', 'dist'].flatMap((dir) =>
    fs
      .readdirSync(dir, { recursive: true })
      .map((f) => path.join(dir, f))
      .filter((f) => fs.statSync(f).isFile() && !f.endsWith('.DS_Store')),
  ),
]
test('release · runnable Apple Silicon executable, icon and valid local signature', () => {
  const binary = path.join(bundle, 'Contents/MacOS/Aide')
  fs.accessSync(binary, fs.constants.X_OK)
  assert.match(execFileSync('/usr/bin/file', [binary], { encoding: 'utf8' }), /arm64/)
  assert.ok(
    fs.readdirSync(path.join(bundle, 'Contents/Resources')).some((name) => name.endsWith('.icns')),
  )
  execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle])
})
test('release · packaged app matches current desktop, renderer, example and manifest', () => {
  for (const f of files)
    assert.ok(fs.readFileSync(path.join(resources, f)).equals(fs.readFileSync(f)), f)
  assert.ok(fs.statSync(path.join(resources, 'dist/NOTICE.md')).size > 100)
  assert.deepEqual(
    fs
      .readdirSync(resources)
      .filter((f) => !f.startsWith('.'))
      .sort(),
    ['desktop', 'dist', 'example', 'package.json'],
  )
})
test('release · ZIP has intact entries, notices and byte-identical application code', () => {
  execFileSync('/usr/bin/unzip', ['-tq', zip])
  for (const f of [...new Set([...files, 'dist/NOTICE.md'])]) {
    const name = path.join(resources, f)
    const entry = path.relative(release, name)
    const bytes = execFileSync('/usr/bin/unzip', ['-p', zip, entry], { maxBuffer: 8 * 1024 * 1024 })
    assert.ok(bytes.equals(fs.readFileSync(name)), entry)
  }
  const names = execFileSync('/usr/bin/unzip', ['-Z1', zip], {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  }).split('\n')
  for (const f of ['LICENSE', 'LICENSES.chromium.html', 'Aide.app/Contents/MacOS/Aide'])
    assert.ok(names.includes(target + '/' + f), f)
})
