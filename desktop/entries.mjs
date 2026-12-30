import { patterns, maxText } from './limits.mjs'
import { html } from './image-tools.mjs'
import { scriptTree, walk } from './references.mjs'

const literal = (node) => (node?.type === 'StringLiteral' ? node.value : '')
const identifier = (node) => (node?.type === 'Identifier' ? node.name : '')
const single = (index, key, value) => {
  if (key) index.set(key, index.has(key) ? null : value)
}

// Static UI bindings are search hints. The model must cite the target code, and
// the user must still review it. Never execute the connected project's modules.
function componentBinding(node) {
  if (node.type === 'ArrayExpression' && node.elements.length >= 2) {
    const [label] = node.elements
    const target = node.elements.at(-1)
    return [literal(label), identifier(target), node.elements.length >= 3]
  }
  if (node.type === 'ObjectExpression') {
    const fields = new Map(
      node.properties
        .filter((p) => p.type === 'ObjectProperty' && !p.computed)
        .map((p) => [identifier(p.key) || literal(p.key), p.value]),
    )
    return [
      literal(fields.get('label') || fields.get('title')),
      identifier(fields.get('component') || fields.get('view')),
      true,
    ]
  }
}

function actionBinding(node) {
  const attrs = node.openingElement.attributes
  const action = attrs.find((a) => ['onClick', 'onSubmit', 'onPress'].includes(a.name?.name))?.value
    ?.expression
  if (!action) return
  const label =
    node.children
      .filter((c) => c.type === 'JSXText')
      .map((c) => c.value.trim())
      .join(' ')
      .trim() ||
    literal(attrs.find((a) => ['aria-label', 'label', 'title'].includes(a.name?.name))?.value)
  if (!label) return
  const calls = new Set()
  walk(action, (c) => {
    if (c.type === 'CallExpression') {
      const name = identifier(c.callee) || identifier(c.callee.property)
      const key = literal(c.arguments[0])
      if (key && /^(run|dispatch|request|invoke|send|execute|command|emit)$/i.test(name)) calls.add(key)
    }
  })
  const primary = attrs.some(
    (a) =>
      (a.name?.name === 'className' && /\bprimary\b/i.test(literal(a.value))) ||
      (a.name?.name === 'type' && literal(a.value) === 'submit') ||
      (a.name?.name === 'variant' && literal(a.value) === 'primary'),
  )
  if (calls.size === 1) return [label, [...calls][0], primary]
}

// Resolve only unique ids and literal selectors. Do not infer a handler from
// the similarity of a function name to button text.
function htmlControls(files, safeLine) {
  const result = new Map()
  for (const { file, text } of files) {
    if (!/\.html?$/i.test(file)) continue
    const stack = [html(text, { sourceCodeLocationInfo: true })]
    while (stack.length) {
      const node = stack.pop()
      const children = node.childNodes || []
      for (const child of children) stack.push(child)
      if (!['button', 'a', 'form'].includes(node.tagName)) continue
      const attrs = Object.fromEntries(node.attrs.map((a) => [a.name, a.value]))
      const id = attrs.id
      if (!id || id.length > 80 || !safeLine(id)) continue
      const label = (
        attrs['aria-label'] ||
        children
          .filter((c) => c.nodeName === '#text')
          .map((c) => c.value)
          .join(' ')
      )
        .replace(/\s+/g, ' ')
        .trim()
      const line = node.sourceCodeLocation?.startLine
      const valid =
        line && /[\p{L}\p{N}]/u.test(label) && label.length <= maxText.link && safeLine(label)
      single(
        result,
        id,
        valid
          ? {
              label,
              symbol: '#' + id,
              from: file,
              line,
              kind: 'action',
              primary: attrs.type === 'submit',
            }
          : null,
      )
    }
  }
  return result
}
function domActions(tree, ids, views, region, pairs) {
  if (!ids.size) return
  const helpers = new Map(),
    bindings = new Map(),
    actions = []
  function method(call) {
    const callee = call?.callee
    if (call?.type !== 'CallExpression' || identifier(callee.object) !== 'document') return
    const key = identifier(callee.property)
    if (['querySelector', 'getElementById'].includes(key)) return key
  }
  function select(call) {
    if (call?.type !== 'CallExpression') return
    const kind = method(call) || helpers.get(identifier(call.callee))
    const arg = literal(call.arguments[0])
    if (kind === 'getElementById') return arg
    if (kind === 'querySelector' && /^#[\w-]+$/.test(arg)) return arg.slice(1)
  }
  walk(tree, (n) => {
    if (n.type === 'VariableDeclarator') {
      const name = identifier(n.id),
        init = n.init
      if (
        init?.type === 'ArrowFunctionExpression' &&
        method(init.body) &&
        identifier(init.params[0]) &&
        identifier(init.params[0]) === identifier(init.body.arguments[0])
      )
        single(helpers, name, method(init.body))
      single(bindings, name, init)
    }
    if (
      n.type === 'AssignmentExpression' &&
      n.operator === '=' &&
      ['onclick', 'onsubmit'].includes(identifier(n.left.property))
    )
      actions.push([n.left.object, n.right, n])
    if (
      n.type === 'CallExpression' &&
      identifier(n.callee.property) === 'addEventListener' &&
      ['click', 'submit'].includes(literal(n.arguments[0]))
    )
      actions.push([n.callee.object, n.arguments[1], n])
  })
  for (const [receiver, fn, n] of actions) {
    const entry = ids.get(select(bindings.get(identifier(receiver)) || receiver))
    if (!entry || !fn) continue
    const inline = ['ArrowFunctionExpression', 'FunctionExpression'].includes(fn.type)
    const target = inline ? region(n) : views.get(identifier(fn))
    if (target) pairs.push({ entry, target })
  }
}
export function linkedEntries(files, safeLine) {
  const ids = htmlControls(files, safeLine)
  const controls = [],
    handlers = new Map(),
    pairs = []
  for (const { file, text } of files) {
    if (
      !patterns.script.test(file) ||
      !/(?:case\s*['"]|<[A-Za-z]|component\s*:|\.on(?:click|submit)\b|\.addEventListener\b)/.test(text)
    )
      continue
    let tree
    try {
      tree = scriptTree(file, text)
    } catch {
      continue
    }
    const lines = text.split(/\r?\n/)
    const views = new Map(),
      menus = []
    const region = (n) => ({ file, lines, start: n.loc.start.line, end: n.loc.end.line })
    walk(tree, (n) => {
      if (n.type === 'SwitchCase' && literal(n.test) && n.consequent.length) {
        single(handlers, literal(n.test), region(n))
      } else if (n.type === 'FunctionDeclaration' && n.id) {
        single(views, n.id.name, region(n))
      } else if (
        n.type === 'VariableDeclarator' &&
        ['ArrowFunctionExpression', 'FunctionExpression'].includes(n.init?.type)
      ) {
        single(views, identifier(n.id), region(n))
      }
      const button = n.type === 'JSXElement'
      const binding = button ? actionBinding(n) : componentBinding(n)
      if (!binding) return
      const [label, symbol, primary] = binding
      if (
        !/[\p{L}\p{N}]/u.test(label) ||
        !symbol ||
        label.length > maxText.link ||
        symbol.length > maxText.link ||
        !safeLine(label) ||
        !safeLine(symbol)
      )
        return
      const { start, end } = region(n)
      if (end - start > 30 || !lines.slice(start - 1, end).every(safeLine)) return
      const entry = {
        label: label.replace(/\s+/g, ' ').trim(),
        symbol,
        from: file,
        line: start,
        kind: button ? 'action' : 'view',
        primary,
      }
      if (button) controls.push(entry)
      else menus.push(entry)
    })
    domActions(tree, ids, views, region, pairs)
    for (const entry of menus) {
      const target = views.get(entry.symbol)
      if (target) pairs.push({ entry, target })
    }
  }
  for (const entry of controls) {
    const target = handlers.get(entry.symbol)
    if (target) pairs.push({ entry, target })
  }
  const matched = [],
    seen = new Set()
  for (const { entry, target } of pairs) {
    const { file, lines, start, end } = target
    const k = file + ':' + start
    if (seen.has(k)) continue
    const part = lines.slice(start - 1, Math.min(end, start + 49))
    if (!part.every(safeLine)) continue
    while (part.length && part.join('\n').length > 2600) part.pop()
    const code = part.join('\n')
    if (!/(\breturn\b|=>|\w+\s*\(|\w+\s*=)/.test(code)) continue
    seen.add(k)
    matched.push({ file, start, end: start + part.length - 1, code, entry })
  }
  return matched
}
