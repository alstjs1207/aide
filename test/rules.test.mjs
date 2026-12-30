import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { maxText } from '../desktop/limits.mjs'
import { scriptTree, walk } from '../desktop/references.mjs'

// One decision has one place. When the same thing is compared with the same number, cut to the
// same length, matched with the same pattern or looked up in the same list of states in two
// places, one of them can be changed and the other forgotten.
const files = ['desktop', 'src'].flatMap((folder) =>
  fs
    .readdirSync(folder)
    .map((name) => folder + '/' + name)
    .filter((file) => /\.(?:mjs|jsx)$/.test(file)),
)
const cutters = ['clean', 'trim', 'text', 'short']
const isCall = (n) => /CallExpression$/.test(n?.type)
function nameOf(n) {
  if (/MemberExpression$/.test(n?.type)) {
    const name = n.computed ? '' : n.property.name
    return ['length', 'size'].includes(name) ? nameOf(n.object) + '.' + name : name
  }
  if (isCall(n)) {
    const method = n.callee.property?.name
    if (['trim', 'slice', 'replace'].includes(method)) return nameOf(n.callee.object)
    return n.callee.name === 'String' ? nameOf(n.arguments[0]) : ''
  }
  if (n?.type === 'LogicalExpression') return nameOf(n.left)
  if (n?.type === 'BinaryExpression') {
    const [left, right] = [nameOf(n.left), nameOf(n.right)]
    return left && right && left + n.operator + right
  }
  return n?.name || ''
}
// Fields a person fills in. Their length is always a named limit, also where only one place
// cuts it, because the screen that accepts the text and the module that keeps it must agree.
const fields = ['title', 'condition', 'check', 'goal', 'planned', 'actual']

export function decisions(file, source) {
  const found = []
  walk(scriptTree(file, source), (n) => {
    const add = (key, alone = false) => found.push({ key, alone, at: file + ':' + n.loc.start.line })
    if (n.type === 'BinaryExpression' && /^[<>]=?$/.test(n.operator)) {
      const flipped = n.left.type === 'NumericLiteral'
      const [value, other] = flipped ? [n.left, n.right] : [n.right, n.left]
      if (value.type !== 'NumericLiteral' || value.value < 10 || !nameOf(other)) return
      // `x > 49` and `x < 50` are the two sides of one limit.
      const above = n.operator[0] === (flipped ? '<' : '>')
      const limit = value.value + Number(above !== n.operator.endsWith('='))
      add(nameOf(other) + ' < ' + limit)
    }
    if (isCall(n)) {
      const [first, last] = n.arguments
      const method = n.callee.property?.name
      const cut = method === 'slice' && first?.value === 0
      const name = nameOf(cut ? n.callee.object : first)
      if (last?.type === 'NumericLiteral' && name && (cut || cutters.includes(n.callee.name)))
        if (last.value >= 40) {
          const known = fields.includes(name) && last.value === maxText[name]
          add(name + ' ≤ ' + last.value, known)
        }
      const list = method === 'includes' && n.callee.object
      if (list?.type === 'ArrayExpression' && nameOf(first) === 'status')
        add(
          'status in ' +
            list.elements
              .map((e) => e.value)
              .sort()
              .join(),
        )
    }
    if (n.type === 'LogicalExpression') {
      const sides = [n.left, n.right].map(
        (x) =>
          /^[!=]==$/.test(x.operator) && nameOf(x.left) === 'status' && x.right.type === 'StringLiteral',
      )
      if (sides.every(Boolean))
        add(
          'status in ' +
            [n.left, n.right]
              .map((x) => x.right.value)
              .sort()
              .join(),
        )
    }
    // Shorter patterns split words or find a tag. They decide nothing.
    if (n.type === 'RegExpLiteral' && n.pattern.length > 14) add('/' + n.pattern + '/')
    // A screen shows a limit. It never decides one.
    if (n.type === 'JSXAttribute' && ['maxLength', 'max'].includes(n.name.name))
      if (/\d/.test(source.slice(n.value.start, n.value.end))) add('written in a screen', true)
  })
  return found
}
export function repeated(found) {
  const places = new Map()
  for (const { key, at, alone } of found) {
    const known = places.get(key) || { at: [], alone }
    known.at.push(at)
    places.set(key, known)
  }
  return [...places]
    .filter(([, { at, alone }]) => alone || at.length > 1)
    .map(([key, { at }]) => key + ' · ' + at.join(', '))
}

test('rules · no limit, pattern or list of states is decided in two places', () => {
  const found = files.flatMap((file) => decisions(file, fs.readFileSync(file, 'utf8')))
  assert.ok(found.length > 80)
  assert.deepEqual(repeated(found), [])
})

test('rules · a limit written again is found, whichever way it is written', () => {
  const both = (a, b) =>
    repeated([...decisions('desktop/a.mjs', a), ...decisions('src/b.jsx', b)]).map(
      (line) => line.split(' · ')[0],
    )
  assert.deepEqual(both('if (end - start < 50) keep()', 'if (end - start > 49) move()'), [
    'end-start < 50',
  ])
  assert.deepEqual(both('if (source.length > 500000) return0()', 'const ok = 500000 >= source.length'), [
    'source.length < 500001',
  ])
  assert.deepEqual(
    both('f.note = clean(a.note, 300)', "x = String(a.note || '').trim().slice(0, 300)"),
    ['note ≤ 300'],
  )
  assert.deepEqual(
    both("['verified', 'failed'].includes(f.status)", "['failed', 'verified'].includes(row.status)"),
    ['status in failed,verified'],
  )
  assert.deepEqual(
    both(
      "['verified', 'failed'].includes(f.status)",
      "f.status !== 'failed' && f.status !== 'verified'",
    ),
    ['status in failed,verified'],
  )
  assert.deepEqual(
    both('/^experiments\\/([\\w-]+)\\/index$/.test(a)', '/^experiments\\/([\\w-]+)\\/index$/.exec(b)')
      .length,
    1,
  )
  assert.deepEqual(both('', 'const f = <input maxLength={90} />'), ['written in a screen'])
  assert.deepEqual(both('f.title = trim(a.title, 90)', ''), ['title ≤ 90'])
  // Different subjects may share a number.
  assert.deepEqual(both('if (title.length > 90) cut()', 'if (rows.length > 90) cut()'), [])
})
