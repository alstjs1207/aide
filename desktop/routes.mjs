import path from 'node:path'
import { maxSource, patterns } from './limits.mjs'
import { scriptTree, walk } from './references.mjs'

// The addresses a router declares in code. A path in any other object, such as the options of a
// cookie or the input of a file function, is not a page.
const hint = /<Route\b|\bpath\s*:|\bpath\s*=|@react-router\/dev\/routes|@remix-run\/route-config/
const config = /['"]@(?:react-router\/dev\/routes|remix-run\/route-config)['"]/
const routeFile = /(?:^|[/.-])rout(?:es?|er|ing)\.[cm]?[jt]sx?$/i
const routeName = /(?:^|[a-z_$])(?:rout(?:es?|er))$|^rout(?:es?|er)$/i
const routers = /^(?:create\w*Router|create\w*Route|useRoutes|matchRoutes|RouterProvider)$/
// What a route has next to its path, and what only something else has.
const own =
  /^(?:element|component|components|Component|lazy|loader|action|children|index|redirect|errorElement|ErrorBoundary|getParentRoute|beforeEnter|loadComponent|loadChildren|caseSensitive)$/
const other = /^(?:httpOnly|secure|maxAge|sameSite|expires|domain|secrets|signed|partitioned|method)$/i
const functions = /^(?:ArrowFunctionExpression|FunctionExpression)$/

const textOf = (n) => {
  const v = n?.type === 'JSXExpressionContainer' ? n.expression : n
  if (v?.type === 'StringLiteral') return v.value
  if (v?.type === 'TemplateLiteral' && !v.expressions.length) return v.quasis[0].value.cooked
}
const keyOf = (n) => (n?.computed ? undefined : (n?.key?.name ?? n?.key?.value))
const nameOf = (n) => n?.name ?? n?.property?.name ?? n?.value
const join = (base, name) => {
  if (name === undefined) return base
  const clean = name.replace(/\/?\*$/, '')
  const full = clean.startsWith('/') ? clean : base.replace(/\/$/, '') + '/' + clean
  return full.length > 1 ? full.replace(/\/{2,}/g, '/').replace(/\/$/, '') : '/'
}
const development = (test) => {
  let found = false
  walk(test, (n) => {
    if (/^(?:NODE_ENV|DEV|PROD|__DEV__|isDev\w*)$/.test(nameOf(n) || '')) found = true
  })
  return found
}
const usable = (url) => url.length <= 101 && !/[\s'"<>{}\\]/.test(url)

function fromElement(n, base, add) {
  const tag = n.openingElement?.name
  let at = base
  if (tag?.name === 'Route' || tag?.property?.name === 'Route') {
    const given = n.openingElement.attributes.find((a) => a.name?.name === 'path')
    const name = given && textOf(given.value)
    if (name !== undefined && name !== '*') add((at = join(base, name)))
  }
  for (const c of n.children || [])
    if (c.type === 'JSXElement') fromElement(c, at, add)
    else if (c.type === 'JSXFragment') fromElement({ children: c.children }, at, add)
}
function fromObject(n, base, add, sure) {
  const props = n.properties.filter((x) => x.type === 'ObjectProperty' || x.type === 'ObjectMethod')
  const names = props.map(keyOf).filter(Boolean)
  const name = textOf(props.find((x) => keyOf(x) === 'path')?.value)
  const like = !names.some((k) => other.test(k)) && (sure || names.some((k) => own.test(k)))
  if (!like) return
  let at = base
  if (name !== undefined && name !== '*' && (name.startsWith('/') || sure || names.length > 1))
    add((at = join(base, name)))
  const children = props.find((x) => keyOf(x) === 'children')?.value
  if (children?.type === 'ArrayExpression')
    for (const c of children.elements) if (c?.type === 'ObjectExpression') fromObject(c, at, add, true)
}
// route('orders', './orders.tsx', [...]), as React Router and Remix write it in app/routes.ts.
function fromConfig(tree, file, add) {
  const folder = path.posix.dirname(file)
  const module = (v) => {
    const name = textOf(v)
    return name && path.posix.normalize(path.posix.join(folder, name))
  }
  // prefix() puts its text in front of a route even when that route starts with a slash. Only
  // the routes inside another route may start over from the root.
  const visit = (n, base, before = '') => {
    if (!n) return
    const at = (name) => join(base, before ? before + '/' + name.replace(/^\/+/, '') : name)
    if (n.type === 'ArrayExpression') for (const c of n.elements) visit(c, base, before)
    if (n.type === 'SpreadElement') visit(n.argument, base, before)
    // What only the development build declares is a tool of its makers.
    if (n.type === 'ConditionalExpression' && !development(n.test))
      for (const c of [n.consequent, n.alternate]) visit(c, base, before)
    if (n.type === 'LogicalExpression') visit(n.right, base, before)
    if (/^(?:TSSatisfiesExpression|TSAsExpression|AwaitExpression)$/.test(n.type))
      visit(n.expression || n.argument, base, before)
    if (n.type !== 'CallExpression') return
    const [first, second, ...rest] = n.arguments
    const list = [second, ...rest].find((v) => v?.type === 'ArrayExpression')
    const name = nameOf(n.callee)
    if (name === 'route') {
      const path = textOf(first)
      const url = path === undefined ? base : at(path)
      if (path !== undefined && !/^\/?\*$/.test(path)) add(url, module(second))
      visit(list, url)
    } else if (name === 'index') add(before ? join(base, before) : base, module(first))
    else if (name === 'layout') visit(list, base, before)
    else if (name === 'prefix') {
      const path = (textOf(first) || '').replace(/\/+$/, '')
      visit(list, base, before ? before + '/' + path.replace(/^\/+/, '') : path)
    }
  }
  const named = new Map()
  walk(tree, (n) => {
    if (n.type === 'VariableDeclarator' && n.id?.name) named.set(n.id.name, n.init)
  })
  for (const n of tree.body)
    if (n.type === 'ExportDefaultDeclaration')
      visit(n.declaration.type === 'Identifier' ? named.get(n.declaration.name) : n.declaration, '/')
}

export function declaredRoutes(file, source) {
  if (!patterns.script.test(file) || source.length > maxSource || !hint.test(source)) return []
  const found = new Map()
  const add = (url, module) => {
    if (usable(url) && !found.has(url) && found.size < 200) found.set(url, module)
  }
  let tree
  try {
    tree = scriptTree(file, source)
  } catch {
    return []
  }
  if (config.test(source)) fromConfig(tree, file, add)
  // A route inside another one is read with it, so its address starts where the outer one ends.
  const visit = (n, sure) => {
    if (!n?.type) return
    if (n.type === 'JSXElement') {
      const before = found.size
      fromElement(n, '/', add)
      if (found.size > before || n.openingElement.name.name === 'Routes') return
    }
    let certain = sure
    if (n.type === 'VariableDeclarator') certain = sure || routeName.test(n.id?.name || '')
    else if (n.type === 'CallExpression') certain = routers.test(nameOf(n.callee) || '')
    else if (n.type === 'ObjectProperty' && routeName.test(keyOf(n) || '')) certain = true
    else if (functions.test(n.type)) certain = false
    if (n.type === 'ObjectExpression') {
      fromObject(n, '/', add, certain)
      // Its children are read already. Anything else in it is looked at on its own.
      for (const x of n.properties)
        if (keyOf(x) !== 'children')
          visit(x.value || x.body || x.argument, routeName.test(keyOf(x) || ''))
      return
    }
    for (const field in n) {
      if (field === 'loc' || field === 'extra') continue
      const value = n[field]
      if (Array.isArray(value)) for (const v of value) visit(v, certain)
      else if (value?.type) visit(value, certain)
    }
  }
  for (const n of tree.body) visit(n, routeFile.test(file))
  return [...found].map(([url, module]) => ({ url, module }))
}

// A route module without a component answers with data. Nobody opens it as a screen.
export const drawsScreen = (source) => /\bexport\s+default\b|\bexport\s*\{[^}]*\bdefault\b/.test(source)

// File names as addresses: app/routes/_shop.orders.$id.tsx is /orders/:id.
export const flatConfig = /\bflatRoutes\s*\(/
export function flatRoute(file) {
  const name = /(?:^|\/)app\/routes\/([^/]+?)(?:\/route)?\.[jt]sx?$/.exec(file)?.[1]
  if (!name || /\.(?:server|client|test|spec)$/.test(name)) return
  const parts = name
    .split(/\.(?![^[]*\])/)
    .filter((part) => !part.startsWith('_'))
    .map((part) =>
      part
        .replace(/^\((.*)\)$/, '$1')
        .replace(/_$/, '')
        .replace(/^\$(?=.)/, ':'),
    )
    .map((part) => part.replace(/[[\]]/g, ''))
  if (parts.includes('$')) return
  return '/' + parts.join('/')
}
