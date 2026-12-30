import assert from 'node:assert/strict'
import { desktop } from './session.mjs'

// The counterexamples of the fifth quality round in the running app. Every page works when the
// condition is made. Each later version breaks what a person sees or can do, and only that.
const page = (body, style = '') =>
  '<!DOCTYPE html><html><head><meta charset="utf-8"><style>button{position:absolute;left:20px;top:80px;width:120px;height:40px}' +
  style +
  '</style></head><body><h1>적립</h1>' +
  body +
  '</body></html>'
const feature = (extra) => ({
  title: '적립하기',
  condition: '적립하기를 누르면 결과가 바뀐다.',
  check: '적립하기를 누르고 결과 확인',
  reason: '클릭 핸들러가 결과를 바꿉니다.',
  screen: 'V1',
  target: '',
  support: 'direct',
  evidence: 'S1',
  trace: 'T2',
  expect: [1],
  covers: [{ text: '적립하기를 누르면 결과가 바뀐다', assert: '1' }],
  missingUI: '',
  ...extra,
})
async function setup(ctx, html, extra) {
  const { write, cli, picker, click, page, project } = ctx
  write('index.html', html)
  cli.set({ answer: { goal: '적립', reply: '확인합니다.', scenes: [], features: [feature(extra)] } })
  await picker(project)
  await click('프로젝트 연결')
  await click('폴더 추가')
  await click('폴더 선택')
  await page.locator('.autoSummary').waitFor({ timeout: 24000 })
  const first = await now(ctx)
  assert.equal(first.status, 'verified', first.pendingReason || first.proof?.note)
}
// The app answers nothing else while it checks, so ask again until it has.
async function current({ state, page }) {
  const until = Date.now() + 25000
  for (;;) {
    const p = await state()
    if (p) return p
    if (Date.now() > until) throw Error('The app stayed busy')
    await page.waitForTimeout(100)
  }
}
const now = async (ctx) => (await current(ctx)).features[0]
// The app sees a changed file by itself. Wait for the verdict on this version of the page.
async function verdict(ctx, text) {
  const before = (await current(ctx)).automation.revision
  ctx.write('index.html', text)
  const until = Date.now() + 25000
  for (;;) {
    const p = await current(ctx)
    if (p.automation.revision && p.automation.revision !== before) return p.features[0]
    if (Date.now() > until) throw Error('The page was not checked again')
    await ctx.page.waitForTimeout(150)
  }
}
const add = 'document.querySelector("button").onclick=()=>{'
const points = (to, extra = '', style = '') =>
  page(
    '<button>적립하기</button><p id="points">0포인트</p>' +
      extra +
      '<script>' +
      add +
      'document.querySelector("#points").textContent="' +
      to +
      '포인트"}</script>',
    style,
  )

desktop(
  'quality5 · a button nobody can press fails its condition, and works again once it is free',
  async (ctx) => {
    await setup(ctx, points(100))
    const cover = '<div style="position:fixed;inset:0;background:#fff8"></div>'
    for (const [name, html] of [
      ['covered', points(100, cover)],
      ['no pointer events', points(100, '', 'button{pointer-events:none}')],
    ]) {
      const f = await verdict(ctx, html)
      assert.equal(f.status, 'failed', name + ' · ' + (f.pendingReason || f.proof?.note))
      assert.match(f.proof.note, /누를 수 없어요/)
      const free = await verdict(ctx, points(100, '<!-- ' + name + ' -->'))
      assert.equal(free.status, 'verified', free.pendingReason || free.proof?.note)
    }
    const partly =
      '<div style="position:absolute;left:20px;top:80px;width:50px;height:40px;background:#000"></div>'
    const f = await verdict(ctx, points(100, partly))
    assert.equal(f.status, 'verified', f.pendingReason || f.proof?.note)
  },
)
desktop('quality5 · the amount a condition states decides, below and above it', async (ctx) => {
  const condition = '적립하기를 누르면 포인트가 100 증가한다.'
  const total = (n) =>
    page(
      '<button>적립하기</button><output id="points" style="position:absolute;top:140px">300</output><script>' +
        add +
        'document.querySelector("#points").textContent="' +
        (300 + n) +
        '"}</script><!-- ' +
        n +
        ' -->',
    )
  await setup(ctx, total(100), {
    condition,
    covers: [{ text: '적립하기를 누르면 포인트가 100 증가한다', assert: '1' }],
  })
  for (const [n, status] of [
    [0, 'failed'],
    [1, 'failed'],
    [99, 'failed'],
    [101, 'failed'],
    [100, 'verified'],
  ]) {
    const f = await verdict(ctx, total(n))
    assert.equal(f.status, status, n + ' · ' + (f.pendingReason || f.proof?.note))
  }
})
desktop('quality5 · every row that should change has to, and it has to be that row', async (ctx) => {
  const rows = (...changed) =>
    page(
      '<button>적립하기</button><ul style="margin-top:120px"><li>대기</li><li>대기</li><li>대기</li></ul><script>' +
        add +
        'const li=document.querySelectorAll("li");for(const i of ' +
        JSON.stringify(changed) +
        ')li[i].textContent="적립됨"}</script>',
    )
  await setup(ctx, rows(0, 1, 2), { expect: [1, 2, 3] })
  for (const [changed, status] of [
    [[0], 'failed'],
    [[0, 1], 'failed'],
    [[1, 2], 'failed'],
    [[], 'failed'],
    [[0, 1, 2], 'verified'],
  ]) {
    const f = await verdict(ctx, rows(...changed))
    assert.equal(f.status, status, changed + ' · ' + (f.pendingReason || f.proof?.note))
  }
})
desktop('quality5 · the words on the screen count, not only the accessible name', async (ctx) => {
  const saved = (text) =>
    page(
      '<button>적립하기</button><p id="result" role="status" style="margin-top:120px"></p><script>' +
        add +
        'const el=document.querySelector("#result");el.setAttribute("aria-label","저장 완료");el.textContent="' +
        text +
        '"}</script>',
    )
  await setup(ctx, saved('저장 성공'))
  const f = await verdict(ctx, saved('저장 실패'))
  assert.equal(f.status, 'failed', f.pendingReason || f.proof?.note)
})
// The conversation makes and runs a check of its own.
const reply = (extra) => ({
  collection: 0,
  position: 0,
  target: 0,
  reply: '확인합니다.',
  title: '확인',
  plan: '확인합니다.',
  layout: { kind: 'button', label: '확인', detail: '', items: [], x: 10, y: 15, width: 18, height: 9 },
  criteria: [],
  design: {
    kind: 'section',
    summary: '확인',
    sections: [
      {
        title: '확인',
        description: '확인',
        format: 'list',
        items: [{ name: '확인', detail: '확인', tag: '확인' }],
      },
    ],
  },
  edits: [],
  tests: [],
  remaining: false,
  register: false,
  ...extra,
})
async function talk({ page, cli, state }, message, data) {
  cli.set({ answer: reply(data) })
  const input = page.getByLabel('메시지', { exact: true })
  await input.fill(message)
  await input.press('Enter')
  await page.locator('.talk .bubble').filter({ hasText: message }).last().waitFor()
  await page.locator('.talk .busy').waitFor({ state: 'hidden' })
  return state()
}
const seen = (number, step, key, label, condition) => ({
  kind: 'visible',
  number,
  steps: [step],
  key,
  label,
  covers: [condition],
})
desktop('quality5 · each condition keeps the scene it was checked on, in either order', async (ctx) => {
  const { write, connect, page: view } = ctx
  const shows = (id, text) => 'onclick="document.getElementById(\'' + id + '\').hidden=false">' + text
  write(
    'index.html',
    '<meta charset="utf-8"><h1>모임</h1><button id="yes" ' +
      shows('in', '참석') +
      '</button><button id="no" ' +
      shows('out', '불참') +
      '</button><p id="in" hidden>참석 인원</p><p id="out" hidden>불참 인원</p>',
  )
  await connect()
  const kinds = [
    ['참석', { key: '#yes', label: '참석' }, '#in', '참석 인원'],
    ['불참', { key: '#no', label: '불참' }, '#out', '불참 인원'],
  ].map(([title, step, key, label]) => {
    const condition = title + '을 누르면 ' + label + '이 표시된다'
    return { title, step, key, label, condition }
  })
  await talk(ctx, '조건을 등록해줘', {
    action: 'register',
    criteria: kinds.map(({ title, condition }) => ({ title, condition, check: '' })),
  })
  for (const order of [
    [0, 1],
    [1, 0],
  ]) {
    const p = await talk(ctx, order.join('') + ' 순서로 검증해줘', {
      action: 'verify',
      tests: order.map((i) => {
        const { step, key, label, condition } = kinds[i]
        return seen(i + 1, step, key, label, condition)
      }),
    })
    for (const [i, f] of p.features.entries()) {
      assert.equal(f.status, 'verified', f.title)
      assert.equal(f.chatReplay?.steps.at(-1).label, kinds[i].title, 'the scene of ' + f.title)
      assert.ok(f.chatReplay.example.nodes.some((n) => n.label === kinds[i].label))
    }
    await view.waitForTimeout(50)
  }
})
desktop(
  'quality5 · a conversation check reopens with another width or the data it read',
  async (ctx) => {
    const { write, connect, ipc, click, page: view } = ctx
    write('data/seoul.json', '{"text":"배송 가능"}')
    write(
      'index.html',
      '<meta charset="utf-8"><h1>배송</h1><button id="go">조회</button><p id="area">대기</p><script>const area="seoul";document.getElementById("go").onclick=()=>fetch("./data/"+area+".json").then(r=>r.json()).then(v=>{const p=document.createElement("p");p.id="result";p.textContent=v.text;document.body.append(p)})</script>',
    )
    await connect()
    const condition = '조회를 누르면 배송 가능이 표시된다'
    await talk(ctx, '조건을 등록해줘', {
      action: 'register',
      criteria: [{ title: '조회', condition, check: '' }],
    })
    const check = async (message) => {
      const tests = [seen(1, { key: '#go', label: '조회' }, '#result', '배송 가능', condition)]
      return (await talk(ctx, message, { action: 'verify', tests })).features[0].status
    }
    assert.equal(await check('검증해줘'), 'verified')
    write('data/seoul.json', '{"text":"배송 불가"}')
    const again = async (status, why) => {
      await click('변경 사항 분석')
      await view.waitForTimeout(400)
      assert.equal((await now(ctx)).status, status, why)
    }
    await again('stale', 'the data it read')
    assert.equal(await check('다시 검증해줘'), 'failed')
    write('data/seoul.json', '{"text":"배송 가능"}')
    await again('stale', 'the data changed once more')
    assert.equal(await check('한 번 더 검증해줘'), 'verified')
    write('unrelated.txt', '메모')
    await again('verified', 'a file it never read')
    await ipc('capture', { project: (await current(ctx)).id, width: 390 })
    assert.equal((await now(ctx)).status, 'stale', 'a width it was never checked at')
  },
)
// A page that starts with content, so its button is reached by scrolling.
const far = (gap, result, script) =>
  page(
    '<p id="points">0포인트</p><div style="height:' +
      gap +
      'px">안내</div><button id="go">적립하기</button>' +
      result +
      '<div style="height:900px"></div><script>' +
      add +
      script +
      '}</script>',
    'button{position:static!important}',
  )
desktop(
  'quality5 · a button below the fold is judged by both views, never by scrolling',
  async (ctx) => {
    const done = 'document.querySelector("#here").innerHTML="<h2 id=done>적립 완료</h2>"'
    const condition = '적립하기를 누르면 적립 완료가 표시된다.'
    await setup(ctx, far(900, '<div id="here"></div>', done), {
      condition,
      covers: [{ text: condition, assert: '1' }],
    })
    // The result was there all along and only scrolling shows it.
    const dead = await verdict(ctx, far(900, '<h2 id="done">적립 완료</h2>', ''))
    assert.notEqual(dead.status, 'verified')
    // A notice on top of the page pushes everything down.
    const top =
      'document.querySelector("#points").insertAdjacentHTML("beforebegin","<h2 id=done>적립 완료</h2>")'
    assert.equal((await verdict(ctx, far(900, '', top))).status, 'verified')
  },
)
desktop('quality5 · two results of one action are each proved by their own number', async (ctx) => {
  const cart = (count, sum) =>
    page(
      '<button>적립하기</button><p>수량 <output id="count">1</output></p><p>합계 <output id="sum">6,000원</output></p><script>' +
        add +
        `document.querySelector("#count").textContent="${count}";document.querySelector("#sum").textContent="${sum}"}</script>`,
    )
  const condition = '적립하기를 누르면 수량이 1 늘고 합계가 12,000원이 된다.'
  await setup(ctx, cart(2, '12,000원'), {
    condition,
    expect: [1, 2],
    covers: [
      { text: '합계가 12,000원이 된다', assert: '1' },
      { text: '적립하기를 누르면 수량이 1 늘고', assert: '2' },
    ],
  })
  assert.notEqual((await verdict(ctx, cart(2, '9,000원'))).status, 'verified')
  assert.notEqual((await verdict(ctx, cart(3, '12,000원'))).status, 'verified')
})
