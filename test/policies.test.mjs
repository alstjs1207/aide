import assert from 'node:assert/strict'
import test from 'node:test'
import { fixture } from './fixtures.mjs'
import { analyze, projectFrom, applyScan } from '../desktop/analyze.mjs'
import { inventory } from '../desktop/discovery.mjs'
import { applyPolicies } from '../desktop/policies.mjs'
import { restorePortable, savePortable } from '../desktop/portable.mjs'
import { screenPlans, saveScreenPlan } from '../desktop/screen-plans.mjs'
import { promptFor } from '../desktop/agent.mjs'

async function sample(t, files, labels) {
  const ctx = fixture(t)
  for (const [file, source] of Object.entries(files)) ctx.write(file, source)
  const p = projectFrom(ctx.root, await analyze(ctx.root)),
    base = p.screens[0]
  const pic = {
    w: 600,
    h: 500,
    nodes: labels.map((label, index) => ({
      label,
      key: '#item' + index,
      tag: 'button',
      box: [10, 50 * index, 125, 40],
    })),
  }
  base.pic = pic
  const views = [{ ref: 'V1', base, meta: pic }]
  const input = inventory(p, true, views)
  const pages = new Map([['V1', base]])
  return { ...ctx, p, base, input, pages, tables: input.request.policyTables }
}

test('policy tables · shipping tiers, dependent item names, exact literals, no prototype or automatic pass', async (t) => {
  const { p, base, input, pages, tables, write } = await sample(
    t,
    {
      'index.html': '<script type="module" src="./rates.js"></script>',
      'rates.js': `export const shipping=Object.freeze({
 basic:{name:"일반 배송",fee:3000,days:4,tracking:false},
 fast:{name:"특급 배송",fee:4900,days:1,tracking:true}
 })
 const goods=[{name:'책',method:'basic'},{name:'냉장 식품',method:'fast'}]
 export function cost(order){return shipping[order.method].fee}
 `,
    },
    ['일반 배송', '특급 배송', '책', '책 주문', '냉장 식품 주문'],
  )
  base.pic.nodes[2].tag = 'h2'
  assert.equal(tables.length, 1)
  const table = tables[0]
  assert.deepEqual(table.fields, ['fee', 'days', 'tracking'])
  assert.deepEqual(table.rows[1].values, [4900, 1, true])
  const ref = input.request.snippets.find((s) => s.code.includes('function cost')).id
  const summary = applyPolicies(p, pages, input, [
    {
      screen: 'V1',
      title: '배송 조건',
      rule: '선택한 방식의 비용을 부과한다.',
      table: table.id,
      evidence: [ref],
      fields: [{ key: 'fee', label: '배송비(원)' }],
      targets: [],
    },
  ])
  assert.deepEqual(summary, { tables: 1, count: 2, unexplained: 0, skipped: 0 })
  assert.equal(p.features.length, 0)
  const [basic, fast] = screenPlans(p, base)
  assert.match(basic.plan, /배송비\(원\) 3000 · days 4 · tracking 아니요/)
  assert.ok(fast.elements.includes('냉장 식품 주문'))
  assert.equal(basic.sources[0].start, 2)
  assert.match(promptFor(p, 'chat', '비용 확인'), /배송 조건/)
  saveScreenPlan(p, base, { plan: basic.plan, title: '직접 작성한 결정' }, '')
  assert.equal(p.screenPlans.length, 3)
  savePortable(p)
  const restored = projectFrom(p.root, await analyze(p.root))
  assert.equal(restorePortable(restored), true)
  assert.deepEqual(restored.screenPlans.at(-1).sources, fast.sources)
  write('rates.js', 'export const price=0')
  applyScan(p, await analyze(p.root))
  // The old rule is not sent. Only where it is written, as something to check again.
  const later = promptFor(p, 'chat', '비용 확인')
  assert.ok(!later.includes(fast.plan.split('\n')[0]))
  assert.doesNotMatch(later.replace(/"notesToRecheck":(\[\[.*?\]\])/, ''), /배송 조건/)
  assert.match(later, /"notesToRecheck":\[\[2,"운영 정책",[^\]]*배송 조건/)
  assert.match(promptFor(p, 'chat', '비용 확인'), /직접 작성한 결정/)
})

test('policy tables · inline scripts, independent UI selection and fallback with no model descriptions', async (t) => {
  const { p, input, pages, tables } = await sample(
    t,
    {
      'index.html': `<main></main>
 <script>
 const levels=[{label:'초급',seconds:2.5,enabled:true},{label:'상급',seconds:.75,enabled:true}]
 </script>`,
    },
    ['초급', '상급'],
  )
  assert.deepEqual(tables[0].fields, ['seconds'])
  assert.equal(tables[0].rows[0].line, 3)
  assert.equal(applyPolicies(p, pages, input).unexplained, 1)
  assert.equal(p.screenPlans[1].plan, 'seconds 0.75')
})

test('policy tables · TypeScript, ignore ambiguous labels, unreferenced scripts, private settings and computed values', async (t) => {
  const rows = `const plans=[{label:'Free',seats:1},{label:'Team',seats:8}] as const`
  const { tables } = await sample(
    t,
    {
      'index.html': '<script type="module" src="./plans.ts"></script>',
      'plans.ts':
        rows +
        `
 const tokens=[{label:'Free',password:1},{label:'Team',password:3}]
 const more=[{title:'Free',seats:load()},{title:'Team',seats:99}]
 const colors=[{title:'Free',x:20},{title:'Team',x:30}]
 const repeated=[{title:'Purchase',fee:21},{title:'Team',fee:33}]
 `,
      'fixture.test.ts': rows,
      'unused.ts': rows,
      'app.config.ts': rows,
    },
    ['Free', 'Team', 'Purchase', 'Purchase'],
  )
  assert.equal(tables.length, 1)
  assert.equal(tables[0].name, 'plans')
  assert.equal(tables[0].file, 'plans.ts')
})
test('policy evidence · reject invented numbers, unobserved elements and non-source evidence', async (t) => {
  const { p, input, pages } = await sample(
    t,
    {
      'index.html':
        '<button>결제</button><script>function charge(count){return count>=5 ? 0 : 3000}</script>',
    },
    ['결제'],
  )
  const rule = {
    title: '결제 비용',
    rule: '5개 이상은 무료, 나머지는 3,000원',
    table: '',
    targets: ['#item0'],
    screen: 'V1',
    evidence: ['S1'],
    fields: [],
  }
  const result = applyPolicies(p, pages, input, [
    rule,
    { ...rule, rule: '99개 이상은 무료' },
    { ...rule, evidence: ['U1'] },
    { ...rule, targets: ['#unknown'] },
    { ...rule, screen: 'V87' },
  ])
  assert.equal(result.count, 1)
  assert.equal(result.skipped, 4)
  assert.equal(p.screenPlans[0].plan, rule.rule)
})

test('policy evidence · routes without interactive views still receive source-backed server rules', async (t) => {
  const { write, root } = fixture(t)
  write('server/billing.py', 'def apply_fee(count):\n    return 0 if count >= 20 else 10')
  const p = projectFrom(root, await analyze(root)),
    input = inventory(p, true, [])
  const rule = {
    screen: '/',
    table: '',
    targets: [],
    evidence: ['S1'],
    title: '단체 수수료',
    rule: '20명 이상은 무료다.',
    fields: [],
  }
  const summary = applyPolicies(p, new Map(), input, [
    rule,
    { ...rule, screen: '/nowhere' },
    { ...rule, targets: ['멤버십'] },
  ])
  assert.equal(summary.count, 1)
  assert.equal(summary.skipped, 2)
  assert.deepEqual(screenPlans(p, p.screens[0])[0].elements, [])
})
