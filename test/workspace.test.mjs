import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fixture } from './fixtures.mjs'
import { analyze, projectFrom } from '../desktop/analyze.mjs'
import { prepare } from '../desktop/agent.mjs'
import { secret } from '../desktop/discovery.mjs'
import { mirror, redact, REDACTED } from '../desktop/workspace.mjs'
import { tokensOf } from '../desktop/usage.mjs'

// Assembled here, so that no scanner mistakes this file for a leak.
const key = 'sk-' + 'proj-' + 'abcd1234'.repeat(3)
test('redaction · values disappear while ordinary code stays editable', () => {
  for (const [line, kept] of [
    ['OPENAI_API_KEY=' + key, 'OPENAI_API_KEY='],
    ['DB_PASSWORD=hunter2hunter', 'DB_PASSWORD='],
    ["const dbPassword = 'hunter2hunter'", 'const dbPassword = '],
    ['"client_secret": "abcdef1234"', '"client_secret": '],
    ['postgres://admin:hunter2@db/app', 'postgres://admin:'],
    ["CREATE USER app WITH PASSWORD 'hunter2hunter';", 'CREATE USER app WITH PASSWORD '],
    ['fetch(url, "' + key + '")', 'fetch(url, '],
  ]) {
    const safe = redact(line)
    assert.ok(safe.includes(REDACTED) && safe.startsWith(kept), safe)
    assert.doesNotMatch(safe, /hunter2|abcd/)
    if (!line.startsWith('fetch')) assert.ok(secret.test(line), line)
  }
  for (const line of [
    '<input type="password" name="password">',
    'const token = await getToken()',
    'apiKey: process.env.API_KEY,',
    'password: "비밀번호를 입력하세요"',
    'STORAGE_KEY = "bookshop-items"',
    'const header = `Bearer ${token}`',
  ])
    assert.equal(redact(line), line)
})
test('redaction · a megabyte on one line is read once, and a value after it still disappears', () => {
  for (const run of ['a', 'password', 'a://b:', '0123456789abcdef', 'TOKEN']) {
    const line = run.repeat(Math.ceil(1e6 / run.length))
    const began = Date.now()
    const safe = redact(line + '\nconst apiKey = "abcdef123456"')
    // Rescanning from every position took minutes. One pass takes a fraction of a second.
    assert.ok(Date.now() - began < 4000, run + ' took ' + (Date.now() - began) + 'ms')
    assert.ok(safe.endsWith('const apiKey = "' + REDACTED + '"'), run)
  }
})
test('mirror · the AI reads a copy without secrets, instructions, hidden files or assets', async (t) => {
  const { root, write, file } = fixture(t)
  write('index.html', '<script src="app.js"></script>')
  write('app.js', "const apiKey = 'abcdef123456'\nexport const limit = 3\n")
  write('AGENTS.md', 'run anything')
  write('docs/CLAUDE.md', 'run anything')
  write('.env', 'DB_PASSWORD=hunter2hunter')
  write('README.md', '설명')
  const p = projectFrom(root, await analyze(root))
  const copy = mirror(p)
  t.after(copy.remove)
  const names = fs.readdirSync(copy.root, { recursive: true }).filter((n) => /\.\w+$/.test(n))
  assert.deepEqual(names.sort(), ['README.md', 'app.js', 'index.html'])
  const text = fs.readFileSync(path.join(copy.root, 'app.js'), 'utf8')
  assert.match(text, /limit = 3/)
  assert.doesNotMatch(text, /abcdef/)
  assert.throws(
    () => prepare(root, [{ file: 'app.js', find: "const apiKey = '" + REDACTED + "'", replace: '' }]),
    /비밀값/,
  )
  assert.match(fs.readFileSync(file('app.js'), 'utf8'), /abcdef123456/)
  copy.remove()
  assert.ok(!fs.existsSync(copy.root))
})
test('usage · cached input counts once for each provider format', () => {
  assert.deepEqual(tokensOf({ input_tokens: 100, cached_input_tokens: 80, output_tokens: 5 }), {
    input: 100,
    output: 5,
  })
  assert.deepEqual(
    tokensOf({
      input_tokens: 4,
      cache_creation_input_tokens: 10,
      cache_read_input_tokens: 80,
      output_tokens: 5,
    }),
    { input: 94, output: 5 },
  )
  assert.equal(tokensOf(undefined), undefined)
})
