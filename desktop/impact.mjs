import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { hasResult } from './progress.mjs'
import { maxSource } from './limits.mjs'
import { hash, readText, proofIsCurrent, scopeOf } from './analyze.mjs'
import { jsx, html } from './image-tools.mjs'

// The browser tells us which functions ran. Hash code outside function bodies
// separately, so edits to module setup, signatures and imports remain shared.
const parsed = new Map()
function structure(p, file) {
  const digest = p.scan.files[file]?.hash
  const key = file + ':' + digest
  if (parsed.has(key)) return parsed.get(key)
  try {
    const source = readText(p.root, file)
    if (hash(source) !== digest || source.length > maxSource) return
    const scripts = []
    if (/\.html?$/i.test(file)) {
      const visit = (n) => {
        if (n.tagName === 'script' && n.sourceCodeLocation?.endTag) {
          const start = n.sourceCodeLocation.startTag.endOffset
          const text = source.slice(start, n.sourceCodeLocation.endTag.startOffset)
          if (text.trim()) scripts.push({ start, text })
        }
        for (const c of n.childNodes || []) visit(c)
      }
      visit(html(source, { sourceCodeLocationInfo: true }))
    } else scripts.push({ start: 0, text: source })
    const functions = []
    const root = { start: 0, end: source.length, children: [] }
    const walk = (node, parent, offset) => {
      if (!node || typeof node !== 'object') return
      if (Array.isArray(node)) {
        for (const item of node) walk(item, parent, offset)
        return
      }
      if (!node.type) return
      const fn =
        /^(?:FunctionDeclaration|FunctionExpression|ArrowFunctionExpression|ObjectMethod|ClassMethod|ClassPrivateMethod)$/.test(
          node.type,
        ) && node.body
      let part
      if (fn) {
        part = { start: offset + fn.start, end: offset + fn.end, children: [] }
        parent.children.push(part)
        functions.push(part)
      }
      for (const [k, v] of Object.entries(node))
        if (k !== 'loc' && k !== 'extra' && k !== 'tokens')
          walk(v, part && k === 'body' ? part : parent, offset)
    }
    for (const s of scripts) walk(jsx(s.text, { sourceType: 'unambiguous' }).program, root, s.start)
    if (!functions.length || functions.length > 4000) return
    function fingerprint(part) {
      let pos = part.start
      let text = ''
      for (const c of part.children.sort((a, b) => a.start - b.start)) {
        text += source.slice(pos, c.start) + '\0'
        pos = c.end
      }
      return hash(text + source.slice(pos, part.end))
    }
    const value = {
      outer: fingerprint(root),
      parts: functions.map((f) => ({ end: f.end, start: f.start, digest: fingerprint(f) })),
      scripts: scripts.map((s) => [s.start, s.text.length]),
    }
    if (parsed.size > 150) parsed.delete(parsed.keys().next().value)
    parsed.set(key, value)
    return value
  } catch {
    return
  }
}
function bodyHash(tree, skip) {
  return hash(
    JSON.stringify([tree.outer, tree.parts.map((part, i) => (skip.has(i) ? null : part.digest))]),
  )
}
function sliced(p, file, entries) {
  const tree = structure(p, file)
  if (!tree || !entries?.length) return
  const counts = new Map()
  for (const script of entries) {
    const first = script.functions[0]?.ranges[0]
    const scripts = /\.m?js$/i.test(file)
      ? tree.scripts
      : tree.scripts.filter(([, length]) => first?.endOffset === length)
    if (scripts.length !== 1 || first?.endOffset !== scripts[0][1]) return
    const offset = scripts[0][0]
    for (const f of script.functions) {
      const range = f.ranges[0]
      if (!range) continue
      const end = offset + range.endOffset
      counts.set(end, (counts.get(end) || 0) + range.count)
    }
  }
  const skip = new Set()
  tree.parts.forEach((part, i) => {
    if (counts.get(part.end) === 0) skip.add(i)
  })
  if (!skip.size) return
  return { skip: [...skip], digest: bodyHash(tree, skip) }
}
const contents = new Map()
function contentOf(p, file) {
  try {
    const full = path.join(p.root, file)
    const { mtimeMs, size } = fs.statSync(full)
    const key = [full, mtimeMs, size].join(':')
    if (!contents.has(key)) {
      if (contents.size > 500) contents.delete(contents.keys().next().value)
      contents.set(key, createHash('sha256').update(fs.readFileSync(full)).digest('hex').slice(0, 16))
    }
    return contents.get(key)
  } catch {}
}
export function impactScope(p, s, loaded = [], coverage = []) {
  const scripts = new Map()
  for (const entry of coverage) {
    if (!scripts.has(entry.file)) scripts.set(entry.file, [])
    scripts.get(entry.file).push(entry)
  }
  const used = new Set([s.file, ...loaded, ...scripts.keys()].filter(Boolean))
  // Include unresolved imports for compiled applications and assets used by the screen.
  const edges = new Map()
  for (const [from, to] of p.scan.edges || []) {
    if (/\.html?$/i.test(to)) continue
    if (!edges.has(from)) edges.set(from, [])
    edges.get(from).push(to)
  }
  for (const file of used) for (const to of edges.get(file) || []) used.add(to)
  // The preview also serves files the scan leaves out, such as one that is too large to read.
  const outside = [...loaded]
    .filter((file) => file && !Object.hasOwn(p.scan.files, file))
    .map((file) => ({ file, hash: contentOf(p, file), outside: true }))
    .filter((dep) => dep.hash)
  return [...used]
    .filter((file) => Object.hasOwn(p.scan.files, file))
    .map((file) => {
      const part = scripts.has(file) ? sliced(p, file, scripts.get(file)) : null
      return { file, hash: p.scan.files[file].hash, ...(part || {}) }
    })
    .concat(outside)
}
export function affected(p, dependencies) {
  if (!dependencies?.length) return ['분석 범위']
  const changed = []
  for (const dep of dependencies) {
    if ((dep.outside ? contentOf(p, dep.file) : p.scan.files[dep.file]?.hash) === dep.hash) continue
    const tree = dep.skip && structure(p, dep.file)
    if (tree && bodyHash(tree, new Set(dep.skip)) === dep.digest) continue
    changed.push(dep.file)
  }
  return changed
}
// Code that takes whatever is in a folder reads a new file without naming it.
const folders = /\bimport\.meta\.glob\b|\brequire\.context\b|\breaddir(?:Sync)?\b/
const allFiles = (p) =>
  hash(
    JSON.stringify(
      Object.entries(p.scan.files)
        .map(([file, f]) => [file, f.hash])
        .sort(),
    ),
  )
// What a replay stood on: the size of the page, every file it loaded, also one whose address the
// code puts together, and what it asked for in vain. Without a list of files any change counts.
export function runOf(p, s, { dependencies, unavailable = [], unlisted }) {
  const listed =
    !unlisted &&
    dependencies?.length &&
    !dependencies.some(({ file }) => {
      try {
        return /\.(?:[cm]?[jt]sx?|vue|svelte|html?)$/i.test(file) && folders.test(readText(p.root, file))
      } catch {
        return true
      }
    })
  return {
    screen: s.id,
    w: s.w,
    h: s.h,
    ...(listed
      ? { files: dependencies, missing: unavailable }
      : { all: allFiles(p), files: (dependencies || []).filter((d) => d.outside) }),
  }
}
const isFile = (file) => fs.statSync(file, { throwIfNoEntry: false })?.isFile()
export function runStands(p, run) {
  const s = p.screens.find((x) => x.id === run.screen)
  if (!s || s.w !== run.w || s.h !== run.h) return false
  if (run.all && run.all !== allFiles(p)) return false
  if (run.all) return !run.files?.length || !affected(p, run.files).length
  if (affected(p, run.files).length) return false
  // A file that was not there may be what the page shows now.
  return !run.missing.some((name) =>
    [name.slice(1), 'public' + name]
      .flatMap((file) => [file, path.join(file, 'index.html')])
      .some((file) => file && isFile(path.join(p.root, file))),
  )
}
// Coverage is optional. A missing or unrecognised range falls back to file scope.
export async function startCoverage(wc) {
  try {
    wc.debugger.attach()
    await wc.debugger.sendCommand('Profiler.enable')
    await wc.debugger.sendCommand('Profiler.startPreciseCoverage', { callCount: true, detailed: false })
    return true
  } catch {
    return false
  }
}
export async function endCoverage(wc, probe, p, s, enabled, entries = []) {
  if (enabled)
    try {
      const { result } = await wc.debugger.sendCommand('Profiler.takePreciseCoverage')
      for (const script of result) {
        if (!script.url.startsWith('sf-local://' + wc.probeKey + '/')) continue
        const file = probe.sources.get(script.url.split('#')[0])
        if (file) entries.push({ file, functions: script.functions })
      }
    } catch {}
  return impactScope(p, s, [...(probe?.sources.values() || [])], entries)
}

// Reuse automatic checks only if the previous evidence was current and
// every changed source in its scope is accounted for by precise coverage.
export function stableJobs(p, scan) {
  const stable = new Set()
  if (p.origin) return stable
  const next = { ...p, scan }
  const changed = new Set(
    [...Object.keys(p.scan.files), ...Object.keys(scan.files)].filter(
      (k) => scan.files[k]?.hash !== p.scan.files[k]?.hash,
    ),
  )
  if (!changed.size) return stable
  stable.pages = new Set(
    p.screens.filter(
      (s) =>
        s.dependencies &&
        !affected(next, s.dependencies).length &&
        [...changed].every((k) => s.dependencies.some((d) => d.file === k && d.digest)),
    ),
  )
  if (!p.automation) return stable
  for (const f of p.features) {
    const deps = f.autoTest?.dependencies
    if (!deps || !hasResult(f) || f.proof?.method !== '자동 실행 검사' || !proofIsCurrent(p, f)) continue
    const before = scopeOf(p, f),
      after = scopeOf(next, f)
    if (before.all || after.all || before.key === after.key || affected(next, deps).length) continue
    const relevant = [...changed].filter(
      (file) => Object.hasOwn(before.hashes, file) || Object.hasOwn(after.hashes, file),
    )
    if (relevant.length && relevant.every((file) => deps.some((d) => d.file === file && d.digest)))
      stable.add(f)
  }
  return stable
}
