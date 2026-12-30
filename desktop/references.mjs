import { patterns } from './limits.mjs'
import path from 'node:path'
import { experimentEntry } from './static-paths.mjs'
import { jsx as parse } from './image-tools.mjs'

// Keep only the paths, not trees or source text, across frequent workspace scans.
const resolved = new Map()
const literal = (v) =>
  v?.type === 'StringLiteral'
    ? v.value
    : v?.type === 'TemplateLiteral' && !v.expressions.length
      ? v.quasis[0].value.cooked
      : null
export function scriptTree(file, source) {
  return parse(source, {
    sourceType: 'unambiguous',
    errorRecovery: true,
    attachComment: false,
    allowReturnOutsideFunction: true,
    allowAwaitOutsideFunction: true,
    plugins: [
      'decorators-legacy',
      'importAttributes',
      ...(/\.[cm]?ts$/i.test(file) ? [] : ['jsx']),
      'typescript',
    ],
  }).program
}
// a.b and f(), with or without the question mark of a?.b and f?.().
export const isMember = (n) => /MemberExpression$/.test(n?.type)
export const isCall = (n) => /^(?:Optional)?CallExpression$/.test(n?.type)
export function walk(root, visit) {
  const stack = [root]
  while (stack.length) {
    const node = stack.pop()
    visit(node)
    for (const field in node) {
      const value = node[field]
      if (Array.isArray(value)) {
        for (let i = value.length - 1; i >= 0; i--) if (value[i]?.type) stack.push(value[i])
      } else if (value?.type) stack.push(value)
    }
  }
}
function moduleLinks(file, source, collect) {
  walk(scriptTree(file, source), (node) => {
    if (
      [
        'ImportDeclaration',
        'ExportNamedDeclaration',
        'ExportAllDeclaration',
        'ImportExpression',
      ].includes(node.type)
    )
      collect(literal(node.source))
    if (node.type === 'TSExternalModuleReference') collect(literal(node.expression))
    if (
      node.type === 'CallExpression' &&
      (node.callee.type === 'Import' ||
        (node.callee.type === 'Identifier' && ['fetch', 'require'].includes(node.callee.name)))
    )
      collect(literal(node.arguments[0]))
    if (node.type === 'JSXAttribute' && ['src', 'href'].includes(node.name.name))
      collect(literal(node.value?.expression || node.value))
  })
}
// Path aliases look like packages. resolveReference() keeps only those that name a project file.
const aliased = /^(?:[@~#$][\w-]*|[\w-]+)\/[\w@./[\]()-]+$/
export function references(file, text, digest) {
  const ext = path.extname(file).toLowerCase()
  const key = ext + digest
  if (digest && resolved.has(key)) return resolved.get(key)
  const found = new Set()
  const html = /\.html?$/i.test(file)
  const add = (value) => {
    if (!value || value.length > 420 || found.size >= 2000 || /^(?:\/\/|[a-z][\w+.-]*:)/i.test(value))
      return
    // A leading # is a package import in scripts and a fragment in pages.
    const clean = value.split(html ? /[?#]/ : /[?]|(?!^)#/, 1)[0]
    if (clean && (html || /^(?:\.{1,2}\/|\/)/.test(clean) || aliased.test(clean))) found.add(clean)
  }
  if (patterns.script.test(file)) {
    try {
      moduleLinks(file, text, add)
    } catch {
      // Incomplete edits can fail parsing. Only retain obvious imports on their own line.
      for (const m of text.matchAll(
        /^\s*(?:import|export)\s+(?:[^;'"()\x60]*?\sfrom\s+)?['"]([^'"]+)['"]/gm,
      ))
        add(m[1])
    }
  } else {
    for (const m of text.matchAll(
      /(?:\b(?:src|href)\s*=\s*|(?:fetch|require|import)\(\s*|(?:import|export)\s+(?:[^;'"]{0,1500}?\sfrom\s+)?)['"]([^'"]+)['"]/gi,
    ))
      add(m[1])
  }
  const result = [...found]
  if (digest && result.length < 100) {
    if (resolved.size >= 1200) resolved.delete(resolved.keys().next().value)
    resolved.set(key, result)
  }
  return result
}

const tolerant = (text) =>
  JSON.parse(
    text
      .replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m, string) => string || '')
      .replace(/,(\s*[}\]])/g, '$1'),
  )
const inside = (dir, to) => {
  const full = path.posix.normalize(path.posix.join(dir || '.', to))
  return full.startsWith('..') ? null : full === '.' ? '' : full
}
// Read path aliases as data. Configuration modules are never executed.
export function aliasesFrom(file, text) {
  const dir = path.posix.dirname(file) === '.' ? '' : path.posix.dirname(file)
  const found = []
  const add = (prefix, to, exact = false) => {
    const target = inside(dir, to)
    if (target !== null && found.length < 60) found.push({ dir, prefix, target, exact })
  }
  if (/(?:^|\/)[tj]sconfig(?:\.\w+)?\.json$/.test(file)) {
    try {
      const { baseUrl, paths } = tolerant(text).compilerOptions || {}
      for (const [key, targets] of Object.entries(paths || {}))
        for (const to of Array.isArray(targets) ? targets : [])
          if (typeof to === 'string')
            add(
              key.replace(/\*$/, ''),
              path.posix.join(baseUrl || '.', to.replace(/\*$/, '')) + (to.endsWith('/*') ? '/' : ''),
              !key.endsWith('*'),
            )
      if (typeof baseUrl === 'string') add('', baseUrl.replace(/\/?$/, '/'))
    } catch {
      /* An unreadable configuration only loses its aliases. */
    }
  } else if (/(?:^|\/)(?:vite|vitest|svelte)\.config\.[cm]?[jt]s$/.test(file)) {
    const pair =
      /(?:^|[{,\s])['"]?([@~#$][\w-]*\/?|[\w-]+)['"]?\s*:\s*(?:[\w.]+\(\s*)*(?:new\s+URL\(\s*)?(?:(?:__dirname|import\.meta\.dirname|process\.cwd\(\))\s*,\s*)?['"](\.{0,2}\/?[\w./-]+)['"]/g
    for (const block of text.matchAll(/\balias\s*:\s*\{([^}]{0,3000})\}/g))
      for (const [, key, to] of block[1].matchAll(pair))
        add(key.replace(/\/$/, '') + '/', to.replace(/\/?$/, '/'))
  }
  return found
}
export const candidates = (aliases, from, to) =>
  [
    ...aliases
      .filter(
        (a) =>
          (!a.dir || from.startsWith(a.dir + '/')) &&
          (a.exact ? to === a.prefix : to.startsWith(a.prefix)),
      )
      .sort((a, b) => b.dir.length - a.dir.length || b.prefix.length - a.prefix.length)
      .map((a) => a.target + to.slice(a.prefix.length)),
    // Frameworks predefine these without an entry in a configuration file.
    ...(to.startsWith('$lib/') ? ['src/lib/' + to.slice(5)] : []),
    ...(/^[@~]\//.test(to) ? ['src/' + to.slice(2), to.slice(2), 'app/' + to.slice(2)] : []),
  ].map((name) => path.posix.normalize(name).replace(/\/$/, ''))
const suffixes = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.vue', '.svelte']
const endings = [...suffixes, ...suffixes.slice(1).map((s) => '/index' + s), '/route.ts', '/route.js']
export function resolveReference(files, from, to, aliases = []) {
  if (!/^\.{0,2}\//.test(to) && !/\.html?$/i.test(from)) {
    const names = candidates(aliases, from, to)
    // A monorepo package resolves its own source folder first.
    const app = /^((?:apps|packages)\/[^/]+)\//.exec(from)?.[1]
    for (const name of app ? names.flatMap((n) => [app + '/' + n, n]) : names) {
      const found = firstOf(files, [name])
      if (found) return found
    }
    if (patterns.script.test(from)) return
  }
  const key = to.startsWith('/')
    ? to.slice(1)
    : path.posix.normalize(path.posix.join(path.posix.dirname(from), to)).replace(/\/$/, '')
  const bases = to.startsWith('/') ? [key, 'app/' + key, 'src/app/' + key] : [key]
  if (to.startsWith('/')) {
    bases.push('public/' + key)
    const entry = experimentEntry(key)
    if (entry && files[entry]?.mount) bases.push('experiments/' + key)
  }
  return firstOf(files, bases)
}
function firstOf(files, bases) {
  for (const base of bases) {
    for (const ext of endings) if (Object.hasOwn(files, base + ext)) return base + ext
    if (/\.[cm]?jsx?$/.test(base)) {
      const ts = base.replace(/j(sx?)$/, 't$1')
      for (const fallback of [ts, ts + 'x']) if (Object.hasOwn(files, fallback)) return fallback
    }
  }
}
