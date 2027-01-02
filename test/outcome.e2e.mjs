import assert from 'node:assert/strict'
import { desktop } from './session.mjs'

const empty = { kind: 'none', label: '', detail: '', items: [], x: 0, y: 0, width: 0, height: 0 }
const design = { kind: 'section', summary: '', sections: [] }
const base = {
  collection: 0,
  position: 0,
  target: 0,
  title: '모델 버전',
  plan: '모델 이름에 버전을 함께 보여 준다',
  layout: empty,
  criteria: [],
  design,
  edits: [],
  tests: [],
  remaining: false,
  register: false,
}
const condition = '모델 목록에 Opus 5.6이 보인다'
const criteria = [{ title: '모델 버전 표시', condition, check: '모델 선택을 눌러 목록을 본다' }]
const close = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 0.004)

function helpers({ page, cli, changes, button, state }) {
  const input = page.getByLabel('메시지', { exact: true })
  return {
    input,
    pick: async (label) => {
      await button('영역 선택 ' + label).click()
      await button('대화에 추가').click()
    },
    send: async (text, answer, applied = []) => {
      cli.set({ answer: { ...base, reply: text + ' 응답', ...answer } })
      await changes(applied, async () => {
        await input.fill((await input.inputValue()) + text)
        await input.press('Enter')
        await page
          .locator('.talk .busy')
          .waitFor({ state: 'visible' })
          .catch(() => {})
        await page.locator('.talk .busy').waitFor({ state: 'hidden', timeout: 30000 })
      })
      return state()
    },
    marks: async () =>
      page
        .locator('.focused .outcomeMark')
        .evaluateAll((all) =>
          all.map((el) => ['left', 'top', 'width', 'height'].map((k) => parseFloat(el.style[k]) / 100)),
        ),
    label: (text) => page.locator('.focused .flabel small').filter({ hasText: text }).waitFor(),
    ready: () => page.locator('.focused .codeSurface[data-ready=true]').first().waitFor(),
  }
}

const menu = (name) =>
  `<meta charset="utf-8"><style>body{margin:0;height:100vh}#bar{position:absolute;right:40px;bottom:30px}</style>
<h1>대화</h1><div id="bar"><ul id="list" hidden><li>${name}</li></ul><button id="model" onclick="document.getElementById('list').hidden=false">모델 선택</button></div>`

desktop(
  'outcome · applying with a captured detail open keeps that detail on the canvas',
  async (ctx) => {
    const { write, connect, active, live, inPreview, finish, page } = ctx
    const { send, marks, ready } = helpers(ctx)
    write(
      'index.html',
      '<meta charset="utf-8"><h1>상품 목록</h1><button id="open" onclick="details.showModal()">상품 상세</button><dialog id="details"><fieldset><legend>기존 안내</legend></fieldset></dialog>',
    )
    await connect()
    await active()
    await live()
    await inPreview("document.getElementById('open').click()")
    await finish()
    await ready()
    const edits = [
      { file: 'index.html', find: '상품 목록', replace: '새 상품 목록' },
      { file: 'index.html', find: '기존 안내', replace: '방문 수령 안내' },
    ]
    const result = await send(
      '열어 둔 상품 상세에 방문 수령 안내를 표시해 줘',
      {
        action: 'implement',
        hold: false,
        criteria: [{ title: '방문 수령 안내', condition: '방문 수령 안내가 표시된다', check: '' }],
        edits,
        tests: [
          {
            kind: 'visible',
            number: 1,
            steps: [],
            key: 'legend',
            label: '방문 수령 안내',
            covers: ['방문 수령 안내가 표시된다'],
          },
        ],
      },
      edits,
    )
    await ready()
    await page
      .locator('.focused .flabel')
      .filter({ hasText: /구현한 화면|검증한 장면/ })
      .waitFor()
    assert.match(JSON.stringify(result.features[0].made.pic.nodes), /방문 수령 안내/)
    assert.deepEqual(result.features[0].made.steps, [
      { type: 'click', key: '#open', label: '상품 상세' },
    ])
    assert.equal(result.features[0].status, 'verified')
    assert.equal((await marks()).length >= 1 || !!result.features[0].chatReplay, true)
  },
)

desktop(
  'outcome · a sample search input is replayed in both the checker and the canvas',
  async (ctx) => {
    const { write, connect, active, page } = ctx
    const { send, ready } = helpers(ctx)
    write(
      'index.html',
      `<meta charset="utf-8"><h1>상품 목록</h1><input id="search" type="search" aria-label="상품 검색">
<output id="suggestion" hidden></output><script>const query=document.getElementById('search');
query.oninput=()=>{suggestion.hidden=query.value!=='의자';suggestion.textContent='상품 추천';};</script>`,
    )
    await connect()
    await active()
    const edits = [{ file: 'index.html', find: "'상품 추천'", replace: "'의자 추천'" }]
    const result = await send(
      '의자를 검색하면 의자 추천이 보이게 해줘',
      {
        action: 'implement',
        hold: false,
        criteria: [
          { title: '의자 추천', condition: '의자를 입력하면 의자 추천이 표시된다', check: '의자 추천' },
        ],
        edits,
        tests: [
          {
            kind: 'visible',
            number: 1,
            key: '#suggestion',
            label: '의자 추천',
            steps: [{ type: 'input', key: '#search', label: '상품 검색', value: '의자' }],
            covers: ['의자를 입력하면 의자 추천이 표시된다'],
          },
        ],
      },
      edits,
    )
    await ready()
    await page
      .locator('.focused .flabel')
      .filter({ hasText: /구현한 화면|검증한 장면/ })
      .waitFor()
    assert.match(JSON.stringify(result.features[0].made.pic.nodes), /의자 추천/)
    assert.equal(result.features[0].made.steps[0].type, 'input')
    assert.equal(result.features[0].status, 'verified')
  },
)

desktop('outcome · doctor catches an inert switch and a switch in the wrong order row', async (ctx) => {
  const { write, connect, active, read } = ctx
  const { send } = helpers(ctx)
  const onClick = `this.setAttribute('aria-pressed', this.textContent === '알림 꺼짐');this.textContent=this.textContent==='알림 꺼짐'?'알림 켜짐':'알림 꺼짐'`
  const switchButton = (handler) =>
    `<button id="alert" aria-pressed="false" onclick="${handler}">알림 꺼짐</button>`
  const html = (first, second) => `<meta charset="utf-8"><h1>주문</h1><ul>
<li data-order-id="ORDER-1">첫 주문 ${first}</li><li data-order-id="ORDER-2">둘째 주문 ${second}</li></ul>`
  write('index.html', html(switchButton(''), ''))
  await connect()
  await active()
  const tests = [
    {
      kind: 'toggle',
      number: 1,
      key: '#alert',
      label: '알림 꺼짐',
      within: { attribute: 'data-order-id', value: 'ORDER-1' },
      covers: ['알림 꺼짐을 누르면 알림 켜짐으로 전환되고 다시 누르면 복원된다'],
      steps: [
        { key: '#alert', label: '알림 꺼짐' },
        { key: '#alert', label: '알림 켜짐' },
      ],
    },
  ]
  const edits = [{ file: 'index.html', find: switchButton(''), replace: switchButton(onClick) }]
  const result = await send(
    '첫 주문의 알림 토글을 구현해 줘',
    {
      action: 'implement',
      hold: false,
      criteria: [
        {
          title: '주문 알림 토글',
          condition: '알림 꺼짐을 누르면 알림 켜짐으로 전환되고 다시 누르면 복원된다',
          check: '',
        },
      ],
      edits,
      tests,
    },
    edits,
  )
  const id = result.features[0].id
  assert.equal(result.features[0].status, 'verified')

  for (const [source, message] of [
    [html(switchButton(''), ''), /눌림 상태가 바뀌지 않았어요/],
    [html('', switchButton(onClick)), /지정한 영역에 없어 누를 수 없어요/],
  ]) {
    write('index.html', source)
    const check = await send('주문 알림 토글을 다시 검증해줘', { action: 'verify', tests })
    const feature = check.features.find((x) => x.id === id)
    assert.equal(feature.status, 'failed')
    assert.match(feature.proof.note, message)
    assert.equal(read('index.html'), source, 'running the check does not write the project')
  }
})

desktop('outcome · doctor checks the cart count and leaves reload persistence open', async (ctx) => {
  const { write, connect, active, page } = ctx
  const { send } = helpers(ctx)
  const html = (onClick) => `<meta charset="utf-8"><h1>상품</h1>
<button id="add" onclick="${onClick}">담기</button><output id="count">장바구니 0개</output>`
  const broken = html('')
  write('index.html', broken)
  await connect()
  await active()
  const shown = '담기를 누르면 장바구니 1개가 표시된다'
  const persisted = '새로고침 뒤에도 장바구니 1개가 유지된다'
  const tests = [
    {
      kind: 'visible',
      number: 1,
      key: '#count',
      label: '장바구니 1개',
      steps: [{ key: '#add', label: '담기' }],
      covers: [shown],
    },
  ]
  const edits = [
    {
      file: 'index.html',
      find: broken,
      replace: html("document.getElementById('count').textContent='장바구니 1개'"),
    },
  ]
  const result = await send(
    '담기를 고쳐 줘',
    {
      action: 'implement',
      hold: false,
      criteria: [{ title: '장바구니 담기', condition: shown + '. ' + persisted, check: '' }],
      edits,
      tests,
    },
    edits,
  )
  assert.equal(result.features[0].status, 'check')
  await page
    .getByText('남은 내용: ' + persisted, { exact: false })
    .first()
    .waitFor()

  write('index.html', broken)
  const check = await send('장바구니 담기를 다시 검증해줘', { action: 'verify', tests })
  assert.equal(check.features[0].status, 'failed')
  assert.match(check.features[0].proof.note, /표시되지 않음/)
})

desktop(
  'outcome · the picked button is the place, the proposal runs on the canvas and the applied screen replaces it',
  async (ctx) => {
    const { page, write, connect, active, screenshot, read } = ctx
    const { pick, send, marks, label, ready } = helpers(ctx)
    write('index.html', menu('Opus'))
    await connect()
    await active()
    const edits = [{ file: 'index.html', find: '<li>Opus</li>', replace: '<li>Opus 5.6</li>' }]
    await pick('모델 선택')
    const p = await send('버전도 보이게 구현해줘', { action: 'implement', criteria, edits })
    const f = p.features[0]
    const { pic } = p.screens[0]
    const button = pic.nodes.find((n) => n.key === '#model')
    const real = button.box.map((v, i) => v / (i % 2 ? pic.h : pic.w))
    assert.ok(close(f.box, real), 'the area is the button itself: ' + f.box + ' / ' + real)
    assert.equal(f.layout.near.side, 'on')
    // The change shows only in the open menu, so the canvas opens it. Nothing is saved yet.
    await label('변경안 적용 화면 · ‘모델 선택’ 누른 상태')
    await ready()
    assert.equal(await page.locator('.focused .hot.blank, .focused .sketch').count(), 0)
    assert.equal((await marks()).length, 1)
    assert.match(read('index.html'), /<li>Opus<\/li>/)
    await screenshot('outcome-proposal')
    const after = await send('적용해줘', {}, edits)
    assert.notEqual(after.features[0].status, 'build')
    await label('구현한 화면 · ‘모델 선택’ 누른 상태')
    await ready()
    assert.equal(await page.locator('.focused .hot.blank, .focused .sketch').count(), 0)
    assert.equal((await marks()).length, 1)
    await screenshot('outcome-applied')
    await ctx.button('목표 시안').click()
    await ready()
    assert.equal(await page.locator('.focused .hot.blank, .focused .sketch').count(), 0)
    // The scene belongs to exactly this code. Another edit takes it down.
    write('index.html', read('index.html').replace('대화', '새 대화'))
    await ctx.ipc('scan', { project: after.id, capture: true })
    await page.reload()
    await active()
    assert.equal(await page.getByText('구현한 화면').count(), 0)
  },
)

desktop(
  'outcome · a React project shows a new component from a file that does not exist yet',
  async (ctx) => {
    const { page, write, connect, active, state, screenshot, file, project } = ctx
    const { pick, send, marks, label, ready } = helpers(ctx)
    const fs = await import('node:fs')
    const path = await import('node:path')
    for (const name of ['react', 'react-dom', 'scheduler'])
      fs.cpSync(path.resolve('node_modules', name), path.join(project, 'node_modules', name), {
        recursive: true,
      })
    write('package.json', JSON.stringify({ dependencies: { react: '1', 'react-dom': '1', vite: '1' } }))
    write('index.html', '<div id="root"></div><script type="module" src="/src/main.jsx"></script>')
    write(
      'src/main.jsx',
      `import { createRoot } from 'react-dom/client'\ncreateRoot(document.getElementById('root')).render(<main><h1>설정</h1><button id="save">저장하기</button></main>)\n`,
    )
    await connect()
    await ctx.click('현재 화면 새로고침')
    await active()
    await pick('저장하기')
    const edits = [
      {
        file: 'src/Reset.jsx',
        find: '',
        replace: 'export const Reset = () => <button id="reset">되돌리기</button>\n',
      },
      {
        file: 'src/main.jsx',
        find: 'import { createRoot }',
        replace: "import { Reset } from './Reset'\nimport { createRoot }",
      },
      { file: 'src/main.jsx', find: '저장하기</button>', replace: '저장하기</button><Reset />' },
    ]
    const p = await send('오른쪽에 되돌리기 버튼 만들어줘', {
      action: 'implement',
      anchor: { element: -1, side: 'right' },
      layout: { ...empty, kind: 'button', label: '되돌리기' },
      criteria: [
        { title: '되돌리기', condition: '저장하기 오른쪽에 되돌리기 버튼이 보인다', check: '' },
      ],
      edits,
    })
    const { pic } = p.screens[0]
    const save = pic.nodes.find((n) => n.key === '#save').box
    const [x, y] = p.features[0].box
    assert.ok(x * pic.w >= save[0] + save[2] && x * pic.w < save[0] + save[2] + 12)
    assert.ok(Math.abs(y * pic.h - save[1]) < 12)
    await label('변경안 적용 화면')
    await ready()
    const [mark] = await marks()
    assert.ok(mark[0] * pic.w >= save[0] + save[2] - 1, 'the mark is on the new button')
    assert.equal(fs.existsSync(file('src/Reset.jsx')), false)
    await screenshot('outcome-react')
    await send('적용해줘', {}, edits)
    await ready()
    const done = await state()
    const reset = done.screens[0].pic.nodes.find((n) => n.key === '#reset')
    assert.ok(
      close(
        done.features[0].box,
        reset.box.map((v, i) => v / (i % 2 ? pic.h : pic.w)),
      ),
    )
    assert.equal(await page.locator('.focused .sketch').count(), 0)
  },
)

desktop('outcome · a proposal that cannot be built says so and keeps the page', async (ctx) => {
  const { write, connect, active, page } = ctx
  const { send, label } = helpers(ctx)
  write('index.html', '<meta charset="utf-8"><h1>상점</h1>')
  await connect()
  await active()
  await send('빈 화면으로 바꿔줘', {
    action: 'implement',
    criteria,
    edits: [{ file: 'index.html', find: '<h1>상점</h1>', replace: '<!-- 없음 -->' }],
  })
  await label('변경안 화면을 그리지 못함')
  // Nobody said where it belongs, so no area is made up.
  assert.equal(await page.locator('.focused .hot.blank').count(), 0)
})

desktop(
  'outcome · an open proposal survives looking elsewhere and is applied from there',
  async (ctx) => {
    const { page, write, connect, active, state, read, ipc, button } = ctx
    const { send, marks, label, ready, input } = helpers(ctx)
    write('index.html', menu('Opus') + '<a href="/other.html">다른 화면</a>')
    write('other.html', '<meta charset="utf-8"><h1>다른 화면</h1>')
    await connect()
    await active()
    const edits = [{ file: 'index.html', find: '<h1>대화</h1>', replace: '<h1>새 대화</h1>' }]
    // The answer names an element, and following that link selects the page, not the condition.
    const p = await send('제목 바꿔줘', {
      action: 'implement',
      criteria,
      edits,
      reply: '[[S1.1|대화 제목]]을 바꾸는 변경안이에요.',
    })
    const id = p.focus
    assert.ok(id)
    await label('변경안 적용 화면')
    await page
      .locator('.talk')
      .getByRole('button', { name: /대화 제목/ })
      .first()
      .click()
    await page.waitForFunction(async () => !(await window.aide.request('boot')).p.focus)
    await label('변경안 적용 화면')
    await ready()
    assert.equal((await marks()).length, 1)
    assert.equal(await input.getAttribute('placeholder'), '변경안 적용하고 검증해 줘')
    // Another page shows itself, and the proposal still waits in the chat.
    const other = p.screens.find((s) => s.file === 'other.html')
    assert.ok(other, 'the second page is known')
    await page.locator('.navrow').filter({ hasText: other.title }).first().click()
    await page.locator('.focused .flabel').filter({ hasText: other.title }).waitFor()
    assert.equal(await page.locator('.focused .outcomeState').count(), 0)
    await page.getByPlaceholder('변경안 적용하고 검증해 줘').waitFor()
    assert.match(read('index.html'), /<h1>대화</)
    await send('적용해줘', {}, edits)
    const done = await state()
    assert.match(read('index.html'), /<h1>새 대화</)
    assert.deepEqual([done.focus, done.selected], [id, p.selected])
    assert.equal(await page.getByText('적용할 변경안이 없어요').count(), 0)
    assert.equal((await ipc('boot')).fileChanges, undefined)
    assert.equal(await page.getByText('달라진 요소를 찾지 못했어요').count(), 0)
    assert.equal(await button('목표 시안').count(), 1)
  },
)

desktop('outcome · applying a change nobody can see on the canvas says why', async (ctx) => {
  const { page, write, connect, active, state, ipc } = ctx
  const { send, label } = helpers(ctx)
  write('index.html', menu('Opus'))
  await connect()
  await active()
  const edits = [{ file: 'index.html', find: '<h1>대화</h1>', replace: '<h1>대화</h1><!-- 계정 -->' }]
  const p = await send('계정 이름 보여줘', { action: 'implement', criteria, edits })
  await label('변경안 적용 화면 · 달라진 요소를 찾지 못함')
  // Dropping it works from the page as well, and leaves the file alone.
  await ipc('select', { project: p.id, screen: p.selected })
  await page.reload()
  await active()
  await send('취소해줘', { action: 'cancel' })
  assert.equal((await ipc('boot')).fileChanges, undefined)
  await ipc('select', { project: p.id, screen: p.selected, focus: p.focus })
  await page.reload()
  await active()
  await send('다시 만들어줘', { action: 'implement', edits })
  await send('적용해줘', {}, edits)
  const f = (await state()).features.find((v) => v.id === p.focus)
  assert.match(f.messages.at(-1).text, /캔버스 화면에서는 달라진 요소를 찾지 못했어요/)
  await page.locator('.talk').getByText('달라진 요소를 찾지 못했어요').first().waitFor()
})
