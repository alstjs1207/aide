import { maxCount, maxSource, patterns } from './limits.mjs'
import { readText } from './analyze.mjs'
import { canonical } from './planned.mjs'
import { withoutKeys } from './passwords.mjs'
import { secret } from './workspace.mjs'
import { scriptTree, walk } from './references.mjs'

// What a user can do according to the code: labelled controls that run something, and the
// commands a form sends to the server. An analysis asked for "the main features" leaves some of
// them out, a different few each time. The list says which ones were never answered.
const handlers = /^(?:onClick|onSubmit|onPress|onSelect|onCheckedChange|onValueChange|action)$/
const commandName = /^(?:intent|_?action|command|operation)$/i
const acting =
  /submit|mutat|delet|remov|cancel|creat|updat|save|send|post|book|reserv|regist|approv|reject|assign|toggle|import|export|download|upload|login|logout|sign/i
// These open or close something and are part of another action.
const passing =
  /^(?:닫기|취소|뒤로|이전|다음|확인|더보기|접기|펼치기|열기|메뉴|돌아가기|close|cancel|back|next|ok|more|menu|open)$/i

// What only changes what is shown: a value of the page itself, a move to another date, page or
// step, reading again. An analysis that is asked about these answers with the state of a button.
const showing = [
  /^(?:set|on|prevent|stop)[A-Z]/,
  /^(?:go|navigate|step|select|pick|choose|open|close|show|hide|load|reload|refresh|scroll|focus|expand|collapse|filter|sort)(?![a-z])/,
  /^(?:prev|next)[A-Z]|(?:Filters?|Page|Tab|Date|Day|Week|Month|Period|Step|View|Menu|Sidebar)$|^changeParams?$/,
  /^(?:String|Number|Boolean|confirm|alert|slice|map|find|includes|click|replace|toString|randomUUID)$/,
]
const shows = (name) => {
  const verb = name.replace(/^handle(?=[A-Z])/, '').replace(/^[A-Z]/, (c) => c.toLowerCase())
  return showing.some((x) => x.test(verb))
}
const changing =
  /저장|삭제|등록|추가|제거|신청|발급|전송|보내|발송|차단|승인|거절|복구|복원|초기화|업로드|내려받|다운로드|가입|탈퇴|결제|구매|로그인|로그아웃/
const changes = (label, called) => {
  const own = called.filter((name) => !shows(name))
  // A handler that is handed down says what it does only by its name.
  const handed = called.some((name) => /^on[A-Z]/.test(name) && acting.test(name))
  return (
    own.length > 0 || handed || (called.some((name) => !/^set[A-Z]/.test(name)) && changing.test(label))
  )
}

const literal = (n) =>
  n?.type === 'StringLiteral'
    ? n.value
    : n?.type === 'JSXExpressionContainer'
      ? literal(n.expression)
      : undefined
const nameOf = (n) => n?.name ?? n?.property?.name
function textIn(element) {
  const parts = []
  const visit = (n) => {
    if (!n) return
    if (n.type === 'JSXText') parts.push(n.value)
    else if (n.type === 'JSXElement' || n.type === 'JSXFragment') n.children.forEach(visit)
    else if (n.type === 'JSXExpressionContainer') visit(n.expression)
    else if (n.type === 'StringLiteral') parts.push(n.value)
    // Both wordings of a control that changes, the first one being what it does now.
    else if (n.type === 'ConditionalExpression') visit(n.alternate)
    else if (n.type === 'LogicalExpression') visit(n.right)
  }
  element.children.forEach(visit)
  return parts.join(' ').replace(/\s+/g, ' ').trim()
}

export function actionsOf(file, text) {
  if (!patterns.script.test(file) || text.length > maxSource) return []
  let tree
  try {
    tree = scriptTree(file, text)
  } catch {
    return []
  }
  const found = []
  const add = (n, label, runs) => {
    if (!label || label.length > 60 || !/\p{L}{2}/u.test(label)) return
    if (passing.test(label) && !acting.test(runs)) return
    found.push({ file, line: n.loc.start.line, label, ...(runs && { runs }) })
  }
  walk(tree, (n) => {
    if (n.type === 'JSXElement') {
      const attrs = new Map(
        n.openingElement.attributes.filter((a) => a.name?.name).map((a) => [a.name.name, a.value]),
      )
      const handler = [...attrs].find(([key]) => handlers.test(key))
      const command = commandName.test(literal(attrs.get('name')) || '') && literal(attrs.get('value'))
      const submits = literal(attrs.get('type')) === 'submit'
      if (!handler && !command && !submits) return
      const names = new Set(command ? [command] : [])
      const called = []
      if (handler?.[1])
        walk(handler[1], (c) => {
          const name = c.type === 'CallExpression' ? nameOf(c.callee) : c.type === 'Identifier' && c.name
          if (!name || !/^[A-Za-z_$][\w$]{1,40}$/.test(name)) return
          if (c.type === 'CallExpression' || c === handler[1].expression) called.push(name)
          if (names.size < 4) names.add(name)
        })
      const label = literal(attrs.get('aria-label')) || textIn(n)
      if (!command && !submits && !changes(label, called)) return
      // A form holds its fields. The button that sends it carries the name.
      if (n.openingElement.name.name !== 'form') add(n, label, [...names].join(' '))
    }
    // The other end: what the server does with intent === 'cancel'.
    if (
      n.type === 'BinaryExpression' &&
      /^===?$/.test(n.operator) &&
      commandName.test(nameOf(n.left) || '')
    )
      add(n, literal(n.right), literal(n.right))
    if (n.type === 'SwitchStatement' && commandName.test(nameOf(n.discriminant) || ''))
      for (const c of n.cases) add(c, literal(c.test), literal(c.test))
  })
  const seen = new Set()
  return found.filter((a) => {
    const key = canonical(a.label)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

// An action is answered by a condition that names it or that cites the lines it is on.
export function unanswered(actions, features, ranges) {
  const cited = features.flatMap((f) =>
    String(f.evidence || '')
      .split(/[,\s]+/)
      .flatMap((ref) => ranges.get(ref) || []),
  )
  const texts = features.map((f) => canonical([f.title, f.condition, f.check].join(' ')))
  return actions.filter(({ file, line, label }) => {
    const name = canonical(label)
    return (
      !texts.some((text) => text.includes(name)) &&
      !cited.some((r) => r.file === file && r.start <= line && r.end >= line)
    )
  })
}

const byScan = new WeakMap()
// Read once for a scan: every part of a large project asks for its own.
export function projectActions(p, files) {
  if (!byScan.has(p.scan)) byScan.set(p.scan, new Map())
  const known = byScan.get(p.scan)
  return files.flatMap((file) => {
    if (!known.has(file))
      known.set(
        file,
        actionsOf(file, readText(p.root, file)).filter((a) => !secret.test(a.label + ' ' + a.runs)),
      )
    return known.get(file)
  })
}
// The lines around an action and around the function or command it runs.
function excerpts(p, action) {
  const lines = withoutKeys(readText(p.root, action.file)).split(/\r?\n/)
  const names = (action.runs || '').split(' ').filter((name) => name.length > 2)
  const defines = names.map((name) =>
    lines.findIndex((l, i) => {
      const at = l.indexOf(name)
      return (
        at >= 0 &&
        Math.abs(i + 1 - action.line) > 14 &&
        /(?:function|const|let|case|===?)\s*['"]?$/.test(l.slice(0, at))
      )
    }),
  )
  return [action.line - 1, ...defines.filter((i) => i >= 0).slice(0, 2)].flatMap((at) => {
    const fits = (i) => i >= 0 && i < lines.length && lines[i].length <= 500 && !secret.test(lines[i])
    if (!fits(at)) return []
    let [start, end] = [at, at]
    while (at - start < 8 && fits(start - 1)) start--
    while (end - start < 34 && fits(end + 1)) end++
    return [
      {
        file: action.file,
        start: start + 1,
        end: end + 1,
        code: lines.slice(start, end + 1).join('\n'),
      },
    ]
  })
}
// Asks once more, only about what the first answer left out and only with the code it needs.
// `next` hands out snippet numbers, so that every citation stays unique in the project.
export function followUpFor(p, { request, ranges }, features, actions, next) {
  const missed = unanswered(actions, features, ranges)
    // What people read on a control says more than the name of a command.
    .sort((a, b) => /[가-힣]/.test(b.label) - /[가-힣]/.test(a.label))
    .slice(0, maxCount.followUps)
  if (!missed.length) return
  const snippets = []
  for (const action of missed)
    for (const part of excerpts(p, action)) {
      if (snippets.some((s) => s.file === part.file && s.start <= part.start && s.end >= part.end))
        continue
      snippets.push({ id: 'S' + next(), ...part })
    }
  if (!snippets.length) return
  for (const { id, file, start, end } of snippets)
    ranges.set(id, { file, start, end, digest: p.scan.files[file].hash })
  const { part, goal, pages, views, nearbyViews } = request
  return {
    snippets: snippets.map(({ id, file, code }) => ({ id, file, code })),
    request: {
      ...(part && { part }),
      goal,
      pages,
      views,
      nearbyViews,
      followUp: true,
      missedActions: missed.map(({ label, runs, file, line }) => ({ label, runs, file, line })),
      known: features.map(({ title, condition }) => ({ title, condition })),
      docs: [],
      traces: [],
      snippets: snippets.map(({ id, file, code }) => ({ id, file, code })),
    },
  }
}
