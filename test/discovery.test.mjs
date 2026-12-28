import test, { before, after } from 'node:test'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { fakeCodex, fixture } from './fixtures.mjs'
import { analyze, projectFrom } from '../desktop/analyze.mjs'
let cli, bin, Projects, inventory, discoveryKey
before(async () => {
  bin = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sf-tests-')))
  cli = fakeCodex(bin)
  const { cliEnv } = await import('../desktop/providers.mjs')
  Object.assign(cliEnv, cli.env)
  ;({ Projects } = await import('../desktop/projects.mjs'))
  ;({ inventory, discoveryKey } = await import('../desktop/discovery.mjs'))
})
after(() => fs.rmSync(bin, { force: true, recursive: true }))
const proposal = (name, ref = 'S1', existing = 0) => ({
  title: name,
  condition: name + ' 기능을 사용한다.',
  check: '클릭 후 결과를 본다.',
  route: '/',
  evidence: ref,
  reason: '주문을 저장한다.',
  existing,
})
const answer = (...features) => ({ goal: '주문 확인', reply: '동작 확인이 필요합니다.', features })
async function init(t, provider = 'codex') {
  const { file, write, read } = fixture(t)
  const root = file('source')
  const code = 'export function save(order) {\n  return order.id\n}\n'
  write('source/index.js', code)
  const repo = new Projects(file('profile'), '', {}, () => {}, { provider })
  fs.mkdirSync(repo.folder)
  const p = (repo.p = projectFrom(root, await analyze(root)))
  const run = (op, a = {}, signal = new AbortController().signal) =>
    repo.request(op, { project: p.id, ...a }, signal)
  const scan = (force = false) => run('discover', { provider, force })
  const resolve = (rows, goal = p.discovery?.goal, batch = p.discovery?.id) =>
    run('resolveDiscovery', { goal, batch, rows })
  const choose = (q, code = false) => ({ ...q, accept: true, code, digest: q.candidate?.digest })
  cli.set({ answer: answer(proposal('저장'), proposal('취소', ''), proposal('목록', 'S1099')) })
  return { repo, p, write, read, scan, run, resolve, choose, root }
}
test('inventory · excerpts omit test, example, configuration, hidden and sensitive lines; Korean plans and scope are retained', async (t) => {
  const { p, write } = await init(t)
  for (const k of [
    'test/a.js',
    'a.test.js',
    'example/x.js',
    '.env',
    'src/secret.js',
    'app.config.js',
    'credentials.json',
  ])
    write('source/' + k, 'doNotSend()')
  write('source/기획.md', '주문 목록 확인\napi_key=doNotSend')
  write('source/init.ts', 'const password = "doNotSend"\nexport function run() { return true }')
  p.scan = await analyze(p.root)
  const { request, used } = inventory(p)
  assert.equal(used, 2)
  assert.doesNotMatch(JSON.stringify(request), /doNotSend|credentials|secret/)
  assert.deepEqual(request.docs, ['주문 목록 확인'])
  assert.equal(
    request.snippets.find((q) => q.file === 'init.ts').code,
    'export function run() { return true }',
  )
})
test('inventory · bounded input does not read the entire repository into the model context', async (t) => {
  const { p, write } = await init(t)
  for (let i = 1; i <= 114; i++)
    write(
      'source/file' + i + '.js',
      Array.from({ length: 200 }, (_, n) => 'export const example' + n + ' = () => ' + n).join('\n'),
    )
  p.scan = await analyze(p.root)
  const v = inventory(p)
  assert.ok(JSON.stringify(v.request.snippets).length <= 60002)
  assert.ok(v.used <= 100 && v.available === 115)
  assert.equal(new Set(v.request.snippets.map((x) => x.id)).size, v.ranges.size)
})
for (const provider of ['codex', 'claude']) {
  test(
    'discovery · ' + provider + ' separate read-only analysis, no auto-credit and cache reuse',
    async (t) => {
      const { p, scan, root, read } = await init(t, provider)
      const before = read('source/index.js')
      const x = await scan()
      assert.equal(x.report.total, 0)
      assert.equal(p.goal, '')
      assert.deepEqual(p.proposals, [])
      const { items, id } = p.discovery
      assert.equal(items.length, 3)
      assert.equal(items[0].candidate.file, 'index.js')
      assert.ok(!items[1].candidate && !items[2].candidate)
      const req = cli.last()
      assert.ok(req.raw.includes('save(order)'))
      assert.notEqual(req.cwd, root)
      assert.ok(!fs.existsSync(req.cwd))
      assert.equal(
        provider === 'claude'
          ? req.args[req.args.indexOf('--tools') + 1]
          : req.args[req.args.indexOf('--sandbox') + 1],
        provider === 'claude' ? '' : 'read-only',
      )
      cli.set({ error: 'quota exceeded' })
      await scan()
      assert.equal(p.discovery.id, id)
      await assert.rejects(scan(true), /한도/)
      assert.equal(p.discovery.id, id)
      assert.equal(read('source/index.js'), before)
    },
  )
}
test('discovery · checked, unchecked and dismissed results persist without claiming test passes', async (t) => {
  const { p, scan, resolve, choose, repo } = await init(t)
  await scan()
  const [a, b, c] = p.discovery.items
  const r = await resolve([
    { ...choose(a, true), title: '주문 저장', condition: '결과를 반환한다.' },
    choose(b),
    { id: c.id, skip: true },
  ])
  assert.equal(r.confirmed, 2)
  assert.equal(p.features.length, 2)
  assert.equal(p.goal, '주문 확인')
  assert.equal(p.features[0].title, '주문 저장')
  assert.ok(!p.features[0].proof)
  assert.equal(p.features[0].implementation.file, 'index.js')
  assert.deepEqual(
    [r.report.implemented.value, r.report.verified.value, r.report.unknown.value],
    [50, 0, 50],
  )
  assert.equal(p.discovery.items.length, 0)
  const again = await new Projects(repo.folder, '', {}, () => {}).request('boot')
  assert.deepEqual(again.report, r.report)
  assert.equal(again.p.discovery.items.length, 0)
})
test('discovery · batch with malformed, duplicate, forged or mismatched selections leaves every selection uncommitted', async (t) => {
  const { p, scan, resolve, choose } = await init(t)
  await scan()
  const [a, b] = p.discovery.items.map((q) => choose(q))
  for (const bad of [
    { ...b, accept: false },
    { ...b, title: '' },
    { ...b, title: a.title + '  ' },
    { ...b, condition: a.condition },
    { ...b, route: '//other.com' },
    { ...b, code: true, digest: 'fake' },
    { ...a, code: true, digest: 'fake' },
    { id: 'ghost' },
    a,
    { ...b, match: 'other' },
  ]) {
    await assert.rejects(resolve([a, bad]))
    assert.equal(p.features.length, 0)
    assert.equal(p.goal, '')
  }
  await assert.rejects(resolve([], ''))
  await assert.rejects(resolve([a], ''))
  await assert.rejects(resolve([{ ...a, code: true, digest: 'fake' }]), /확인/)
  const batch = p.discovery.id
  await scan(true)
  await assert.rejects(resolve([a], '목표', batch), /바뀌/)
})
test('discovery · changed disk invalidates confirmation, reanalysis uses fresh lines, stale provider cannot run', async (t) => {
  const { p, scan, resolve, choose, run, write } = await init(t)
  await scan()
  const q = choose(p.discovery.items[0], true)
  write('source/index.js', 'export function save(order){return order.amount}')
  await assert.rejects(resolve([q]), /바뀌/)
  assert.equal(p.features.length, 0)
  await assert.rejects(run('discover', { provider: 'claude' }), /AI/)
  await scan()
  assert.notEqual(p.discovery.items[0].candidate.digest, q.digest)
  await resolve([choose(p.discovery.items[0], true)])
  assert.equal(p.features.length, 1)
})
test('discovery · reconnect preserves a verified feature, custom size, goal and version, no duplicate credit', async (t) => {
  const { p, run, scan, resolve, choose } = await init(t)
  await run('goal', { name: '내 목표' })
  await run('add', { title: '저장', condition: '기존 결정', screen: p.selected, files: ['index.js'] })
  const f = p.features[0]
  await run('size', { id: f.id, version: f.version, size: 5 })
  await run('proof', { pass: true, note: '통과' })
  const saved = structuredClone(f)
  await scan()
  const q = p.discovery.items[0]
  assert.equal(q.match, f.id)
  await assert.rejects(resolve([choose(q, true)]), /기존 판정/)
  await assert.rejects(resolve([{ ...choose(q), match: '' }]), /같은 이름/)
  await resolve([{ id: q.id, skip: true }], '다른 목표')
  assert.deepEqual(p.features, [saved])
  assert.equal(p.goal, '내 목표')
  assert.equal(p.discovery.items.length, 2)
  assert.equal(p.discovery.key, discoveryKey(p))
})
test('discovery · explicit existing match can fill an empty proof without editing the existing plan', async (t) => {
  const { p, run, scan, resolve, choose } = await init(t)
  await run('add', { title: '주문 기록', condition: '주문 기록 확인', plan: '방침', screen: p.selected })
  cli.set({
    answer: answer(proposal('저장', 'S1', 1), proposal('다른 이름', 'S1', 1), proposal('저장')),
  })
  await scan()
  assert.equal(p.discovery.items.length, 1)
  const q = p.discovery.items[0]
  assert.equal(q.match, p.features[0].id)
  const r = await resolve([choose(q, true)])
  assert.equal(r.report.total, 1)
  assert.equal(r.report.implemented.value, 100)
  assert.equal(r.report.verified.value, 0)
  assert.equal(p.features[0].title, '주문 기록')
  assert.equal(p.features[0].plan, '방침')
})
test('discovery · cancellation, no account, malformed response, empty project never record work', async (t) => {
  const { p, scan, run, root } = await init(t)
  cli.set({ loggedOut: true })
  await assert.rejects(scan(), /연결/)
  cli.set({ malformed: true })
  await assert.rejects(scan(), /응답/)
  const ctl = new AbortController()
  ctl.abort()
  await assert.rejects(run('discover', { provider: 'codex' }, ctl.signal), /중지/)
  fs.unlinkSync(path.join(root, 'index.js'))
  await assert.rejects(scan(), /분석할/)
  assert.equal(p.discovery, undefined)
  assert.equal(p.features.length, 0)
})
// Strike the same failure mode on different names, files and late source lines.
const noise = Array.from(
  { length: 80 },
  (_, i) => 'const t' + i + ' = () => { return "제품 상태 확인 요청 처리 완료" }',
).join('\n')
const panel = [
  'function Cart(){',
  '  return rows.map(item => <button onClick={()=>choose(item.id)}>{item.name}</button>)',
  '}',
  "const screens={cart:['장바구니',Icon,Cart]}",
  'const pay=<button className="primary" onClick={()=>dispatch(\'charge\')}>금액 청구</button>',
].join('\n')
const handler = [
  'switch (message) {',
  "case 'charge': {",
  "  if(!confirmed) throw Error('review')",
  '  writeTransaction(total)',
  '  break',
  '}',
  '}',
].join('\n')
async function shop(t, provider) {
  const ctx = await init(t, provider)
  ctx.write('source/src/panel.tsx', noise + '\n' + panel)
  ctx.write('source/api/queue.ts', noise + '\n' + handler)
  ctx.p.scan = await analyze(ctx.root)
  return ctx
}

test('inventory · actual application with zero saved features includes map interaction and reviewed apply handler within the input cap', async () => {
  const root = fs.realpathSync(process.cwd())
  const { request, ranges } = inventory(projectFrom(root, await analyze(root)))
  assert.deepEqual(request.existing, [])
  assert.ok(JSON.stringify(request.snippets).length <= 60000)
  const check = (label, file, patterns) => {
    const snippet = request.snippets.find((s) => s.entry?.label === label)
    assert.ok(snippet?.entry.primary, label)
    assert.equal(snippet.file, file)
    for (const pattern of patterns) assert.match(snippet.code, pattern)
    const { start, end } = ranges.get(snippet.id)
    assert.ok(end - start < 50)
    assert.equal(
      snippet.code,
      fs
        .readFileSync(file, 'utf8')
        .split(/\r?\n/)
        .slice(start - 1, end)
        .join('\n'),
    )
  }
  check('기능 맵', 'src/Graphs.jsx', [/forScreen\(/, /pick\(s.id, q.id\)/, /EvidenceLink item/])
  check('변경안 적용', 'desktop/projects.mjs', [/diffKey/, /applyChanges\(/, /this.updated\(/])
})

test('inventory · follows actual component bindings and unique button dispatches despite noisy files; never executes the project', async (t) => {
  const { p, write, root } = await shop(t)
  for (let i = 0; i < 70; i++) write('source/src/others' + i + '.js', noise)
  write(
    'source/src/table.jsx',
    "const Shipping = () => <button>출고</button>\nconst nav = [{label:'배송 조회', component:Shipping}]",
  )
  write('source/invalid.tsx', 'const ruined = <Button')
  p.scan = await analyze(root)
  const { request } = inventory(p)
  const entries = request.snippets.filter((s) => s.entry)
  assert.ok(JSON.stringify(request.snippets).length <= 60000)
  assert.equal(entries.length, 3)
  assert.match(entries.find((s) => s.entry.label === '장바구니').code, /choose\(item.id\)/)
  assert.match(entries.find((s) => s.entry.label === '금액 청구').code, /writeTransaction/)
  assert.match(entries.find((s) => s.entry.label === '배송 조회').code, /출고/)
})

test('inventory · comments, ambiguous dispatches, secret lines, tests and stale pointers never establish UI evidence', async (t) => {
  const { p, write, root } = await shop(t)
  write('source/api/other.js', handler)
  write('source/src/secret-view.tsx', panel)
  write(
    'source/src/panel.tsx',
    panel.replace('  return rows', '  const api_key = "never-include"\n  return rows'),
  )
  write('source/test/misleading.jsx', panel)
  write(
    'source/src/traps.jsx',
    "/* const Screens={modal:['false result',Modal]} */\nfunction Modal(){return <div/>}",
  )
  p.features.push({
    id: 'bad',
    version: 1,
    title: '알 수 없는 기능',
    condition: '이전 목표',
    implementation: { file: 'test/misleading.jsx', start: 1, end: 5 },
  })
  p.scan = await analyze(root)
  const v = inventory(p)
  assert.deepEqual(
    v.request.snippets.filter((s) => s.entry),
    [],
  )
  assert.doesNotMatch(JSON.stringify(v.request), /never-include|misleading|secret-view/)
  write('source/api/other.js', '// replaced')
  assert.throws(() => inventory(p), /바뀌/)
})

for (const provider of ['codex', 'claude']) {
  test(
    'discovery · ' +
      provider +
      ' checks only missing entries once, replaces empty evidence, and protects existing goals at 24 proposals',
    async (t) => {
      const { p, scan, run } = await shop(t, provider)
      await run('add', { title: '금액 확인 후 청구', condition: '확정 후 결제', screen: p.selected })
      const input = inventory(p).request.snippets
      const charge = input.find((s) => s.entry?.symbol === 'charge')
      const cart = input.find((s) => s.entry?.symbol === 'Cart')
      assert.equal(charge.entry.existing, 1)
      const other = input.find((s) => !s.entry)
      const first = [
        proposal('금액 확인 후 청구', '', 1),
        ...Array.from({ length: 23 }, (_, i) => proposal('항목' + i, other.id)),
      ]
      cli.set({
        answer: answer(...first),
        followUp: {
          answer: answer(
            proposal('장바구니', cart.id),
            proposal('금액 확인 후 청구', charge.id, 1),
            proposal('범위 밖 인용', other.id),
          ),
        },
      })
      const x = await scan()
      const followUp = JSON.parse(cli.last().raw.trim().split('\n').at(-1))
      assert.ok(followUp.followUp)
      assert.deepEqual(followUp.snippets, [charge, cart])
      assert.deepEqual(followUp.docs, [])
      assert.equal(p.discovery.passes, 2)
      assert.equal(p.discovery.items.length, 24)
      const linked = p.discovery.items.filter((s) => s.analysisRound === 2)
      assert.equal(linked.length, 2)
      assert.equal(linked.find((s) => s.match === p.features[0].id).candidate.file, 'api/queue.ts')
      assert.equal(linked.find((s) => s.title === '장바구니').candidate.file, 'src/panel.tsx')
      assert.ok(!p.discovery.items.some((x) => x.title === '범위 밖 인용'))
      assert.equal(x.report.total, 1)
      assert.equal(x.report.implemented.count, 0)
      assert.equal(p.features[0].implementation, undefined)
    },
  )
}
test('discovery · a complete response avoids a second request and cache preserves reviewed decisions', async (t) => {
  const { p, scan } = await shop(t)
  const entries = inventory(p).request.snippets.filter((s) => s.entry)
  cli.set({
    answer: answer(...entries.map((s) => proposal(s.entry.label, s.id))),
    followUp: { error: 'quota' },
  })
  await scan()
  assert.equal(p.discovery.passes, 1)
  const id = p.discovery.id
  cli.set({ error: 'quota' })
  await scan()
  assert.equal(p.discovery.id, id)
})
test('discovery · failed second request keeps the initial result, never adds inferred credit', async (t) => {
  const { p, scan } = await shop(t)
  cli.set({ answer: answer(proposal('장바구니', '')), followUp: { error: 'quota' } })
  await scan()
  assert.equal(p.discovery.passes, 2)
  assert.match(p.discovery.summary, /첫 분석/)
  assert.deepEqual(
    p.discovery.items.map((q) => q.candidate),
    [null],
  )
  assert.equal(p.features.length, 0)
})
test('discovery · cancelling a supplemental request cannot replace the last review', async (t) => {
  const { repo, p, scan, run } = await shop(t)
  await scan()
  const last = structuredClone(p.discovery)
  const ctl = new AbortController()
  cli.set({ answer: answer(), followUp: { wait: true } })
  repo.progress = (s) => {
    if (s.includes('빠진 화면')) setTimeout(() => ctl.abort(), 100)
  }
  await assert.rejects(run('discover', { provider: 'codex', force: true }, ctl.signal), /중지/)
  assert.deepEqual(p.discovery, last)
})
test('inventory · rechecks unchanged code on disk without disclosing old notes or reusing expired decisions', async (t) => {
  const { p, run, write, root, scan } = await init(t)
  await run('add', {
    title: '기록',
    condition: '저장한 항목 확인',
    screen: p.selected,
    files: ['index.js'],
  })
  const f = p.features[0]
  f.implementation = {
    kind: 'code',
    file: 'index.js',
    digest: p.scan.files['index.js'].hash,
    start: 1,
    end: 3,
    expired: true,
    note: 'private note stays local',
  }
  const v = inventory(p)
  const current = v.request.snippets.find((s) => s.related === 1)
  assert.match(current.code, /save\(order\)/)
  assert.doesNotMatch(JSON.stringify(v.request), /private note stays local/)
  cli.set({ answer: answer(proposal('기록', '', 1)) })
  const checked = await scan()
  assert.equal(checked.report.implemented.count, 0)
  assert.equal(p.discovery.items[0].candidate, null)
  write('source/index.js', 'export function save(order){ return order.amount }')
  p.scan = await analyze(root)
  assert.ok(!inventory(p).request.snippets.some((s) => s.related))
  write(
    'source/index.js',
    'const api_key="never send this"\nexport function save(order){return order.amount}',
  )
  p.scan = await analyze(root)
  Object.assign(f.implementation, { digest: p.scan.files['index.js'].hash, end: 2 })
  const safe = inventory(p).request.snippets
  assert.ok(!safe.some((s) => s.related))
  assert.doesNotMatch(JSON.stringify(safe), /never send this/)
})
