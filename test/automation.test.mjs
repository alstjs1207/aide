import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixtures.mjs'
import { analyze, projectFrom } from '../desktop/analyze.mjs'
import {
  addScenes,
  adopt,
  findScenes,
  recheck,
  revision,
  verifiedExample,
} from '../desktop/automation.mjs'
import { inventory } from '../desktop/discovery.mjs'
import { differences, meets, observations, explore } from '../desktop/explore.mjs'
import { Surfaces } from '../desktop/render.mjs'
import { reportFor } from '../desktop/evidence.mjs'
import { buildModule } from '../desktop/compiler.mjs'
import { existsSync } from 'node:fs'

const snapshot = (n) => ({
  w: 400,
  h: 760,
  at: Date.now(),
  title: 'Counter',
  state: 'home',
  nodes: [{ tag: 'strong', key: '#number', label: String(n), box: [0, 0, 120, 60] }],
})
async function sample(t) {
  const ctx = fixture(t)
  ctx.write('index.html', '<button>change</button><script>function increase(){return 2}</script>')
  const p = projectFrom(ctx.root, await analyze(ctx.root))
  const input = inventory(p)
  const before = snapshot(0),
    after = snapshot(2)
  const scene = { base: p.screens[0], ref: 'V1', meta: before, steps: [] }
  const trace = {
    from: scene,
    to: scene,
    id: 'T1',
    steps: [{ type: 'click', key: '#go', label: '더하기' }],
    rules: differences(before, after),
  }
  const example = {
    title: '횟수 증가',
    condition: '값이 증가한다',
    check: '더하기',
    target: '#number',
    trace: 'T1',
    expect: [1],
    evidence: 'S1',
    support: 'direct',
    reason: '증가 처리',
    missingUI: '',
    screen: 'V1',
  }
  function save(features) {
    adopt(
      p,
      { views: [scene], traces: [trace], runs: 2, issues: [] },
      input,
      { goal: '계산', scenes: [], features },
      'codex',
    )
  }
  return { ...ctx, p, input, trace, example, save, before, after }
}
test('automation · partial, fabricated, duplicated and out-of-range results cannot earn a runtime pass', async (t) => {
  const { p, save, example } = await sample(t)
  const other = (n, data) => ({ ...example, title: '기능' + n, condition: '조건' + n, ...data })
  save([
    example,
    example,
    other(1, { support: 'partial' }),
    other(2, { trace: 'T99', evidence: 'S77' }),
    other(3, { trace: 'T1', expect: [0], evidence: '' }),
  ])
  assert.equal(p.features.length, 4)
  assert.equal(p.automation.tests, 1)
  const report = reportFor(p)
  assert.equal(report.verified.count, 0)
  assert.equal(report.implemented.count, 1)
  assert.equal(report.unknown.count, 3)
  assert.ok(p.features[1].suggestion)
})
test('automation · changed number requires a fresh precondition, stored verified example stays scoped to a single condition', async (t) => {
  const { p, save, example, after, before, trace } = await sample(t)
  save([example])
  assert.equal(meets(trace.rules[0], after, after), false)
  assert.equal(meets(trace.rules[0], before, after), true)
  assert.equal(meets(trace.rules[0], after, before), false)
  const run = async (changed) =>
    recheck(
      p,
      {
        probe: async (p, s, steps) =>
          steps.length ? { ...after, before: changed ? before : after } : before,
      },
      { progress() {} },
      true,
    )
  await run(true)
  assert.equal(reportFor(p).verified.count, 1)
  assert.equal(verifiedExample(p), null)
  p.focus = p.features[0].id
  assert.equal(verifiedExample(p).pic.nodes[0].label, '2')
  assert.equal(p.screens[0].pic.nodes[0].label, '0')
  await run(false)
  assert.equal(reportFor(p).rows[0].state, 'failed')
  assert.equal(verifiedExample(p), null)
  p.features[0].condition = '요구사항 변경'
  await run(true)
  assert.equal(p.automation.tests, 0)
  assert.equal(reportFor(p).verified.count, 0)
})
test('automation · file changed while checking discards interim observations and leaves a retry pending', async (t) => {
  const { write, p, save, example, before } = await sample(t)
  save([example])
  const prior = revision(p)
  assert.equal(
    await recheck(
      p,
      {
        probe: async () => {
          write('index.html', '<button>check changed</button>')
          return before
        },
      },
      { progress() {} },
    ),
    false,
  )
  assert.notEqual(revision(p), prior)
  assert.equal(p.automation.revision, null)
  assert.equal(p.features[0].proof, null)
  assert.equal(reportFor(p).implemented.count, 0)
})
test('automation · only non-sensitive observations and changed effects are offered to the provider', () => {
  const meta = snapshot(2)
  meta.nodes.push(
    { tag: 'input', key: '#user', label: 'my input' },
    { tag: 'h1', key: 'h1', label: 'api_key: abcd1234' },
    { tag: 'p', key: '#mail', label: 'test@example.com' },
  )
  const raw = JSON.stringify(
    observations({ views: [{ ref: 'V1', meta, base: { url: '/' } }], traces: [] }),
  )
  assert.doesNotMatch(raw, /my input|api_key|@example/)
  assert.deepEqual(differences(meta, meta), [])
})
test('automation · cancellation stops exploration and read-only loopback previews never submit actions', async (t) => {
  const { p, before } = await sample(t)
  p.origin = 'http://localhost:3000'
  const controller = new AbortController()
  const opts = { signal: controller.signal, progress() {} }
  const preview = {
    probe: async () => ({ ...before, controls: [{ type: 'click', label: '다음', key: '#next' }] }),
  }
  const graph = await explore(p, preview, opts)
  assert.equal(graph.runs, 1)
  controller.abort()
  await assert.rejects(explore(p, preview, opts), /중지/)
})
test('rendering · single-use origin, restrictive policy, GET-only project files, no serialized action escapes', async (t) => {
  const { p, before, write } = await sample(t)
  const s = p.screens[0]
  s.pic = before
  s.steps = [{ type: 'click', label: '</script><script>bad()</script>' }]
  write('secret.json', '{}')
  const registry = new Surfaces()
  const { url } = registry.issue(p, s)
  const response = await registry.handle({ url, method: 'GET' })
  assert.equal(response.status, 200)
  assert.match(response.headers.get('Content-Security-Policy'), /connect-src 'self'/)
  const page = await response.text()
  assert.doesNotMatch(page, /<script>bad\(\)<\/script>/)
  assert.match(page, /requestAnimationFrame/)
  assert.match(page, /function increase/)
  for (const name of ['secret.json', '.env', 'other.html']) {
    assert.equal((await registry.handle({ url: new URL(name, url).href, method: 'GET' })).status, 404)
  }
  assert.equal((await registry.handle({ url, method: 'POST' })).status, 404)
  registry.forget(url)
  assert.equal((await registry.handle({ url, method: 'GET' })).status, 404)
})
test('compiler · compile TypeScript and CSS in memory without running config or reading paths outside the project', async (t) => {
  const { root, write, file } = fixture(t)
  write('index.html', '<html><body><script type="module" src="/src/app.ts"></script></body></html>')
  write('src/style.css', 'body{color:red}')
  write('vite.config.js', 'throw new Error("do not evaluate")')
  write('src/app.ts', 'import "./style.css";const text:string="hello";document.body.innerText=text')
  const files = await buildModule(root)
  assert.match(files.get('aide-entry.js').data.toString(), /hello/)
  assert.match(files.get('aide-entry.css').data.toString(), /red/)
  assert.equal(existsSync(file('aide-output')), false)
  const other = fixture(t)
  write('src/app.ts', 'import ' + JSON.stringify(other.write('outside.js', 'alert(1)')))
  await assert.rejects(buildModule(root), /프로젝트 외부/)
})

test('automation · explicit UI survives document and AI budgets, with exact origins and no unearned points', async (t) => {
  const { write, root } = fixture(t)
  write('index.html', '<nav><button>홈</button><button>검색</button></nav>')
  const instruction = '홈과 검색 사이에 ‘내 보관함’ 메뉴 추가 (개발 예정)'
  write(
    'TASKS.md',
    ('- [ ] ' + '확인'.repeat(65) + '\n').repeat(18) +
      '- [ ] ' +
      instruction +
      '\n- [x] ‘완료’ 버튼 추가\n- [ ] ‘검색’ 버튼 추가\n- [ ] ‘미정’ 버튼 추가 api_key=neverSendThis',
  )
  write('docs/checklist.md', '- [ ] ' + instruction)
  const p = projectFrom(root, await analyze(root)),
    input = inventory(p, true)
  const meta = {
    ...snapshot(1),
    nodes: ['홈', '검색'].map((label, order) => ({
      label,
      nav: 0,
      order,
      tag: 'button',
      key: 'button',
      box: [80 + order * 92, 10, 90, 32],
    })),
  }
  const analysis = {
    views: [{ ref: 'V1', base: p.screens[0], steps: [], meta }],
    traces: [],
    issues: [],
    runs: 1,
  }
  const features = Array.from({ length: 31 }, (_, i) => ({
    title: '결과' + i,
    condition: '기능' + i,
    check: '확인',
    screen: 'V1',
    trace: '',
    expect: [],
    evidence: '',
    missingUI: '',
  }))
  const out = { goal: '', reply: '', scenes: [], features }
  adopt(p, analysis, input, out, 'codex')
  assert.equal(p.features.length, 32)
  const f = p.features.find((f) => f.title === '내 보관함 메뉴')
  assert.equal(f.planSources.length, 2)
  assert.equal(f.planSources.find((s) => s.file === 'TASKS.md').line, 19)
  assert.deepEqual(f.layout.anchor, { left: '홈', right: '검색' })
  assert.equal(reportFor(p).implemented.count, 0)
  assert.equal(reportFor(p).verified.count, 0)
  assert.equal(p.features.find((f) => f.title === '검색 버튼').status, 'check')
  p.features = []
  adopt(
    p,
    analysis,
    input,
    {
      ...out,
      features: [
        { ...features[0], missingUI: '내 보관함', trace: 'T1', support: 'direct', evidence: 'S1' },
      ],
    },
    'codex',
  )
  assert.equal(p.features.length, 2)
  assert.equal(reportFor(p).implemented.count, 0)
})

test('automation · a project that was only read gets its screens once, beside what the user saved', async (t) => {
  const { p } = await sample(t)
  const [home] = p.screens
  const meta = (state) => ({ ...snapshot(state.length), state, title: 'Counter' })
  const click = (label) => ({ type: 'click', key: '#' + label, label })
  const preview = {
    probe: async (_, s, steps) => ({
      ...meta(steps.at(-1)?.label || 'home'),
      controls: steps.length ? [] : ['지도', '목록', '설정'].map((l) => ({ ...click(l), group: l })),
    }),
  }
  const options = { progress() {} }
  home.title = '내가 정한 이름'
  // The user saved one of these views by hand.
  p.screens.push({ id: 'mine', url: home.url, scene: true, title: '저장한 목록', pic: meta('목록') })
  const before = structuredClone(p)
  const analysis = await findScenes(p, preview, options)
  // Nothing changes until the whole analysis succeeded.
  assert.deepEqual(p, before)
  assert.equal(addScenes(p, analysis), 2)
  assert.deepEqual(p.screens.map((s) => s.title).sort(), [
    '내가 정한 이름',
    '설정',
    '저장한 목록',
    '지도',
  ])
  assert.ok(p.screens.every((s) => s.pic))
  assert.deepEqual(p.screens[1], before.screens[1])
  assert.equal(p.localRoutes.filter((r) => r.from === home.id && r.to !== home.id).length, 2)
  const ids = p.screens.map((s) => s.id)
  assert.equal(addScenes(p, await findScenes(p, preview, options)), 0)
  assert.deepEqual(
    p.screens.map((s) => s.id),
    ids,
  )
  assert.equal(await findScenes({ ...p, codeOnly: true }, preview, options), null)
  assert.equal(await findScenes({ ...p, automation: {} }, preview, options), null)
  assert.equal(addScenes(p, null), 0)
})
