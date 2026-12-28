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
  { kind: 'visible', number: 1, steps: [], ...trigger },
  { kind: 'visible', number: 2, steps: [trigger], key: '#pick', label: '머그컵 추천' },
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
  async ({ page, write, connect, read, cli, state, button, ipc }) => {
    write('index.html', source)
    await connect()
    assert.equal(await button('자동').getAttribute('aria-pressed'), 'true')
    const input = page.getByLabel('메시지', { exact: true })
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
      await input.fill(msg)
      await input.press('Enter')
      await page.locator('.talk .bubble').filter({ hasText: msg }).last().waitFor()
      await page.locator('.talk .busy').waitFor({ state: 'hidden' })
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
    await button('패스트 모드', bar).click()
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
    await page.locator('.chatDiff').waitFor()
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
    assert.equal((await ipc('boot')).example.steps.at(-1).key, '#today')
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
