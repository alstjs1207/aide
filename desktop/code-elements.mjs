// A source control is a declaration, not a live node. No geometry, sample data or proof.
import { hash, readText } from './analyze.mjs'
import { wording } from './actions.mjs'
import { scriptTree, resolveReference, walk } from './references.mjs'
import { html } from './image-tools.mjs'
import { maxSource, patterns } from './limits.mjs'
import { withoutKeys } from './passwords.mjs'
import { secret } from './workspace.mjs'

const cache = new WeakMap()
const maxControls = 300
const safe = (s) =>
  s &&
  s.length <= 100 &&
  !secret.test(s) &&
  !/[\x00-\x1f@]|\[REDACTED\]|https?:|\d{7,}|token|secret|password|credential|비밀번호/i.test(s)
const control =
  /(?:button|link|input|textarea|select|checkbox|switch|radio|combobox|slider|tab|menuitem|trigger|picker)$/i
const handler =
  /^(?:on(?:Click|Press|Change|Select|ValueChange|CheckedChange|Submit)|@click|v-on:click|on:click)$/i
const empty = () => ({ controls: [], children: [] })
function add(section, tag, attrs, words, line, guard) {
  const event = Object.keys(attrs).find((name) => handler.test(name))
  const role = attrs.role || tag
  if (!event && tag !== 'a' && !control.test(role)) return
  if (attrs.type === 'hidden' || attrs.type === 'password' || attrs.hidden != null) return
  const text =
    attrs['aria-label'] ||
    words ||
    attrs.label ||
    attrs.placeholder ||
    attrs.title ||
    (['submit', 'button', 'reset'].includes(attrs.type) && attrs.value) ||
    attrs.name ||
    attrs.id
  const label = text?.replace(/\s+/g, ' ').trim()
  if (!safe(label) || !safe(role)) return
  const selector = safe(attrs.id) ? '#' + attrs.id : undefined
  section.controls.push({
    tag: role,
    label,
    line,
    selector,
    event,
    guard: safe(guard) ? guard : undefined,
  })
}
const literal = (v) => (v?.type === 'StringLiteral' ? v.value : undefined)
function jsxSections(file, text, resolve) {
  const sections = new Map(),
    aliases = new Map()
  const tree = scriptTree(file, text)
  const section = (name) => {
    if (!sections.has(name)) sections.set(name, empty())
    return sections.get(name)
  }
  // Follow a rendered import, not every module a router, data loader or test imports.
  for (const node of tree.body) {
    if (node.type === 'ImportDeclaration' && node.importKind !== 'type') {
      const to = resolve(node.source.value)
      if (to)
        for (const spec of node.specifiers)
          aliases.set(spec.local.name, [to, spec.imported?.name || 'default'])
    }
    if (node.type === 'ExportNamedDeclaration') {
      const to = node.source ? resolve(node.source.value) : file
      for (const spec of node.specifiers)
        if (to && spec.local) section(spec.exported.name).children.push([to, spec.local.name])
    }
  }
  for (const node of tree.body) {
    const decl = node.declaration || node
    const primary = node.type === 'ExportDefaultDeclaration'
    if (primary && decl.type === 'Identifier') {
      section('default').children.push(aliases.get(decl.name) || [file, decl.name])
      continue
    }
    const visit = (body, name) => {
      const out = section(name)
      const guards = new Map()
      const labels = new Map()
      const inputs = []
      const first = out.controls.length
      walk(body, (n) => {
        if (n.type === 'LogicalExpression' && n.operator === '&&' && n.left.type === 'Identifier')
          guards.set(n.right, n.left.name)
        if (n.type === 'ConditionalExpression' && n.test.type === 'Identifier')
          guards.set(n.consequent, n.test.name)
        if (n.type !== 'JSXElement') return
        const tag = n.openingElement.name.name
        if (!tag) return
        if (/^[A-Z]/.test(tag)) out.children.push(aliases.get(tag) || [file, tag])
        const attrs = Object.create(null)
        for (const a of n.openingElement.attributes)
          if (a.type === 'JSXAttribute')
            attrs[a.name.name] = literal(a.value) ?? literal(a.value?.expression) ?? ''
        if (tag === 'label' && attrs.htmlFor) labels.set(attrs.htmlFor, wording(n.children))
        if (
          !control.test(attrs.role || tag) &&
          tag !== 'a' &&
          !Object.keys(attrs).some((k) => handler.test(k))
        )
          return
        if (['input', 'textarea', 'select'].includes(tag)) {
          inputs.push([tag, attrs, n.loc.start.line, guards.get(n)])
        } else add(out, tag, attrs, wording(n.children), n.loc.start.line, guards.get(n))
      })
      for (const [tag, attrs, line, guard] of inputs)
        add(out, tag, attrs, labels.get(attrs.id), line, guard)
      if (inputs.length) out.controls.push(...out.controls.splice(first).sort((a, b) => a.line - b.line))
    }
    if (decl.type === 'VariableDeclaration') {
      for (const d of decl.declarations) if (d.init && d.id.name) visit(d.init, d.id.name)
    } else if (primary || decl.type === 'FunctionDeclaration' || decl.type === 'ClassDeclaration') {
      visit(decl, primary ? 'default' : decl.id?.name)
    } else if (decl.type === 'ExpressionStatement') visit(decl, 'default')
  }
  return sections
}
function markup(text, resolve) {
  const out = empty()
  const doc = html(text, { sourceCodeLocationInfo: true })
  const labels = new Map()
  const words = (n) => (n.nodeName === '#text' ? n.value : (n.childNodes || []).map(words).join(' '))
  const nodes = [doc]
  for (const n of nodes) {
    if (['style', 'noscript'].includes(n.tagName)) continue
    nodes.push(...(n.childNodes || []))
    if (n.content) nodes.push(n.content)
    const attr = n.attrs?.find((a) => a.name === 'for')
    if (n.tagName === 'label' && attr) labels.set(attr.value, words(n))
  }
  for (const n of nodes) {
    if (!n.tagName || !n.sourceCodeLocation) continue
    const a = Object.fromEntries(n.attrs.map(({ name, value }) => [name, value]))
    if (n.tagName === 'script' && a.src) {
      const to = resolve(a.src)
      if (to) out.children.push([to, 'default'])
    }
    if (
      n.tagName === 'a' ||
      control.test(a.role || n.tagName) ||
      Object.keys(a).some((k) => handler.test(k))
    )
      add(
        out,
        n.tagName,
        a,
        labels.get(a.id) ||
          (['input', 'select', 'textarea'].includes(n.tagName)
            ? ''
            : words(n).replace(/\{[^}]*\}/g, '')),
        n.sourceCodeLocation.startLine,
      )
  }
  return new Map([['default', out]])
}

function catalog(p) {
  const { files, aliases } = p.scan
  const modules = new Map(),
    screens = new Map()
  function parse(file) {
    if (modules.has(file)) return modules.get(file)
    let parts = new Map()
    const info = files[file]
    if (
      info &&
      !['test', 'doc', 'asset'].includes(info.type) &&
      !secret.test(file) &&
      (patterns.script.test(file) || /\.(html?|vue|svelte|astro)$/i.test(file))
    ) {
      try {
        const raw = readText(p.root, file)
        if (raw.length <= maxSource && hash(raw) === info.hash) {
          const resolve = (spec) => resolveReference(files, file, spec, aliases)
          const text = withoutKeys(raw)
          parts = patterns.script.test(file) ? jsxSections(file, text, resolve) : markup(text, resolve)
        }
      } catch {
        /* An unreadable file has no usable source targets. */
      }
    }
    modules.set(file, parts)
    return parts
  }
  return function forFile(root) {
    if (screens.has(root)) return screens.get(root)
    const result = [],
      seen = new Set()
    const rootParts = parse(root)
    const queue = rootParts.has('default')
      ? [[root, 'default']]
      : [...rootParts.keys()].map((name) => [root, name])
    for (const [file, name] of queue) {
      const identity = file + '#' + name
      if (seen.has(identity)) continue
      seen.add(identity)
      if (seen.size > 500 || result.length >= maxControls) break
      const part = parse(file).get(name)
      if (!part) continue
      queue.push(...part.children)
      for (const c of part.controls) {
        const base = [identity, c.tag, c.selector || c.label, c.event, c.guard]
        result.push({ ...c, file, key: 'code:' + hash(JSON.stringify(base)) })
        if (result.length >= maxControls) break
      }
    }
    const counts = new Map()
    for (const c of result) counts.set(c.key, (counts.get(c.key) || 0) + 1)
    const duplicates = new Map()
    for (const c of result)
      if (counts.get(c.key) > 1) {
        const n = (duplicates.get(c.key) || 0) + 1
        duplicates.set(c.key, n)
        c.key += ':' + c.line + ':' + n
      }
    screens.set(root, result)
    return result
  }
}
export function codeElements(p, page) {
  if (!page?.file || page.scene || p.offline || p.demo || !p.scan?.files) return []
  if (!cache.has(p.scan)) cache.set(p.scan, catalog(p))
  return cache.get(p.scan)(page.file)
}

// One declaration can be rendered on several routes. Keep the declaration ID for AI turns,
// but store each binding on its own screen. Never use these IDs as DOM selectors.
export function elementRequest(p, part) {
  const entries = new Map()
  for (const s of p.screens) {
    if (s.scene || secret.test(s.url)) continue
    for (const el of codeElements(p, s)) {
      if (part && !part.own.has(el.file) && !part.own.has(s.file) && !part.near.has(el.file)) continue
      if (!entries.has(el.key)) entries.set(el.key, { ...el, routes: [] })
      const { routes } = entries.get(el.key)
      if (routes.length < 12 && !routes.includes(s.url)) routes.push(s.url)
    }
  }
  let size = 0
  return [...entries.values()]
    .sort((a, b) => Number(!!b.guard) - Number(!!a.guard) || Number(!!b.event) - Number(!!a.event))
    .filter((v) => (size += JSON.stringify(v).length) <= 36000)
}
export function uniqueElement(elements, target) {
  if (!target) return null
  const matches = elements.filter(
    (el) => el.key === target || el.selector === target || el.label === target,
  )
  return matches.length === 1 ? matches[0] : null
}
