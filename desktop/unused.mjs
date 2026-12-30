import fs from 'node:fs'
import path from 'node:path'
import { patterns } from './limits.mjs'
import { readText } from './analyze.mjs'
import { candidates, resolveReference, scriptTree, walk } from './references.mjs'

// A component that nothing loads is in the source and not in the product. A condition written
// from it can never be checked. A wrong guess would hide a real function, so a component stays
// as soon as anything that runs could mean it, and all of them stay when that cannot be known.
const component = /\.[jt]sx$/i
const special =
  /(?:^|\/)(?:(?:index|main|app|root|server|client|worker|cli|page|route|layout|template|loading|error|not-found|global-error|forbidden|unauthorized|default|middleware|instrumentation|preload|renderer|popup|options|background|content|icon\d*|apple-icon\d*|opengraph-image\d*|twitter-image\d*|mdx-components)|entry[\w.-]*|_[\w.-]+|\+[\w.-]+|[\w.-]+\.(?:config|stories|story))\.[jt]sx$/i
const byFolder =
  /(?:^|\/)(?:pages|routes|screens|views|islands|stories|demos?|examples?|emails?|templates|pdfs?|functions|src\/theme)\//i
const loader =
  /import\.meta\.glob|require\.context|\bexpo-router\b|unplugin-(?:auto-import|vue-components)|customElements\.define/
// Pages of a documentation site draw components in plain Markdown, too.
const page = /(?:^|\/)(?:docs|blog|src\/pages)\/.+\.md$/i
const literal = /(["'`])((?:\\.|(?!\1)[^\\\n]){1,300})\1/g
// A path in a command or in markup without quotes: "esbuild src/cart.jsx --bundle".
const loose = /(?:[\p{L}\w.$@~()[\]-]*\/)+[\p{L}\w.$-]+/gu
const dynamic =
  /\b(?:import|require)\s*\((?!(?:\s|\/\*[^]*?\*\/)*(?:["'][^"'\n]*["']\s*[,)]|\)))(?:\s|\/\*[^]*?\*\/)*([^)\n]{0,200})/g
const ending = /(?:\.(?:ios|android|native|web|client|server))?\.[cm]?[jt]sx?$/i
const last = (text) => text.slice(text.lastIndexOf('/') + 1)
const stem = (text) =>
  last(text)
    .replace(ending, '')
    .replace(/\.(?:ios|android|native|web)$/i, '')
    .toLowerCase()

const byScan = new WeakMap()
export function unusedFiles(p) {
  if (!byScan.has(p.scan)) byScan.set(p.scan, find(p))
  return byScan.get(p.scan)
}
function find(p) {
  const none = new Set()
  const { files, edges = [], aliases = [], truncated } = p.scan
  // With a part of the project unread, a missing import proves nothing.
  if (truncated) return none
  const screens = new Set(p.screens.map((s) => s.file))
  const open = new Set(
    Object.keys(files).filter(
      (f) =>
        component.test(f) &&
        files[f].type !== 'test' &&
        !screens.has(f) &&
        !special.test(f) &&
        !byFolder.test(f),
    ),
  )
  if (!open.size) return none
  const total = open.size
  const imports = new Map()
  for (const [from, to] of edges) imports.set(from, [...(imports.get(from) || []), to])
  const names = new Map()
  for (const f of open) names.set(stem(f), [...(names.get(stem(f)) || []), f])
  // Notes about a project say nothing about what it runs. An MDX page does.
  const site = Object.keys(files).some((f) => /(?:^|\/)docusaurus\.config\.\w+$/.test(f))
  const queue = Object.keys(files).filter(
    (f) =>
      !open.has(f) &&
      !['test', 'asset'].includes(files[f].type) &&
      (files[f].type !== 'doc' || /\.mdx$/i.test(f) || (site && page.test(f))),
  )
  const tests = new Set(),
    closedNames = new Map()
  const use = (f) => open.delete(f) && queue.push(f)
  for (const file of queue) {
    for (const to of imports.get(file) || []) {
      use(to)
      // A product may keep a part of itself in a folder that is named like tests.
      if (files[to]?.type === 'test' && !tests.has(to)) queue.push(tests.add(to) && to)
    }
    const script = patterns.script.test(file) || /\.(?:vue|svelte|astro|mdx)$/i.test(file)
    let text
    try {
      text = readText(p.root, file)
    } catch {
      if (script) return none
      continue
    }
    const json = /\.json$/i.test(file)
    if ((script || json) && loader.test(text)) return none
    const said = new Set([...text.matchAll(literal)].map((m) => m[2].replace(/[?#].*$/, '')))
    for (const [path] of text.matchAll(loose)) said.add(path)
    const meant = new Set()
    for (const words of said) {
      const known = names.get(stem(words))
      if (!known) continue
      // A path that leads to one file does not mean another one of the same name.
      const to = /\//.test(words) && !json && resolveReference(files, file, words, aliases)
      for (const f of to ? [to] : known) if (open.has(f)) meant.add(f)
    }
    // An index of the project's files made by a tool names them all and loads none.
    if (json && meant.size > Math.max(8, total * 0.3)) continue
    meant.forEach(use)
    if (!script) continue
    if (refused(p, file, text, closedNames)) return none
    for (const argument of openImports(file, text)) {
      const folder = /^[`"'](\.{1,2}\/(?:[^`"'${]*\/)?|[@~]?\/[^`"'${]*\/)/.exec(argument)?.[1]
      if (!folder) return none
      const base = /^\./.test(folder)
        ? path.posix.join(path.posix.dirname(file), folder)
        : '/' + folder.replace(/^[@~]?\//, '')
      for (const f of [...open])
        if (base[0] === '/' ? ('/' + f).includes(base) : f.startsWith(base)) use(f)
    }
  }
  // Most of the components unused means that they are loaded in a way this does not know.
  return open.size > total * 0.4 ? none : open
}
// What a file loads by an address it puts together. A method that is called require is not one.
function openImports(file, text) {
  const near = [...text.matchAll(dynamic)].map((m) => m[1])
  if (!near.length || !patterns.script.test(file)) return near
  try {
    const found = []
    walk(scriptTree(file, text), (n) => {
      const loads =
        n.type === 'ImportExpression' ||
        (n.type === 'CallExpression' && (n.callee.type === 'Import' || n.callee.name === 'require'))
      const at = loads && (n.source || n.arguments?.[0])
      if (at && at.type !== 'StringLiteral') found.push(text.slice(at.start, at.end))
    })
    return found
  } catch {
    return near
  }
}
// A module the scan leaves closed, for its name or its folder, may load any component.
const own =
  /(?:(?<!\bimport\s+type\s[^;'"]{0,300})\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["']([^"'\n]+)["']/g
const closed = ['', '.tsx', '.jsx', '.ts', '.js', '/index.tsx', '/index.jsx', '/index.ts', '/index.js']
function refused(p, file, text, known) {
  for (const [, spec] of text.matchAll(own)) {
    const near = /^\.{1,2}\//.test(spec)
    if (resolveReference(p.scan.files, file, spec, p.scan.aliases)) continue
    const names = near
      ? [path.posix.join(path.posix.dirname(file), spec.replace(/[?#].*$/, ''))]
      : candidates(p.scan.aliases || [], file, spec)
    for (const name of names) {
      if (!known.has(name))
        known.set(
          name,
          // Tools write their own files into hidden folders: .react-router, .velite.
          !/(?:^|\/)\./.test(name) &&
            closed.some(
              (end) => patterns.script.test(name + end) && fs.existsSync(path.join(p.root, name + end)),
            ),
        )
      if (known.get(name)) return true
    }
  }
  return false
}
