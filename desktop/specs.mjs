import { maxSource } from './limits.mjs'
// Static pass. Never evaluate expressions from a project. Keep only literal
// state names, numbers, source locations and compact, non-executable rules.
import { canTouch } from './runtime.mjs'
import { jsx, html } from './image-tools.mjs'
import { hash, readText } from './analyze.mjs'

const prop = (n) => n?.property?.name || n?.property?.value || n?.name
const state = (n) => /^(state|screen|view|mode|phase)$/.test(prop(n))
const word = (s) => (typeof s === 'string' && /^[\p{L}_][\p{L}\d_-]{0,54}$/u.test(s) ? s : null)
const literal = (n) => word(n?.value)
const fn = (n) =>
  /^(FunctionDeclaration|ClassMethod|ObjectMethod|ArrowFunctionExpression|FunctionExpression)$/.test(
    n?.type,
  )
const call = (n) => n?.type === 'CallExpression' || n?.type === 'OptionalCallExpression'
const children = (n) =>
  Object.values(n)
    .flatMap((x) => (Array.isArray(x) ? x : [x]))
    .filter((v) => v?.type && typeof v.start === 'number')
const seconds = (n) => Number((n / 1000).toFixed(3)) + '초'
function testState(n) {
  if (!n) return
  if (n.type === 'LogicalExpression' && n.operator === '&&')
    return testState(n.left) || testState(n.right)
  if (['===', '=='].includes(n.operator) && state(n.left)) return literal(n.right)
}
function choice(n) {
  if (literal(n)) return { to: literal(n) }
  if (state(n)) return { back: true }
  if (n?.type === 'ConditionalExpression') {
    const t = n.test
    let values = testState(t) ? [testState(t)] : null
    if (call(t) && prop(t.callee) === 'includes' && state(t.arguments[0]))
      values = t.callee.object?.elements?.map(literal)
    const yes = literal(n.consequent),
      no = literal(n.alternate)
    if (values?.length && values.every(Boolean) && yes && no) return { values, yes, no }
  }
}
function resolve(expr, from) {
  if (expr?.back) return from
  if (expr?.values && from) return expr.values.includes(from) ? expr.yes : expr.no
  return expr?.to
}
function parseFile(p, file, graph) {
  const source = readText(p.root, file)
  if (source.length > maxSource || hash(source) !== p.scan.files[file].hash) return
  const parts = []
  if (/\.html?$/i.test(file)) {
    const walk = (n) => {
      if (n.tagName === 'script' && n.sourceCodeLocation?.endTag) {
        const { startTag, endTag } = n.sourceCodeLocation
        parts.push([source.slice(startTag.endOffset, endTag.startOffset), startTag.endLine - 1])
      }
      for (const c of n.childNodes || []) walk(c)
    }
    walk(html(source, { sourceCodeLocationInfo: true }))
  } else parts.push([source, 0])
  const constants = new Map(),
    aliases = new Map()
  const number = (n) => (n?.type === 'NumericLiteral' ? n.value : constants.get(n?.name))
  function key(n) {
    if (n?.type === 'Identifier') return aliases.get(n.name)
    if (!call(n)) return
    const name = prop(n.callee),
      value = n.arguments[0]?.value
    if (name === 'getElementById' && word(value)) return '#' + value
    if (
      ['querySelector', '$'].includes(name) &&
      typeof value === 'string' &&
      value.startsWith('#') &&
      word(value.slice(1))
    )
      return value
  }
  function threshold(n) {
    if (!n) return
    if (n.type === 'LogicalExpression' && n.operator === '&&')
      return threshold(n.left) || threshold(n.right)
    if (!['>', '>='].includes(n.operator)) return
    const field = prop(n.left),
      value = number(n.right)
    if (!field || !Number.isFinite(value) || value <= 0) return
    const ms = Math.round(value * (/ms$/i.test(field) ? 1 : 1000))
    if (
      /^(stateTime|elapsed|elapsedTime|screenTime|phaseTime|viewTime|elapsedMs|timeInState)$/i.test(
        field,
      )
    )
      return { ms }
    if (/^(downTime|heldFor|holdTime|pressDuration|heldTime)$/i.test(field))
      return { hold: ms, inclusive: n.operator === '>=' }
  }
  for (const [code, offset] of parts.slice(0, 32)) {
    let ast
    try {
      ast = jsx(code, { sourceType: 'unambiguous', plugins: ['jsx', 'typescript'] }).program
    } catch {
      continue
    }
    const loc = (n) => ({ file, line: n.loc.start.line + offset })
    function block(n, name) {
      const b = {
        name,
        param: n.params?.[0]?.name,
        method: n.type === 'ClassMethod',
        calls: [],
        effects: [],
        end: n.end,
        file,
      }
      if (name) {
        if (!graph.functions.has(name)) graph.functions.set(name, [])
        graph.functions.get(name).push(b)
      }
      return b
    }
    function visit(n, b, ctx = {}, parent) {
      if (!n || graph.count++ > 180000) return
      if (n.type === 'ClassDeclaration') graph.classes.add(n.id?.name)
      if (n.type === 'VariableDeclarator' && n.id.name) {
        if (n.init?.type === 'NewExpression') graph.types.set(n.id.name, n.init.callee.name)
        if (n.init?.type === 'NumericLiteral') constants.set(n.id.name, n.init.value)
        if (key(n.init)) aliases.set(n.id.name, key(n.init))
      }
      if (fn(n)) {
        const name = word(n.id?.name || n.key?.name || parent?.id?.name)
        b = block(n, name)
        graph.bodies.set(n, b)
        ctx = {}
      }
      if (n.type === 'IfStatement') {
        const from = testState(n.test)
        visit(n.consequent, b, { ...ctx, ...(from ? { from } : {}), ...threshold(n.test) }, n)
        visit(n.alternate, b, { ...ctx, conditional: true }, n)
        return
      }
      if (
        n.type === 'SwitchStatement' &&
        (state(n.discriminant) || (b.param && n.discriminant.name === b.param))
      ) {
        let group = []
        for (const c of n.cases) {
          if (literal(c.test)) group.push(literal(c.test))
          if (!c.consequent.length) continue
          for (const from of group.slice(0, 10))
            for (const item of c.consequent)
              visit(item, b, state(n.discriminant) ? { ...ctx, from } : { ...ctx, arg: from }, n)
          group = []
        }
        return
      }
      if (call(n) && prop(n.callee) === 'setTimeout' && fn(n.arguments[0])) {
        const ms = number(n.arguments[1])
        if (ms > 0) visit(n.arguments[0].body, b, { ...ctx, timeout: ms }, n)
        return
      }
      const assign = n.type === 'AssignmentExpression'
      if (assign && n.right.type === 'NewExpression') graph.types.set(prop(n.left), n.right.callee.name)
      if (n.type === 'MemberExpression' && state(n) && prop(n.object)) graph.objects.add(prop(n.object))
      const lhs = assign ? n.left : n.argument
      const event =
        assign && /^on(click|pointerup|pointerdown|touchend|touchstart)$/.test(prop(lhs))
          ? prop(lhs).slice(2)
          : call(n) && prop(n.callee) === 'addEventListener'
            ? n.arguments[0]?.value
            : null
      if (event && /^(click|pointerup|pointerdown|touchend|touchstart)$/.test(event)) {
        const target = key(assign ? lhs.object : n.callee.object)
        let handler = assign ? n.right : n.arguments[1]
        while (handler?.type === 'AssignmentExpression') handler = handler.right
        if (target && handler) {
          if (fn(handler)) visit(handler, b, {}, n)
          graph.events.push({
            target,
            event,
            ref: loc(n),
            body: graph.bodies.get(handler),
            name: prop(handler),
          })
          return
        }
      }
      if (
        assign &&
        n.operator === '=' &&
        lhs.type === 'MemberExpression' &&
        choice(n.right) &&
        !state(lhs)
      ) {
        const name = prop(lhs)
        if (name) graph.slots.push({ name, expr: choice(n.right), block: b })
      }
      const transition =
        call(n) &&
        /^(change|setState|setScreen|setView|navigate|transitionTo|goTo|showScreen)$/.test(
          prop(n.callee),
        )
      if (transition || (assign && state(lhs) && n.operator === '=')) {
        const value = transition ? n.arguments[0] : n.right
        const expr = choice(value)
        const slot = !expr && value?.type === 'MemberExpression' && word(prop(value))
        if (expr || slot) {
          const rule = { ...ctx, expr, slot, ref: loc(n), kind: 'state' }
          b.effects.push(rule)
          if (ctx.ms && ctx.from) graph.clocks.push(rule)
        }
      }
      if (assign || n.type === 'UpdateExpression') {
        const field = word(prop(lhs))
        let sign = ['++', '+='].includes(n.operator) ? 1 : ['--', '-='].includes(n.operator) ? -1 : 0
        let amount = assign ? number(n.right) : 1
        if (
          assign &&
          n.operator === '=' &&
          field &&
          prop(n.right?.left) === field &&
          ['+', '-'].includes(n.right.operator)
        ) {
          sign = n.right.operator === '+' ? 1 : -1
          amount = number(n.right.right)
        }
        if (sign && field) {
          const target = key(lhs.object) || '#' + field
          const rule = { ...ctx, kind: 'number', target, sign, amount, ref: loc(n), end: b.end }
          b.effects.push(rule)
        }
      }
      if (call(n) && !transition) {
        const name = word(prop(n.callee))
        if (name)
          b.calls.push({
            name,
            ...ctx,
            pass: literal(n.arguments[0]),
            receiver: prop(n.callee.object),
            ref: loc(n),
          })
      }
      for (const c of children(n)) visit(c, b, ctx, n)
    }
    visit(ast, block(ast))
  }
}
export function extractSpecs(p) {
  const graph = {
    functions: new Map(),
    events: [],
    types: new Map(),
    classes: new Set(),
    objects: new Set(),
    slots: [],
    clocks: [],
    bodies: new WeakMap(),
    count: 0,
  }
  const files = Object.keys(p.scan.files).filter(
    (k) => p.scan.files[k].type === 'code' && /\.(?:[cm]?[jt]sx?|html?)$/i.test(k),
  )
  for (const file of files.slice(0, 200)) {
    if (graph.count > 180000) break
    try {
      parseFile(p, file, graph)
    } catch {}
  }
  const rules = []
  const follow = (name, file) => {
    const options = graph.functions.get(name) || []
    const local = options.filter((x) => x.file === file)
    return (local.length ? local : options).slice(0, 6)
  }
  const slots = (rule) => graph.slots.filter((s) => s.name === rule.slot)
  for (const e of graph.events.slice(0, 200)) {
    const queue = (e.body ? [e.body] : follow(e.name, e.ref.file)).map((b) => ({ b, depth: 0 }))
    const seen = new Set()
    for (let pos = 0; pos < queue.length && pos < 120; pos++) {
      const { b, from, hold, inclusive, guard, arg, depth } = queue[pos]
      const identity = [b.file, b.end, from, hold, arg].join('|')
      if (seen.has(identity)) continue
      seen.add(identity)
      for (const item of b.effects) {
        if (
          (item.arg && item.arg !== arg) ||
          item.ms ||
          item.conditional ||
          (item.from && from && item.from !== from)
        )
          continue
        const rule = {
          ...item,
          depth,
          from: item.from || from,
          hold: item.hold || hold,
          inclusive: item.hold ? item.inclusive : inclusive,
          guard,
          input: e.target,
          event: e.event,
          handler: e.ref,
        }
        if (rule.kind === 'state' && rule.slot) {
          const options = slots(rule).filter((x) => x.expr.back || x.expr.values)
          if (options.length !== 1) continue
          rule.expr = options[0].expr
          rule.returning = true
        }
        if (rule.kind === 'state' && (!rule.expr || (e.event !== 'click' && depth > 2))) continue
        rules.push(rule)
      }
      for (const c of b.calls) {
        if (
          (c.arg && c.arg !== arg) ||
          c.conditional ||
          (c.from && from && c.from !== from) ||
          queue.length > 400
        )
          continue
        for (const next of follow(c.name, b.file)) {
          if (
            next.method &&
            next.file !== b.file &&
            c.receiver &&
            !graph.classes.has(graph.types.get(c.receiver)) &&
            !graph.objects.has(c.receiver)
          )
            continue
          queue.push({
            b: next,
            depth: depth + 1,
            arg: c.pass,
            from: c.from || from,
            hold: c.hold || hold,
            inclusive: c.hold ? c.inclusive : inclusive,
            guard: c.hold ? c.ref : guard,
          })
        }
      }
    }
  }
  const clocks = []
  for (const c of graph.clocks) {
    const bindings = slots(c).filter((s) => s.block.effects.some((x) => x.expr?.to === c.from))
    const expr = c.expr || (bindings.length === 1 ? bindings[0].expr : null)
    if (expr) clocks.push({ from: c.from, ms: c.ms, expr, ref: c.ref })
  }
  const unique = (xs) => [...new Map(xs.map((r) => [JSON.stringify(r), r])).values()].slice(0, 1200)
  return { rules: unique(rules), clocks: unique(clocks) }
}
export function ensureSpecs(p) {
  if (p.demo || p.origin || p.offline) return
  const key = hash(
    JSON.stringify(
      Object.entries(p.scan.files)
        .filter(([, v]) => v.type === 'code')
        .map(([k, v]) => [k, v.hash])
        .sort(),
    ),
  )
  if (p.behavior?.key !== key) p.behavior = { key, ...extractSpecs(p) }
}
export function predict(p, s, node, gesture) {
  const model = p.behavior
  if (!model || !s.pic?.nodes || p.origin || p.offline) return []
  if (
    !node.inDialog &&
    s.pic.nodes.some((n) => n.tag === 'dialog' || (n.role === 'dialog' && n.inDialog))
  )
    return []
  const state = s.pic.state
  const previous = p.screens.find(
    (v) =>
      v.auto?.base === s.auto?.base &&
      s.steps?.length &&
      JSON.stringify(v.steps) === JSON.stringify(s.steps.slice(0, -1)),
  )?.pic?.state
  const result = []
  const fields = new Set(s.pic.nodes.map((n) => n.key))
  for (const r of model.rules) {
    if (s.file && /\.html?$/i.test(r.handler.file) && r.handler.file !== s.file) continue
    if (r.input !== node.key || (r.from && r.from !== state)) continue
    if (r.hold && gesture !== 'hold') continue
    if (r.kind === 'number') {
      if (!fields.has(r.target)) continue
      if (gesture === 'drag') continue
      result.push({ ...r, gesture })
      continue
    }
    if (gesture !== 'tap') continue
    const to = resolve(r.expr, r.returning ? previous : state)
    if (!to || (to === state && !r.timeout)) continue
    const clock = model.clocks.find((c) => c.from === to)
    result.push({
      ...r,
      to,
      clock: clock && { ms: clock.ms, to: resolve(clock.expr, state), ref: clock.ref },
    })
  }
  const delayed = result.filter((r) => r.kind === 'state' && r.timeout)
  const instant = result.filter((r) => r.kind === 'state' && !r.timeout)
  if (instant.length === 1 && delayed.length === 1 && instant[0].depth === delayed[0].depth) {
    const d = delayed[0]
    instant[0].clock = { ms: d.timeout, to: d.to, ref: d.ref }
    result.splice(result.indexOf(d), 1)
  }
  const unique = [
    ...new Map(result.map((r) => [[r.kind, r.to, r.target, r.sign, r.hold].join(':'), r])).values(),
  ]
  return unique.filter((r) => {
    const routes = unique.filter((v) => v.kind === 'state')
    const nearest = Math.min(...routes.map((v) => v.depth))
    if (r.kind === 'state')
      return r.depth === nearest && routes.filter((v) => v.depth === nearest).length === 1
    if (r.depth > nearest) return false
    if (gesture === 'hold' && unique.some((v) => v.hold)) return !!r.hold
    return !unique.some((v) => v.target === r.target && v.sign !== r.sign)
  })
}

export const waitForSpec = (rules) =>
  Math.max(0, ...rules.flatMap((r) => [r.timeout, r.clock?.ms]).filter((n) => n > 0 && n <= 10000))
export function compareSpecs(rules, trace, ran = () => null) {
  const checks = [],
    refs = []
  const add = (r, kind, expected, actual, ok, ref = r.ref) => {
    checks.push({
      kind,
      expected,
      actual,
      status: ok == null ? 'unverified' : ok ? 'match' : 'mismatch',
      file: ref.file,
      line: ref.line,
    })
    refs.push({ ...ref, role: kind })
  }
  for (const r of rules) {
    if (r.kind === 'number') {
      const hit = ran(r)
      if (hit === false && rules.some((o) => o.kind === 'number' && ran(o) === true)) continue
      const before = trace.before[r.target],
        after = trace.after[r.target]
      const delta = after?.number - before?.number
      const label = before?.name || r.target
      const a = r.amount > 0 ? r.amount : null
      const expected =
        (r.hold ? seconds(r.hold) + (r.inclusive ? ' 이상 시 ' : ' 초과 시 ') : '') +
        label +
        ' ' +
        (a ? a + ' ' : '') +
        (r.sign === 1 ? '증가' : '감소')
      const actual = Number.isFinite(delta) ? before.text + ' → ' + after.text : '값 확인 불가'
      const comparable =
        Number.isFinite(delta) && (!r.depth || hit === true) && (!r.hold || r.hold < 950)
      add(
        r,
        '수치 변경',
        expected,
        actual,
        comparable ? (a ? delta === r.sign * a : delta * r.sign > 0) : null,
      )
      if (r.hold) checks.at(-1).holdCondition = seconds(r.hold) + (r.inclusive ? ' 이상' : ' 초과')
      if (r.guard) refs.push({ ...r.guard, role: '입력 조건' })
    } else {
      const entered = trace.states.find((v) => v.state === r.to)
      const first = trace.states[0]
      const elapsed = r.timeout
      const actual = first
        ? first.state + (elapsed ? ' · ' + seconds(first.ms) : '')
        : trace.initial || '상태 미확인'
      const known = !!(first || trace.initial)
      add(
        r,
        '화면 전환',
        r.to + (elapsed ? ' · ' + seconds(elapsed) : ''),
        actual,
        !known || elapsed > 10000
          ? null
          : first?.state === r.to &&
              (!elapsed || Math.abs(elapsed - first.ms) <= Math.max(250, elapsed * 0.06)),
      )
      if (r.clock) {
        const { ms, to, ref } = r.clock
        const exit = entered && trace.states[trace.states.indexOf(entered) + 1]
        const time = exit && exit.ms - entered.ms
        const measured = !!exit || trace.elapsed - entered?.ms >= ms + 450
        add(
          r,
          '시간 조건',
          seconds(ms) + ' 후 ' + (to || '화면 전환'),
          exit ? seconds(time) + ' 후 ' + exit.state : '전환 미관찰',
          !entered || !measured || ms > 10000
            ? null
            : !!exit && (!to || exit.state === to) && Math.abs(ms - time) <= Math.max(400, ms * 0.06),
          ref,
        )
      }
    }
    refs.push({ ...r.handler, role: '입력 연결' })
  }
  return { checks, refs }
}
export function finishComparison(p, result, entries = []) {
  const { rules, trace } = result
  delete result.rules
  delete result.trace
  if (!rules?.length || !trace) return
  const ran = (r) => {
    const calls = entries
      .filter((e) => e.file === r.ref.file)
      .flatMap((e) => e.functions)
      .filter((f) => f.ranges[0]?.endOffset === r.end)
    return calls.length ? calls.some((f) => f.ranges[0].count > 0) : null
  }
  const { checks, refs } = compareSpecs(rules, trace, ran)
  result.checks = checks
  if (checks.length) {
    const primary = refs.map((ref) => ({
      ...ref,
      digest: p.scan.files[ref.file]?.hash,
      start: Math.max(1, ref.line - 2),
      end: ref.line,
      live: false,
    }))
    const seen = new Set()
    result.refs = [...primary, ...(result.refs || [])].filter((r) => {
      const key = r.file + ':' + r.line
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    const changed = checks
      .filter((c) => c.kind === '수치 변경' && c.actual.includes(' → '))
      .map((c) => c.actual)
    result.changes = [...new Set([...changed, ...result.changes])]
    for (const c of checks)
      if (c.kind === '시간 조건' && c.actual.includes('초')) result.timing.unshift('실측 ' + c.actual)
  }
}

// Unobserved expectations never contribute to the completion score or replay queue.
export function pendingSpecs(p, entries) {
  if (!p.behavior || p.origin || p.offline) return []
  const plans = []
  const covered = new Set(
    entries.filter((r) => !r.stale && !r.point).map((r) => [r.screen, r.index, r.gesture].join('|')),
  )
  const clocks = new Set(
    entries
      .flatMap((r) => r.checks || [])
      .filter((c) => c.kind === '시간 조건')
      .map((c) => c.file + ':' + c.line),
  )
  for (const s of p.screens) {
    if (!s.pic?.nodes || s.outdated || s.error) continue
    for (const [index, node] of s.pic.nodes.entries()) {
      if (!canTouch(node)) continue
      for (const gesture of node.canvas ? ['tap', 'hold'] : ['tap']) {
        const id = [s.id, index, gesture].join('|')
        if (covered.has(id)) continue
        const rules = predict(p, s, node, gesture)
        if (!rules.length) continue
        const { checks } = compareSpecs(rules, { states: [], before: {}, after: {} })
        for (const c of checks) if (c.kind === '시간 조건') clocks.add(c.file + ':' + c.line)
        plans.push({
          id,
          title: s.title,
          screen: s.id,
          label: node.label,
          index,
          gesture,
          checks: checks.map((c) => ({ ...c, actual: '실행 전' })),
        })
        if (plans.length >= 100) return plans
      }
    }
  }
  for (const c of p.behavior.clocks) {
    const id = c.ref.file + ':' + c.ref.line
    if (clocks.has(id)) continue
    plans.push({
      id,
      title: '시간 조건',
      label: c.from,
      checks: [
        {
          ...c.ref,
          kind: '시간 조건',
          expected: c.from + ' → ' + (c.expr.to || '화면 전환') + ' · ' + seconds(c.ms) + ' 후',
          actual: '진입 미확인',
          status: 'unverified',
        },
      ],
    })
  }
  return plans
}
