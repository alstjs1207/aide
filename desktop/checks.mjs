import fs from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { readText, hash } from './analyze.mjs'
import { scriptTree, references, resolveReference } from './references.mjs'
import { secret } from './discovery.mjs'

const run = promisify(execFile)
const safe = (s) => !secret.test(s) && !/[\r\n@]/.test(s)
const paths = ['/opt/homebrew/bin/node', '/usr/local/bin/node', '/usr/bin/node']

// Only top-level, named, literal tests with assertions. The runner must report
// the same name exactly once. Never forward TAP output, logs or test bodies.
export function testCases(p, file) {
  if (
    !/\.(?:test|spec)\.[cm]?js$/.test(file) ||
    p.scan.files[file]?.type !== 'test' ||
    !safe(file) ||
    !/^[\w./-]+$/.test(file) ||
    file.startsWith('-')
  )
    return []
  const text = readText(p.root, file)
  if (!/['"]node:test['"]/.test(text) || text.length > 150000 || hash(text) !== p.scan.files[file].hash)
    return []
  const mocked =
    /\b(?:mock\w*|fake\w*|stub\w*|harness|globalThis|createClient|playerId|fetch|Request|Response|proxy)\b/i.test(
      text,
    )
  const imports = references(file, text)
    .map((x) => resolveReference(p.scan.files, file, x))
    .filter((x) => x && safe(x))
    .slice(0, 20)
  const tests = []
  for (const { expression: call } of scriptTree(file, text).body) {
    if (call?.type !== 'CallExpression' || !['test', 'it'].includes(call.callee.name)) continue
    const [title, fn] = call.arguments
    if (
      title?.type !== 'StringLiteral' ||
      !safe(title.value) ||
      title.value.length > 155 ||
      !['ArrowFunctionExpression', 'FunctionExpression'].includes(fn?.type)
    )
      continue
    const asserts = text
      .slice(fn.start, fn.end)
      .split('\n')
      .filter((l) => /^\s*assert[.(]/.test(l) && l.length < 125 && safe(l))
      .map((l) => l.trim())
    if (!asserts.length) continue
    // Retain the ordered operation names and numeric parameters, not arbitrary
    // argument strings, test bodies, runtime output or browser data.
    const operations = []
    function collect(n) {
      if (!n?.type || operations.length >= 32) return
      if (n.type === 'CallExpression') {
        const name = n.callee?.property?.name || n.callee?.name
        if (n.callee?.object?.name === 'assert' || name === 'assert') return
        if (name && /^[a-zA-Z_$][\w$]{0,39}$/.test(name) && safe(name)) {
          const numbers = n.arguments
            .filter((v) => v.type === 'NumericLiteral' && v.value >= 0 && v.value <= 100000)
            .map((v) => v.value)
          operations.push(name + '(' + numbers.join(',') + ')')
        }
      }
      for (const v of Object.values(n))
        if (Array.isArray(v)) v.forEach(collect)
        else if (v?.type) collect(v)
    }
    if (!mocked) collect(fn.body)
    tests.push({
      file,
      imports,
      digest: hash(text),
      name: title.value,
      line: call.loc.start.line,
      mocked,
      operations: operations.join(' ').slice(0, 400),
      asserts: [...new Set(asserts)].join(' ').slice(0, mocked ? 120 : 1100),
    })
  }
  return tests.filter((t) => tests.filter((x) => x.name === t.name).length === 1)
}

export function tapStatus(stdout, name) {
  if (!/^1\.\.\d+$/m.test(stdout) || !/^# tests \d+$/m.test(stdout)) return 'unavailable'
  const matches = stdout
    .split('\n')
    .map((line) => /^(not ok|ok) \d+ - (.+)$/.exec(line))
    .filter((m) => m && m[2] === name)
  return matches.length !== 1 ? 'unavailable' : matches[0][1] === 'ok' ? 'pass' : 'fail'
}

// Use a fixed system runtime with both macOS sandboxing and Node permissions.
// No package scripts, project binaries, user env, credentials, subprocesses or network.
export async function inspectTests(p, signal) {
  const files = Object.keys(p.scan.files)
    .filter((f) => p.scan.files[f].type === 'test')
    .sort()
  const suites = []
  for (const file of files.slice(0, 100)) {
    try {
      const cases = testCases(p, file)
      if (cases.length) suites.push({ file, cases })
    } catch {
      /* unsupported or changed source */
    }
    if (suites.length === 16) break
  }
  const node = process.platform === 'darwin' && paths.find((x) => fs.existsSync(x))
  const readable = Object.keys(p.scan.files).filter(
    (f) =>
      /\.[cm]?js$|^package\.json$/.test(f) &&
      !/(?:^|[./_-])(?:secret|credentials?|config|tokens?|passwords?|private)(?:[./_-]|$)/i.test(f),
  )
  const literal = (value) => '(literal ' + JSON.stringify(value) + ')'
  const bin = node && fs.realpathSync(node)
  const policy =
    bin &&
    `(version 1)(deny default)(import "system.sb")
    (allow process-exec ${literal(bin)})
    (allow sysctl-read)(allow file-read-metadata)
    (allow file-read* (subpath "/opt/homebrew/Cellar") (subpath "/opt/homebrew/opt")
       (subpath "/usr/local/Cellar") (subpath "/usr/local/opt") ${literal(bin)}
       ${literal(p.root)} (literal "/dev/urandom") (literal "/dev/null") ${readable.map((f) => literal(p.root + '/' + f)).join(' ')})`
  const results = []
  for (const { file, cases } of suites) {
    if (signal?.aborted) throw Error('요청을 중지했어요.')
    let output = ''
    if (policy && Buffer.byteLength(policy) < 100000) {
      try {
        const result = await run(
          '/usr/bin/sandbox-exec',
          [
            '-p',
            policy,
            bin,
            '--openssl-config=/dev/null',
            '--permission',
            '--allow-fs-read=' + p.root,
            '--max-old-space-size=160',
            '--test',
            '--test-isolation=none',
            '--test-reporter=tap',
            file,
          ],
          {
            cwd: p.root,
            env: { LANG: 'en_US.UTF-8' },
            signal,
            timeout: 3500,
            killSignal: 'SIGKILL',
            maxBuffer: 256000,
          },
        )
        output = result.stdout
      } catch (error) {
        if (error.code === 1 && /^# fail [1-9]/m.test(error.stdout)) output = error.stdout
      }
    }
    for (const t of cases)
      results.push({ ...t, id: 'U' + (results.length + 1), status: tapStatus(output, t.name) })
  }
  return results
}
