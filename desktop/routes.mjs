import path from 'node:path'
import { maxSource, patterns } from './limits.mjs'
import { isCall, isMember, scriptTree, walk } from './references.mjs'

// The addresses a router declares in code. A path in any other object, such as the options of a
// cookie or the input of a file function, is not a page.
const hint =
  /<\w*Route\b|\bpath\s*:|\bpath\s*=|@react-router\/dev\/routes|@remix-run\/route-config|create(?:Lazy)?FileRoute|\buseRoutes\s*\(|\bcreate\w*Router\s*\(/
const config = /['"]@(?:react-router\/dev\/routes|remix-run\/route-config)['"]/
const routeFile = /(?:^|[/.-])rout(?:es?|er|ing)\.[cm]?[jt]sx?$/i
const routeName = /(?:^|[a-z_$])(?:rout(?:es?|er))$|^rout(?:es?|er)$/i
const routers = /^(?:create\w*Router|useRoutes|matchRoutes|RouterProvider|VueRouter)$/
// What a route has next to its path, and what only something else has.
const own =
  /^(?:element|component|components|Component|lazy|children|redirect|errorElement|ErrorBoundary|getParentRoute|beforeEnter|loadComponent|loadChildren|caseSensitive)$/
const other =
  /^(?:httpOnly|secure|maxAge|sameSite|expires|domain|secrets|signed|partitioned|method|handlers?|controller|route|router|schema)$/i
const branching = /^(?:Conditional|Logical)Expression$/
const calls = /^(?:Call|New)Expression$/
// Lists and parents that name each other end here.
const deepest = 12
const functions = /^(?:ArrowFunctionExpression|FunctionExpression)$/
const listed = /^(?:concat|flat|filter|slice|reverse|sort)$/

const keyOf = (n) => (n?.computed ? undefined : (n?.key?.name ?? n?.key?.value))
const nameOf = (n) => n?.name ?? n?.property?.name ?? n?.value
const bare = (n) => {
  while (/^(?:TS(?:Satisfies|As|NonNull)Expression|TSTypeAssertion|AwaitExpression)$/.test(n?.type))
    n = n.expression || n.argument
  return n
}
const propertyOf = (n, key) => {
  const found = n.properties?.find((x) => keyOf(x) === key)
  return found?.type === 'ObjectMethod' ? found : found?.value
}
const makes = (n) => functions.test(n?.type) || /^(?:FunctionDeclaration|ObjectMethod)$/.test(n?.type)

// Files that several routers import are parsed once for one reader.
const cache = new WeakMap()
const fresh = () => ({
  open: new Map(),
  busy: new Set(),
  times: new Map(),
  members: new Map(),
  left: { steps: 0 },
})
const sharedBy = (read) => {
  if (!read) return fresh()
  if (!cache.has(read)) cache.set(read, fresh())
  return cache.get(read)
}
// What the names of one file stand for, each in the function or block that declares it. `read`
// opens a module it imports.
function scopeOf(file, source, read, shared = sharedBy(read)) {
  const tree = scriptTree(file, source)
  const named = new Map(),
    imports = new Map()
  const set = (id, value, block) => {
    if (!id?.name) return
    if (!named.has(id.name)) named.set(id.name, [])
    named.get(id.name).push({ value, block })
  }
  const gather = (n, block) => {
    if (n.type === 'VariableDeclarator') {
      set(n.id, n.init, block)
      // const { CART } = ROUTES is ROUTES.CART. Of props nothing is known but the name.
      if (n.id.type === 'ObjectPattern')
        for (const x of n.id.properties)
          set(
            x.value?.left || x.value,
            n.init && { type: 'MemberExpression', object: n.init, property: x.key, start: n.start },
            block,
          )
    } else if (/^(?:Function|Class|TSEnum)Declaration$/.test(n.type)) set(n.id, n, block)
    else if (n.type === 'ImportDeclaration')
      for (const s of n.specifiers)
        imports.set(s.local.name, {
          from: n.source.value,
          name:
            s.type === 'ImportDefaultSpecifier'
              ? 'default'
              : s.type === 'ImportNamespaceSpecifier'
                ? '*'
                : nameOf(s.imported),
        })
    const inside = n.params || n.type === 'BlockStatement' ? n : block
    for (const x of n.params || [])
      for (const y of x.elements || x.properties?.map((v) => v.value) || [x])
        set(y?.left || y, undefined, n)
    for (const field in n) {
      if (field === 'loc' || field === 'extra') continue
      const value = n[field]
      if (Array.isArray(value)) for (const v of value) v?.type && gather(v, inside)
      else if (value?.type) gather(value, inside)
    }
  }
  gather(tree, null)
  return {
    file,
    tree,
    named,
    imports,
    read,
    place: {},
    // Solid adds the path of a route to the one around it, also when it starts with a slash.
    nests: !!read?.nests?.(file) || /['"]@solidjs\/router['"]/.test(source),
    folder: path.posix.dirname(file),
    ...shared,
    shared,
  }
}
// The nearest declaration around the place a name is used at.
function declared(name, at, scope) {
  const seen = (scope.named.get(name) || []).filter(
    ({ block }) => !block || (at !== undefined && block.start <= at && at < block.end),
  )
  return seen.sort((a, b) => (b.block?.start ?? -1) - (a.block?.start ?? -1))[0]
}
// Runs once for a value. Values that name each other end here.
function guarded(n, scope, run) {
  if (!n || scope.busy.has(n)) return
  scope.busy.add(n)
  try {
    return run()
  } finally {
    scope.busy.delete(n)
  }
}
// The same for a value that a function makes anew for each of its arguments: routes in routes.
function again(n, scope, run) {
  const times = scope.times.get(n) || 0
  if ((times && (!scope.given || times > 4)) || --scope.left.steps < 0) return
  scope.times.set(n, times + 1)
  try {
    return run()
  } finally {
    scope.times.set(n, times)
  }
}
// A value and the scope its own names belong to.
function follow(n, scope, depth = 0) {
  n = bare(n)
  if (!n || depth > deepest) return { n, scope }
  const next = (to) => (to?.n ? follow(to.n, to.scope, depth + 1) : { n, scope })
  if (n.type === 'Identifier') {
    const near = declared(n.name, n.start, scope)
    if (near) return next(scope.given?.get(near.block)?.get(n.name) || { n: near.value, scope })
    const from = scope.imports.get(n.name)
    return next(from && imported(scope, from.from, from.name))
  }
  // ROUTES.CART, ROUTES.shop.cart and what `import * as ROUTES` holds.
  if (/^(?:Optional)?MemberExpression$/.test(n.type)) {
    const key = n.computed ? keyText(n.property, scope) : nameOf(n.property)
    const held = follow(n.object, scope, depth + 1)
    return next(memberOf(held, key, depth))
  }
  if (n.type === 'CallExpression' && nameOf(n.callee) === 'freeze')
    return next({ n: n.arguments[0], scope })
  return { n, scope }
}
// [AppRoutes.MAIN], also when the enum gives it only a number.
const keyText = (n, scope) => textOf(n, scope) ?? (n.property && '.' + nameOf(n))
// What an object, an enum, a class or a whole module holds under a name.
function memberOf({ n, scope }, key, depth) {
  if (n?.type === 'Module') return exported(scope, key)
  if (n?.type === 'TSEnumDeclaration') {
    const member = (n.members || n.body?.members || []).find((x) => nameOf(x.id) === key)
    return { n: member?.initializer, scope }
  }
  if (n?.type === 'ClassDeclaration')
    return { n: n.body.body.find((x) => x.static && keyOf(x) === key)?.value, scope }
  if (n?.type !== 'ObjectExpression' || depth > deepest) return
  const own =
    propertyOf(n, key) || n.properties.find((x) => x.computed && keyText(x.key, scope) === key)?.value
  if (own) return { n: own, scope }
  // { HOME: '/', ...SHOP }
  const known = scope.given ? new Map() : scope.members.get(n) || new Map()
  if (known.has(key)) return known.get(key)
  let found
  for (const x of n.properties) {
    found = x.type === 'SpreadElement' && memberOf(follow(x.argument, scope, depth + 1), key, depth + 1)
    if (found?.n) break
  }
  if (!scope.given) scope.members.set(n, known.set(key, found || undefined))
  return found || undefined
}
function opened(scope, spec) {
  const found = scope.read?.(scope.file, spec)
  if (!found?.source) return
  const key = found.file + '\n' + scope.folder
  if (!scope.open.has(key)) {
    scope.open.set(key, null)
    try {
      const next = scopeOf(found.file, found.source, scope.read, scope.shared)
      // Names of modules count from the folder of the main list unless the file says otherwise.
      if (!/\brelative\s*\(/.test(found.source)) next.folder = scope.folder
      scope.open.set(key, next)
    } catch {}
  }
  return scope.open.get(key)
}
const imported = (scope, spec, name, depth) => {
  const next = opened(scope, spec)
  return next && exported(next, name, depth)
}
// What a file gives out under a name, also when it only passes it on from another file.
function exported(scope, name, depth = 0) {
  if (!name || depth > deepest) return
  if (name === '*') return { n: { type: 'Module' }, scope }
  const passing = []
  for (const n of scope.tree.body) {
    if (name === 'default' && n.type === 'ExportDefaultDeclaration') return { n: n.declaration, scope }
    if (n.type === 'ExportAllDeclaration' && name !== 'default') passing.push(n.source.value)
    if (n.type !== 'ExportNamedDeclaration') continue
    const s = n.specifiers.find((s) => nameOf(s.exported) === name)
    if (s && n.source)
      return imported(
        scope,
        n.source.value,
        s.type === 'ExportNamespaceSpecifier' ? '*' : nameOf(s.local),
        depth + 1,
      )
    if (s) return { n: s.local, scope }
  }
  const own = name !== 'default' && declared(name, undefined, scope)
  if (own) return { n: own.value, scope }
  for (const spec of passing) {
    const found = imported(scope, spec, name, depth + 1)
    if (found) return found
  }
}
// What a call gives back, with its arguments standing for the names the function has for them.
function called(n, scope) {
  if (n?.type !== 'CallExpression') return
  const made = follow(n.callee, scope)
  if (!makes(made.n)) return
  const names = new Map()
  for (const [i, x] of made.n.params.entries()) {
    const name = x.left?.name || x.name
    const given = n.arguments[i] ? { n: n.arguments[i], scope } : { n: x.right, scope: made.scope }
    if (name && given.n) names.set(name, given)
  }
  return {
    list: returned(made.n),
    scope: { ...made.scope, given: new Map(made.scope.given).set(made.n, names) },
  }
}
// The part of its address a build is published under. It is the root unless a build says so.
const published = /^(?:BASE_URL|PUBLIC_URL|(?:VITE_|REACT_APP_|NEXT_PUBLIC_)\w*BASE\w*)$/
function textOf(value, from) {
  const { n, scope } = follow(value?.type === 'JSXExpressionContainer' ? value.expression : value, from)
  if (n?.type === 'StringLiteral') return n.value
  if (n?.type === 'TemplateLiteral')
    return guarded(n, scope, () => {
      const parts = n.expressions.map((x) => textOf(x, scope))
      if (parts.includes(undefined)) return
      return n.quasis.map((q, i) => q.value.cooked + (parts[i] ?? '')).join('')
    })
  // ROUTES.user(':id')
  const made = called(n, scope)
  if (made?.list.length === 1) return guarded(n, scope, () => textOf(made.list[0], made.scope))
  // import.meta.env.VITE_BASE || '/'
  if (n?.type === 'LogicalExpression' && n.operator !== '&&')
    return guarded(n, scope, () => textOf(n.left, scope) ?? textOf(n.right, scope))
  if (n?.type === 'MemberExpression' && published.test(nameOf(n) || '')) return '/'
  if (isMember(n) && /^(?:path|url)$/.test(nameOf(n) || '')) {
    const { n: held } = follow(n.object, scope)
    // ${match.path}/new continues the address the component is shown at.
    if (nameOf(held?.callee) === 'useRouteMatch' || nameOf(n.object) === 'match')
      return scope.place.at?.replace(/\/$/, '')
  }
  if (n?.type === 'BinaryExpression' && n.operator === '+')
    return guarded(n, scope, () => {
      const [a, b] = [textOf(n.left, scope), textOf(n.right, scope)]
      return a === undefined || b === undefined ? undefined : a + b
    })
}
// Which build a condition stands for: true for one in development, false for the published one.
const build = (word) =>
  new RegExp(`^(?:${word}|__${word}__|is_?${word}(?:_?(?:mode|env|environment|build|server))?)$`, 'i')
const developing = build('dev(?:elop(?:ment|ing)?)?')
const released = build('prod(?:uction)?')
function development(test, from) {
  const { n, scope } = follow(test, from)
  if (n?.type === 'UnaryExpression' && n.operator === '!') {
    const inner = guarded(n, scope, () => development(n.argument, scope))
    return inner === undefined ? undefined : !inner
  }
  if (n?.type === 'LogicalExpression' && n.operator === '&&')
    return guarded(n, scope, () => development(n.left, scope) ?? development(n.right, scope))
  if (n?.type === 'BinaryExpression' && /^[!=]==?$/.test(n.operator)) {
    const sides = [n.left, n.right]
    const mode = sides.find((x) => x.type === 'StringLiteral')?.value
    if (!sides.some((x) => /^(?:NODE_ENV|MODE)$/.test(nameOf(bare(x)) || ''))) return
    const same = n.operator[0] === '='
    if (mode === 'production') return !same
    if (mode === 'development') return same
    return
  }
  // A constant that cannot be read further still says what it is.
  const name = String(nameOf(n) || nameOf(test) || '')
  if (developing.test(name)) return true
  if (released.test(name)) return false
}
// The branches a published build can take.
function branches(n, scope) {
  if (n.type === 'ConditionalExpression') {
    const dev = development(n.test, scope)
    return [dev !== true && n.consequent, dev !== false && n.alternate].filter(Boolean)
  }
  if (n.operator === '&&') return development(n.left, scope) === true ? [] : [n.right]
  return [n.left, n.right]
}
// What a function gives back, without looking into the functions inside it.
function returned(n) {
  if (n.body?.type !== 'BlockStatement') return n.body ? [n.body] : []
  const found = []
  const visit = (x) => {
    if (x.type === 'ReturnStatement') return x.argument && found.push(x.argument)
    if (x.params) return
    for (const field of ['body', 'consequent', 'alternate', 'block', 'cases'])
      for (const v of [x[field]].flat()) if (v?.type) visit(v)
  }
  n.body.body.forEach(visit)
  return found
}
// list.map((x) => ...) once for everything in the list, with `of` telling what x was.
function mapped(n, scope, depth = 0) {
  const made = n.arguments[0]
  if (!makes(made)) return []
  const list = returned(made)
  const [param] = made.params
  const end = follow(n.callee.object, scope)
  // r.children of a route that has none.
  if (isMember(end.n) && follow(end.n.object, end.scope).n?.type === 'ObjectExpression') return []
  // Object.entries(PAGES).map(([path, Page]) => ...)
  const table =
    isCall(end.n) &&
    nameOf(end.n.callee) === 'entries' &&
    param?.type === 'ArrayPattern' &&
    follow(end.n.arguments[0], end.scope)
  if (table?.n?.type === 'ObjectExpression')
    return table.n.properties.flatMap((x) => {
      if (!x.value) return []
      const names = new Map()
      const pair = [x.computed ? x.key : { type: 'StringLiteral', value: String(keyOf(x)) }, x.value]
      for (const [i, value] of pair.entries())
        if (param.elements[i]?.name) names.set(param.elements[i].name, { n: value, scope: table.scope })
      return [{ list, scope: { ...scope, given: new Map(scope.given).set(made, names) } }]
    })
  const held = end.n?.type
  const values =
    held === 'ArrayExpression' || held === 'CallExpression'
      ? guarded(n, scope, () => items(n.callee.object, scope, depth + 1)) || []
      : []
  if (!param || !values.length) return [{ list, scope }]
  return values.slice(0, 200).map((of) => {
    const names = new Map()
    if (param.type === 'Identifier') names.set(param.name, of)
    else
      for (const x of param.properties || []) {
        const value = x.type === 'ObjectProperty' && propertyOf(of.n, keyOf(x))
        if (value) names.set(x.value.left?.name || x.value.name, { n: value, scope: of.scope })
      }
    return { list, scope: { ...scope, given: new Map(scope.given).set(made, names) }, of }
  })
}
// Everything a list of routes may hold, whichever way the list is put together.
function items(value, from, depth = 0) {
  const { n, scope } = follow(value, from)
  if (!n || depth > deepest) return []
  const each = (list) => guarded(n, scope, () => list.flatMap((x) => items(x, scope, depth + 1))) || []
  if (n.type === 'ArrayExpression') return each(n.elements)
  if (n.type === 'SpreadElement') return each([n.argument])
  if (branching.test(n.type)) return each(branches(n, scope))
  if (!isCall(n)) return [{ n, scope }]
  const own = isMember(n.callee) ? nameOf(n.callee) : ''
  if (own === 'values' && nameOf(n.callee.object) === 'Object') {
    const held = follow(n.arguments[0], scope)
    if (held.n?.type === 'ObjectExpression')
      return (
        guarded(n, scope, () =>
          held.n.properties.flatMap((x) => (x.value ? items(x.value, held.scope, depth + 1) : [])),
        ) || []
      )
  }
  if (listed.test(own)) return each([n.callee.object, ...(own === 'concat' ? n.arguments : [])])
  if (own === 'map') {
    // LANGS.map((l) => ({ path: l })) writes new routes, list.map(guard) changes those of the list.
    const writes = (x) => bare(x)?.type === 'ObjectExpression' && propertyOf(bare(x), 'path')
    const made = mapped(n, scope, depth)
    if (!made.some((m) => m.list.some(writes))) return each([n.callee.object])
    return (
      guarded(n, scope, () =>
        made.flatMap((m) => m.list.flatMap((x) => items(x, m.scope, depth + 1))),
      ) || []
    )
  }
  const made = called(n, scope)
  if (made)
    return guarded(n, scope, () => made.list.flatMap((x) => items(x, made.scope, depth + 1))) || []
  // protect([...]) from a package, but not route('orders', './orders.tsx', [...]).
  const lists = n.arguments.filter((x) => follow(x, scope).n?.type === 'ArrayExpression')
  if (lists.length && !/^(?:route|index|layout|prefix)$/.test(nameOf(n.callee) || '')) return each(lists)
  return [{ n, scope }]
}

// A base of null is an address that could not be read. Only what starts from the root is known
// below it.
const join = (base, name, scope) => {
  if (name === undefined) return base
  // /user/:id(\\d+) limits what the address takes. (.*) takes every address there is.
  const clean = name.replace(/(:\w+)\((?!\.\*\))(?:[^()]|\([^()]*\))*\)/g, '$1').replace(/\/?\*$/, '')
  if (base === null && (scope?.nests || !clean.startsWith('/'))) return null
  const full = clean.startsWith('/') && !scope?.nests ? clean : base.replace(/\/$/, '') + '/' + clean
  return full.length > 1 ? full.replace(/\/{2,}/g, '/').replace(/\/$/, '') : '/'
}
const anything = /^\*{1,2}$/
const usable = (url) => url && url.length <= 101 && !/[\s'"<>{}\\]|\(\.\*\)/.test(url)

// The elements an expression can draw: `x && <a/>`, `x ? <a/> : <b/>`, `list.map(() => <a/>)`.
function drawn(n, scope, depth = 0) {
  if (!n || depth > 40) return []
  const each = (list, at = scope) => list.flatMap((c) => drawn(c, at, depth + 1))
  if (n.type === 'JSXElement') return [{ n, scope }]
  if (n.type === 'JSXFragment') return each(n.children)
  if (n.type === 'JSXExpressionContainer') return each([n.expression])
  if (branching.test(n.type)) return each(branches(n, scope))
  if (n.type === 'ArrayExpression') return each(n.elements)
  if (isCall(n) && n.callee.property?.name === 'map')
    return mapped(n, scope).flatMap((m) =>
      each(m.list, m.scope).map((x) => ({ ...x, of: x.of || m.of })),
    )
  if (n.type === 'CallExpression') {
    const made = called(n, scope)
    const own = (made && again(n, scope, () => each(made.list, made.scope))) || []
    return [...own, ...each(n.arguments)]
  }
  if (functions.test(n.type)) return each(returned(n))
  if (n.type === 'Identifier' || n.type === 'MemberExpression') {
    const held = follow(n, scope)
    if (held.n !== n && !makes(held.n)) return each([held.n], held.scope)
  }
  return []
}
const routeTag = /(?:^|[a-z])Route$/
const tagOf = (n) => nameOf(n.openingElement.name) || ''
const isRoute = (n) => routeTag.test(tagOf(n))
const pathOf = (n) => n.openingElement.attributes.find((a) => a.name?.name === 'path')
const holdsRoutes = (n) => /(?:^|[a-z])(?:Routes|Switch)$/.test(tagOf(n))
// The components that an element, a name, a wrapper or a function draws.
function shownBy(value, scope) {
  const n = value?.type === 'JSXExpressionContainer' ? value.expression : value
  if (!n) return []
  if (n.type === 'Identifier') return [component(n.name, n.start, scope)].filter(Boolean)
  const found = []
  for (const { n: x, scope: at } of drawn(n, scope))
    walk(x, (y) => {
      if (y.type === 'JSXOpeningElement') found.push(component(nameOf(y.name), y.start, at))
    })
  // wrap(Admin), load(() => import('./Admin')) and the views of Vue.
  walk(n, (y) => {
    const spec = importOf(y)
    if (spec) found.push(loaded(spec, 'default', scope))
    if (y.type === 'CallExpression')
      for (const x of y.arguments)
        if (x.type === 'Identifier') found.push(component(x.name, x.start, scope))
  })
  return found.filter(Boolean)
}
const shows = /^(?:element|component|Component|components|render|lazy|children)$/
// What a route draws, the routes written inside of it and the ones its components have.
function shownAt(value, scope, base, at, to) {
  for (const target of shownBy(value, scope)) {
    to.view(target)
    if (at !== undefined) to.mount(target, at)
    if (base) to.place(target, base)
  }
  const n = value?.type === 'JSXExpressionContainer' ? value.expression : value
  if (n?.type !== 'Identifier')
    for (const c of drawn(n, scope)) again(c.n, c.scope, () => fromElement(c.n, base, c.scope, to))
}
// const PrivateRoute = ({ path, ...rest }) => <Route path={path}/> declares nothing by itself, and
// neither does a component that is given the whole list.
function handedDown(given, scope) {
  let n = given.value?.expression
  for (let i = 0; n && i < deepest; i++) {
    n = bare(n)
    if (n.type === 'ThisExpression') return true
    if (isMember(n)) {
      n = n.object
      continue
    }
    const near = n.type === 'Identifier' && declared(n.name, n.start, scope)
    if (near?.value) {
      n = near.value
      continue
    }
    const made = near?.block
    if (!made?.params || scope.given?.has(made)) return false
    if ([...scope.named.values()].flat().some((x) => x.value === made)) return true
    // The r of routes.map((r) => ...) comes from the list, a default export from its user.
    let from
    walk(scope.tree, (y) => {
      if (isCall(y) && y.arguments[0] === made) from = y.callee.object
      if (y.type === 'ExportDefaultDeclaration' && y.declaration === made) from = true
    })
    if (from === true) return true
    n = from
  }
  return false
}
// An entry with only an address and a title leaves what is shown there to the one who reads it.
const drawsItself = (n) =>
  n?.properties?.some((x) => {
    const key = keyOf(x) || ''
    return key !== 'children' && (shows.test(key) || /^(?:page|view|screen|main)$/i.test(key))
  })
// <Navigate/>, or a component of this file, is no page with a file of its own.
function fileless(value, scope) {
  const n = value?.type === 'JSXExpressionContainer' ? value.expression : value
  const plain = (name) => {
    const near = declared(name, n.start, scope)
    if (near) return makes(near.value) || near.value?.type === 'ClassDeclaration'
    const from = scope.imports.get(name)?.from
    return from !== undefined && !/^(?:[.~#]|@\/)/.test(from)
  }
  if (n?.type === 'Identifier') return plain(n.name)
  if (n?.type !== 'JSXElement') return false
  let all = true
  walk(n, (y) => {
    if (y.type === 'JSXExpressionContainer' && y.expression.type !== 'StringLiteral') {
      if (y.expression.type !== 'JSXElement') all = false
    } else if (y.type === 'JSXOpeningElement')
      all &&= y.name.type === 'JSXIdentifier' && (/^[a-z]/.test(y.name.name) || plain(y.name.name))
  })
  return all
}
function fromElement(n, base, scope, to, source = scope) {
  let bases = [base]
  if (isRoute(n)) {
    const attrs = n.openingElement.attributes
    const given = pathOf(n)
    const drawing = attrs.filter((a) => shows.test(a.name?.name))
    const draw = (at, open) => {
      for (const a of drawing) shownAt(a.value, scope, at, open ? at : undefined, to)
      for (const v of n.children)
        for (const x of shownBy(v, scope))
          if (open) to.mount(x, at)
          else if (at) to.place(x, at)
    }
    if (given) {
      const value = follow(given.value?.expression || given.value, scope)
      const names = (value.n?.type === 'ArrayExpression' ? value.n.elements : [value.n]).map((x) =>
        textOf(x, value.scope),
      )
      bases = names.map((name) => {
        if (name === undefined) return handedDown(given, scope) ? null : to.unread(drawing, scope)
        const at = anything.test(name) ? base : join(base, name, scope)
        if (!anything.test(name)) to.add(at, source)
        draw(at, name.endsWith('*'))
        return at
      })
    } else draw(base, false)
  }
  for (const v of n.children)
    for (const c of drawn(v, scope)) {
      // Below an address that cannot be read, a list still says its own addresses elsewhere.
      const known = bases.some((at) => at !== null)
      if (known) to.taken(c)
      // A route written for everything in a list stands for that list.
      const written = c.of && isRoute(c.n) && pathOf(c.n)
      if (known && written) to.taken(c.of)
      const source = written && drawsItself(c.of.n) ? c.of.scope : c.scope
      again(c.n, c.scope, () => bases.forEach((at) => fromElement(c.n, at, c.scope, to, source)))
    }
}
function fromObject(n, base, scope, to, sure) {
  const props = n.properties.filter((x) => x.type === 'ObjectProperty' || x.type === 'ObjectMethod')
  const names = props.map(keyOf).filter(Boolean)
  const like = !names.some((k) => other.test(k)) && (sure || names.some((k) => own.test(k)))
  if (!like) return
  // A tree of files has paths and children, too.
  const tree = !sure && !names.some((k) => k !== 'children' && own.test(k))
  if (tree && !textOf(propertyOf(n, 'path'), scope)?.startsWith('/')) return
  let at = base,
    open = false
  const given = propertyOf(n, 'path')
  if (given) {
    const name = textOf(given, scope)
    if (name === undefined)
      at = to.unread(
        props.filter((x) => shows.test(keyOf(x)) && keyOf(x) !== 'children'),
        scope,
      )
    else if (anything.test(name) || name.startsWith('/') || sure || names.length > 1) {
      if (!anything.test(name)) to.add((at = join(base, name, scope)), scope)
      open = name.endsWith('*')
    }
  }
  if (at !== null)
    for (const x of props)
      if (shows.test(keyOf(x)) && keyOf(x) !== 'children')
        shownAt(x.value || x.body, scope, at, open ? at : undefined, to)
  for (const list of [{ n: propertyOf(n, 'children'), scope }, laterChildren(n, scope)])
    for (const c of items(list?.n, list?.scope)) {
      if (at !== null) to.taken(c)
      if (c.n.type === 'ObjectExpression')
        again(c.n, c.scope, () => fromObject(c.n, at, c.scope, to, true))
    }
}
// loadChildren: () => import('./admin.routes').then((m) => m.routes), as Angular writes it.
function laterChildren(n, scope) {
  const value = propertyOf(n, 'loadChildren')
  if (!value) return
  let spec, name
  walk(value, (y) => {
    spec ??= importOf(y)
    if (y.type === 'MemberExpression' && y.object.type === 'Identifier') name = nameOf(y.property)
  })
  const list = spec && imported(scope, spec, name || 'default')
  return list?.n?.type === 'ClassDeclaration' ? ofModule(list.scope) : list
}
// The routes of an Angular module are in the module or in the routing module next to it.
function ofModule(scope, depth = 0) {
  let list
  walk(scope.tree, (y) => {
    if (y.type === 'CallExpression' && nameOf(y.callee) === 'forChild') list ??= y.arguments[0]
  })
  if (list || depth > 2) return list && { n: list, scope }
  for (const { from, name } of scope.imports.values())
    if (/RoutingModule$/.test(name)) {
      const next = opened(scope, from)
      const found = next && ofModule(next, depth + 1)
      if (found) return found
    }
}
const importOf = (n) =>
  n.type === 'ImportExpression'
    ? n.source?.value
    : n.type === 'CallExpression' && n.callee.type === 'Import'
      ? n.arguments[0]?.value
      : undefined
// route('orders', './orders.tsx', [...]), as React Router and Remix write it in app/routes.ts.
function fromConfig(top, add) {
  // prefix() puts its text in front of a route even when that route starts with a slash. Only
  // the routes inside another route may start over from the root.
  const visit = (value, from, base, before = '') => {
    for (const { n, scope } of items(value, from)) {
      if (n.type === 'ObjectExpression') {
        const name = textOf(propertyOf(n, 'path'), scope)
        const at = join(base, before ? before + '/' + (name || '').replace(/^\/+/, '') : name)
        const file = textOf(propertyOf(n, 'file'), scope)
        if (file && (name || propertyOf(n, 'index')) && !/^\/?\*$/.test(name || '')) add(at, file, scope)
        guarded(n, scope, () => visit(propertyOf(n, 'children'), scope, at))
      }
      if (n.type !== 'CallExpression') continue
      const called = nameOf(n.callee)
      const name = scope.imports.get(called)?.name || called
      const [first, ...rest] = n.arguments
      const inside = (list, at, ahead) =>
        guarded(n, scope, () => list.forEach((v) => visit(v, scope, at, ahead)))
      const list = rest.filter((v) => {
        const type = follow(v, scope).n?.type
        return type !== 'StringLiteral' && type !== 'ObjectExpression'
      })
      if (name === 'route') {
        const text = textOf(first, scope)
        const at =
          text === undefined ? null : join(base, before ? before + '/' + text.replace(/^\/+/, '') : text)
        if (text !== undefined && !/^\/?\*$/.test(text)) add(at, textOf(rest[0], scope), scope)
        inside(list, at)
      } else if (name === 'index') add(before ? join(base, before) : base, textOf(first, scope), scope)
      else if (name === 'layout') inside(list, base, before)
      else if (name === 'prefix') {
        const text = textOf(first, scope)?.replace(/\/+$/, '')
        const next = before && text ? before + '/' + text.replace(/^\/+/, '') : text || before
        inside(list, text === undefined ? null : base, next)
      }
    }
  }
  const list = exported(top, 'default')
  if (list) visit(list.n, list.scope, '/')
}
// TanStack Router: /_shop/(sale)/orders/$id is /orders/:id.
const tanstack = (text) =>
  '/' +
  text
    .split('/')
    .filter((x) => x && x !== '$' && !/^_|^\(.*\)$/.test(x))
    .map((x) => x.replace(/_$/, '').replace(/^\$/, ':'))
    .join('/')
function fromTanstack(scope, add) {
  const at = (value, from, depth = 0) => {
    let { n: call, scope } = follow(value, from)
    while (/^(?:lazy|update|addChildren)$/.test(nameOf(call?.callee) || '') && call.callee.object)
      ({ n: call, scope } = follow(call.callee.object, scope))
    if (!calls.test(call?.type) || depth > deepest) return
    if (/^createRootRoute/.test(nameOf(call.callee) || nameOf(call.callee?.callee) || '')) return '/'
    const { n: options, scope: inside } = follow(call.arguments[0], scope)
    const parent = propertyOf(options || {}, 'getParentRoute')
    if (!parent) return
    const above = at(parent.body, inside, depth + 1) ?? '/'
    const name = propertyOf(options, 'path')
    return name ? join(above, tanstack(textOf(name, inside) || '').slice(1)) : above
  }
  walk(scope.tree, (n) => {
    const name = n.type === 'CallExpression' && nameOf(n.callee)
    if (/^create(?:Lazy)?FileRoute$/.test(name || '')) {
      const text = textOf(n.arguments[0], scope)
      if (text && !/\/(?:_[^/]*|\$)$/.test(text)) add(tanstack(text), scope.file)
    } else if (calls.test(n.type) && /^(?:createRoute|Route)$/.test(nameOf(n.callee))) {
      const options = follow(n.arguments[0], scope).n
      if (options?.type === 'ObjectExpression' && propertyOf(options, 'path')) add(at(n, scope))
    }
  })
}

// `read(from, spec)` gives the file and text of an imported module. Without it one file is read
// on its own. A mount is a component whose own routes continue the address it is shown at.
// `taken` tells which routes of other files are children here, `skip` which ones of this file are
// children elsewhere, `place` the address that another file shows this one at.
export function readRoutes(file, source, read, skip = new Set(), place) {
  const none = {
    routes: [],
    mounts: [],
    places: [],
    taken: [],
    views: [],
    unread: false,
    vague: false,
    lost: [],
  }
  if (
    !patterns.script.test(file) ||
    /\.gen\.[jt]sx?$/.test(file) ||
    source.length > maxSource ||
    !hint.test(source)
  )
    return none
  const found = new Map(),
    lost = new Set()
  let unread = false,
    vague = false
  const add = (url, module, from) => {
    if (usable(url) && !found.has(url) && found.size < 200)
      found.set(url, { url, module, ...(from && from.file !== file && { file: from.file }) })
  }
  const result = (more) => ({
    ...none,
    routes: [...found.values()],
    unread,
    vague,
    lost: [...lost],
    ...more,
  })
  let scope
  try {
    scope = scopeOf(file, source, read)
    scope.place.at = place
    if (config.test(source)) {
      fromConfig(scope, (url, module, from) =>
        add(url, module && path.posix.normalize(path.posix.join(from.folder, module))),
      )
      return result()
    }
    // Pages that are collected from their folder have the names of their files.
    unread = vague = /import\.meta\.glob\s*\([^)]*\bpages\//.test(source)
    fromTanstack(scope, add)
  } catch {
    // One file that cannot be read this way does not stop the others.
    return result()
  }
  const written = new Map(found)
  // Routes kept in a variable belong to the route that names them as its children.
  let inner = new Set(),
    // Components of this file that are shown at an address of this file.
    shown = new Map(),
    placed = new Map(),
    places = [],
    mounts = [],
    outside = new Set(),
    views = new Set()
  const pass = () => {
    const next = {
      inner: new Set(),
      shown: new Map(),
      placed: new Map(),
      places: [],
      mounts: [],
      outside: new Set(),
      views: new Set(),
    }
    const mount = (target, base, depth = 0, seen = new Set()) => {
      if (!base || depth > 3) return
      if (!target || seen.has(target.n || target.file)) return
      seen.add(target.n || target.file)
      if (target.file === file && target.n) {
        const at = next.shown.get(target.n) || []
        if (!at.includes(base)) next.shown.set(target.n, [...at, base])
      } else if (target.file && target.file !== file) next.mounts.push({ file: target.file, base })
      // A component without routes of its own may draw the one that has them.
      if (!target.n) return
      const tags = []
      walk(target.n, (y) => y.type === 'JSXOpeningElement' && tags.push(y))
      if (tags.some((y) => routeTag.test(nameOf(y.name) || ''))) return
      for (const y of tags)
        mount(component(nameOf(y.name), y.start, target.scope), base, depth + 1, seen)
    }
    const to = {
      add: (url, from) => add(url, undefined, from),
      mount,
      place: (target, at) => {
        if (target.n && !next.placed.has(target.n)) next.placed.set(target.n, at)
        if (target.file && target.file !== file) next.places.push({ file: target.file, base: at })
      },
      view: (target) => next.views.add(target.file),
      // What is shown at an address that cannot be read is known by its file, if at all.
      unread: (parts, from) => {
        const files = parts.flatMap((x) => shownBy(x.value || x.body, from)).map((x) => x.file)
        const own = files.filter((x) => x && x !== file)
        own.forEach((x) => lost.add(x))
        unread = true
        if (!own.length && !(parts.length && parts.every((x) => fileless(x.value || x.body, from))))
          vague = true
        return null
      },
      taken: (c) => (c.scope.file === file ? next.inner.add(c.n) : next.outside.add(c)),
    }
    // A route inside another one is read with it, so its address starts where the outer one ends.
    const visit = (n, sure, bases) => {
      if (!n?.type) return
      bases = shown.get(n) || bases
      if (placed.has(n) && scope.place.at !== placed.get(n)) {
        const outer = scope.place.at
        scope.place.at = placed.get(n)
        visit(n, sure, bases)
        scope.place.at = outer
        return
      }
      if (n.type === 'JSXElement') {
        if (inner.has(n) || skip.has(n.start)) return
        if (isRoute(n) || holdsRoutes(n)) {
          for (const base of bases) fromElement(n, base, scope, to)
          return
        }
      }
      // A router reads the list it is given, wherever that is written.
      if (calls.test(n.type) && routers.test(nameOf(n.callee) || '')) {
        const { n: options, scope: from } = follow(n.arguments[0], scope)
        const list = options?.type === 'ObjectExpression' && propertyOf(options, 'routes')
        for (const c of list ? items(list, from) : items(n.arguments[0], scope)) {
          if (c.n.type !== 'ObjectExpression') continue
          to.taken(c)
          again(c.n, c.scope, () => bases.forEach((base) => fromObject(c.n, base, c.scope, to, true)))
        }
      }
      if (
        calls.test(n.type) &&
        /^(?:createRoute|Route|create(?:Lazy)?FileRoute|createRootRoute\w*)$/.test(
          nameOf(n.callee) || '',
        )
      )
        return
      if (branching.test(n.type)) {
        for (const x of branches(n, scope)) visit(x, sure, bases)
        return
      }
      let certain = sure
      if (n.type === 'VariableDeclarator') certain = sure || routeName.test(n.id?.name || '')
      else if (n.type === 'CallExpression') certain = routers.test(nameOf(n.callee) || '')
      else if (n.type === 'ObjectProperty' && routeName.test(keyOf(n) || '')) certain = true
      else if (functions.test(n.type)) certain = false
      if (n.type === 'ObjectExpression') {
        if (!inner.has(n) && !skip.has(n.start))
          for (const base of bases) fromObject(n, base, scope, to, certain)
        // Its children are read already. Anything else in it is looked at on its own.
        for (const x of n.properties)
          if (keyOf(x) !== 'children')
            visit(x.value || x.body || x.argument, routeName.test(keyOf(x) || ''), bases)
        return
      }
      for (const field in n) {
        if (field === 'loc' || field === 'extra') continue
        const value = n[field]
        if (Array.isArray(value)) for (const v of value) visit(v, certain, bases)
        else if (value?.type) visit(value, certain, bases)
      }
    }
    for (const n of scope.tree.body) visit(n, routeFile.test(file), ['/'])
    return next
  }
  try {
    // What belongs below another route is known only after everything has been read once.
    for (let i = 0, before; i < 5; i++) {
      found.clear()
      for (const [url, route] of written) found.set(url, route)
      // Lists that hold each other without an end stop somewhere.
      scope.left.steps = 40000
      const next = pass()
      const state =
        [...found.keys()].join('\n') +
        '\n' +
        next.inner.size +
        ' ' +
        next.shown.size +
        ' ' +
        next.placed.size
      ;({ inner, shown, placed, places, mounts, outside, views } = next)
      if (state === before) break
      before = state
    }
  } catch {}
  return result({
    mounts,
    places,
    views: [...views],
    taken: [...outside].map((c) => ({ file: c.scope.file, start: c.n.start })),
  })
}
// The file and the code of a component: declared here, imported, or loaded when it is needed.
function component(name, start, scope) {
  if (!name) return
  const near = declared(name, start, scope)
  if (near) {
    let spec
    if (near.value && !makes(near.value)) walk(near.value, (n) => (spec ??= importOf(n)))
    if (spec) return loaded(spec, 'default', scope)
    return near.value && { n: near.value, scope, file: scope.file }
  }
  const to = scope.imports.get(name)
  return to && loaded(to.from, to.name, scope)
}
function loaded(spec, name, scope) {
  const next = opened(scope, spec)
  if (!next) {
    const file = scope.read?.(scope.file, spec)?.file
    return file && { file }
  }
  const given = exported(next, name)
  const { n, scope: at } = given ? follow(given.n, given.scope) : { scope: next }
  return { n, scope: at, file: at.file }
}
// Whether a file hands its addresses to a router itself.
export const usesRouter = (file, source = '') =>
  /(?:^|\/)router\.options\.\w+$/.test(file) ||
  /\bfrom\s*['"](?!next\/|[.~#]|@\/)[^'"]*rout(?:er|ing)|\bfrom\s*['"]wouter|<\w*Routes?\b|\bcreate\w*Router\s*\(|\buseRoutes\s*\(/.test(
    source,
  )
export const mayDeclare = (file, source) =>
  patterns.script.test(file) && !/\.stories\.\w+$/.test(file) && hint.test(source)
export const declaredRoutes = (file, source, read) => readRoutes(file, source, read).routes
// The list the framework starts from. Other files with a part of it are read through this one.
export const isRouteList = (file, source) => config.test(source)
export const startsRoutes = (file) => /(?:^|\/)app\/routes\.[cm]?[jt]s$/.test(file)
// The address of a route in a component that is itself shown below `base`.
export const below = (base, url) =>
  base === '/' || url === base || url.startsWith(base + '/') ? url : url === '/' ? base : base + url

// A route module without a component answers with data. Nobody opens it as a screen.
export const drawsScreen = (source) => /\bexport\s+default\b|\bexport\s*\{[^}]*\bdefault\b/.test(source)

// File names as addresses: app/routes/_shop.orders.$id.tsx is /orders/:id.
export const flatConfig = /\bflatRoutes\s*\(/
export const flatFolder = (source) =>
  /\bflatRoutes\s*\(\s*\{[^}]*\brootDirectory\s*:\s*['"]\.?\/?([\w./-]+?)\/?['"]/.exec(source)?.[1] ||
  'routes'
export function flatRoute(file, folder = 'app/routes') {
  if (!file.startsWith(folder + '/') && !file.includes('/' + folder + '/')) return
  const rest = file.slice(file.indexOf(folder + '/') + folder.length + 1)
  const name = /^([^/]+?)(?:\/route)?\.(?:[jt]sx?|mdx)$/.exec(rest)?.[1]
  if (!name || /\.(?:server|client|test|spec)$/.test(name)) return
  const segments = name.split(/\.(?![^[]*\])/)
  // A last name that starts with a line is a frame around other routes, except for the index.
  if (/^_(?!index$)/.test(segments.at(-1))) return
  const parts = segments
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
