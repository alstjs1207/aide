import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fixture, fakeCodex } from './fixtures.mjs'
import { analyze, projectFrom } from '../desktop/analyze.mjs'

// Imported after the substitute CLI is in the path, so that no real one is ever started.
let cli, sandbox, Projects, holds, agreementsFor
before(async () => {
  sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aide-now-')))
  cli = fakeCodex(sandbox)
  const original = process.env.PATH
  try {
    process.env.PATH = cli.env.PATH
    const { cliEnv } = await import('../desktop/providers.mjs')
    cliEnv.CODEX_HOME = cli.env.CODEX_HOME
    cliEnv.CLAUDE_CONFIG_DIR = cli.env.CLAUDE_CONFIG_DIR
    ;({ Projects } = await import('../desktop/projects.mjs'))
    ;({ holds } = await import('../desktop/chat.mjs'))
    ;({ agreementsFor } = await import('../desktop/agreements.mjs'))
  } finally {
    process.env.PATH = original
  }
})
after(() => sandbox && fs.rmSync(sandbox, { recursive: true, force: true }))

const answer = (edits, more) => ({
  action: 'implement',
  reply: '바꿀게요.',
  title: '문구 변경',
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
  hold: false,
  tests: [],
  requested: [{ number: 0, title: '기록 문구', condition: '버튼에 기록이라고 표시된다', check: '' }],
  ...more,
})
const rename = { file: 'index.html', find: '저장', replace: '기록' }
// A page that fails to load its script, as long as the text is in the file.
const broken = 'throw Error()'
async function setup(t) {
  const files = fixture(t)
  const data = files.file('data')
  fs.mkdirSync(data)
  files.write('app/index.html', '<button>저장</button>')
  const root = files.file('app')
  const p = projectFrom(root, await analyze(root))
  const meta = () => ({
    nodes: [],
    w: 800,
    h: 600,
    errors: files.read('app/index.html').includes(broken) ? ['Uncaught Error · index.html 1행'] : [],
  })
  const repo = new Projects(
    data,
    '',
    {
      async capture(p, s) {
        return (s.pic = { ...meta(), src: 'shot' })
      },
      probe: async () => meta(),
    },
    () => {},
  )
  p.goal = '확인'
  p.screens[0].pic = { ...meta(), src: 'first' }
  repo.p = p
  const say = (text) => {
    const f = p.features.find((v) => v.id === p.focus)
    const { diffKey } = repo.review(p.focus)
    return repo.request(
      'ai',
      { project: p.id, mode: 'chat', diffKey, text, feature: f?.id, version: f?.version },
      new AbortController().signal,
    )
  }
  const texts = () => p.features.flatMap((f) => f.messages.map((m) => m.text)).join('\n')
  return { ...files, p, repo, say, texts, page: () => files.read('app/index.html') }
}

test('a request to implement is saved and checked without a second approval, and can be undone', async (t) => {
  const { say, page, repo, texts } = await setup(t)
  cli.set({ answer: answer([rename]) })
  const r = await say('저장 버튼을 기록으로 바꿔줘')
  assert.equal(r.chatAction, 'applied')
  assert.equal(page(), '<button>기록</button>')
  assert.equal(repo.proposals.size, 0)
  assert.match(texts(), /요청한 변경을 저장했어요/)
  assert.doesNotMatch(texts(), /적용해줘/)
  await say('되돌려줘')
  assert.equal(page(), '<button>저장</button>')
})
test('asking to see the change first keeps the files, whatever the AI decided', async (t) => {
  for (const [text, hold] of [
    ['기록으로 바꾸는 변경안만 먼저 보여줘', false],
    ['기록으로 바꿔줘', true],
  ]) {
    const { say, page, repo } = await setup(t)
    cli.set({ answer: answer([rename], { hold }) })
    assert.equal((await say(text)).chatAction, 'implement')
    assert.equal(page(), '<button>저장</button>')
    assert.equal(repo.proposals.size, 1)
    await say('적용해줘')
    assert.equal(page(), '<button>기록</button>')
  }
  for (const text of ['아직 적용하지 말고 만들어줘', '적용하기 전에 보여줘', '코드만 보여줘'])
    assert.ok(holds(text), text)
  for (const text of [
    '저장하지 않고 닫으면 경고해줘',
    '할인을 적용하지 않은 금액도 표시해줘',
    '바로 구현해줘',
  ])
    assert.ok(!holds(text), text)
})
test('a change that cannot be placed is asked for once more, and a second failure is told', async (t) => {
  const { say, page, texts } = await setup(t)
  cli.set({ answer: answer([{ ...rename, find: '없는 문구' }]) })
  await say('기록으로 바꿔줘')
  assert.match(cli.last().raw, /\[앱 안내\].*한 곳으로 특정할 수 없어요/)
  assert.equal(page(), '<button>저장</button>')
  assert.match(texts(), /그대로 쓸 수 없어서 파일은 바꾸지 않았어요/)
  assert.doesNotMatch(texts(), /바꿀게요/)
})
test('an agreement reaches later conversations, and a new one takes its place', async (t) => {
  const { p, repo, say, texts } = await setup(t)
  const key = { text: '주문은 moa-orders-v1 키에 저장한다', replaces: [] }
  cli.set({
    answer: answer([rename], { agreements: [key, { text: 'token=abcdefgh12345678', replaces: [] }] }),
  })
  await say('기록으로 바꿔줘. 앞으로 주문은 moa-orders-v1에 저장해')
  assert.deepEqual(agreementsFor(p), [{ number: 1, text: key.text }])
  assert.match(texts(), /합의로 기억할게요/)
  await repo.request('thread', { project: p.id, action: 'new' })
  const next = { text: '주문은 moa-orders-v2 키에 저장한다', replaces: [1] }
  cli.set({ answer: answer([], { action: 'answer', agreements: [next] }) })
  await say('주문 키를 v2로 바꿔')
  assert.match(cli.last().raw, /moa-orders-v1 키에 저장한다/)
  assert.deepEqual(agreementsFor(p), [{ number: 1, text: next.text }])
})
test('a page the change broke is repaired once without being asked', async (t) => {
  const { say, page, texts } = await setup(t)
  const fix = { file: 'index.html', find: '<script>' + broken + '</script>', replace: '' }
  const bad = { ...rename, replace: '기록' }
  cli.set({
    answers: [
      answer([
        bad,
        { file: 'index.html', find: '</button>', replace: '</button><script>' + broken + '</script>' },
      ]),
      answer([fix], { requested: [] }),
    ],
  })
  await say('기록으로 바꿔줘')
  assert.equal(page(), '<button>기록</button>')
  assert.match(texts(), /코드 오류가 났어요.*[\s\S]*찾은 문제를 고쳐 저장했어요/)
  // Taking it back means the code before the request, not the broken step in between.
  await say('되돌려줘')
  assert.equal(page(), '<button>저장</button>')
})
test('one undo takes back a change and its own correction, but never an edit made in between', async (t) => {
  const { ChangeBook } = await import('../desktop/changes.mjs')
  for (const edited of [false, true]) {
    const { file, write, read } = fixture(t)
    fs.mkdirSync(file('book'))
    const p = { id: 'p', root: file('work'), features: [] }
    const book = new ChangeBook(file('book'))
    const f = { id: 'f', title: '문구', status: 'check', files: [] }
    const put = (before, after) => {
      const entry = book.remember(p.id, f, [{ file: 'a.js', before, after }], [], [], [], p.root)
      write('work/a.js', after)
      return entry
    }
    write('work/a.js', '1')
    const first = put('1', '2')
    const now = edited ? '2 직접 고침' : '2'
    write('work/a.js', now)
    const second = put(now, '3')
    book.join(p.id)
    book.revert(p, edited ? second.id : first.id)
    assert.equal(read('work/a.js'), edited ? now : '1')
  }
})
