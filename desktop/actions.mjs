import { maxCount, maxSource, patterns } from './limits.mjs'
import { readText } from './analyze.mjs'
import { canonical } from './planned.mjs'
import { withoutKeys } from './passwords.mjs'
import { secret } from './workspace.mjs'
import { isCall, isMember, scriptTree, walk } from './references.mjs'

// What a user can do according to the code: labelled controls that run something, and the
// commands a form sends to the server. An analysis asked for "the main features" leaves some of
// them out, a different few each time. The list says which ones were never answered.
const handlers =
  /^(?:onClick|onSubmit|formAction|onPress|onSelect|onCheckedChange|onValueChange|action)$/
const commandName = /^(?:intent|_?action|command|operation)$/i
const acting =
  /submit|mutat|delet|remov|cancel|creat|updat|save|send|post|book|reserv|regist|approv|reject|assign|toggle|import|export|download|upload|login|logout|sign|accept|publish|apply|confirm|complete|invite|subscrib|purchase|checkout|pay(?![a-z])|buy|order|share|archive|restore|revoke|follow|like|start(?![a-z])/i
// These open or close something and are part of another action.
const passing =
  /^(?:닫기|취소|뒤로|이전|다음|확인|더보기|접기|펼치기|열기|메뉴|돌아가기|(?:검색|조회)(?:하기)?|찾기|찾아보기|search|find|close|cancel|back|next|ok|more|menu|open)$/i

// What only changes what is shown: a value of the page itself, a move to another date, page or
// step, reading again. An analysis that is asked about these answers with the state of a button.
const viewing =
  /^(?!update(?:Menu|Details?|Panel)$)(?:move|shift|change|update|clear|reset|toggle)(?:\w*)(?:Filters?|Page|Tab|Date|Day|Week|Month|Period|Step|View|Menu|Sidebar|Details?|Params?|Search|Theme|Language|Drawer|Modal|Dialog|Panel|Popup|Dropdown|Visibility|Expand(?:ed)?|Collapsed?)$/
const showing = [
  /^(?:set|on)[A-Z]/,
  /^(?:go|navigate|step|select|pick|choose|open|close|show|hide|load|reload|refresh|refetch|view|track|scroll|focus|expand|collapse|filter|sort|zoom|prev|next|dispatch|push|search|fetchNext|reset(?=$))(?![a-z])/,
  viewing,
  /Filters?$/,
  /^(?:back(?:To[A-Z]\w*)?|forward)$/,
  /^(?:prevent|stop)(?:Default|Propagation|ImmediatePropagation)$/,
  /^(?:String|Number|Boolean|Date|confirm|alert|slice|map|find|includes|click|replace|toString|trim|max|min|floor|ceil|round|abs|randomUUID|startTransition)$/,
]
// The same verbs with something of the user's behind them.
const real =
  /^(?:(?:close|stop|open)(?:Account|Order|Shop|Store|Ticket|Issue|Poll|Sale|Server|Record\w*)|(?:select|choose)(?:Plan|Subscription)|setDefault(?:Address|Card|Payment\w*|Account))$/
const verbOf = (name) => name.replace(/^handle(?=[A-Z])/, '').replace(/^[A-Z]/, (c) => c.toLowerCase())
const shows = (name) => {
  const verb = verbOf(name)
  return !real.test(verb) && showing.some((x) => x.test(verb))
}
const changing =
  /저장|삭제|등록|추가|제거|신청|발급|전송|보내|발송|차단|승인|거절|복구|복원|초기화|업로드|내려받|다운로드|가입|탈퇴|결제|구매|로그인|로그아웃|(?:주문|예약|수정|변경)하기|찜하기|좋아요|즐겨찾기|확정|완료 ?표시|담기|빼기|비우기|지우기/
// Going to another page does nothing there yet.
const moves = /^(?:navigate|push|replace|back|forward|go)$/
// A list of the user's things is changed by giving it anew: setItems(items.filter(...)).
const chosen = /Filter|Select|Open|Expand|Tab|Search|Query|Keyword|Error|Visible|Check/
const changes = (label, called) => {
  const own = called.filter((name) => !shows(name))
  // A handler that is handed down says what it does only by its name.
  const given = called.some(
    (name) =>
      /^on[A-Z]/.test(name) &&
      acting.test(name) &&
      !/^on(?:Select|View|Open)/.test(name) &&
      !/^onToggle(?:$|Menu|Sidebar|Open|Panel|View|Drawer|Modal|Dialog|Expand|Collapse|Theme|Language|List|Detail|Row|Select|All|Check|Password|Filter|Tag|Tab|Accordion|Section|Group|Search|Nav|Show|Visib)/.test(
        name,
      ),
  )
  const some = called.some(
    (name) =>
      !/^set[A-Z]/.test(name) &&
      !moves.test(name) &&
      !(/^(?:reset|clear)/.test(verbOf(name)) && viewing.test(verbOf(name))) &&
      name !== 'onOpen' &&
      !/^(?:(?:show|select|view|scroll|track|expand)(?![a-z])|(?:filter|sort)[A-Z]|open\w*(?:Panel|Modal|Dialog|Drawer|Sheet|Menu|Popup|List)$)/.test(
        verbOf(name),
      ),
  )
  // Leaving is a change, however little code it takes. A window that asks first is none yet.
  const leaves =
    /로그아웃|탈퇴/.test(label) &&
    called.some(
      (name) =>
        !/^(?:open|show|toggle)|^set\w*(?:Open|Modal|Show|Visible|Dialog|Confirm|Popup|Sheet)/i.test(
          name,
        ) && !(moves.test(name) && /탈퇴/.test(label)),
    )
  return own.length > 0 || given || (some && changing.test(label)) || leaves
}

const literal = (n) =>
  n?.type === 'StringLiteral'
    ? n.value
    : n?.type === 'JSXExpressionContainer'
      ? literal(n.expression)
      : undefined
const nameOf = (n) => n?.name ?? n?.property?.name
// The functions a handler is, whichever of them it turns out to be: `busy ? undefined : remove`.
const handed = (n) =>
  n?.type === 'JSXExpressionContainer'
    ? handed(n.expression)
    : n?.type === 'ConditionalExpression'
      ? [...handed(n.consequent), ...handed(n.alternate)]
      : n?.type === 'LogicalExpression'
        ? [...handed(n.left), ...handed(n.right)]
        : n?.type === 'Identifier' || isMember(n)
          ? [nameOf(n)].filter((name) => name && name !== 'undefined')
          : []
// What a reducer is told to do: dispatch({ type: 'cart/REMOVE_ITEM' }) is removeItem.
const kindOf = (call) => {
  const type = call.arguments[0]?.properties?.find((x) => nameOf(x.key) === 'type')
  // A constant is named like what it holds: ACTIONS.CHECKOUT.
  const words = (literal(type?.value) ?? nameOf(type?.value))?.split(/[/:.]/).at(-1)
  return /^[A-Z\d]+(?:_[A-Z\d]+)*$/.test(words || '')
    ? words.toLowerCase().replace(/_(\w)/g, (_, c) => c.toUpperCase())
    : words
}
const renews = (call) => {
  const name = nameOf(call.callee) || ''
  if (!/^set[A-Z]/.test(name) || chosen.test(name)) return false
  let list = false
  for (const x of call.arguments)
    walk(x, (n) => {
      list ||=
        (n.type === 'ArrayExpression' &&
          (!n.elements.length || n.elements.some((e) => e?.type === 'SpreadElement'))) ||
        (isCall(n) && nameOf(n.callee) === 'filter')
    })
  return list
}
const said = (n) => {
  const given = (key) =>
    literal(n.openingElement.attributes.find((a) => a.name?.name === key)?.value) || ''
  return given('defaultMessage') || given('id') || given('i18nKey')
}
export function wording(nodes) {
  const parts = []
  const visit = (n) => {
    if (!n) return
    if (n.type === 'JSXText') parts.push(n.value)
    else if (
      n.type === 'JSXElement' &&
      /^(?:FormattedMessage|Trans)$/.test(nameOf(n.openingElement.name))
    )
      n.children.length ? n.children.forEach(visit) : parts.push(said(n))
    else if (n.type === 'JSXElement' || n.type === 'JSXFragment') n.children.forEach(visit)
    else if (n.type === 'TemplateLiteral') parts.push(n.quasis.map((q) => q.value.cooked).join(' '))
    else if (isCall(n) && nameOf(n.callee) === 'formatMessage')
      for (const key of ['defaultMessage', 'id']) {
        const text = literal(n.arguments[0]?.properties?.find((x) => nameOf(x.key) === key)?.value)
        if (text) return parts.push(text)
      }
    else if (n.type === 'JSXExpressionContainer') visit(n.expression)
    else if (n.type === 'StringLiteral') parts.push(n.value)
    // Both wordings of a control that changes, the first one being what it does now.
    else if (n.type === 'ConditionalExpression') visit(n.alternate)
    else if (n.type === 'LogicalExpression') visit(n.right)
    // t('cart.delete') stands for the words of a translation.
    else if (isCall(n) && /^(?:t|\$t|translate)$/.test(nameOf(n.callee) || ''))
      parts.push(literal(n.arguments[0]) || '')
  }
  nodes.forEach(visit)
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
  const sending = new Set()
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
      if (/^(?:form|\w*Form)$/.test(nameOf(n.openingElement.name) || ''))
        walk(n, (b) => {
          if (b.type === 'JSXElement' && /^(?:b|B|SubmitB)utton$/.test(b.openingElement.name.name))
            sending.add(b)
        })
      // A button of a form sends it unless it says otherwise.
      const submits =
        literal(attrs.get('type')) === 'submit' || (sending.has(n) && !attrs.has('type') && !handler)
      if (!handler && !command && !submits) return
      const names = new Set(command ? [command] : [])
      const called = handed(handler?.[1])
      if (handler?.[1])
        walk(handler[1], (c) => {
          const name = isCall(c) ? nameOf(c.callee) : c.type === 'Identifier' && c.name
          if (!name || !/^[A-Za-z_$][\w$]{1,40}$/.test(name)) return
          if (isCall(c)) called.push(name)
          // cart.push(item) puts something into a list. A router moves on with it.
          if (
            name === 'push' &&
            c.callee?.object &&
            !/router|nav|history|location|dataLayer|flow|stack/i.test(nameOf(c.callee.object))
          )
            called.push('add')
          // The setter of a state can have the same name.
          if (name === 'setItem' && /storage/i.test(nameOf(c.callee?.object) || '')) called.push('add')
          if (isCall(c) && name === 'dispatch') called.push(kindOf(c) || name)
          if (isCall(c) && renews(c)) called.push('dispatch')
          if (names.size < 4) names.add(name)
        })
      const label =
        wording([attrs.get('aria-label')]) ||
        wording(n.children) ||
        wording([attrs.get('title')]) ||
        wording([attrs.get('label')]) ||
        (submits && literal(attrs.get('value')))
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
    // Two buttons with one name do two things when they run different functions.
    const key = canonical(a.label) + ' ' + (a.runs || '')
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

const plainVerb =
  /^(?:삭제|저장|등록|추가|수정|취소|확인|적용|완료|신청|제거|전송|보내기|변경|초기화|save|delete|remove|add|edit|submit|apply|create|update|cancel)(?:하기)?$/
// An action is answered by a condition that names it or that cites the lines it is on.
export function unanswered(actions, features, ranges) {
  const cited = features.flatMap((f) =>
    String(f.evidence || '')
      .split(/[,\s]+/)
      .flatMap((ref) => ranges.get(ref) || []),
  )
  const texts = features.map((f) => canonical([f.title, f.condition, f.check].join(' ')))
  const citing = features.map((f) =>
    String(f.evidence || '')
      .split(/[,\s]+/)
      .flatMap((ref) => ranges.get(ref) || []),
  )
  return actions.filter(({ file, line, label }) => {
    const name = canonical(label)
    const plain = plainVerb.test(name)
    // "Delete" alone is the name of many actions. It answers for the file it was read in, and
    // for as many of them as there are conditions.
    const alike = plain
      ? actions.filter((a) => a.file === file && canonical(a.label) === name).length
      : 1
    const named = (text, i) => text.includes(name) && (!plain || citing[i].some((r) => r.file === file))
    return (
      texts.filter(named).length < alike &&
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
