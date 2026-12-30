import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixtures.mjs'
import { analyze, projectFrom } from '../desktop/analyze.mjs'
import { inventory } from '../desktop/discovery.mjs'
import { analyzeParts, applyReview, mergeParts, prepareParts, projectSize } from '../desktop/parts.mjs'
import { explore } from '../desktop/explore.mjs'
import { adopt } from '../desktop/automation.mjs'

const names = ['cart', 'orders', 'profile', 'reviews', 'coupons', 'returns', 'stores', 'events']
// Realistic length without repeating a line that would make files look alike.
const filler = (name, lines) =>
  Array.from(
    { length: lines },
    (_, i) =>
      `export function ${name}Step${i}(value) { return value > ${i} ? '${name} ${i} 완료' : value }`,
  ).join('\n')
async function large(t, spa = true, lines = 420) {
  const ctx = fixture(t)
  if (spa) ctx.write('package.json', '{"dependencies":{"react":"19"}}')
  ctx.write('README.md', '# 상점\n\n- 장바구니는 최대 5개까지 담는다.\n- 쿠폰은 한 번만 쓴다.')
  ctx.write('src/lib/price.js', filler('price', 60))
  for (const n of names) {
    ctx.write(`src/${n}/rules.js`, filler(n + 'Rule', lines))
    ctx.write(
      `src/${n}/index.js`,
      `import { ${n}RuleStep1 } from './rules.js'\nimport { priceStep1 } from '../lib/price.js'\nexport const title = '${n} 화면'\nexport const run = () => priceStep1(${n}RuleStep1(3))`,
    )
    if (!spa)
      ctx.write(
        `${n}.html`,
        `<title>${n}</title><h1>${n}</h1><script type="module" src="src/${n}/index.js"></script>`,
      )
  }
  if (spa) {
    ctx.write(
      'index.html',
      '<title>상점</title><nav>' +
        names.map((n) => `<button>${n} 화면</button>`).join('') +
        '</nav><script type="module" src="/src/main.js"></script>',
    )
    ctx.write(
      'src/main.js',
      names.map((n) => `import { run as ${n} } from './${n}/index.js'`).join('\n') + '\ncart()',
    )
  }
  const p = projectFrom(ctx.root, await analyze(ctx.root))
  return { ...ctx, p }
}
const view = (p, ref, label, file) => ({
  ref,
  base: p.screens.find((s) => s.file === file) || p.screens[0],
  steps: ref === 'V1' ? [] : [{ type: 'click', key: '#go', label }],
  meta: {
    nodes: [
      ...names.map((n) => ({
        tag: 'button',
        key: 'nav',
        label: n + ' 화면',
        nav: 0,
        box: [0, 0, 9, 9],
      })),
      { tag: 'h1', key: 'h1', label, box: [0, 0, 9, 9] },
    ],
    w: 400,
    h: 700,
    title: label,
  },
})
const input = (p) => ({ ...inventory(p, true, []), units: [], extra: [] })
const reply = (extra = {}) => ({
  goal: '상점',
  reply: '',
  scenes: [],
  features: [],
  mismatches: [],
  policies: [],
  prototypes: [],
  ...extra,
})
const item = (title, evidence, extra = {}) => ({
  title,
  condition: title + '이 표시된다',
  check: '확인',
  reason: '코드에서 처리',
  screen: '',
  target: '',
  evidence,
  support: 'direct',
  trace: '',
  expect: [],
  missingUI: '',
  ...extra,
})
const review = (changes = []) => ({ goal: '전체 목표', reply: '범위', changes })

test('parts · a project that fits one request keeps the single analysis', async (t) => {
  const { p } = await large(t, true, 12)
  const size = projectSize(p)
  assert.equal(size.parts, null)
  assert.ok(size.share > 0.85)
})

test('parts · a single-page app and separate pages both split by screen without losing or repeating a file', async (t) => {
  for (const spa of [true, false]) {
    const { p } = await large(t, spa)
    const { parts, share, sizes } = projectSize(p)
    assert.ok(share < 0.85, String(share))
    assert.ok(parts.length >= 2 && parts.length <= 8)
    const all = parts.flatMap((x) => [...x.own])
    assert.equal(new Set(all).size, all.length)
    assert.deepEqual([...all].sort(), [...sizes.keys()].sort())
    const loads = parts.map((x) => [...x.own].reduce((n, f) => n + sizes.get(f), 0))
    assert.ok(Math.max(...loads) <= 157000, 'no part is left with most of the project: ' + loads)
    for (const n of names) {
      const owner = parts.find((x) => x.own.has(`src/${n}/index.js`))
      assert.ok(owner.own.has(`src/${n}/rules.js`), n + ' screen and rules stay together')
      assert.ok(owner.own.has('src/lib/price.js') || owner.near.has('src/lib/price.js'))
    }
  }
})

test('parts · every request carries its own code, unique IDs and only its own scenes', async (t) => {
  const { p } = await large(t)
  const { parts, share } = projectSize(p)
  const views = names.map((n, i) => view(p, 'V' + (i + 1), n + ' 화면', 'index.html'))
  const jobs = prepareParts(p, parts, { views, traces: [] }, input(p))
  const ids = jobs.flatMap((j) => j.snippets.map((s) => s.id))
  assert.equal(new Set(ids).size, ids.length)
  assert.deepEqual(
    jobs.flatMap((j) => j.request.views.map((v) => v.ref)).sort(),
    views.map((v) => v.ref).sort(),
  )
  for (const [i, job] of jobs.entries()) {
    assert.ok(JSON.stringify(job.request.snippets).length <= 157000)
    for (const v of job.request.views) {
      const n = names[Number(v.ref.slice(1)) - 1]
      assert.ok(parts[i].own.has(`src/${n}/index.js`), v.ref + ' belongs to the part with its code')
    }
    assert.equal(job.request.views.length + job.request.nearbyViews.length, views.length)
    assert.match(job.request.docs.join(), /최대 5개/)
  }
  const files = new Set(jobs.flatMap((j) => j.snippets.map((s) => s.file)))
  for (const n of names) assert.ok(files.has(`src/${n}/rules.js`), n)
  assert.ok(share < 0.85)
})

test('parts · requests overlap up to three, one failure is retried, and a lost part is reported', async (t) => {
  const { p } = await large(t)
  const { parts } = projectSize(p)
  let active = 0,
    peak = 0
  const tries = new Map()
  const execute = async ({ mode, query }) => {
    const q = JSON.parse(query)
    if (mode === 'review') return review()
    peak = Math.max(peak, ++active)
    await new Promise((r) => setTimeout(r, 15))
    active--
    const n = q.part.number
    tries.set(n, (tries.get(n) || 0) + 1)
    if ((n === 1 && tries.get(1) === 1) || n === 2) throw Error('응답을 받지 못했어요.')
    return reply({ features: [item('기능 ' + n, q.snippets[0].id)] })
  }
  const options = { execute, signal: new AbortController().signal, progress() {} }
  const analysis = { views: [view(p, 'V1', 'cart 화면', 'index.html')], traces: [], issues: [], runs: 1 }
  const result = await analyzeParts(p, parts, analysis, input(p), options)
  assert.ok(peak > 1 && peak <= 3)
  assert.equal(tries.get(1), 2)
  assert.equal(tries.get(2), 2)
  assert.equal(result.summary.failed.length, 1)
  assert.equal(result.out.features.length, parts.length - 1)
  assert.equal(result.out.goal, '전체 목표')
  // Evidence from every part still points at the file it was read from.
  adopt(p, analysis, result.input, result.out, 'codex')
  assert.equal(p.features.length, parts.length - 1)
  for (const f of p.features) assert.equal(f.implementation?.kind, 'code')
})

test('parts · a reached limit stops new requests and never passes half a project off as complete', async (t) => {
  const { p } = await large(t)
  const { parts } = projectSize(p)
  let calls = 0
  const run = (execute, signal = new AbortController().signal) =>
    analyzeParts(p, parts, { views: [], traces: [] }, input(p), { execute, signal, progress() {} })
  await assert.rejects(
    run(async () => {
      calls++
      throw Error('Claude 사용 한도에 도달했어요.')
    }),
    /한도/,
  )
  assert.ok(calls <= 3)
  const control = new AbortController()
  await assert.rejects(
    run(async () => {
      control.abort()
      throw Error('요청을 중지했어요.')
    }, control.signal),
    /중지/,
  )
})

test('parts · a failed review keeps the merged result and says so', async (t) => {
  const { p } = await large(t)
  const { parts } = projectSize(p)
  const execute = async ({ mode, query }) => {
    if (mode === 'review') throw Error('응답 없음')
    const q = JSON.parse(query)
    return reply({ features: [item('기능 ' + q.part.number, q.snippets[0].id)] })
  }
  const { out, summary } = await analyzeParts(p, parts, { views: [], traces: [] }, input(p), {
    execute,
    signal: new AbortController().signal,
    progress() {},
  })
  assert.equal(out.features.length, parts.length)
  assert.equal(summary.reviewed, false)
})

test('parts · merging keeps the better proven copy and takes turns between parts', () => {
  const out = mergeParts([
    reply({ features: [item('담기', 'S1', { support: 'partial' }), item('빼기', 'S1')] }),
    reply({ features: [item('담기', 'S9'), item('주문', 'S9')] }),
  ])
  assert.deepEqual(
    out.features.map((f) => [f.title, f.evidence]),
    [
      ['담기', 'S9'],
      ['빼기', 'S1'],
      ['주문', 'S9'],
    ],
  )
})

test('parts · the reviewer can remove or weaken with a reason, never add, chain or judge unseen code', () => {
  const out = reply({
    features: [
      item('담기', 'S1'),
      item('장바구니 담기', 'S1'),
      item('6개 담기', 'S1'),
      item('주문', 'S2'),
    ],
    mismatches: [{ title: '담기 한도', evidence: 'S1' }],
    policies: [{ title: '무료 배송', evidence: ['S2'] }],
  })
  const seen = (complete) => ({ complete })
  const request = {
    features: [seen(true), seen(true), seen(true), seen(false)],
    mismatches: [seen(true)],
    policies: [seen(true)],
  }
  const change = (kind, number, verdict, of = 0, note = '이유') => ({ kind, number, verdict, of, note })
  const { out: next, notes } = applyReview(
    out,
    request,
    review([
      change('feature', 2, 'duplicate', 1),
      change('feature', 1, 'duplicate', 2), // its target is already gone
      change('feature', 3, 'mismatch', 1),
      change('feature', 4, 'unsupported'), // the cited code was not shown
      change('feature', 1, 'unsupported'),
      change('feature', 9, 'duplicate', 1),
      change('policy', 1, 'unsupported', 0, ''),
      change('mismatch', 1, 'mismatch', 1),
    ]),
  )
  assert.deepEqual(
    next.features.map((f) => [f.title, f.support]),
    [
      ['담기', 'partial'],
      ['주문', 'direct'],
    ],
  )
  const runnable = reply({ features: [item('열기', 'S1'), item('화면 열기', 'S2', { trace: 'T1' })] })
  const seenAll = { features: [seen(true), seen(true)], mismatches: [], policies: [] }
  const swapped = applyReview(runnable, seenAll, review([change('feature', 2, 'duplicate', 1)]))
  assert.deepEqual(
    swapped.out.features.map((f) => f.trace),
    ['T1'],
  )
  assert.equal(swapped.notes[0].title, '열기')
  assert.equal(next.mismatches.length, 1)
  assert.equal(next.policies.length, 1)
  assert.equal(notes.length, 3)
})

test('parts · wide exploration opens more screens, three at a time', async (t) => {
  const { p } = await large(t, false)
  let active = 0,
    peak = 0
  const preview = {
    async probe(_, base) {
      peak = Math.max(peak, ++active)
      await new Promise((r) => setTimeout(r, 5))
      active--
      return { nodes: [{ tag: 'h1', key: 'h1', label: base.url, box: [0, 0, 9, 9] }], controls: [] }
    },
  }
  const options = { signal: new AbortController().signal, progress() {} }
  const narrow = await explore(p, preview, options)
  assert.equal(narrow.views.length, 6)
  assert.equal(peak, 1)
  const wide = await explore(p, preview, { ...options, wide: true })
  assert.equal(wide.views.length, names.length)
  assert.equal(peak, 3)
})

test('parts · an action no answer mentions is asked for once, by the part that owns it, and joins the result', async (t) => {
  const { p, write, root } = await large(t)
  write(
    'src/orders/Cancel.jsx',
    'export const Cancel = () => <button onClick={cancelOrder}>주문 취소하기</button>\nfunction cancelOrder() { return fetch("/api/cancel") }',
  )
  p.scan = await analyze(root)
  const { parts } = projectSize(p)
  const run = async (onFollowUp) => {
    const asked = []
    const result = await analyzeParts(p, parts, { views: [], traces: [] }, input(p), {
      progress() {},
      execute: async ({ mode, query }) => {
        if (mode === 'review') return review()
        const request = JSON.parse(query)
        if (!request.followUp) return reply({ features: [item('기본 ' + request.part.number, '')] })
        asked.push(request)
        return onFollowUp(request)
      },
    })
    return { asked, result }
  }
  const { asked, result } = await run((request) =>
    reply({ features: [item('주문 취소하기', request.snippets[0].id)] }),
  )
  assert.equal(asked.length, 1)
  assert.deepEqual(
    asked[0].missedActions.map((a) => a.label),
    ['주문 취소하기'],
  )
  assert.match(asked[0].snippets.map((s) => s.code).join(), /cancelOrder/)
  const added = result.out.features.find((f) => f.title === '주문 취소하기')
  assert.equal(result.input.ranges.get(added.evidence).file, 'src/orders/Cancel.jsx')
  assert.equal(result.out.features.length, parts.length + 1)
  assert.deepEqual(result.summary.followUp, { actions: 1, features: 1 })
  // Without an answer the first result stands and no part counts as lost.
  const failing = await run(() => {
    throw Error('응답 오류')
  })
  assert.equal(failing.result.out.features.length, parts.length)
  assert.deepEqual(failing.result.summary.failed, [])
})
