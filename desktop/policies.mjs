import { codeElements, uniqueElement } from './code-elements.mjs'
import { maxText, maxCount, maxSource, pageLimits, patterns } from './limits.mjs'
// Derive values and UI bindings locally. Model descriptions can annotate them,
// never provide table values, project paths, selectors or executable checks.
import { id } from './analyze.mjs'
import { unrelatedSources } from './relevance.mjs'
import { sourceRange } from './evidence.mjs'
import { jsx, html } from './image-tools.mjs'
import { secret } from './discovery.mjs'

const safe = (v) =>
  typeof v === 'string' &&
  v.length > 0 &&
  v.length <= pageLimits.key &&
  !secret.test(v) &&
  !/[\x00-\x1f@]|https?:|\b\d{7,}\b|(?:token|secret|password|credential)/i.test(v)
const key = (p) => !p.computed && (p.key?.name ?? p.key?.value)
function unwrap(n) {
  while (['TSAsExpression', 'TSSatisfiesExpression', 'TSTypeAssertion'].includes(n?.type))
    n = n.expression
  if (
    n?.type === 'CallExpression' &&
    n.callee.object?.name === 'Object' &&
    n.callee.property?.name === 'freeze'
  )
    return unwrap(n.arguments[0])
  return n
}
function row(n, offset) {
  if (n?.type !== 'ObjectExpression' || n.properties.length > 60) return
  const fields = new Map()
  for (const prop of n.properties) {
    const name = key(prop),
      v = unwrap(prop.value)
    if (prop.type !== 'ObjectProperty' || !safe(name) || fields.has(name) || !v) return
    let value
    if (v.type === 'StringLiteral' && safe(v.value)) value = v.value.trim()
    if (v.type === 'BooleanLiteral') value = v.value
    if (v.type === 'NumericLiteral') value = v.value
    if (v.type === 'UnaryExpression' && v.operator === '-' && v.argument.type === 'NumericLiteral')
      value = -v.argument.value
    if (typeof value === 'number' && (!Number.isFinite(value) || Math.abs(value) > 1e10))
      value = undefined
    fields.set(name, value)
  }
  const label = ['label', 'name', 'title', 'displayName', 'text']
    .map((k) => fields.get(k))
    .find((x) => typeof x === 'string' && x)
  const ref = fields.get('id') ?? fields.get('key') ?? fields.get('value')
  return { label, ref, fields, line: n.loc.start.line + offset, end: n.loc.end.line + offset }
}

export function records(n, offset) {
  const init = unwrap(n.init)
  if (!safe(n.id?.name)) return
  const rows = []
  if (init?.type === 'ObjectExpression') {
    if (init.properties.length < 2 || init.properties.length > 100) return
    for (const prop of init.properties) {
      const ref = key(prop)
      const item = row(unwrap(prop.value), offset)
      if (!item || !safe(ref) || prop.type !== 'ObjectProperty') return
      rows.push({ ...item, ref, label: item.label || ref })
    }
  } else if (init?.type === 'ArrayExpression') {
    if (init.elements.length < 2 || init.elements.length > 200) return
    for (const element of init.elements) {
      const item = row(unwrap(element), offset)
      if (!item?.label) return
      rows.push(item)
    }
  } else return
  if (new Set(rows.map((r) => r.label)).size !== rows.length) return
  return { name: n.id.name, rows }
}
export function scripts(file, text) {
  if (!/\.(?:html?|vue|svelte)$/i.test(file)) return [[text, 0]]
  const parts = []
  const walk = (n) => {
    if (n.tagName === 'script' && n.sourceCodeLocation?.endTag) {
      const { startTag, endTag } = n.sourceCodeLocation
      parts.push([text.slice(startTag.endOffset, endTag.startOffset), startTag.endLine - 1])
    }
    for (const item of n.childNodes || []) walk(item)
  }
  walk(html(text, { sourceCodeLocationInfo: true }))
  return parts.slice(0, 32)
}
function parseGroups(sources) {
  const sets = []
  let remaining = 180000
  for (const { file, text } of sources) {
    if (!patterns.source.test(file) || text.length > maxSource) continue
    try {
      for (const [code, offset] of scripts(file, text)) {
        const stack = [jsx(code, { sourceType: 'unambiguous', plugins: ['jsx', 'typescript'] }).program]
        while (stack.length) {
          if (--remaining < 0 || sets.length >= 100) return sets
          const n = stack.pop()
          if (n.type === 'VariableDeclarator') {
            const group = records(n, offset)
            if (group) sets.push({ ...group, file })
          }
          for (const child of Object.values(n).flat())
            if (child?.type && Number.isInteger(child.start)) stack.push(child)
        }
      }
    } catch {
      /* An unsupported syntax must not block the rest of the scan. */
    }
  }
  return sets
}
const normalize = (v) => v.trim().replace(/\s+/g, ' ')
function matchingLabel(labels, name) {
  const exact = labels.filter((v) => normalize(v) === name)
  if (exact.length) return exact.length === 1 ? exact[0] : undefined
  const match = labels.filter(
    (v) => normalize(v).startsWith(name + ' ') || normalize(v).endsWith(' ' + name),
  )
  if (match.length === 1) return match[0]
}
function related(groups, group) {
  const refs = new Set(group.rows.map((r) => r.ref))
  if (
    refs.has(undefined) ||
    refs.size !== group.rows.length ||
    [...refs].some((k) => typeof k === 'boolean')
  )
    return []
  const joins = []
  for (const other of groups) {
    if (other === group || group.file !== other.file) continue
    for (const name of other.rows[0].fields.keys()) {
      const keys = other.rows.map((r) => r.fields.get(name))
      if (new Set(keys).size >= 2 && keys.every((k) => refs.has(k)))
        joins.push(...other.rows.map((row, i) => ({ label: row.label, ref: keys[i], line: row.line })))
    }
  }
  return joins
}
function reachable(scan, base) {
  const files = new Set([base.file])
  for (const file of files) for (const [from, to] of scan.edges || []) if (file === from) files.add(to)
  return files
}

// Limit the prompt to choices found together on a real screen. Resolve lists
// whose items reference an option by ID even if the option heading is absent.
export function policyTables(p, sources, views) {
  if (!views.length) return []
  const groups = parseGroups(sources)
  const tables = []
  const screens = views.map((v) => ({
    ...v,
    files: reachable(p.scan, v.base),
    controls: v.meta.nodes
      .filter((n) => (['button', 'a'].includes(n.tag) || n.role === 'button') && safe(n.label))
      .map((n) => n.label),
    labels: v.meta.nodes
      .filter((n) => !['input', 'textarea', 'select', 'form'].includes(n.tag) && safe(n.label))
      .map((n) => n.label),
  }))
  let budget = 16000
  for (const group of groups) {
    const fields = [...group.rows[0].fields.keys()]
      .filter((k) => {
        if (/^(?:id|key|index|order|sortOrder|x|y|width|height|top|left|color)$/i.test(k)) return false
        const values = group.rows.map((r) => r.fields.get(k))
        return (
          ['boolean', 'number'].includes(typeof values[0]) &&
          values.every((v) => typeof v === typeof values[0]) &&
          new Set(values).size > 1
        )
      })
      .slice(0, 8)
    if (!fields.length) continue
    const links = related(groups, group)
    for (const view of screens) {
      if (view.base.kind === 'html' && !view.files.has(group.file)) continue
      const rows = []
      for (const row of group.rows) {
        const label = matchingLabel(view.labels, row.label)
        const linked = links
          .filter((v) => v.ref === row.ref)
          .map((v) => matchingLabel(view.controls, v.label) || matchingLabel(view.labels, v.label))
          .filter(Boolean)
        const elements = [...new Set([label, ...linked].filter(Boolean))].slice(0, 40)
        if (!elements.length) continue
        rows.push({
          label: row.label,
          line: row.line,
          end: row.end,
          elements,
          values: fields.map((k) => row.fields.get(k)),
        })
      }
      if (rows.length < 2) continue
      const distinct = rows
        .map((row) => ({
          ...row,
          elements: row.elements.filter((e) => rows.filter((r) => r.elements.includes(e)).length === 1),
        }))
        .filter((row) => row.elements.length)
      if (distinct.length < 2) continue
      const table = {
        id: 'P' + (tables.length + 1),
        screen: view.ref,
        file: group.file,
        name: group.name,
        fields,
        rows: distinct,
      }
      const length = JSON.stringify(table).length
      if (length > budget) continue
      tables.push(table)
      budget -= length
      if (tables.length === 24) return tables
    }
  }
  return tables
}

const numbers = (text, prose = false) => {
  const normalized = text.replace(/(\d)_(?=\d)/g, '$1')
  const decimal = prose ? normalized.replace(/(\d),(?=\d{3}\b)/g, '$1') : normalized
  return [...decimal.matchAll(/(?:\d+\.?\d*|\.\d+)/g)].map((m) => Number(m[0]))
}
function evidence(p, input, raw) {
  if (!raw.evidence.length || raw.evidence.length > maxCount.evidence) return
  const refs = []
  const values = new Set()
  for (const ref of new Set(raw.evidence)) {
    const range = input.ranges.get(ref)
    const snippet = input.request.snippets.find((x) => x.id === ref)
    if (!range || !snippet) return
    try {
      const { valid } = sourceRange(p, range)
      if (!valid) return
      refs.push(range)
      for (const n of numbers(snippet.code)) values.add(n)
    } catch {
      return
    }
  }
  if (numbers(raw.title + ' ' + raw.rule, true).some((n) => !values.has(n))) return
  return refs
}
function uniqueTargets(page, targets) {
  const nodes = page.pic?.nodes || []
  return [...new Set(targets)]
    .filter(
      (t) =>
        safe(t) && nodes.filter((n) => (t.startsWith('#') ? n.key === t : n.label === t)).length === 1,
    )
    .slice(0, 40)
}

export function applyPolicies(p, pages, input, policies = []) {
  const tables = input.request?.policyTables || []
  const descriptions = new Map()
  const notes = []
  let skipped = 0
  const add = (page, title, plan, elements, sources) => {
    const existing = notes.find((n) => n.screenId === page.id && n.title === title && n.plan === plan)
    if (existing) {
      existing.elements = [...new Set([...existing.elements, ...elements])].slice(0, maxCount.elements)
      return
    }
    notes.push({
      id: id(),
      screenId: page.id,
      screen: page.title,
      url: page.url,
      title,
      plan,
      elements,
      sources,
    })
  }
  for (const raw of policies.slice(0, input.limits?.policies || 40)) {
    // Source-only projects can describe a known route, but cannot invent an element.
    const routes =
      !pages.has(raw.screen) && !raw.table && input.request.pages?.includes(raw.screen)
        ? p.screens.filter((s) => s.url === raw.screen && !s.scene)
        : []
    const page = pages.get(raw.screen) || (routes.length === 1 ? routes[0] : undefined)
    const refs =
      page &&
      safe(raw.title.trim()) &&
      raw.rule.trim() &&
      !secret.test(raw.rule) &&
      evidence(p, input, raw)
    if (!refs) {
      skipped++
      continue
    }
    if (raw.table) {
      const t = tables.find((t) => t.id === raw.table && t.screen === raw.screen)
      if (!t) {
        skipped++
        continue
      }
      descriptions.set(t.id, { ...raw, refs })
    } else {
      const title = raw.title.trim().slice(0, maxText.title)
      const rule = raw.rule.trim().slice(0, 800)
      if (routes.length && raw.targets.length) {
        const targets = [...new Set(raw.targets)]
        const controls = codeElements(p, page)
        const keys = targets.map((t) => uniqueElement(controls, t)?.key)
        if (
          keys.length > maxCount.elements ||
          keys.some((k) => !k) ||
          unrelatedSources(p, refs, { title: raw.title, condition: raw.rule })
        ) {
          skipped++
          continue
        }
        const uniqueKeys = new Set(keys)
        for (const s of p.screens) {
          if (s.scene || !input.request.pages.includes(s.url)) continue
          const related = codeElements(p, s)
            .filter((c) => uniqueKeys.has(c.key))
            .map((c) => c.key)
          if (related.length === uniqueKeys.size) add(s, title, rule, related, refs)
        }
        continue
      }
      const elements = uniqueTargets(page, raw.targets)
      if (raw.targets.length && !elements.length) {
        skipped++
        continue
      }
      add(page, title, rule, elements, refs)
    }
  }
  for (const t of tables) {
    const page = pages.get(t.screen)
    if (!page) continue
    const desc = descriptions.get(t.id)
    for (const row of t.rows) {
      const elements = uniqueTargets(page, row.elements)
      if (!elements.length) continue
      const values = t.fields.map((field, i) => {
        const label =
          desc?.fields.find((v) => v.key === field && safe(v.label) && !/\d/.test(v.label))?.label ||
          field
        const value = row.values[i]
        return label + ' ' + (typeof value === 'boolean' ? (value ? '예' : '아니요') : value)
      })
      const refs = [
        { file: t.file, start: row.line, end: row.end, digest: p.scan.files[t.file].hash },
        ...(desc?.refs || []),
      ]
      add(
        page,
        ((desc?.title || t.name) + ' · ' + row.label).slice(0, maxText.title),
        [values.join(' · '), desc?.rule.trim().slice(0, 600)].filter(Boolean).join('\n'),
        elements,
        refs,
      )
    }
  }
  if (notes.length) (p.screenPlans ??= []).push(...notes)
  return {
    count: notes.length,
    tables: tables.length,
    unexplained: tables.length - descriptions.size,
    skipped,
  }
}
