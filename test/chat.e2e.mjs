import assert from 'node:assert/strict'
import { desktop } from './session.mjs'
const layout = {
  kind: 'button',
  label: '오늘의 상품',
  detail: '',
  items: [],
  x: 10,
  y: 15,
  width: 18,
  height: 9,
}
const criteria = [
  { title: '추천 버튼', condition: '오늘의 상품 버튼이 보인다', check: '오늘의 상품 표시' },
  {
    title: '추천 문구',
    condition: '오늘의 상품을 누르면 머그컵 추천 표시',
    check: '클릭 후 머그컵 추천',
  },
]
const design = {
  kind: 'section',
  summary: '추천',
  sections: [
    {
      title: '오늘의 상품',
      description: '한 가지 추천',
      format: 'list',
      items: [{ name: '머그컵 추천', detail: '첫 추천', tag: '상품' }],
    },
  ],
}
const trigger = { key: '#today', label: '오늘의 상품' }
const tests = [
  { kind: 'visible', number: 1, steps: [], ...trigger, covers: ['오늘의 상품 버튼이 보인다'] },
  {
    kind: 'visible',
    number: 2,
    steps: [trigger],
    key: '#pick',
    label: '머그컵 추천',
    covers: ['오늘의 상품을 누르면 머그컵 추천 표시'],
  },
]
const source = '<meta charset="utf-8"><h1>작은 상점</h1>'
const edits = [
  {
    file: 'index.html',
    find: '</h1>',
    replace:
      '</h1><button id="today" onclick="document.getElementById(\'pick\').hidden=false">오늘의 상품</button><output id="pick" hidden>머그컵 추천</output>',
  },
]
desktop(
  'automatic chat · move, plan, register, prototype, explicit diff approval and real replay',
  async ({ page, write, connect, read, cli, state, button, ipc, changes }) => {
    write('index.html', source)
    await connect()
    assert.equal(await button('자동').getAttribute('aria-pressed'), 'true')
    const input = page.getByLabel('메시지', { exact: true })
    let proposed = []
    async function send(action, msg, data = {}) {
      cli.set({
        answer: {
          action,
          collection: 0,
          position: 0,
          target: 0,
          reply: msg + ' 응답',
          title: '오늘의 상품',
          plan: '추천 제공',
          layout,
          criteria: [],
          design,
          edits: [],
          tests: [],
          remaining: false,
          register: false,
          ...data,
        },
      })
      // Only the message that applies a proposal may change the project, and only as proposed.
      if (data?.edits?.length) proposed = data.edits
      await changes(/^(?:변경안 )?적용(?:해줘|하고)/.test(msg) ? proposed : [], async () => {
        await input.fill(msg)
        await input.press('Enter')
        await page.locator('.talk .bubble').filter({ hasText: msg }).last().waitFor()
        await page.locator('.talk .busy').waitFor({ state: 'hidden' })
      })
      return state()
    }
    function promptContext(raw) {
      const lines = raw.split('\n')
      return JSON.parse(lines[lines.indexOf('사용자 요청') - 1])
    }
    const bar = page.locator('.chatModels')
    const switchTo = async (name) => {
      await button(name, bar).click()
      await bar.locator('.chatServices [aria-pressed=true]').filter({ hasText: name }).waitFor()
    }
    const fast = bar.locator('.fastMode[aria-pressed=true]')
    // What it costs is said once, before it is on.
    await button('패스트 모드', bar).click()
    await bar.locator('.modelMenu').filter({ hasText: '사용량이 늘 수 있어요' }).waitFor()
    assert.equal(await fast.count(), 0)
    await button('패스트 모드 켜기', bar).click()
    await fast.waitFor()
    await button('캔버스 이동').click()
    await send('propose', '추천 추가하자')
    assert.ok(cli.last().args.includes('service_tier="fast"'))
    // The next request waits dimmed in the empty box. Tab writes it, and nothing is sent.
    const hint = page.locator('.composer .tabHint')
    const offer = async (line, more) => {
      assert.equal(await input.getAttribute('placeholder'), line)
      assert.equal((await hint.innerText()).replace(/\s+/g, ' '), 'Tab 입력')
      await input.press('Tab')
      assert.equal(await input.inputValue(), line)
      assert.equal(await hint.count(), more ? 1 : 0)
    }
    assert.equal(await page.locator('.nextSteps').count(), 0)
    await offer('여기 좋아. 기획과 완료 조건을 정리해 줘', false)
    assert.equal(await page.locator('.talk .bubble').count(), 1)
    await input.fill('')
    const region = page.locator('.chatRegion')
    const heading = button('영역 선택 작은 상점')
    await heading.click()
    await button('대화에 추가').click()
    await page.locator('.mentionLayer mark').filter({ hasText: '@작은 상점' }).waitFor()
    assert.equal(await page.locator('.chiprow').count(), 0)
    assert.equal((await state()).screens[0].chatDraft.title, '오늘의 상품')
    await region.click()
    await input.fill('')
    await page.locator('.chatRegion').waitFor()
    await region.press('ArrowRight')
    await page.waitForFunction(() => parseFloat(document.querySelector('.chatRegion').style.left) > 10)
    const p = await send('move', '조금 오른쪽', { layout: { ...layout, x: 32 } })
    assert.equal(p.screens[0].chatDraft.box[0], 0.32)
    const plan = await send('plan', '여기서 기획', { criteria })
    assert.equal(plan.features.length, 0)
    await offer('완료 조건을 등록하고 이대로 구현해 줘', true)
    assert.equal((await hint.innerText()).replace(/\s+/g, ' '), 'Tab 다른 제안')
    await input.press('Tab')
    assert.equal(await input.inputValue(), '완료 조건만 등록해 줘')
    assert.equal(await hint.count(), 0)
    // After the last one Tab leaves the box as it does anywhere else.
    await input.press('Tab')
    assert.equal(await input.evaluate((e) => e === document.activeElement), false)
    assert.equal((await state()).features.length, 0)
    await input.fill('')
    assert.ok(cli.last().args.includes('service_tier="fast"'))
    await switchTo('Claude')
    assert.equal(await bar.locator('.fastMode').count(), 0)
    await send('design', '시안만 만들어줘', { criteria })
    const last = cli.last()
    assert.ok(last.args.includes('--print'))
    assert.ok(!last.args.includes('--config'))
    const context = promptContext(last.raw)
    assert.deepEqual(context.draft, plan.screens[0].chatDraft)
    assert.deepEqual(context.draft.criteria, criteria)
    assert.deepEqual(
      context.conversation,
      plan.screens[0].messages.map(({ who, text }) => ({ who, text })),
    )
    await page.locator('.prototype').waitFor()
    const registered = await send('register', '조건 등록', { criteria })
    assert.equal(await page.locator('.talk .bubble').count(), 5)
    assert.equal(registered.features.length, 2)
    assert.equal(registered.features[0].box[0], 0.32)
    assert.ok(registered.features[0].prototype)
    assert.equal(registered.screens[0].chatDraft, undefined)
    await switchTo('Codex')
    await fast.waitFor()
    await fast.click()
    await bar.locator('.fastMode[aria-pressed=false]').waitFor()
    const before = await send('implement', '구현까지', { tests, edits })
    assert.ok(!cli.last().args.includes('service_tier="fast"'))
    const continued = promptContext(cli.last().raw)
    assert.equal(continued.current.plan, '추천 제공')
    assert.deepEqual(continued.current.prototype, registered.features[0].prototype)
    // The conditions it touches are listed. The code and a button for the review are not.
    await page.getByRole('region', { name: '요청한 내용과 확인 방법' }).waitFor()
    assert.equal(await page.locator('.talk pre').count(), 0)
    assert.equal(await page.getByRole('button', { name: /변경안 검토/ }).count(), 0)
    assert.equal(read('index.html'), source)
    const f = before.features[0]
    assert.match(
      (
        await ipc('ai', {
          mode: 'chat',
          feature: f.id,
          version: f.version,
          text: '적용해줘',
          project: before.id,
          diffKey: 'stale',
        })
      ).error,
      /다시 요청/,
    )
    await send('answer', '적용하지 마. 어떤 코드야?')
    assert.equal(read('index.html'), source)
    const applied = await send('answer', '변경안 적용하고 검증해줘')
    assert.match(read('index.html'), /id="today"/)
    assert.deepEqual(
      applied.features.map((v) => v.status),
      ['verified', 'verified'],
    )
    assert.match(applied.features[1].proof.note, /클릭/)
    // The replay belongs to the condition it showed, not to every condition of the request.
    const seen = await ipc('select', {
      project: applied.id,
      screen: applied.selected,
      focus: applied.features[1].id,
    })
    assert.equal(seen.example.steps.at(-1).key, '#today')
    await ipc('select', { project: applied.id, screen: applied.selected, focus: applied.focus })
    assert.ok(applied.features[1].files.includes('index.html'))
    const again = await send('verify', '다시 검사해줘', { tests })
    assert.equal(again.features[1].proof.pass, true)
    assert.ok(again.features[1].proof.version > applied.features[1].proof.version)
  },
)
desktop(
  'chat · picked elements stand inside the sentence being written and go out with it',
  async ({ page, write, connect, cli, state, button }) => {
    write(
      'index.html',
      '<meta charset="utf-8"><h1>작은 상점</h1><button id="buy">구매</button><p id="note">무료 배송</p>' +
        Array.from({ length: 6 }, (_, i) => '<p>항목 ' + (i + 1) + '</p>').join(''),
    )
    await connect()
    const input = page.getByLabel('메시지', { exact: true })
    const named = page.locator('.mentionLayer mark')
    const marks = page.locator('.frame.focused .highlight.picked')
    const caret = () =>
      input.evaluate((el) => [el.selectionStart, el.selectionEnd, document.activeElement === el])
    await button('영역 선택 구매').click()
    await button('대화에 추가').click()
    await named.filter({ hasText: '@구매' }).waitFor()
    assert.equal(await input.inputValue(), '@구매 ')
    assert.deepEqual(await caret(), [4, 4, true])
    assert.equal(await page.locator('.chiprow').count(), 0)
    await button('대화에 추가됨').waitFor()
    // Typing goes on behind the element. Shift puts the next one where the caret is.
    await page.keyboard.type('버튼과 ')
    await button('영역 선택 무료 배송').click({ modifiers: ['Shift'] })
    await named.filter({ hasText: '@무료 배송' }).waitFor()
    await page.keyboard.type('문구를 맞춰줘')
    assert.equal(await input.inputValue(), '@구매 버튼과 @무료 배송 문구를 맞춰줘')
    assert.deepEqual(await named.allInnerTexts(), ['@구매', '@무료 배송'])
    // The tint sits exactly under the name in the box.
    const [tint, field] = await Promise.all([named.first().boundingBox(), input.boundingBox()])
    assert.ok(Math.abs(tint.x - field.x) < 1.5 && Math.abs(tint.y - field.y) < 4)
    // Both stay outlined on the canvas. Picking one again adds nothing.
    assert.equal(await marks.count(), 1)
    await button('영역 선택 구매').click({ modifiers: ['Shift'] })
    assert.equal(await input.inputValue(), '@구매 버튼과 @무료 배송 문구를 맞춰줘')
    assert.deepEqual(await caret(), [3, 3, true])
    // An element can go in the middle, and there is no count to run into.
    await input.press('End')
    await page.keyboard.type(' 그리고 ')
    for (let i = 1; i <= 6; i++) await button('영역 선택 항목 ' + i).click({ modifiers: ['Shift'] })
    await named.filter({ hasText: '@항목 6' }).waitFor()
    assert.equal(await named.count(), 8)
    // One Backspace behind a name takes the whole element out and its outline with it.
    await input.press('Backspace')
    await input.press('Backspace')
    assert.equal(await named.count(), 7)
    assert.doesNotMatch(await input.inputValue(), /항목 6/)
    for (let i = 0; i < 5; i++) {
      await input.press('Backspace')
      await input.press('Backspace')
    }
    assert.equal(await named.count(), 2)
    assert.equal(await input.inputValue(), '@구매 버튼과 @무료 배송 문구를 맞춰줘 그리고 ')
    // A name the user breaks is ordinary text again.
    await input.fill('@구매 버튼과 @무료 배송 문구를 맞춰줘 그리고 @작은')
    assert.equal(await named.count(), 2)
    cli.set({
      answer: {
        action: 'answer',
        collection: 0,
        position: 0,
        target: 0,
        reply: '두 요소를 함께 봤어요',
        title: '',
        plan: '',
        layout,
        criteria: [],
        design,
        edits: [],
        tests: [],
        remaining: false,
        register: false,
      },
    })
    const asked = '@구매 버튼과 @무료 배송 문구를 맞춰줘 그리고 @작은'
    await input.press('Enter')
    await page.locator('.talk .bubble').filter({ hasText: asked }).waitFor()
    await page.locator('.talk .busy').waitFor({ state: 'hidden' })
    const lines = cli.last().raw.split('\n')
    assert.equal(lines.at(-1), asked)
    const context = JSON.parse(lines[lines.indexOf('사용자 요청') - 1])
    assert.deepEqual(
      context.selections.map((x) => [x.number, x.mention, x.element, x.box.length]),
      [
        [1, '@구매', '#buy 구매', 4],
        [2, '@무료 배송', '#note 무료 배송', 4],
      ],
    )
    assert.equal(context.selection, undefined)
    const sent = (await state()).screens[0].messages[0]
    assert.equal(sent.selection, '#buy 구매 · #note 무료 배송')
    assert.equal(await input.inputValue(), '')
    assert.equal(await named.count(), 0)
    assert.equal(await marks.count(), 0)
  },
)
desktop(
  'chat · each thing asked for gets its own verdict after the change is applied',
  async ({ page, write, connect, cli, state, button, text, changes }) => {
    write(
      'index.html',
      '<meta charset="utf-8"><h1>작은 상점</h1><button id="open" onclick="document.getElementById(\'card\').hidden=false">기록 열기</button><p id="card" hidden>기록 카드</p>',
    )
    await connect()
    const input = page.getByLabel('메시지', { exact: true })
    let proposed = []
    const send = async (msg, data) => {
      if (data)
        cli.set({
          answer: {
            collection: 0,
            position: 0,
            target: 0,
            reply: msg + ' 응답',
            title: '기록 카드',
            plan: '기록 제공',
            layout,
            criteria: [],
            design,
            edits: [],
            tests: [],
            remaining: false,
            register: false,
            ...data,
          },
        })
      // Only the message that applies a proposal may change the project, and only as proposed.
      if (data?.edits?.length) proposed = data.edits
      await changes(/^(?:변경안 )?적용(?:해줘|하고)/.test(msg) ? proposed : [], async () => {
        await input.fill(msg)
        await input.press('Enter')
        await page.locator('.talk .bubble').filter({ hasText: msg }).last().waitFor()
        await page.locator('.talk .busy').waitFor({ state: 'hidden' })
      })
      return state()
    }
    const open = { key: '#open', label: '기록 열기' }
    const card = { title: '기록 카드', condition: '기록 열기를 누르면 기록 카드가 표시된다', check: '' }
    await send('기록 조건 등록', { action: 'register', criteria: [card] })
    await send('카드에 도달 단계와 봉지 수, 배경 음악을 넣어줘', {
      action: 'implement',
      edits: [
        {
          file: 'index.html',
          find: '기록 카드</p>',
          replace: '기록 카드</p><p id="bags" hidden>봉지 3개</p>',
        },
        {
          file: 'index.html',
          find: '.hidden=false"',
          replace: ".hidden=false;document.getElementById('stage').hidden=false\"",
        },
        {
          file: 'index.html',
          find: '<p id="bags"',
          replace: '<p id="stage" hidden>도달 2단계</p><p id="bags"',
        },
      ],
      requested: [
        {
          number: 1,
          title: '도달 단계',
          condition: '기록 열기를 누르면 도달 2단계가 표시된다',
          check: '',
        },
        { number: 0, title: '봉지 수', condition: '기록 열기를 누르면 봉지 3개가 표시된다', check: '' },
        {
          number: 0,
          title: '배경 음악',
          condition: '기록 카드에서 음악이 재생된다',
          check: '소리를 듣는다',
        },
      ],
      tests: [
        {
          kind: 'visible',
          number: 1,
          steps: [open],
          key: '#card',
          label: '기록 카드',
          covers: [card.condition],
        },
        {
          kind: 'visible',
          number: -1,
          steps: [open],
          key: '#stage',
          label: '도달 2단계',
          covers: ['기록 열기를 누르면 도달 2단계가 표시된다'],
        },
        {
          kind: 'visible',
          number: -2,
          steps: [open],
          key: '#bags',
          label: '봉지 3개',
          covers: ['기록 열기를 누르면 봉지 3개가 표시된다'],
        },
      ],
    })
    const review = page.getByLabel('요청한 내용과 확인 방법')
    await review.getByText('요청한 내용 3개').waitFor()
    assert.equal(await review.getByText('적용한 뒤 화면에서 확인해요.').count(), 2)
    assert.equal(await review.getByText('확인 필요로 남겨요').count(), 1)
    const p = await send('적용해줘')
    assert.deepEqual(
      p.features.map((f) => [f.title, f.status]),
      [
        ['기록 카드', 'verified'],
        ['도달 단계', 'verified'],
        ['봉지 수', 'failed'],
        ['배경 음악', 'check'],
      ],
    )
    const told = p.features[0].messages.at(-1).text
    assert.match(told, /통과 2 · 실패 1 · 확인 필요 1/)
    assert.match(told, /✓ 도달 단계 · 통과 · 「기록 열기」 클릭 → #stage 「도달 2단계」 표시 확인/)
    assert.match(told, /× 봉지 수 · 실패 · .*봉지 3개.*표시되지 않음/)
    assert.match(told, /\? 배경 음악 · 확인 필요 · /)
    assert.match(told, /함께 검사한 기존 조건\n✓ 기록 카드 · /)
    // New wording is checked by what it says now.
    const f = p.features[0]
    const after = '기록 열기를 누르면 최고 기록이 표시된다'
    await send('카드 이름을 최고 기록으로 바꿔줘', {
      action: 'implement',
      edits: [{ file: 'index.html', find: '기록 카드</p>', replace: '최고 기록</p>' }],
      revisions: [{ number: 1, condition: after, check: '' }],
      requested: [{ number: 1, title: '카드 이름 변경', condition: after, check: '' }],
      tests: [
        {
          kind: 'visible',
          number: -1,
          steps: [open],
          key: '#card',
          label: '최고 기록',
          covers: [after],
        },
      ],
    })
    const renamed = await send('적용해줘')
    assert.equal(renamed.features.length, 4)
    assert.equal(renamed.features[0].condition, after)
    assert.equal(renamed.features[0].status, 'verified')
    assert.match(renamed.features[0].messages.at(-1).text, /✓ 카드 이름 변경 · 통과 · .*최고 기록/)
    assert.equal(renamed.focus, f.id)
    // Settling a condition later shows what that later check looked at.
    await text('.chatPending summary', '확인이 필요한 조건 1개')
    await page.locator('.chatPending summary', { hasText: '확인이 필요한 조건 1개' }).click()
    await button('1. 배경 음악 확인 방법 · 소리를 듣는다').click()
    assert.equal((await state()).focus, p.features[3].id)
  },
)
