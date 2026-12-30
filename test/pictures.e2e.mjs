import assert from 'node:assert/strict'
import { desktop } from './session.mjs'
import { faintTexts, focusStops } from './contrast.mjs'

const card = `export function drawCard(stage) {
  const canvas = document.createElement('canvas')
  canvas.width = 320
  canvas.height = 200
  const context = canvas.getContext('2d')
  context.fillStyle = '#204060'
  context.fillRect(0, 0, 320, 200)
  context.fillStyle = '#ffffff'
  context.font = '32px sans-serif'
  context.fillText('기록 카드', 20, 60)
  return canvas
}
`
const suite = `import test from 'node:test'
import assert from 'node:assert/strict'
import { label } from './card.mjs'
test('도달 단계 문구', () => {
  assert.equal(label(2), '2단계')
})
`
const condition = '카드에 도달 단계를 표시하고 배경은 그대로 유지한다'
desktop(
  'result pictures · a test that proves one part leaves the rest to a picture the user judges',
  async (ctx) => {
    const { page, write, connect, cli, state, button, changes } = ctx
    write(
      'index.html',
      '<meta charset="utf-8"><h1>기록</h1><script type="module" src="main.js"></script>',
    )
    write('main.js', "import { drawCard } from './card.mjs'\ndocument.body.append(drawCard(1))\n")
    write('card.mjs', card)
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
            title: '도달 단계',
            plan: '',
            layout: {
              kind: 'button',
              label: '',
              detail: '',
              items: [],
              x: 0,
              y: 0,
              width: 0,
              height: 0,
            },
            criteria: [],
            design: { kind: 'section', summary: '', sections: [] },
            edits: [],
            tests: [],
            remaining: false,
            register: false,
            action: 'implement',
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
    await send('카드에 도달 단계를 표시해줘', {
      edits: [
        {
          file: 'card.mjs',
          find: "  context.fillText('기록 카드', 20, 60)\n",
          replace:
            "  context.fillText('기록 카드', 20, 60)\n  context.fillText(label(stage), 20, 120)\n",
        },
        {
          file: 'card.mjs',
          find: 'export function drawCard',
          replace: "export const label = (stage) => stage + '단계'\nexport function drawCard",
        },
        { file: 'card.test.mjs', find: '', replace: suite },
      ],
      requested: [{ number: 0, title: '도달 단계', condition, check: '카드를 본다' }],
      units: [
        {
          number: -1,
          file: 'card.test.mjs',
          name: '도달 단계 문구',
          covers: [
            { text: '도달 단계를 표시', assert: "assert.equal(label(2), '2단계')" },
            { text: '배경은 그대로 유지', assert: "assert.equal(label(2), '2단계')" },
          ],
        },
      ],
      pictures: [
        {
          numbers: [-1],
          code: "import { drawCard } from './card.mjs'\nexport default () => drawCard(2)",
        },
      ],
    })
    const review = page.getByLabel('요청한 내용과 확인 방법')
    await review.getByText('요청한 내용 1개').waitFor()
    const p = await send('적용해줘')
    const f = p.features.find((x) => x.condition === condition)
    // The test passed, but nothing looked at the background.
    assert.equal(f.status, 'check')
    const told = [...p.features, ...p.screens].flatMap((x) => x.messages || []).findLast((m) => m.shown)
    assert.match(told.text, /\? 도달 단계 · 확인 필요 · .*남은 내용: .*배경/)
    assert.equal(told.shown.length, 1)
    const { before, after, same } = told.shown[0]
    assert.ok(before.src !== after.src && !same && after.width === 320 && after.height === 200)
    const shown = page.getByLabel('결과 그림', { exact: true })
    assert.equal(await shown.locator('img').count(), 2)
    // Both pictures really load in the window.
    await page.waitForFunction(() =>
      [...document.querySelectorAll('.resultPictures img')].every((x) => x.naturalWidth === 320),
    )
    await shown.getByRole('button', { name: /적용 후 그림 크게 보기/ }).click()
    await page.locator('dialog .largePicture').waitFor()
    await button('닫기', page.locator('dialog')).click()
    assert.deepEqual((await faintTexts(page)).rows, [])
    const stops = await focusStops(ctx, {
      start: button('통과로 기록', shown),
      within: '.inspector',
      limit: 12,
    })
    assert.deepEqual(stops.weak, [])
    // The keyboard gets from the message to the answer without passing the whole conversation.
    await input.focus()
    let presses = 0
    const at = () => page.evaluate(() => document.activeElement.textContent)
    while (!(await at()).includes('결과 그림 확인')) {
      assert.ok(++presses <= 28, 'Tab ' + presses)
      await page.keyboard.press('Tab')
    }
    await page.keyboard.press('Enter')
    assert.equal((await at()).trim(), '통과로 기록')
    await page.keyboard.press('Enter')
    await shown.getByText('통과로 기록했어요').waitFor()
    const settled = (await state()).features.find((x) => x.id === f.id)
    assert.equal(settled.status, 'verified')
    assert.equal(settled.proof.method, '직접 확인')
    assert.match(settled.proof.note, /결과 그림을 보고 통과로 확인함 · 단위 테스트/)
    // A test that passed before the change as well says nothing about what was asked for.
    const wider = '도달 단계를 더 크게 표시한다'
    const unit = {
      number: -1,
      file: 'card.test.mjs',
      name: '도달 단계 문구',
      covers: [{ text: wider, assert: "assert.equal(label(2), '2단계')" }],
    }
    await send('도달 단계를 더 크게 표시해줘', {
      edits: [{ file: 'card.mjs', find: "'32px sans-serif'", replace: "'48px sans-serif'" }],
      requested: [{ number: 0, title: '단계 크게', condition: wider, check: '' }],
      units: [unit],
    })
    const next = await send('적용해줘')
    const wide = next.features.find((x) => x.condition === wider)
    assert.equal(wide.status, 'check')
    const last = [...next.features, ...next.screens].flatMap((x) => x.messages || [])
    assert.ok(last.some((m) => /\? 단계 크게 · 확인 필요 · .*고치기 전 코드에서도 통과/.test(m.text)))
    const number = next.features.indexOf(wide) + 1
    const again = await send('단계 크게 조건 검증해줘', {
      action: 'verify',
      target: number,
      units: [{ ...unit, number }],
    })
    assert.equal(again.features[number - 1].status, 'check')
  },
)

// The setup marks every page it visited. The first version looked for an unmarked page and
// drew nothing in a project that was set up automatically.
desktop(
  'result pictures · drawn after an automatic setup, and a drawing that fails says so',
  async ({ page, write, cli, state, picker, project, click, ipc, changes }) => {
    write(
      'index.html',
      '<meta charset="utf-8"><h1 id="title">기록</h1><script type="module" src="main.js"></script>',
    )
    write('main.js', "import { drawCard } from './card.mjs'\ndocument.body.append(drawCard(1))\n")
    // Images, and a version behind a module's address, are what a page without a build has.
    write('size.mjs', 'export const width = 320\n')
    write(
      'card.mjs',
      "import { width } from './size.mjs?v=3'\n" +
        card.replace('canvas.width = 320', 'canvas.width = width'),
    )
    write(
      'art/frame.png',
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        'base64',
      ),
    )
    cli.set({
      answer: {
        goal: '확인',
        reply: '정리했습니다.',
        scenes: [],
        features: [
          {
            title: '제목',
            condition: '제목이 표시된다.',
            check: '첫 화면 확인',
            reason: '제목을 표시합니다.',
            screen: 'V1',
            target: '#title',
            support: 'direct',
            evidence: 'S1',
            trace: '',
            expect: [],
            missingUI: '',
          },
        ],
      },
    })
    await picker(project)
    await click('프로젝트 연결')
    await click('폴더 추가')
    await click('폴더 선택')
    await page.locator('.autoSummary').waitFor({ timeout: 24000 })
    assert.ok((await state()).screens[0].auto)
    const input = page.getByLabel('메시지', { exact: true })
    const ask = async (msg, wanted, code, find, replace) => {
      cli.set({
        answer: {
          action: 'implement',
          collection: 0,
          position: 0,
          target: 0,
          reply: msg,
          title: '카드',
          plan: '',
          layout: {
            kind: 'button',
            label: '',
            detail: '',
            items: [],
            x: 0,
            y: 0,
            width: 0,
            height: 0,
          },
          criteria: [],
          design: { kind: 'section', summary: '', sections: [] },
          edits: [{ file: 'card.mjs', find, replace }],
          tests: [],
          units: [],
          requested: [
            { number: 0, title: '카드', condition: wanted, check: '' },
            { number: 0, title: '유지', condition: wanted + ' 다른 모습은 유지한다', check: '' },
          ],
          pictures: [{ numbers: [-1, -2], code }],
          remaining: false,
          register: false,
        },
      })
      for (const text of [msg, '적용해줘'])
        await changes(text === msg ? [] : [{ file: 'card.mjs', find, replace }], async () => {
          await input.fill(text)
          await input.press('Enter')
          await page.locator('.talk .bubble').filter({ hasText: text }).last().waitFor()
          await page.locator('.talk .busy').waitFor({ state: 'hidden' })
        })
      const { p } = await ipc('boot')
      return [...p.features, ...p.screens].flatMap((x) => x.messages || [])
    }
    const draw = `import { drawCard } from './card.mjs'
export default async () => {
  const image = new Image()
  image.src = 'art/frame.png'
  await image.decode()
  const canvas = drawCard(2)
  canvas.getContext('2d').drawImage(image, 0, 0)
  return canvas
}`
    await ask('글자를 키워줘', '카드 글자를 크게 그린다', draw, '32px', '48px')
    assert.equal(await page.locator('.resultPictures img').count(), 2)
    assert.equal(await page.locator('.resultPictures .judged').count(), 2)
    await click('통과로 기록', page.locator('.judged').last())
    await page.locator('.judged').last().getByText('통과로 기록했어요').waitFor()
    const [first, second] = (await state()).features.slice(-2)
    assert.deepEqual([first.status, second.status], ['check', 'verified'])
    const said = await ask(
      '배경을 바꿔줘',
      '카드 배경을 초록색으로 그린다',
      "import { drawCard } from './card.mjs'\nexport default () => drawCard(2).missing()",
      '#204060',
      '#206040',
    )
    assert.ok(said.some((m) => /배경|카드/.test(m.text) && /결과 그림을 그리지 못해/.test(m.text)))
  },
)
