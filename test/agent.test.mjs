import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after as written, fixture, fakeCodex, tree } from './fixtures.mjs'
import { analyze, projectFrom, feature } from '../desktop/analyze.mjs'

// Import after installing the temporary executable. Each test file runs in a separate process.
let cli, sandbox, agent, Projects, testStamp
before(async () => {
  sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aide-cli-')))
  cli = fakeCodex(sandbox)
  const original = process.env.PATH
  try {
    process.env.PATH = cli.env.PATH
    const { cliEnv } = await import('../desktop/providers.mjs')
    cliEnv.CODEX_HOME = cli.env.CODEX_HOME
    cliEnv.CLAUDE_CONFIG_DIR = cli.env.CLAUDE_CONFIG_DIR
    agent = await import('../desktop/agent.mjs')
    ;({ Projects } = await import('../desktop/projects.mjs'))
    ;({ stamp: testStamp } = await import('../desktop/automation.mjs'))
  } finally {
    process.env.PATH = original
  }
})
after(() => {
  if (sandbox) fs.rmSync(sandbox, { recursive: true, force: true })
})

const edits = [
  { file: 'index.html', find: '저장', replace: '기록' },
  { file: 'ui/hint.js', find: '', replace: 'export const hint = 1' },
]
async function setup(t) {
  cli.set({})
  const files = fixture(t)
  const data = files.file('data')
  fs.mkdirSync(data)
  files.write('app/index.html', '<button>저장</button>')
  files.write('app/plan.md', '기획')
  const root = files.file('app')
  const p = projectFrom(root, await analyze(root))
  const logs = []
  const repo = new Projects(
    data,
    '',
    {
      async capture(p, s) {
        s.pic = { src: 'updated' }
      },
    },
    (note) => logs.push(note),
  )
  p.goal = '변경 확인'
  p.screens[0].pic = { src: 'initial' }
  const f = feature({
    title: '저장',
    condition: '저장할 수 있다',
    screen: p.selected,
    files: ['index.html'],
    issues: ['backend'],
  })
  p.features.push(f)
  p.focus = f.id
  repo.p = p
  const folders = new Map()
  const call = async (op, args = {}, signal = new AbortController().signal) => {
    // Whatever the operation, only an applied proposal and its undo may change the project, and
    // only the files they name.
    const before = tree(root)
    const focus = repo.p.focus
    const proposal = repo.proposals.get(focus)?.map((c) => ({ ...c }))
    const entry = repo.changes.open(p.id).applied[0]
    let expected = before
    try {
      const r = await repo.request(op, { project: p.id, ...args }, signal)
      const texts = (list, key) => Object.fromEntries(list.map((c) => [c.file, c[key]]))
      if (op === 'apply' || r.chatAction === 'applied')
        expected = written(before, texts(proposal, 'after'))
      if (op === 'apply' || r.chatAction === 'applied')
        folders.set(repo.changes.open(p.id).applied[0].id, before)
      if (op === 'revert' || r.chatAction === 'reverted') {
        expected = written(before, texts(entry.changes, 'before'))
        // A folder that came with the change leaves with it, once nothing else is in it.
        for (const name of Object.keys(expected).sort().reverse())
          if (
            name.endsWith('/') &&
            !(name in folders.get(entry.id)) &&
            !Object.keys(expected).some((other) => other !== name && other.startsWith(name))
          )
            delete expected[name]
      }
      return r
    } finally {
      if (op !== 'imageApply') assert.deepEqual(tree(root), expected)
      assert.deepEqual(
        fs.readdirSync(data).filter((file) => file.startsWith('response-')),
        [],
      )
    }
  }
  const request = (mode = 'ask', text = '테스트 요청') =>
    call('ai', { mode, text, selection: '#save 저장' })
  const edit = () => {
    cli.set({ answer: { reply: '변경할게요', edits } })
    return request('edit')
  }
  return { ...files, root, data, logs, repo, p, f, call, request, edit }
}
test('CLI account distinguishes ChatGPT, CLI and signed-out status', async () => {
  cli.set({})
  assert.deepEqual(await agent.account(), { ready: true, kind: 'ChatGPT' })
  cli.set({ account: 'API configured' })
  assert.deepEqual(await agent.account(), { ready: true, kind: 'CLI 계정' })
  cli.set({ loggedOut: true })
  assert.deepEqual(await agent.account(), { ready: false, kind: '로그인 필요' })
})
test('prompt scopes the conversation to current screen/feature and bounds prior messages', async (t) => {
  const { p, f } = await setup(t)
  f.messages = Array.from({ length: 9 }, (_, i) => ({
    who: 'user',
    text: i ? '가'.repeat(2000) : 'ignore',
  }))
  f.plan = '확인 후 저장'
  f.proof = { note: '검사 실패' }
  p.screens[0].messages = [{ who: 'user', text: '다른 대화' }]
  const context = JSON.parse(agent.promptFor(p, 'ask', '어떻게? ', f, '#box').split('\n')[2])
  assert.deepEqual(context.plans, ['plan.md'])
  assert.equal(context.current.proof, '검사 실패')
  assert.equal(context.conversation.length, 8)
  assert.ok(context.conversation.every((x) => x.text.length === 1600))
  assert.equal(context.selection, '#box')
  assert.equal(context.screen.url, '/')
  assert.equal(context.goal, p.goal)
})
test('read-only CLI call passes the selected element and isolates screen conversations', async (t) => {
  const { root, p, f, logs, request, call } = await setup(t)
  await request()
  const invoked = cli.last()
  assert.notEqual(invoked.cwd, root)
  assert.ok(!fs.existsSync(invoked.cwd))
  assert.ok(invoked.args.includes('default_permissions="aide"'))
  assert.ok(!invoked.args.includes('--sandbox'))
  for (const key of [
    '--ephemeral',
    '--ignore-user-config',
    '--no-subagents',
    '--json',
    '--output-schema',
  ])
    assert.ok(invoked.args.includes(key))
  assert.deepEqual(invoked.schema, agent.schema.ask)
  assert.match(invoked.raw, /#save 저장/)
  assert.deepEqual(logs, ['관련 파일을 읽고 있어요'])
  assert.equal(f.messages.at(-1).who, 'ai')
  await call('select', { screen: p.selected })
  await request('ask', '화면 1')
  await call('screen', { url: '/other', title: '두 번째' })
  await request('ask', '화면 2')
  assert.doesNotMatch(cli.last().raw, /화면 1/)
  assert.deepEqual(
    p.screens.map((s) => s.messages[0].text),
    ['화면 1', '화면 2'],
  )
  assert.equal(f.messages.length, 2)
  await assert.rejects(request('edit'), /완료 조건/)
  await assert.rejects(request('ask', ' '), /메시지/)
  await assert.rejects(request('unsupported'), /메시지/)
})
test('plan rejects or approves individual suggestions, filters files and normalizes external routes', async (t) => {
  const { p, call, request } = await setup(t)
  const item = {
    title: '내역',
    condition: '내역 확인 가능',
    reason: '결과가 필요',
    route: '/history',
    check: '눌러보세요',
    status: 'build',
    files: ['plan.md', 'none.js'],
  }
  cli.set({
    answer: {
      reply: '둘 중 선택',
      features: [item, { ...item, title: '보류', route: '//example.com' }],
    },
  })
  await request('plan')
  assert.equal(p.features.length, 1)
  assert.equal(p.proposals.length, 2)
  assert.deepEqual(p.proposals[0].files, ['plan.md'])
  assert.equal(p.proposals[1].route, '/')
  await call('reject', { id: p.proposals[1].id })
  await call('approve', { id: p.proposals[0].id })
  assert.equal(p.proposals.length, 0)
  const current = p.features.at(-1)
  assert.equal(p.features.length, 2)
  assert.equal(current.plan, item.reason)
  assert.equal(current.check, item.check)
  assert.equal(p.selected, current.screen)
  assert.equal(p.screens.at(-1).title, '내역')
})
test('multi-file edits need the matching preview key and apply only once with history', async (t) => {
  const { call, edit, read, file, f } = await setup(t)
  const r = await edit()
  assert.equal(r.fileChanges.length, 2)
  assert.equal(read('app/index.html'), '<button>저장</button>')
  assert.equal(fs.existsSync(file('app/ui/hint.js')), false)
  assert.equal((await call('scan')).diffKey, r.diffKey)
  await assert.rejects(call('apply', { diffKey: 'old' }), /변경안/)
  await call('apply', { diffKey: r.diffKey })
  assert.equal(read('app/index.html'), '<button>기록</button>')
  assert.equal(read('app/ui/hint.js'), 'export const hint = 1')
  assert.equal(f.status, 'backend')
  assert.deepEqual(f.issues, [])
  assert.deepEqual(f.files, ['index.html', 'ui/hint.js'])
  assert.equal(f.history[0].before, 'initial')
  assert.equal(f.history[0].after, 'updated')
  await assert.rejects(call('apply', { diffKey: r.diffKey }), /변경안/)
})
test('pending changes survive a restart, and applied code can be undone until the file changes again', async (t) => {
  const { call, edit, read, write, f, p, repo, data } = await setup(t)
  const r = await edit()
  await call('switch', { id: p.id })
  assert.equal(repo.review(f.id).diffKey, r.diffKey)
  await call('apply', { diffKey: r.diffKey })
  assert.equal(repo.view().applied.title, f.title)
  assert.ok(!JSON.stringify(repo.view().applied).includes('기록'))
  const fresh = new Projects(data, '', repo.preview, () => {})
  await fresh.request('boot', {})
  const undo = (id = fresh.view().applied.id) =>
    fresh.request('revert', { project: p.id, id }, new AbortController().signal)
  write('app/index.html', '<button>직접 수정</button>')
  await assert.rejects(undo(), /다시 바뀌어/)
  assert.equal(read('app/ui/hint.js'), 'export const hint = 1')
  write('app/index.html', '<button>기록</button>')
  await assert.rejects(undo('other'), /찾을 수 없어요/)
  await undo()
  assert.equal(read('app/index.html'), '<button>저장</button>')
  assert.throws(() => read('app/ui/hint.js'))
  assert.equal(fresh.view().applied, undefined)
  assert.equal(fresh.p.features[0].history[0].label, '적용한 코드 되돌리기')
})
const reopen = async (repo, data) => {
  const fresh = new Projects(data, '', repo.preview, () => {})
  await fresh.request('boot', {})
  return fresh
}
const cancelled = (messages) => (messages || []).filter((m) => /변경안을 취소했어요/.test(m.text))
test('a proposal the source left behind is cancelled in the chat with the reason and the way back', async (t) => {
  const { call, edit, write, f, p, repo, data } = await setup(t)
  await edit()
  // While the app is open: the next look at the folder finds the change.
  write('app/index.html', '<button>직접 수정</button>')
  await call('scan')
  assert.equal(repo.review(f.id).fileChanges, undefined)
  const [note, ...more] = cancelled(f.messages)
  assert.equal(more.length, 0)
  assert.match(note.text, /파일이 바뀌었어요\(index\.html\).*다시 구현해 줘/)
  await call('scan')
  assert.equal(cancelled(f.messages).length, 1)
  // While it was closed: the note is there when the project opens again.
  write('app/index.html', '<button>저장</button>')
  await call('scan')
  await edit()
  write('app/ui/hint.js', 'export const own = 1')
  const fresh = await reopen(repo, data)
  const after = cancelled(fresh.p.features[0].messages)
  assert.equal(after.length, 2)
  assert.match(after[1].text, /ui\/hint\.js/)
  assert.equal(fresh.review(p.focus).fileChanges, undefined)
  assert.equal(cancelled((await reopen(repo, data)).p.features[0].messages).length, 2)
})
test('an apply refused by a changed file, another condition or another AI is explained as well', async (t) => {
  const { call, edit, write, f, repo } = await setup(t)
  const last = () => cancelled(f.messages).at(-1)?.text || ''
  let r = await edit()
  write('app/index.html', '<button>직접 수정</button>')
  await assert.rejects(call('apply', { diffKey: r.diffKey }), /다시 요청하세요/)
  assert.match(last(), /index\.html/)
  write('app/index.html', '<button>저장</button>')
  await call('scan')
  await edit()
  f.condition += ' 그리고 남는다'
  repo.persist()
  assert.match(last(), /완료 조건이 바뀌었어요/)
  await edit()
  repo.cancelProposals('사용할 AI를 바꿨어요.')
  assert.match(last(), /사용할 AI를 바꿨어요/)
  // What the user decided needs no explanation.
  const count = cancelled(f.messages).length
  await edit()
  await call('discard')
  r = await edit()
  await call('apply', { diffKey: r.diffKey })
  assert.equal(cancelled(f.messages).length, count)
})
test('a proposal in another conversation is explained there, and a missing folder cancels nothing', async (t) => {
  const { call, edit, write, f, p, repo, data, file } = await setup(t)
  const r = await edit()
  const root = file('app')
  fs.renameSync(root, root + '-away')
  const away = await reopen(repo, data)
  assert.ok(away.p.offline)
  fs.renameSync(root + '-away', root)
  const back = await reopen(repo, data)
  assert.equal(back.review(f.id).diffKey, r.diffKey)
  assert.equal(cancelled(back.p.features[0].messages).length, 0)
  const asked = p.activeThread
  await call('thread', { action: 'new' })
  write('app/index.html', '<button>직접 수정</button>')
  await call('scan')
  assert.equal(cancelled(p.features[0].messages).length, 0)
  await call('thread', { action: 'switch', id: asked })
  assert.equal(cancelled(p.features[0].messages).length, 1)
})
test('a fix updates the condition it makes wrong, and undo or a refusal keeps the old one', async (t) => {
  const { call, f, repo, p } = await setup(t)
  const old = f.condition
  const ask = async () => {
    cli.set({
      answer: {
        reply: '이름을 바꿉니다.',
        edits: edits.slice(0, 1),
        completion: { plan: 100, design: 100, build: 100, backend: 0, connect: 0 },
        excluded: ['backend', 'connect'],
        reason: '문구 변경',
        revisions: [{ number: 0, condition: '기록 버튼이 보인다', check: '화면을 연다' }],
      },
    })
    return call('ai', { mode: 'edit', text: '이름 변경', feature: f.id, version: f.version })
  }
  const test = { steps: [], base: p.selected, rules: [{ kind: 'visible', key: '#go' }] }
  const link = () => (f.autoTest = { ...test, stamp: testStamp(f) })
  link()
  let r = await ask()
  assert.equal(r.revisions[0].before.condition, old)
  await call('apply', { diffKey: r.diffKey, keepConditions: true })
  assert.equal(f.condition, old)
  assert.ok(f.autoTest)
  await call('revert', { id: repo.view().applied.id })
  r = await ask()
  await call('apply', { diffKey: r.diffKey })
  assert.equal(f.condition, '기록 버튼이 보인다')
  assert.equal(f.autoTest, undefined)
  assert.equal(f.previousTest.note, '첫 화면 열기 → #go 표시')
  await call('relinkTest', { id: f.id, version: f.version })
  assert.equal(f.autoTest.stamp, testStamp(f))
  assert.equal(f.previousTest, undefined)
  await call('revert', { id: repo.view().applied.id })
  assert.equal(f.condition, old)
  assert.ok(f.previousTest)
})
test('undo puts the condition, its files, evidence and decisions back for changed, new and both kinds of files', async (t) => {
  for (const [name, list] of [
    ['a changed file', edits.slice(0, 1)],
    ['a new file', edits.slice(1)],
    ['both', edits],
  ]) {
    const { call, f, repo, p } = await setup(t)
    await call('proof', { note: '직접 확인', pass: true })
    // What the user links and decides is kept as it was, whatever the change did to it.
    const pick = () =>
      structuredClone({
        status: f.status,
        files: f.files,
        proof: f.proof,
        implementation: f.implementation,
        condition: f.condition,
      })
    const before = pick()
    assert.equal(before.status, 'verified', name)
    cli.set({ answer: { reply: '변경할게요', edits: list } })
    const r = await call('ai', { mode: 'edit', text: '변경', feature: f.id, version: f.version })
    await call('apply', { diffKey: r.diffKey })
    assert.notDeepEqual(pick(), before, name)
    await call('revert', { id: repo.view().applied.id })
    assert.deepEqual(pick(), before, name)
    assert.ok(
      f.files.every((file) => p.scan.files[file]),
      name,
    )
    assert.ok(repo.view().report.rows[0].verified, name)
  }
})
test('editing a condition holds its automatic test, and restoring the text links it again', async (t) => {
  const { call, f, p, write } = await setup(t)
  const old = f.condition
  f.autoTest = { steps: [], base: p.selected, rules: [], stamp: testStamp(f) }
  const edit = (condition, extra) => call('update', { ...f, condition, ...extra })
  await edit(old, { box: [0.1, 0.1, 0.2, 0.2] })
  assert.ok(f.autoTest)
  await edit('다른 조건')
  assert.ok(!f.autoTest && f.previousTest)
  await edit(old)
  assert.ok(f.autoTest && !f.previousTest)
  await assert.rejects(call('relinkTest', { id: f.id, version: f.version }), /자동 검사가 없어요/)
  // A unit test renamed with the code is found at the same place. A removed one is not guessed.
  const code = (name) =>
    "import test from 'node:test'\ntest('" + name + "', () => {\n  assert.ok(1)\n})\n"
  write('app/one.test.mjs', code('1퍼센트'))
  await call('scan')
  delete f.autoTest
  const unit = { file: 'one.test.mjs', digest: 'old', name: '1퍼센트', line: 2 }
  f.supplement = { kind: 'unit', ...unit, cases: [unit], stamp: testStamp(f) }
  await edit('2퍼센트')
  write('app/one.test.mjs', code('2퍼센트'))
  await call('scan')
  await call('relinkTest', { id: f.id, version: f.version })
  assert.equal(f.supplement.cases[0].name, '2퍼센트')
  await edit('3퍼센트')
  write('app/one.test.mjs', '// 비움')
  await call('scan')
  await assert.rejects(call('relinkTest', { id: f.id, version: f.version }), /기존 테스트가 바뀌어/)
})
test('one chat request can finish several conditions, and undo restores all of them', async (t) => {
  const { call, f, p, repo } = await setup(t)
  const second = feature({
    files: [],
    title: '안내',
    condition: '안내가 있다',
    screen: p.selected,
    status: 'build',
  })
  const third = feature({
    files: [],
    title: '무관',
    condition: '그대로 둔다',
    screen: p.selected,
    status: 'build',
  })
  p.features.push(second, third)
  f.status = 'build'
  f.issues = []
  cli.set({
    answer: {
      action: 'implement',
      reply: '두 조건을 구현합니다.',
      title: '',
      plan: '',
      layout: { kind: 'none', label: '', detail: '', items: [], x: 0, y: 0, width: 0, height: 0 },
      criteria: [],
      design: { kind: 'section', summary: '', sections: [] },
      edits,
      collection: 0,
      position: 0,
      target: 0,
      register: false,
      remaining: false,
      tests: [],
      revisions: [{ number: 2, condition: '안내 파일이 있다', check: '' }],
      resolves: [1, 2, 2, 9],
    },
  })
  const r = await call('ai', { mode: 'chat', text: '둘 다 구현', feature: f.id, version: f.version })
  assert.deepEqual(
    r.revisions.map((x) => x.after.condition),
    ['안내 파일이 있다'],
  )
  await call('apply', { diffKey: r.diffKey })
  assert.deepEqual(
    [f, second, third].map((x) => x.status),
    ['check', 'check', 'build'],
  )
  assert.equal(second.condition, '안내 파일이 있다')
  assert.ok(second.files.includes('ui/hint.js'))
  await call('revert', { id: repo.view().applied.id })
  assert.deepEqual(
    [f, second, third].map((x) => x.status),
    ['build', 'build', 'build'],
  )
  assert.equal(second.condition, '안내가 있다')
})
const implement = (more) => ({
  action: 'implement',
  reply: '바꿀게요.',
  title: '',
  plan: '',
  layout: { kind: 'none', label: '', detail: '', items: [], x: 0, y: 0, width: 0, height: 0 },
  criteria: [],
  design: { kind: 'section', summary: '', sections: [] },
  edits,
  collection: 0,
  position: 0,
  target: 0,
  register: false,
  remaining: false,
  tests: [],
  ...more,
})
const stage = {
  title: '공유 카드 도달 단계',
  condition: '공유 카드에 도달 단계가 표시된다',
  check: '게임을 끝내고 카드를 본다',
}
async function asking(t, more) {
  const ready = await setup(t)
  const { f, call } = ready
  Object.assign(f, {
    title: '기록 PNG 만들기',
    condition: '기록 카드를 PNG로 만든다',
    status: 'verified',
  })
  cli.set({ answer: implement(more) })
  const say = (text) =>
    call('ai', {
      mode: 'chat',
      text,
      feature: f.id,
      version: f.version,
      diffKey: ready.repo.review(f.id).diffKey,
    })
  return { ...ready, say, r: await say('카드에 도달 단계도 넣어줘') }
}
test('a request no condition describes becomes a condition of its own, with a verdict and a way back', async (t) => {
  // The AI points at the related condition, which says nothing about the stage.
  const { p, f, r, repo, say } = await asking(t, { requested: [{ number: 1, ...stage }] })
  assert.deepEqual(r.requested, [
    { id: r.requested[0].id, title: stage.title, kind: 'new', condition: stage.condition, by: 'hand' },
  ])
  assert.equal(p.features.length, 1)
  // The proposal survives a restart together with the condition it would add.
  repo.persist()
  repo.proposals.clear()
  repo.changes.cache.clear()
  repo.restoreChanges()
  assert.equal(repo.review(f.id).diffKey, r.diffKey)
  await say('적용해줘')
  const [, added] = p.features
  assert.equal(p.features.length, 2)
  assert.equal(added.id, r.requested[0].id)
  assert.equal(added.condition, stage.condition)
  assert.equal(added.status, 'check')
  assert.ok(added.files.includes('index.html'))
  assert.equal(p.focus, f.id)
  const result = f.messages.at(-1)
  assert.match(
    result.text,
    /요청한 내용\n\? 공유 카드 도달 단계 · 확인 필요 · 화면 문구나 단위 테스트로/,
  )
  assert.ok(result.pending.includes(stage.title))
  assert.ok(result.links.some((link) => link.id === added.id))
  assert.ok(repo.changes.recent(p.id).includes(added.id))
  await say('되돌려줘')
  assert.deepEqual(
    p.features.map((x) => x.id),
    [f.id],
  )
  assert.equal(p.archived.at(-1).id, added.id)
})
test('a condition the user edited after the change stays when the code is undone', async (t) => {
  const { p, say } = await asking(t, { requested: [{ number: 0, ...stage }] })
  await say('적용해줘')
  p.features[1].condition = '공유 카드에 도달 단계와 이름이 표시된다'
  await say('되돌려줘')
  assert.equal(p.features.length, 2)
  assert.equal(p.features[1].status, 'stale')
})
test('a request is linked to a condition only when its wording, or its new wording, says so', async (t) => {
  const revised = { condition: '기록 카드를 도달 단계와 함께 PNG로 만든다', check: '' }
  const { p, f, r, call } = await asking(t, {
    requested: [{ number: 1, ...stage, title: '도달 단계' }],
    revisions: [{ number: 1, ...revised }],
  })
  assert.equal(r.requested[0].id, f.id)
  assert.equal(r.requested[0].kind, 'revised')
  assert.equal(r.requested[0].condition, revised.condition)
  // Without the new wording the old condition is not evidence for the request.
  await call('apply', { diffKey: r.diffKey, keepConditions: true })
  assert.equal(p.features.length, 1)
  assert.equal(f.condition, '기록 카드를 PNG로 만든다')
  assert.match(f.messages.at(-1).text, /\? 도달 단계 · 확인 필요 · 완료 조건에 넣지 않고 적용해/)
})
test('a request that repeats the new wording of a condition does not add it twice', async (t) => {
  const wording = { condition: '첫 화면에 이름은 5글자까지라고 표시된다', check: '첫 화면을 연다' }
  const name = { kind: 'visible', number: -1, steps: [], key: '#limit', label: '이름은 5글자까지' }
  const { p, f, r, repo } = await asking(t, {
    requested: [{ number: 1, title: '이름 안내 문구 변경', ...wording }],
    revisions: [{ number: 1, ...wording }],
    tests: [name],
  })
  assert.deepEqual(
    r.requested.map((x) => [x.id, x.kind, x.by]),
    [[f.id, 'revised', 'screen']],
  )
  // The check fits only the new wording, so the old one does not carry it.
  const [check] = repo.chatChecks.get(repo.proposals.get(f.id))
  assert.equal(check.test, null)
  assert.equal(check.revised.test.label, name.label)
  assert.equal(p.features.length, 1)
})
test('a request named only in common words is linked by what it asks for', async (t) => {
  const { f, r, say } = await asking(t, {
    requested: [
      { number: 1, title: '버튼 색 변경', condition: '공유 버튼이 파란색으로 보인다', check: '' },
    ],
  })
  assert.equal(r.requested[0].kind, 'new')
  cli.set({
    answer: implement({
      requested: [{ number: 1, title: '기능 구현', condition: f.condition, check: '' }],
    }),
  })
  assert.equal((await say('이 조건 구현해줘')).requested[0].id, f.id)
})
test('a request for another number is never taken as already described', async (t) => {
  const { p, f, r, say } = await asking(t, {
    requested: [
      { number: 1, title: '기록 PNG', condition: '기록 카드 2장을 PNG로 만든다', check: '' },
      { number: 0, title: '이름 글자 수', condition: '이름은 3글자까지 적는다', check: '' },
    ],
  })
  assert.deepEqual(
    r.requested.map((x) => x.kind),
    ['new', 'new'],
  )
  assert.equal(p.features.length, 1)
  f.condition = '이름은 3글자까지 적는다'
  const next = { number: 1, title: '이름 글자 수', condition: '이름은 5글자까지 적는다', check: '' }
  cli.set({ answer: implement({ requested: [next] }) })
  const { requested, revisions } = await say('5글자로 바꿔줘')
  assert.deepEqual(
    requested.map((x) => [x.id, x.kind, x.condition]),
    [[f.id, 'revised', next.condition]],
  )
  assert.equal(revisions[0].before.condition, f.condition)
})
test('a change without a stated request never presents an older condition as the answer', async (t) => {
  const { p, f, r, say } = await asking(t, {})
  assert.deepEqual(r.requested, [])
  await say('적용해줘')
  assert.equal(p.features.length, 1)
  assert.match(f.messages.at(-1).text, /요청한 내용을 확인할 조건이 없어 기존 조건만 검사했어요/)
})
test('a chat message undoes the latest applied change without calling the AI', async (t) => {
  const { call, edit, read, f } = await setup(t)
  const say = (text) => call('ai', { mode: 'chat', text, feature: f.id, version: f.version })
  await assert.rejects(say('되돌려줘'), /내역이 없어요/)
  const r = await edit()
  await call('apply', { diffKey: r.diffKey })
  cli.set({ error: 'must not be called' })
  assert.equal((await say('적용한 코드 되돌려줘')).chatAction, 'reverted')
  assert.equal(read('app/index.html'), '<button>저장</button>')
})
for (const op of ['discard', 'record', 'update', 'remove']) {
  test('pending changes expire after ' + op, async (t) => {
    const { call, edit, read, f, p } = await setup(t)
    const r = await edit()
    await call(op, op === 'update' ? { ...f } : { id: p.id, text: '기획을 바꿈' })
    if (op === 'remove') await call('restore', { id: f.id })
    await assert.rejects(call('apply', { diffKey: r.diffKey }), /변경안/)
    assert.equal(read('app/index.html'), '<button>저장</button>')
  })
}
test('empty edits, malformed suggestions and rejected replacements do not modify project files', async (t) => {
  const { request, f, read } = await setup(t)
  cli.set({ answer: { reply: '보류', edits: [] } })
  assert.equal((await request('edit')).diffKey, null)
  cli.set({ answer: { reply: 'proposal', edits: [{ ...edits[0], find: '없음' }] } })
  assert.equal((await request('edit')).diffKey, null)
  assert.equal(f.messages.at(-1).who, 'error')
  assert.match(f.messages.at(-1).text, /찾을 문자열이 없어요/)
  assert.equal(read('app/index.html'), '<button>저장</button>')
})
test('CLI parser accepts a final JSON line without a trailing newline', async (t) => {
  const { request, f } = await setup(t)
  cli.set({ noEol: true })
  await request()
  assert.equal(f.messages.at(-1).text, '화면을 확인했어요.')
})
test('CLI errors, malformed responses and quota failures surface useful errors without appending messages', async (t) => {
  const { request, f } = await setup(t)
  for (const [scenario, mode, expected] of [
    [{ error: 'quota exceeded' }, 'ask', /한도/],
    [{ error: 'retry later' }, 'ask', /응답/],
    [{ malformed: true }, 'ask', /응답/],
    [{ answer: { reply: 11 } }, 'ask', /응답/],
    [{ answer: { reply: 'wrong' } }, 'plan', /응답/],
    [{ answer: { reply: 'wrong', features: [{ title: 'a', condition: 'b' }] } }, 'plan', /응답/],
    [{ answer: { reply: 'wrong', edits: [null] } }, 'edit', /응답/],
  ]) {
    cli.set(scenario)
    await assert.rejects(request(mode), expected)
  }
  assert.deepEqual(f.messages, [])
})
test('cancellation interrupts the child and permits immediate retry', async (t) => {
  const { request, call, repo, f } = await setup(t)
  cli.set({ wait: true })
  const controller = new AbortController()
  repo.progress = () => controller.abort()
  await assert.rejects(call('ai', { mode: 'ask', text: 'wait' }, controller.signal), /중지/)
  assert.equal(f.messages.length, 0)
  cli.set({})
  await request()
  assert.equal(f.messages.length, 2)
})
test('edit limits protect project files from ambiguous, empty or oversized changes', (t) => {
  const { root, write, read } = fixture(t)
  write('a.js', 'aaa')
  const one = { file: 'a.js', find: 'aaa', replace: 'ok' }
  for (const list of [
    [],
    Array(201).fill(one),
    Array.from({ length: 25 }, (_, i) => ({ file: i + '.js', find: '', replace: 'ok' })),
    [{ ...one, replace: 'aaa' }],
    [{ ...one, replace: '   ' }],
    [{ ...one, replace: 'abc\0' }],
    [{ ...one, replace: 'x'.repeat(1_000_001) }],
    [{ ...one, find: 'aa' }],
    [{ ...one, find: null }],
    [{ ...one, file: 'scripts/postinstall.js' }],
    [{ ...one, file: 'a.d.ts' }],
  ])
    assert.throws(() => agent.prepare(root, list))
  assert.equal(read('a.js'), 'aaa')
})
test('edits to the same file are ordered and preserve mode', (t) => {
  const { root, write, read, file } = fixture(t)
  write('main.js', 'hello')
  fs.chmodSync(file('main.js'), 0o750)
  const changes = agent.prepare(root, [
    { file: 'main.js', find: 'hello', replace: 'world' },
    { file: 'main.js', find: 'or', replace: 'OR' },
  ])
  assert.equal(changes.length, 1)
  agent.applyChanges(root, changes)
  assert.equal(read('main.js'), 'wORld')
  assert.equal(fs.statSync(file('main.js')).mode & 0o777, 0o750)
})
test('an interrupted batch rolls back completed writes and removes all temporary files', (t) => {
  const { root, write, read, file } = fixture(t)
  write('first.js', 'before')
  write('last.js', 'before')
  const changes = agent.prepare(
    root,
    ['first.js', 'new.js', 'last.js'].map((name) => ({
      file: name,
      find: name === 'new.js' ? '' : 'before',
      replace: 'after',
    })),
  )
  const rename = fs.renameSync
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === file('last.js')) throw Error('simulated write failure')
    return rename(from, to)
  })
  assert.throws(() => agent.applyChanges(root, changes), /simulated/)
  assert.equal(read('first.js'), 'before')
  assert.equal(read('last.js'), 'before')
  assert.deepEqual(fs.readdirSync(root).sort(), ['first.js', 'last.js'])
})

test('CLI that cannot be started leaves neither schema files nor partial chat records', async (t) => {
  const { request, f } = await setup(t)
  const executable = path.join(sandbox, 'test-bin', 'codex')
  const previous = fs.readFileSync(executable)
  // Keep the fixture first in executable lookup, but make execve fail before the CLI can start.
  fs.writeFileSync(executable, '#!/missing-aide-test-interpreter\n')
  try {
    const { executable: resolve } = await import('../desktop/providers.mjs')
    assert.equal(resolve('codex'), executable)
    await assert.rejects(request(), /실행할 수 없어요/)
    assert.deepEqual(f.messages, [])
  } finally {
    fs.writeFileSync(executable, previous)
  }
})

test('AI connection · CLI login, selection, recovery and account status stay isolated', async (t) => {
  const { Connections } = await import('../desktop/providers.mjs')
  const { data } = await setup(t)
  const con = new Connections(data)
  assert.equal(con.provider, 'codex')
  cli.set({ loggedOut: true, claudeLoggedOut: true, failLogin: true })
  const state = await con.status()
  assert.equal(state.accounts.codex.ready, false)
  assert.equal(state.accounts.claude.ready, false)
  await assert.rejects(con.choose('claude'), /연결/)
  await assert.rejects(con.choose('invalid'), /지원/)
  await assert.rejects(con.login('claude', AbortSignal.abort()), /취소/)
  await assert.rejects(con.login('claude', new AbortController().signal), /로그인/)
  assert.equal(con.provider, 'codex')
  assert.equal(fs.existsSync(con.file), false)
  cli.set({ loggedOut: true, claudeLoggedOut: true })
  const logged = await con.login('claude', new AbortController().signal)
  assert.deepEqual(logged.accounts.claude, { ready: true, kind: 'Claude.ai' })
  assert.equal(logged.accounts.codex.ready, false)
  assert.deepEqual(JSON.parse(fs.readFileSync(con.file, 'utf8')), { provider: 'claude' })
  assert.equal(new Connections(data).provider, 'claude')
  await con.login('codex', new AbortController().signal)
  assert.equal(new Connections(data).provider, 'codex')
  fs.writeFileSync(con.file, '{')
  assert.equal(new Connections(data).provider, 'claude')
})

test('Claude · read-only question, goal suggestions and reviewed edits keep their author', async (t) => {
  const { repo, p, f, request, edit, call, read, root } = await setup(t)
  repo.connections = { provider: 'claude' }
  await assert.rejects(call('ai', { provider: 'codex', mode: 'ask', text: 'test' }), /변경/)
  await request()
  const { args, raw, schema, cwd } = cli.last()
  assert.notEqual(cwd, root)
  assert.equal(args[args.indexOf('--tools') + 1], 'Read,Glob,Grep')
  assert.equal(args[args.indexOf('--permission-mode') + 1], 'dontAsk')
  for (const arg of [
    '--print',
    '--safe-mode',
    '--restricted',
    '--strict-mcp-config',
    '--no-session-persistence',
    '--disable-slash-commands',
  ])
    assert.ok(args.includes(arg))
  assert.deepEqual(schema, agent.schema.ask)
  assert.match(raw, /#save 저장/)
  assert.equal(f.messages.at(-1).provider, 'Claude')
  cli.set({
    answer: {
      reply: '조건 확인',
      features: [
        {
          title: '저장',
          condition: '저장 버튼',
          reason: '저장 확인',
          route: '/',
          check: '누르기',
          status: 'build',
          files: ['index.html'],
        },
      ],
    },
  })
  await request('plan')
  assert.equal(p.advisor, 'Claude')
  assert.equal(p.proposals[0].title, '저장')
  const review = await edit()
  assert.equal(read('app/index.html'), '<button>저장</button>')
  await call('apply', { diffKey: review.diffKey })
  assert.equal(read('app/index.html'), '<button>기록</button>')
  assert.match(JSON.stringify(f.history[0]), /Claude 변경안 적용/)
  repo.connections.provider = 'codex'
  cli.set({})
  await request()
  assert.equal(f.messages.at(-1).provider, 'OpenAI')
  assert.equal(f.messages[1].provider, 'Claude')
})

test('Claude · malformed responses, quota and cancellation leave no phantom messages', async (t) => {
  const { repo, request, f, call } = await setup(t)
  repo.connections = { provider: 'claude' }
  for (const [scenario, msg] of [
    [{ error: 'quota' }, /Claude 사용 한도/],
    [{ malformed: true }, /Claude 응답/],
    [{ answer: { reply: 6 } }, /Claude 응답/],
  ]) {
    cli.set(scenario)
    await assert.rejects(request(), msg)
  }
  cli.set({ wait: true })
  await assert.rejects(call('ai', { mode: 'ask', text: '중지' }, AbortSignal.timeout(120)), /중지/)
  assert.equal(f.messages.length, 0)
  cli.set({})
  await request()
  assert.equal(f.messages.length, 2)
})

test('Claude · missing CLI directs the user to installation without changing provider', async (t) => {
  const { Connections, cliEnv } = await import('../desktop/providers.mjs')
  const { data } = await setup(t)
  const con = new Connections(data)
  const original = cliEnv.PATH
  try {
    cliEnv.PATH = data
    assert.deepEqual(await agent.account('claude'), { ready: false, kind: 'CLI 설치 필요' })
    await assert.rejects(con.login('claude', new AbortController().signal), /설치/)
    assert.equal(con.provider, 'codex')
  } finally {
    cliEnv.PATH = original
  }
})

test('Codex image session · read-only isolation, draft reload, refinement, relocation and file-only save', async (t) => {
  const { p, call, data, root, repo } = await setup(t)
  const { PNG } = await import('pngjs')
  const { executable } = await import('../desktop/providers.mjs')
  assert.equal(executable('codex'), path.join(sandbox, 'test-bin', 'codex'))
  const pixels = new PNG({ width: 128, height: 128 })
  pixels.data.fill(115)
  const bytes = PNG.sync.write(pixels)
  cli.set({ image: bytes.toString('base64') })
  const anchor = { screen: p.selected }
  const { target } = await call('imageTarget', { anchor })
  const args = { anchor, token: target.token, text: '새로운 시안' }
  const { image: first } = await call('imageCreate', args)
  const info = cli.last()
  assert.equal(info.reference, null)
  assert.notEqual(info.cwd, root)
  assert.equal(info.args[info.args.indexOf('--sandbox') + 1], 'read-only')
  assert.equal(info.args[info.args.indexOf('--disable') + 1], 'shell_tool')
  assert.ok(info.args.includes('--no-subagents'))
  assert.ok(info.args.includes('--ignore-user-config'))
  assert.doesNotMatch(info.raw, /테스트 요청|plan\.md|index\.html/)
  assert.ok(!fs.existsSync(info.cwd))
  assert.ok(!fs.existsSync(path.join(root, first.asset)))
  const restored = new Projects(data, '', repo.preview, () => {})
  const loaded = await restored.request('boot', {})
  assert.equal(loaded.p.screens[0].images[0].src, first.src)
  const { image: second } = await call('imageCreate', {
    ...args,
    from: first.id,
    region: [0.25, 0.25, 0.45, 0.45],
  })
  assert.equal(cli.last().reference, bytes.toString('base64'))
  assert.ok(!fs.existsSync(cli.last().cwd))
  assert.ok(!fs.existsSync(cli.last().args[cli.last().args.indexOf('--image') + 1]))
  await call('imageDiscard', { id: first.id })
  assert.equal(p.screens[0].images.length, 1)
  await call('imageRetarget', { id: second.id, anchor: { ...anchor, onlyFile: true } })
  await call('imageApply', { id: second.id, fileOnly: true })
  assert.deepEqual(bytes, fs.readFileSync(path.join(root, second.asset)))
  await assert.rejects(call('imageApply', { id: second.id, fileOnly: true }), /이미 적용/)
  await assert.rejects(call('imageRetarget', { id: second.id, anchor }), /적용/)
  assert.equal(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), '<button>저장</button>')
})
test('Codex image session · no output, invalid file, quota, abort and retry leave no false history', async (t) => {
  const { p, call } = await setup(t)
  const { executable } = await import('../desktop/providers.mjs')
  assert.equal(executable('codex'), path.join(sandbox, 'test-bin', 'codex'))
  const anchor = { screen: p.selected }
  const { target } = await call('imageTarget', { anchor })
  const args = { anchor, token: target.token, text: '배너' }
  await assert.rejects(call('imageCreate', { ...args, region: [0, 0, 0.8, 0.8] }), /먼저/)
  await assert.rejects(call('imageCreate', { ...args, from: 'missing' }), /다시 선택/)
  for (const [config, msg] of [
    [{}, /이미지 파일/],
    [{ image: 'aGVsbG8=' }, /PNG/],
    [{ error: 'usage limit' }, /한도/],
    [{ error: 'failed' }, /이미지를 받지 못했어요/],
  ]) {
    cli.set(config)
    await assert.rejects(call('imageCreate', args), msg)
    assert.ok(!fs.existsSync(cli.last().cwd))
  }
  cli.set({ wait: true })
  await assert.rejects(call('imageCreate', args, AbortSignal.timeout(400)), /중지/)
  assert.ok(!fs.existsSync(cli.last().cwd))
  assert.equal(p.screens[0].images, undefined)
  cli.set({ image: 'not-a-png' })
  await assert.rejects(call('imageCreate', args), /PNG/)
})

test('AI progress · forecast tied to reviewed code, rejection, edit replay and zero unverified test credit', async (t) => {
  const { f, request, call, read } = await setup(t)
  const { score } = await import('../desktop/progress.mjs')
  const answer = {
    reply: '변경 제안',
    reason: '화면 연결만 남음',
    edits,
    completion: { plan: 100, design: 100, build: 100, backend: 100, connect: 20 },
  }
  cli.set({ answer })
  const first = await request('edit')
  assert.deepEqual(first.forecast.values, [100, 100, 100, 100, 20])
  assert.equal(score(f), 0)
  assert.equal(f.version, 0)
  assert.equal(read('app/index.html'), '<button>저장</button>')
  assert.deepEqual((await call('scan')).forecast, first.forecast)
  await call('discard')
  assert.equal(score(f), 0)
  cli.set({
    answer: {
      ...answer,
      reason: '이번에는 연동도 마침',
      completion: { ...answer.completion, connect: 100 },
    },
  })
  const second = await request('edit')
  assert.notEqual(first.diffKey, second.diffKey)
  await assert.rejects(call('apply', { diffKey: first.diffKey }), /변경안/)
  assert.equal(score(f), 0)
  const applied = await call('apply', { diffKey: second.diffKey })
  assert.equal(applied.forecast, undefined)
  assert.equal(f.status, 'check')
  assert.equal(score(f), 90)
  assert.equal(f.proof, null)
  assert.equal(f.history[0].progress.values[4], 100)
  assert.equal(read('app/index.html'), '<button>기록</button>')
})
test('AI progress · invalid AI layouts, stage counts and credentials cannot change the current scope', async (t) => {
  const { request, p, f } = await setup(t)
  const completion = { plan: 99, design: 30, build: 0, backend: 100, connect: 0 }
  const layout = {
    kind: 'form',
    label: '상세 입력',
    detail: '현재 화면',
    items: ['제목', '수량'],
    x: 20,
    y: 110,
    width: 60,
    height: 28,
  }
  for (const answer of [
    { reply: 'a', completion, layout: { ...layout, kind: 'html' } },
    { reply: 'a', completion: { ...completion, build: '100' }, layout },
    { reply: 'a', completion: { ...completion, test: 100 }, layout },
  ]) {
    cli.set({ answer })
    await assert.rejects(request('assess'), /응답/)
  }
  cli.set({ answer: { reply: '분석', completion, layout } })
  const { assessment } = await request('assess')
  assert.deepEqual(assessment.box, [0.2, 0.72, 0.6, 0.28])
  assert.deepEqual(assessment.values, [99, 30, 0, 100, 0])
  assert.equal(f.version, 0)
  assert.equal(f.effort, undefined)
  assert.equal(f.proof, null)
  assert.equal(p.features.length, 1)
})

test('model selection · scoped per provider, persisted, validated and resettable', async (t) => {
  const { Connections } = await import('../desktop/providers.mjs')
  const { repo, data, call, request } = await setup(t)
  const con = (repo.connections = new Connections(data))
  for (const bad of ['--help', 'gpt-test --help', null, 'sonnet', 'gpt-' + 'a'.repeat(100)])
    await assert.rejects(con.choose('codex', bad), /모델 ID/)
  await con.choose('codex', 'gpt-test')
  await assert.rejects(call('ai', { mode: 'ask', model: 'gpt-old', text: 'test' }), /모델이 변경/)
  await con.choose('claude')
  assert.equal(con.model, '')
  await assert.rejects(con.choose('codex', 'gpt-stale'), /변경/)
  await assert.rejects(con.choose('claude', 'gpt-test'), /모델 ID/)
  await con.choose('claude', 'sonnet')
  const resumed = (repo.connections = new Connections(data))
  assert.equal(resumed.model, 'sonnet')
  await resumed.choose('codex')
  assert.equal(resumed.model, 'gpt-test')
  await request()
  const { args } = cli.last()
  assert.equal(args[args.indexOf('--model') + 1], 'gpt-test')
  await resumed.choose('codex', '')
  assert.equal(new Connections(data).model, '')
  await request()
  assert.equal(cli.last().args.includes('--model'), false)
  await resumed.choose('claude')
  assert.equal(resumed.model, 'sonnet')
})

test('Fast · opt in only from chat, preserve across restart, isolate Claude and reject stale requests', async (t) => {
  const { Connections } = await import('../desktop/providers.mjs')
  const { repo, data, call, request } = await setup(t)
  const con = (repo.connections = new Connections(data))
  const ask = (fast) => call('ai', { mode: 'ask', text: '확인', fast })
  assert.equal(con.fast, false)
  await assert.rejects(ask(true), /패스트 모드/)
  await assert.rejects(con.choose('codex', undefined, 'true'), /패스트 모드/)
  await con.choose('codex', 'gpt-test', true)
  assert.equal(new Connections(data).fast, true)
  await ask(true)
  const { args } = cli.last()
  assert.equal(args[args.indexOf('--config') + 1], 'service_tier="fast"')
  assert.equal(args[args.indexOf('--model') + 1], 'gpt-test')
  await request()
  assert.ok(!cli.last().args.includes('service_tier="fast"'))
  await con.choose('claude')
  assert.equal(con.fast, false)
  await assert.rejects(con.choose('claude', undefined, true), /패스트 모드/)
  await ask(false)
  assert.ok(!cli.last().args.includes('service_tier="fast"'))
  await con.choose('codex')
  assert.equal(con.fast, true)
  await con.choose('codex', undefined, false)
  assert.equal(new Connections(data).fast, false)
  await ask(false)
  assert.ok(!cli.last().args.includes('service_tier="fast"'))
})

test('threads · isolate pending edits and keep draft regions out of shared records', async (t) => {
  const { repo, call, p, f, edit, root } = await setup(t)
  p.screens[0].chatDraft = { id: 'private-draft', title: '개인 초안' }
  f.messages.push({ who: 'user', text: '개인 대화 원문' })
  repo.persist()
  const original = p.activeThread
  assert.equal(p.threads[0].title, '개인 대화 원문')
  const proposal = await edit()
  await call('thread', { action: 'new' })
  const other = p.activeThread
  assert.notEqual(original, other)
  assert.equal(p.screens[0].chatDraft, undefined)
  assert.deepEqual(f.messages, [])
  await call('select', { screen: p.selected, focus: f.id })
  assert.equal(repo.review(f.id).diffKey, null)
  await assert.rejects(call('apply', { diffKey: proposal.diffKey }), /변경안/)
  await call('thread', { action: 'rename', id: original, title: '비공개 이름' })
  const resumed = await call('thread', { action: 'switch', id: original })
  assert.equal(resumed.diffKey, proposal.diffKey)
  assert.equal(p.screens[0].chatDraft.id, 'private-draft')
  assert.equal(f.messages[0].text, '개인 대화 원문')
  const shared = path.join(root, '.aide')
  for (const file of fs
    .readdirSync(shared, { recursive: true })
    .filter((name) => name.endsWith('.json'))) {
    assert.doesNotMatch(
      fs.readFileSync(path.join(shared, file), 'utf8'),
      /개인 대화 원문|개인 초안|비공개 이름/,
    )
  }
  await call('thread', { action: 'switch', id: other })
  await call('record', { text: '다른 대화의 새 결정' })
  const stale = await call('thread', { action: 'switch', id: original })
  assert.equal(stale.diffKey, null)
  assert.equal(
    f.messages.some((m) => m.text.includes('새 결정')),
    false,
  )
  await call('thread', { action: 'remove', id: other })
  await call('thread', { action: 'remove', id: original })
  assert.equal(p.threads.length, 1)
  assert.notEqual(p.activeThread, original)
  assert.deepEqual(f.messages, [])
})

test('Q5-R7 · a stop after the files are written says so, and undo still restores the condition', async (t) => {
  const { call, f, repo, p } = await setup(t)
  await call('proof', { note: '직접 확인', pass: true })
  const beside = feature({
    title: '목록',
    condition: '목록을 본다',
    screen: p.selected,
    files: ['index.html'],
    status: 'check',
  })
  p.features.push(beside)
  await call('select', { screen: p.selected, focus: beside.id })
  await call('proof', { note: '목록 확인', pass: true })
  await call('select', { screen: p.selected, focus: f.id })
  const pick = () => p.features.map((v) => structuredClone([v.status, v.files, v.proof]))
  const before = pick()
  assert.deepEqual(
    before.map(([status]) => status),
    ['verified', 'verified'],
  )
  cli.set({ answer: { reply: '변경할게요', edits } })
  const r = await call('ai', { mode: 'edit', text: '변경', feature: f.id, version: f.version })
  const control = new AbortController()
  const { refresh } = repo
  repo.refresh = async () => {
    control.abort()
    throw Error('요청을 중지했어요.')
  }
  const applied = await call('apply', { diffKey: r.diffKey }, control.signal)
  repo.refresh = refresh
  assert.match(f.messages.at(-1).text, /코드는 저장했지만/)
  assert.ok(p.features.every((v) => v.status !== 'verified'))
  assert.equal(applied.fileChanges, undefined)
  await call('revert', { id: repo.view().applied.id })
  assert.deepEqual(pick(), before)
})
test('Q5-R7 · a condition excluded before the undo keeps no link to a file that is gone', async (t) => {
  const { call, f, repo } = await setup(t)
  cli.set({ answer: { reply: '변경할게요', edits } })
  const r = await call('ai', { mode: 'edit', text: '변경', feature: f.id, version: f.version })
  await call('apply', { diffKey: r.diffKey })
  await call('remove')
  await call('revert', { id: repo.view().applied.id })
  await call('restore', { id: f.id })
  assert.deepEqual(f.files, ['index.html'])
})
