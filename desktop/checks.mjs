import { maxText, patterns } from './limits.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { readText, hash } from './analyze.mjs'
import { scriptTree, references, resolveReference } from './references.mjs'
import { secret } from './discovery.mjs'

const run = promisify(execFile)
const require = createRequire(import.meta.url)
const nodeRunner = /['"]node:test['"]/
const otherRunner = /['"](?:vitest|@jest\/globals)['"]|\bexpect\s*\(/
const privateFile = /(?:^|[./_-])(?:secret|credentials?|config|tokens?|passwords?|private)(?:[./_-]|$)/i
const named = /(?:api[_-]?key|secret|token|password|credential)\s*[=:]/i
const safe = (s) => !secret.test(s) && !named.test(s) && !/[\r\n@]/.test(s)
const paths = ['/opt/homebrew/bin/node', '/usr/local/bin/node', '/usr/bin/node']

// Only top-level, named, literal tests with assertions. The runner must report
// the same name exactly once. Never forward TAP output, logs or test bodies.
export function testCases(p, file) {
  if (
    !patterns.testFile.test(file) ||
    p.scan.files[file]?.type !== 'test' ||
    !safe(file) ||
    !/^[\w./-]+$/.test(file) ||
    file.startsWith('-')
  )
    return []
  const text = readText(p.root, file)
  if (text.length > 150000 || hash(text) !== p.scan.files[file].hash) return []
  const native = nodeRunner.test(text)
  if (native ? !/\.[cm]?js$/.test(file) : !otherRunner.test(text)) return []
  const mocked =
    /\b(?:vi\.|jest\.|mock\w*|fake\w*|stub\w*|harness|globalThis|createClient|playerId|fetch|Request|Response|proxy)(?:\b|(?<=\.))/i.test(
      text,
    )
  const imports = references(file, text)
    .map((x) => resolveReference(p.scan.files, file, x, p.scan.aliases))
    .filter((x) => x && safe(x))
    .slice(0, 20)
  const tests = []
  const calls = []
  const functions = ['ArrowFunctionExpression', 'FunctionExpression']
  function visit(body, prefix) {
    for (const { expression: call } of body) {
      if (call?.type !== 'CallExpression') continue
      const [title, fn] = call.arguments
      // Runners group tests. Their full name joins the groups.
      if (['describe', 'suite'].includes(call.callee.name) && prefix.length < 5) {
        if (fixed(title) && functions.includes(fn?.type) && fn.body.body)
          visit(fn.body.body, [...prefix, fixed(title)])
      } else if (['test', 'it'].includes(call.callee.name)) calls.push([call, prefix])
    }
  }
  visit(scriptTree(file, text).body, [])
  for (const [call, prefix] of calls) {
    const title = fixed(call.arguments[0])
    // A test can take its options between the name and the function.
    const fn = call.arguments.slice(1).find((x) => functions.includes(x.type))
    if (!title || !safe(title) || title.length > 155 || !fn) continue
    const name = [...prefix, title].join(' > ')
    if (name.length > maxText.testName || !prefix.every(safe)) continue
    const asserts = statementsOf(fn.body)
      .map((n) => text.slice(n.start, n.end).replace(/\s+/g, ' ').trim())
      .filter(
        (l) =>
          (native ? /^(?:await )?assert[.(]/ : /^(?:await )?expect\(/).test(l) &&
          l.length < 400 &&
          safe(l),
      )
    if (!asserts.length) continue
    // Retain the ordered operation names and numeric parameters, not arbitrary
    // argument strings, test bodies, runtime output or browser data.
    const operations = []
    function collect(n) {
      if (!n?.type || operations.length >= 32) return
      if (n.type === 'CallExpression') {
        const name = n.callee?.property?.name || n.callee?.name
        if (n.callee?.object?.name === 'assert' || ['assert', 'expect'].includes(name)) return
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
      print: hash(text.slice(call.start, call.end)),
      name,
      line: call.loc.start.line,
      mocked,
      operations: operations.join(' ').slice(0, 400),
      lines: asserts,
      asserts: [...new Set(asserts)].join('\n').slice(0, mocked ? 120 : 1100),
    })
  }
  return tests.filter((t) => tests.filter((x) => x.name === t.name).length === 1)
}

// A name written out in full, with quotes or as a template without values.
const fixed = (node) =>
  node?.type === 'StringLiteral'
    ? node.value
    : node?.type === 'TemplateLiteral' && !node.expressions.length
      ? node.quasis[0].value.cooked
      : ''
// Every statement of a test, also one inside a loop, but none of a function declared in it.
function statementsOf(body) {
  const found = []
  const walk = (n) => {
    if (!n?.type || /Function/.test(n.type)) return
    if (n.type === 'ExpressionStatement') return found.push(n)
    for (const v of Object.values(n))
      if (Array.isArray(v)) v.forEach(walk)
      else if (v?.type) walk(v)
  }
  walk(body)
  return found
}

export function tapStatus(stdout, name) {
  if (!/^1\.\.\d+$/m.test(stdout) || !/^# tests \d+$/m.test(stdout)) return 'unavailable'
  const groups = new Map()
  const matches = []
  for (const line of stdout.split('\n')) {
    const heading = /^( *)# Subtest: (.+)$/.exec(line)
    if (heading) {
      groups.set(heading[1].length, heading[2])
      continue
    }
    const result = /^( *)(not ok|ok) \d+ - (.+)$/.exec(line)
    if (!result) continue
    const depth = result[1].length
    for (const key of groups.keys()) if (key >= depth) groups.delete(key)
    const title = [...groups.values(), result[3]].join(' > ')
    if (title === name && !/ # (?:SKIP|TODO)\b/i.test(result[3]))
      matches.push(result[2] === 'ok' ? 'pass' : 'fail')
  }
  return matches.length === 1 ? matches[0] : 'unavailable'
}

// Only files of the scanned project go into a bundle. Packages, settings and anything that
// may hold a credential stay out.
const projectModules = (p, own = () => null) => ({
  name: 'project-boundary',
  setup(api) {
    api.onResolve({ filter: /.*/ }, ({ path: name, importer, kind }) => {
      const kept = own(name, kind)
      if (kept) return kept
      const from = path.relative(p.root, importer).split(path.sep).join('/')
      // Pages without a build add a version to a module's address: './cues.mjs?v=3'.
      const plain = name.replace(/(?<=.)[?#].*$/, '')
      const target = resolveReference(p.scan.files, from, plain, p.scan.aliases)
      if (!target || privateFile.test(target)) return { errors: [{ text: '지원하지 않는 모듈' }] }
      return { path: path.join(p.root, target) }
    })
  },
})
const readFrom = (p, full) => readText(p.root, path.relative(p.root, full).split(path.sep).join('/'))

// The code that draws a result for the user to look at, with the project's own functions. It
// runs in a hidden page without a network, the same way as the project's screens.
export async function bundlePicture(p, code) {
  const { build } = require('esbuild')
  const boundary = projectModules(p)
  const { outputFiles } = await build({
    absWorkingDir: p.root,
    stdin: { contents: code, resolveDir: p.root, sourcefile: path.join(p.root, 'aide-picture.mjs') },
    write: false,
    bundle: true,
    platform: 'browser',
    format: 'iife',
    globalName: 'AidePicture',
    target: 'chrome120',
    logLevel: 'silent',
    tsconfigRaw: { compilerOptions: {} },
    plugins: [
      {
        name: boundary.name,
        setup(api) {
          boundary.setup(api)
          api.onLoad({ filter: /.*/ }, ({ path: full }) => ({
            contents: readFrom(p, full),
            loader: 'default',
          }))
        },
      },
    ],
  })
  return outputFiles[0].text
}

// Vitest and Jest tests run in the same sandbox as node:test. Aide bundles one test file with
// the project modules it imports and its own small interface. Packages stay unavailable.
async function bundleTest(p, file, folder) {
  const { build } = require('esbuild')
  const globals = path.join(import.meta.dirname, 'test-globals.mjs')
  const out = path.join(folder, hash(file) + '.mjs')
  const imported = /['"](?:vitest|@jest\/globals)['"]/.test(readText(p.root, file))
  await build({
    absWorkingDir: p.root,
    entryPoints: [path.join(p.root, file)],
    outfile: out,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    logLevel: 'silent',
    tsconfigRaw: { compilerOptions: {} },
    inject: imported ? [] : [globals],
    plugins: [
      {
        name: 'test-boundary',
        setup(api) {
          projectModules(p, (name, kind) => {
            if (kind === 'entry-point' || name === globals) return { path: name }
            if (['vitest', '@jest/globals'].includes(name)) return { path: globals }
            if (/^node:(?:assert|assert\/strict|test|path|util|url|crypto)$/.test(name))
              return { path: name, external: true }
          }).setup(api)
          api.onLoad({ filter: /.*/ }, ({ path: full }) => ({
            contents: full === globals ? fs.readFileSync(full, 'utf8') : readFrom(p, full),
            loader: 'default',
          }))
        },
      },
    ],
  })
  return out
}

// Runs the tests of a change against the code before it. A test that already passed there
// does not say that the change did anything.
export async function inspectEarlier(p, changes, signal, namedFiles) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aide-earlier-')))
  try {
    const files = {}
    for (const [name, info] of Object.entries(p.scan.files)) {
      if (info.type === 'asset' || privateFile.test(name)) continue
      const change = info.type !== 'test' && changes.find((c) => c.file === name)
      const text = change ? change.before : readText(p.root, name)
      if (text === null) continue
      fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
      fs.writeFileSync(path.join(root, name), text, { mode: 0o600 })
      files[name] = { ...info, hash: hash(text) }
    }
    return await inspectTests({ ...p, root, scan: { ...p.scan, files } }, signal, namedFiles)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}

// Use a fixed system runtime with both macOS sandboxing and Node permissions.
// No package scripts, project binaries, user env, credentials, subprocesses or network.
export async function inspectTests(p, signal, namedFiles) {
  const files = (namedFiles || Object.keys(p.scan.files).sort()).filter(
    (f) => p.scan.files[f]?.type === 'test',
  )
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
    (f) => /\.[cm]?js$|^package\.json$/.test(f) && !privateFile.test(f),
  )
  const literal = (value) => '(literal ' + JSON.stringify(value) + ')'
  const bin = node && fs.realpathSync(node)
  const projectFiles = [p.root, ...readable.map((f) => p.root + '/' + f)]
  const policyFor = (allowed) =>
    bin &&
    `(version 1)(deny default)(import "system.sb")
    (allow process-exec ${literal(bin)})
    (allow sysctl-read)(allow file-read-metadata)
    (allow file-read* (subpath "/opt/homebrew/Cellar") (subpath "/opt/homebrew/opt")
       (subpath "/usr/local/Cellar") (subpath "/usr/local/opt") ${literal(bin)}
       (literal "/dev/urandom") (literal "/dev/null") ${allowed.map(literal).join(' ')})`
  const results = []
  const folder = bin && fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aide-tests-')))
  try {
    for (const { file, cases } of suites) {
      if (signal?.aborted) throw Error('요청을 중지했어요.')
      let output = ''
      let entry = file
      if (bin && !nodeRunner.test(readText(p.root, file)))
        try {
          entry = await bundleTest(p, file, folder)
        } catch {
          entry = null // It needs a package or a file outside the supported set.
        }
      // A bundled copy needs nothing from the project folder.
      const cwd = entry === file ? p.root : folder
      const policy = entry && policyFor(entry === file ? projectFiles : [folder, entry])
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
              '--allow-fs-read=' + cwd,
              '--max-old-space-size=160',
              '--test',
              '--test-isolation=none',
              '--test-reporter=tap',
              path.relative(cwd, path.resolve(cwd, entry)),
            ],
            {
              cwd,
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
  } finally {
    if (folder) fs.rmSync(folder, { recursive: true, force: true })
  }
  return results
}
