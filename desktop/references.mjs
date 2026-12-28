import path from 'node:path'
import { experimentEntry } from './static-paths.mjs'
import { jsx as parse } from './image-tools.mjs'

// Keep only the paths, not trees or source text, across frequent workspace scans.
const resolved = new Map()
const scripts = /\.[cm]?[jt]sx?$/i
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
export function references(file, text, digest) {
  const ext = path.extname(file).toLowerCase()
  const key = ext + digest
  if (digest && resolved.has(key)) return resolved.get(key)
  const found = new Set()
  const html = /\.html?$/i.test(file)
  const add = (value) => {
    if (!value || value.length > 420 || found.size >= 2000 || /^(?:\/\/|[a-z][\w+.-]*:)/i.test(value))
      return
    const clean = value.split(/[?#]/, 1)[0]
    if (clean && (html || /^(?:\.{1,2}\/|\/)/.test(clean))) found.add(clean)
  }
  if (scripts.test(file)) {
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

const suffixes = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.vue', '.svelte']
const endings = [...suffixes, ...suffixes.slice(1).map((s) => '/index' + s), '/route.ts', '/route.js']
export function resolveReference(files, from, to) {
  const key = to.startsWith('/')
    ? to.slice(1)
    : path.posix.normalize(path.posix.join(path.posix.dirname(from), to)).replace(/\/$/, '')
  const bases = to.startsWith('/') ? [key, 'app/' + key, 'src/app/' + key] : [key]
  if (to.startsWith('/')) {
    bases.push('public/' + key)
    const entry = experimentEntry(key)
    if (entry && files[entry]?.mount) bases.push('experiments/' + key)
  }
  for (const base of bases) {
    for (const ext of endings) if (Object.hasOwn(files, base + ext)) return base + ext
    if (/\.[cm]?jsx?$/.test(base)) {
      const ts = base.replace(/j(sx?)$/, 't$1')
      for (const fallback of [ts, ts + 'x']) if (Object.hasOwn(files, fallback)) return fallback
    }
  }
}
