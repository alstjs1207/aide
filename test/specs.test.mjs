import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixtures.mjs'
import { projectFrom, analyze } from '../desktop/analyze.mjs'
import { predict, compareSpecs, ensureSpecs, pendingSpecs, waitForSpec } from '../desktop/specs.mjs'
import { transitions } from '../desktop/journey.mjs'

async function setup(t, code) {
  const f = fixture(t)
  f.write(
    'index.html',
    '<button id="peek">보기</button><output id="points">0</output><script src="main.js"></script>',
  )
  f.write('main.js', code)
  f.write('spec.test.js', "document.querySelector('#peek').onclick=()=>goTo('test')")
  const p = projectFrom(f.root, await analyze(f.root))
  ensureSpecs(p)
  const s = p.screens[0],
    node = { key: '#peek', tag: 'button', label: '보기' }
  s.pic = { state: 'list', nodes: [node, { key: '#points', tag: 'output', label: '0' }] }
  return { p, s, node, f, rules: predict(p, s, node, 'tap') }
}
test('extract and compare a delegated state change, elapsed clock, incorrect and incomplete return', async (t) => {
  const { rules, p } = await setup(
    t,
    `
 const DURATION=2.5
 class Gallery {
   open(){this.returnTo=this.state;this.change('detail')}
   step(){if(this.state==='detail'&&this.elapsed>=DURATION)this.change(this.returnTo)}
 }
 const gallery=new Gallery()
 document.getElementById('peek').onclick=()=>gallery.open()`,
  )
  assert.equal(waitForSpec(rules), 2500)
  assert.equal(pendingSpecs(p, [])[0].checks[0].status, 'unverified')
  const check = (elapsed, ...states) =>
    compareSpecs(rules, { initial: 'list', states, elapsed }).checks.map((c) => c.status)
  const entry = { state: 'detail', ms: 50 }
  assert.deepEqual(check(3000, entry, { state: 'list', ms: 2560 }), ['match', 'match'])
  assert.deepEqual(check(3000, entry, { state: 'lost', ms: 2560 }), ['match', 'mismatch'])
  assert.deepEqual(check(3000, entry, { state: 'list', ms: 950 }), ['match', 'mismatch'])
  assert.deepEqual(check(3000, entry), ['match', 'mismatch'])
  assert.deepEqual(check(500, entry), ['match', 'unverified'])
  assert.deepEqual(check(500, { state: 'unexpected', ms: 10 }), ['mismatch', 'unverified'])
})
test('inline timer, unobservable state and bounded waits', async (t) => {
  const { rules } = await setup(
    t,
    `const b=document.querySelector('#peek')
 b.addEventListener('click',()=>{document.body.dataset.state='detail'
 setTimeout(()=>{document.body.dataset.state='list'},14000)})`,
  )
  assert.equal(rules[0].clock.ms, 14000)
  assert.equal(waitForSpec(rules), 0)
  assert.deepEqual(
    compareSpecs(rules, { states: [] }).checks.map((c) => c.status),
    ['unverified', 'unverified'],
  )
})
test('counter sign and amount are independent of what was rendered and refresh on file changes', async (t) => {
  const code = "let points=0;document.querySelector('#peek').onclick=()=>points+=2"
  const { p, s, node, f, rules } = await setup(t, code)
  const value = (number) => ({ '#points': { text: String(number), number } })
  const check = (n) => compareSpecs(rules, { before: value(5), after: value(n) }).checks[0].status
  assert.equal(check(7), 'match')
  assert.equal(check(6), 'mismatch')
  assert.equal(check(4), 'mismatch')
  assert.equal(compareSpecs(rules, { before: {}, after: {} }).checks[0].status, 'unverified')
  f.write('main.js', code.replace('+=2', '--'))
  p.scan = await analyze(p.root)
  ensureSpecs(p)
  assert.equal(predict(p, s, node, 'tap')[0].sign, -1)
  assert.equal(predict(p, s, node, 'drag').length, 0)
  s.pic = {}
  assert.deepEqual(pendingSpecs(p, []), [])
})
test('replayed return needs no scored feature and expires when route or page expires', async (t) => {
  const { p, s } = await setup(t, '')
  const b = { ...s, id: 'second' }
  p.screens.push(b)
  const route = { from: b.id, to: s.id, current: true, step: { label: '목록' } }
  p.automation = { routes: [route] }
  const list = () => transitions(p, { rows: [] }).filter((e) => e.kind === 'run')
  assert.equal(list()[0].actions[0].label, '목록')
  assert.equal(p.features.length, 0)
  route.current = false
  assert.deepEqual(list(), [])
  route.current = true
  b.outdated = true
  assert.deepEqual(list(), [])
})

test('scene restoration only matches fingerprints from local exploration, even on a shared URL', async (t) => {
  const { savePortable, restorePortable } = await import('../desktop/portable.mjs')
  const { rediscoverScenes } = await import('../desktop/automation.mjs')
  const { p, s } = await setup(t, '')
  const step = { type: 'click', key: '#peek', label: '보기' }
  const pic = (state) => ({
    state,
    nodes: [{ key: '#peek', label: '보기', tag: 'button' }],
    controls: [step],
  })
  Object.assign(s, { pic: pic('list'), steps: [], auto: { base: s.id } })
  p.screens.push({
    ...s,
    id: 'second',
    title: '두 번째',
    pic: pic('detail'),
    steps: [step],
    scene: true,
  })
  savePortable(p)
  const q = projectFrom(p.root, p.scan)
  assert.ok(restorePortable(q))
  // The list is there before anything runs, without the steps that led to it.
  assert.deepEqual(
    q.screens.map((x) => x.title),
    p.screens.map((x) => x.title),
  )
  assert.doesNotMatch(JSON.stringify(q.screens), /#peek|steps/)
  const visited = []
  await rediscoverScenes(
    q,
    {
      async probe(p, base, steps) {
        visited.push(steps)
        return pic(steps.length === 1 ? 'detail' : 'list')
      },
    },
    { progress() {} },
  )
  assert.equal(visited.length, 3)
  assert.equal(q.screens.length, 2)
  assert.equal(q.screens[1].title, '두 번째')
  assert.equal(q.localRoutes.length, 2)
  assert.ok(!q.automation)
  const alternate = projectFrom(p.root, p.scan)
  restorePortable(alternate)
  await rediscoverScenes(
    alternate,
    {
      async probe() {
        return { ...pic('different'), controls: [] }
      },
    },
    { progress() {} },
  )
  // A scene this Mac does not reach stays in the list, without a picture that is not its own.
  assert.equal(alternate.screens.length, 2)
  assert.ok(alternate.screens[1].outdated && !alternate.screens[1].pic && !alternate.screens[1].steps)
})

test('modal overlay blocks code expectations on the covered page', async (t) => {
  const { p, s, node } = await setup(t, "document.getElementById('peek').onclick=()=>goTo('detail')")
  s.pic.nodes.push({ tag: 'dialog', inDialog: true })
  assert.deepEqual(pendingSpecs(p, []), [])
  assert.deepEqual(predict(p, s, node, 'tap'), [])
  node.inDialog = true
  assert.equal(predict(p, s, node, 'tap')[0].to, 'detail')
})

test('long press keeps the inclusive boundary and does not claim a longer input was tested', async (t) => {
  const { p, s, node } = await setup(
    t,
    `let points=5
 document.querySelector('#peek').onpointerup=()=>{if(heldFor>=1.2)points--}`,
  )
  assert.equal(predict(p, s, node, 'tap').length, 0)
  const rules = predict(p, s, node, 'hold')
  assert.equal(rules.length, 1)
  const checks = compareSpecs(rules, {
    before: { '#points': { text: '5', number: 5 } },
    after: { '#points': { text: '5', number: 5 } },
  }).checks
  assert.equal(checks[0].status, 'unverified')
  assert.equal(checks[0].holdCondition, '1.2초 이상')
})
