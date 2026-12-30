import { maxSource, lastLine } from './limits.mjs'
import { hash, readText } from './analyze.mjs'
import { secret, sourceFiles } from './discovery.mjs'
import { canonical } from './planned.mjs'
import { records, scripts } from './policies.mjs'
import { scriptTree, walk } from './references.mjs'

// What happens when the user leaves the page and how long or how many something is are easy to
// pass over: no button starts the first, and a sentence without its number reads as complete.
// The source says which exist. The list goes to the analysis, and what still has no condition
// afterwards gets one.
const leaving = /^(?:visibilitychange|pagehide|blur|freeze|beforeunload)$/
const events =
  /^(?:visibilitychange|pagehide|pageshow|blur|focus|freeze|resume|beforeunload|offline|online|orientationchange|popstate|hashchange)$/
// Several of these names belong to elements as well. Only the page itself counts.
const page = /^(?:window|document|globalThis|self|addEventListener)$/
const actions = [
  ['pause', /^(?:pause|paused|pausing|suspend|freeze|halt|stop|stopped)$/, '자동으로 일시정지한다'],
  ['mute', /^(?:mute|muted|silence)$/, '소리를 끈다'],
  ['save', /^(?:save|saved|persist|store|setitem|flush|autosave)$/, '그때까지의 상태를 저장한다'],
  ['confirm', /^(?:returnvalue|preventdefault)$/, '나가기 전에 확인을 받는다'],
  ['resume', /^(?:resume|resumed|unpause|continue|restart)$/, ''],
]
const wordsOf = (name) => {
  const parts = String(name).split(/(?<=[a-z\d])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])|[^A-Za-z\d]+/)
  return [String(name), ...parts].filter(Boolean).map((word) => word.toLowerCase())
}
const functions = /^(?:ArrowFunctionExpression|FunctionExpression|FunctionDeclaration|ObjectMethod)$/
const textOf = (n) => (n?.type === 'StringLiteral' ? n.value : undefined)
const isCall = (n) => /^(?:Optional)?CallExpression$/.test(n.type)
const nameOf = (n) => n?.name ?? (n?.computed ? undefined : n?.property?.name) ?? n?.value

// Every name a handler calls or sets, following one level of functions of the same file.
function namesIn(fn, declared, deep = true) {
  const names = new Set()
  if (!functions.test(fn?.type)) return names
  walk(fn.body, (n) => {
    if (n.type === 'AssignmentExpression' && !(n.right.type === 'BooleanLiteral' && !n.right.value))
      names.add(nameOf(n.left))
    if (!isCall(n)) return
    const name = nameOf(n.callee)
    // A setter says what it does in its name, unless it is given false: setPaused(false).
    if (n.arguments[0]?.type === 'BooleanLiteral' && !n.arguments[0].value) return
    if (!/^stop(?:Immediate)?Propagation$/.test(name)) names.add(name)
    if (deep && declared.has(name))
      for (const inner of namesIn(declared.get(name), declared, false)) names.add(inner)
  })
  return names
}
function handler(n) {
  if (isCall(n) && nameOf(n.callee) === 'addEventListener') {
    if (!page.test(n.callee.object ? nameOf(n.callee.object) : n.callee.name)) return
    return [textOf(n.arguments[0]), n.arguments[1]]
  }
  if (n.type === 'AssignmentExpression' && page.test(nameOf(n.left?.object)))
    return [/^on(\w+)$/.exec(nameOf(n.left))?.[1], n.right]
}

const unlimited =
  /^(?:timeout|delay|interval|debounce|throttle|cache|ttl|expiry|expires|expire|anim|animation|transition|fade|poll|polling|retry|frame|tick|step|toast|refresh|gap|wait|ease|css|bpm|request|fetch|session|token|cookie)$/
const timed = /^(?:time|timer|seconds|second|secs|sec|ms|millis|minutes|minute|mins|duration|countdown)$/
const limited =
  /^(?:limit|max|total|round|game|play|match|stage|level|countdown|left|remaining|quiz|exam)$/
const counted =
  /^(?:lives|life|hearts|attempts|tries|chances|rounds|levels|stages|slots|players|questions)$/
// 155 * 1000 is written that way to say what it means.
function valueOf(n) {
  if (n?.type === 'NumericLiteral') return n.value
  if (n?.type !== 'BinaryExpression' || n.operator !== '*') return
  const [a, b] = [valueOf(n.left), valueOf(n.right)]
  return a === undefined || b === undefined ? undefined : a * b
}
function amount(name, init) {
  const value = valueOf(init)
  if (!(value > 0) || !name) return
  const words = wordsOf(name)
  if (words.some((w) => unlimited.test(w))) return
  if (words.some((w) => counted.test(w)) && Number.isInteger(value) && value > 1 && value <= 100)
    return { kind: 'count', value }
  if (!words.some((w) => timed.test(w))) return
  const small = words.some((w) => /^(?:ms|millis)$/.test(w)) || value >= 10000
  const minutes = words.some((w) => /^(?:minutes?|mins)$/.test(w))
  const seconds = small ? value / 1000 : minutes ? value * 60 : value
  if (!(seconds >= 10 && seconds <= 7200)) return
  return { kind: 'time', value: seconds, sure: words.some((w) => limited.test(w)) }
}

const plainLabel = (text) => typeof text === 'string' && text.trim().length > 1 && text.length <= 60
function choices(n, offset) {
  if (n.type !== 'VariableDeclarator' || !n.id?.name) return
  let list = n.init
  while (list?.expression || list?.callee?.object?.name === 'Object')
    list = list.expression || list.arguments[0]
  const texts = list?.type === 'ArrayExpression' && list.elements.map(textOf)
  const labels = texts && texts.every(plainLabel) ? texts : records(n, offset)?.rows.map((r) => r.label)
  if (!labels || labels.length < 3 || labels.length > 100 || new Set(labels).size < labels.length) return
  return labels.map((label) => label.trim())
}

export function signalsOf(p) {
  const found = []
  for (const file of sourceFiles(p)) {
    let parts
    try {
      const text = readText(p.root, file)
      if (hash(text) !== p.scan.files[file].hash || text.length > maxSource) continue
      parts = scripts(file, text).map(([code, offset]) => [scriptTree(file, code), offset])
    } catch {
      continue
    }
    for (const [tree, offset] of parts) {
      const declared = new Map()
      walk(tree, (n) => {
        if (n.type === 'FunctionDeclaration' && n.id) declared.set(n.id.name, n)
        if (n.type === 'VariableDeclarator' && functions.test(n.init?.type))
          declared.set(n.id.name, n.init)
      })
      walk(tree, (n) => {
        if (!n.loc) return
        const at = { file, line: n.loc.start.line + offset, end: n.loc.end.line + offset }
        const [event, given] = handler(n) || []
        if (events.test(event)) {
          const fn = declared.get(given?.name) || given
          const words = new Set([...namesIn(fn, declared)].flatMap(wordsOf))
          const does = actions.filter(
            ([key, names]) =>
              (key !== 'confirm' || event === 'beforeunload') && [...words].some((w) => names.test(w)),
          )
          // The code that acts is the evidence, together with the line that listens when it is near.
          const lines = fn?.loc ? [fn.loc.start.line + offset, fn.loc.end.line + offset] : []
          const start = Math.min(at.line, ...lines)
          const near = Math.max(at.end, ...lines) <= lastLine(start)
          const range = near
            ? { line: start, end: Math.max(at.end, ...lines) }
            : { line: lines[0], end: lines[1] }
          found.push({ file, ...range, kind: 'leave', event, does: does.map(([key]) => key) })
        }
        const pair =
          n.type === 'VariableDeclarator'
            ? [nameOf(n.id), n.init]
            : n.type === 'ObjectProperty'
              ? [nameOf(n.key), n.value]
              : n.type === 'AssignmentPattern'
                ? [nameOf(n.left), n.right]
                : []
        const number = amount(...pair)
        if (number && !secret.test(pair[0])) found.push({ ...at, ...number, name: pair[0] })
        const labels = choices(n, offset)
        if (labels && !secret.test(labels.join('\n')))
          found.push({ ...at, kind: 'choices', value: labels.length, name: n.id.name, labels })
      })
    }
  }
  return found
}

const clock = (seconds) => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
const plainText = (v) => canonical(v || '')
// A list counts as choices only when a screen the app opened shows its items as controls.
// A time that is not named a limit counts when a screen shows it.
export function shownSignals(signals, views) {
  const out = []
  for (const s of signals) {
    if (s.kind === 'leave') out.push(s)
    if (s.kind === 'count') out.push(s)
    if (s.kind === 'time') {
      const own = views.find((v) =>
        (v.meta.nodes || []).some((n) =>
          (String(n.label || '').match(/\d+(?::\d+)?/g) || []).some((x) =>
            [String(s.value), clock(s.value), '0' + clock(s.value)].includes(x),
          ),
        ),
      )
      out.push({ ...s, ...(own && { ref: own.ref }) })
    }
    if (s.kind === 'choices') {
      const view = views.find((v) => {
        const controls = (v.meta.nodes || [])
          .filter((n) => ['button', 'a', 'label', 'option'].includes(n.tag) || n.role)
          .map((n) => plainText(n.label))
        const hits = s.labels.filter((text) => controls.some((c) => c.includes(plainText(text))))
        return hits.length >= 3 && hits.length * 2 >= s.labels.length
      })
      if (view) out.push({ ...s, ref: view.ref })
    }
  }
  return out.slice(0, 40)
}
export const signalRequest = (list) =>
  list.map(({ file, line, kind, event, does, name, value, ref, labels }) => ({
    kind,
    file,
    line,
    ...(event && { event, does }),
    ...(name && { name }),
    ...(value && (kind === 'time' ? { seconds: value } : { count: value })),
    ...(labels && { labels: labels.slice(0, 12) }),
    ...(ref && { screen: ref }),
  }))

const left =
  /벗어나|떠나|이탈|나가|가려|숨겨|백그라운드|포커스|다른 (?:탭|앱|창|화면)|background|leav|hidden|blur/i
const told = {
  pause: /일시\s?정지|멈추|멈춘|정지|중단|pause/i,
  mute: /소리|음소거|mute/i,
  save: /저장|보존|기억|save/i,
  confirm: /확인|경고|confirm|warn/i,
}
const says = (texts, number) => texts.some((text) => (text.match(/\d+/g) || []).includes(String(number)))
const inMinutes = (n) =>
  [Math.floor(n / 60) + '분', (n % 60) + '초'].filter((part) => !part.startsWith('0')).join(' ')
function sentence(s, texts, done) {
  if (s.kind === 'leave') {
    if (!leaving.test(s.event)) return
    const about = texts.filter((text) => left.test(text))
    const open = actions.filter(
      ([key, , text]) =>
        text && s.does.includes(key) && !done.has(key) && !about.some((v) => told[key].test(v)),
    )
    if (!open.length) return
    for (const [key] of open) done.add(key)
    const what = open.map(([, , text]) => text).join('. 또 ')
    return {
      title:
        '화면을 벗어날 때 ' +
        { pause: '자동 일시정지', mute: '소리 끄기', save: '저장', confirm: '확인' }[open[0][0]],
      condition: '다른 탭이나 앱으로 화면을 벗어나면 ' + what + '.',
      check: '실행 중에 다른 탭이나 앱으로 옮겼다가 돌아와 상태를 확인합니다.',
      reason: '소스에서 화면을 벗어날 때 실행하는 처리를 찾았습니다.',
    }
  }
  if (s.kind === 'time') {
    const written = inMinutes(s.value)
    if ((!s.sure && !s.ref) || done.has(s.value) || says(texts, s.value)) return
    if (texts.some((text) => text.includes(written) || text.includes(clock(s.value)))) return
    done.add(s.value)
    return {
      title: '제한 시간 ' + s.value + '초',
      condition: '제한 시간은 ' + s.value + '초' + (s.value > 60 ? '(' + written + ')' : '') + '이다.',
      check: '시작할 때 표시되는 시간과 끝날 때까지 걸리는 시간을 확인합니다.',
      reason: '소스에 시간 값이 정해져 있습니다.',
    }
  }
  if (s.kind === 'choices') {
    const some = s.labels.slice(0, 2)
    const about = (text) => says([text], s.value) || s.labels.every((label) => text.includes(label))
    if (done.has(s.labels.join()) || texts.some(about)) return
    done.add(s.labels.join())
    return {
      title: some[0] + ' 등 선택지 ' + s.value + '개',
      condition:
        some.map((v) => '‘' + v + '’').join(', ') + ' 등 ' + s.value + '개 중에서 선택할 수 있다.',
      check: '선택지 ' + s.value + '개가 모두 보이고 하나씩 고를 수 있는지 확인합니다.',
      reason: '소스의 목록과 화면에 보이는 선택지를 대조했습니다.',
    }
  }
}
// What the conditions do not mention, as conditions of their own. A count is only a hint: the
// source does not say whether the user meets it.
export function missingSignals(p, list, features, ranges) {
  const texts = features.map((f) => f.title + ' ' + f.condition + ' ' + (f.check || ''))
  const done = new Set()
  return list.flatMap((s) => {
    const made = sentence(s, texts, done)
    if (!made) return []
    const ref = 'SF' + (ranges.size + 1)
    const { hash: digest } = p.scan.files[s.file]
    ranges.set(ref, { file: s.file, start: s.line, end: Math.min(s.end, lastLine(s.line)), digest })
    return [
      {
        ...made,
        evidence: ref,
        support: 'direct',
        screen: s.ref || '',
        target: '',
        trace: '',
        expect: [],
        missingUI: '',
      },
    ]
  })
}
