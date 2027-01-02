import { canvasWorkflow } from './canvas-flow.mjs'
canvasWorkflow()

import assert from 'node:assert/strict'
import { desktop } from './session.mjs'
import { condition, layout } from './canvas-flow.mjs'
import { inside } from '../desktop/layout.mjs'

desktop('canvas · a tiny named marker can be picked at its recorded size', async (ctx) => {
  const { button, write, connect, active, state, page } = ctx
  write(
    'index.html',
    `<meta charset="utf-8"><h1>주문</h1><p>상태
<span data-anchor="status"><i id="marker" style="display:inline-block;width:3px;height:3px;background:#080"></i></span></p>`,
  )
  await connect()
  await active()
  const marker = button('영역 선택 marker')
  await marker.waitFor()
  const { w, h } = (await state()).screens[0].pic
  const [width, height] = await marker.evaluate((el) => [
    parseFloat(el.style.width),
    parseFloat(el.style.height),
  ])
  assert.deepEqual([Math.round((w * width) / 100), Math.round((h * height) / 100)], [3, 3])
  await marker.click()
  await page.getByRole('toolbar', { name: 'marker 요소 메뉴' }).waitFor()
})

desktop(
  'canvas · missing route, drag and resize, two AI blocks, apply no source before review, reopen layout',
  async ({ page, cli, connect, click, button, write, read, text, done, state, see, dimensions }) => {
    write('index.html', '<p>Start</p>')
    await connect('내역에 주문서 추가')
    await click('이번 목표 · AI 시안 만들기')
    const other = {
      ...condition,
      route: '/receipt',
      title: '결제 영수증',
      layout: {
        ...layout,
        kind: 'form',
        label: '구매 내역',
        items: ['품목', '수량', '금액'],
        x: 15,
        y: 27,
        width: 60,
        height: 35,
      },
    }
    cli.set({
      answer: {
        reply: '영수증 시안',
        features: [
          other,
          {
            ...other,
            title: '발송',
            layout: { ...other.layout, kind: 'button', label: '이메일로 보내기' },
          },
          { ...other, title: '결제 서버', status: 'backend' },
        ],
      },
    })
    await click('AI로 조건 제안받기', page.locator('dialog'))
    await text('.proposalTitle', '결제 영수증')
    assert.equal(await page.locator('.positionHandle').count(), 2)
    assert.equal((await state()).screens.length, 1)
    const card = page.locator('.proposal').first()
    const drag = async (loc, dx, dy) => {
      await loc.scrollIntoViewIfNeeded()
      const b = await loc.boundingBox()
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
      await page.mouse.down()
      await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy, { steps: 5 })
      await page.mouse.up()
    }
    await drag(card.locator('.positionHandle'), 22, 0)
    await drag(card.locator('.resizeGrip'), -15, -9)
    await click('목표에 추가', card)
    await text('dialog h4', '포함한 조건 · 1')
    const f = (await state()).features[0]
    assert.ok(inside(f.box) && f.box[0] > 0.16 && f.box[2] < 0.6 && f.box[3] < 0.35)
    await click('제외', page.locator('.proposal').last())
    await click('추가하고 시안 열기')
    await done()
    assert.equal((await state()).screens.length, 2)
    await see('0 / 2 통과')
    await page.locator('.focused .boardSketch').waitFor()
    assert.equal(await page.locator('.focused .planned').count(), 2)
    await page.locator('.focused .planned').first().click()
    await text('.sidebar .chosen', '결제 영수증')
    await click('기획')
    await click('배점 조정')
    await click('시안 위치 변경')
    await page.locator('.positionHandle').press('ArrowLeft')
    await click('진척 저장')
    await button('배점 조정').waitFor()
    assert.ok((await state()).features[0].box[0] < f.box[0])
    await dimensions(940, 658)
    await click('목표 시안')
    await click('대화')
    await page.locator('.focused .planned').first().click()
    await click('이 영역 구현 요청')
    assert.match(await page.getByLabel('메시지', { exact: true }).inputValue(), /결제 영수증/)
    assert.equal(read('index.html'), '<p>Start</p>')
    assert.equal(
      await page.locator('.canvas').evaluate((el) => {
        const rect = el.getBoundingClientRect(),
          tool = el.querySelector('.tools').getBoundingClientRect()
        return tool.left >= rect.left && tool.right <= rect.right
      }),
      true,
    )
  },
)
desktop(
  'canvas · cancellation, reduced motion, real timer and geometry under zoom',
  async ({ page, cli, click, text, read, write, connect, button }) => {
    write('index.html', '<button style="margin:80px;width:200px;height:60px">Save</button>')
    await connect()
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const field = page.getByLabel('메시지', { exact: true })
    cli.set({ wait: true })
    await field.fill('What is this?')
    await click('전송')
    await page.locator('.workArea.pageWork').waitFor()
    await click('생성 중지')
    await text('.toast:not(.bad)', '중지했어요')
    await click('영역 선택 Save')
    await click('대화에 추가')
    await click('확대')
    // The element goes behind the request that was stopped, and the new request replaces that one.
    assert.equal(await field.inputValue(), 'What is this? @Save ')
    await field.evaluate((el) => (el.focus(), el.setSelectionRange(0, 13)))
    await page.keyboard.type('What should change?')
    await click('전송')
    await text('.busy', '관련 파일')
    await text('.workTitle time', /[1-9]/)
    const area = page.locator('.workArea.bounded')
    const motion = await area
      .locator('.sweep')
      .evaluate((el) => [getComputedStyle(el).animationName, getComputedStyle(el).display])
    assert.deepEqual(motion, ['none', 'none'])
    const a = await area.boundingBox(),
      b = await button('영역 선택 Save').boundingBox()
    for (const k of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(a[k] - b[k]) < 1)
    await click('생성 중지')
    await text('.toast:not(.bad)', '중지했어요')
    assert.equal(await page.locator('.workArea').count(), 0)
    assert.equal(await field.inputValue(), 'What should change? @Save ')
    cli.set({ answer: { reply: 'Finished' } })
    await click('전송')
    await text('.assistant', 'Finished')
    assert.equal(await field.inputValue(), '')
    assert.equal(await page.locator('.chiprow').count(), 0)
    await page.locator('.board .canvas').dispatchEvent('wheel', { deltaX: 100 })
    await click('영역 선택 Save')
    await click('기획 보기')
    await page.locator('.touchReport .traceFoot').waitFor()
    await click('대화')
    const latest = page.locator('.talk .assistant').last()
    assert.match(await latest.innerText(), /Finished/)
    assert.ok(
      await latest.evaluate((el) => {
        const reply = el.getBoundingClientRect()
        const chat = el.closest('.talk').getBoundingClientRect()
        return reply.top < chat.bottom && reply.bottom > chat.top
      }),
    )
    assert.ok(read('index.html').includes('Save'))
  },
)
desktop(
  'progress · weight validation, ignored stage, AI estimate cancellation, proof, recheck and linked totals',
  async ({ page, cli, write, connect, click, button, dialog, done, text, see, state }) => {
    write('index.html', '<button>Save</button>')
    await connect()
    await click('영역 선택 Save')
    await click('대화에 추가')
    await click('이 영역에 완료 조건 추가')
    await dialog.locator('.primary').click()
    await done()
    const meters = async () => page.locator('.sfMeter b').allTextContents()
    assert.deepEqual(await meters(), ['0%', '0%', '100%'])
    await click('기획')
    await click('배점 조정')
    const set = async (label, n) => page.getByLabel(label, { exact: true }).fill(String(n))
    await set('백엔드 배점', 0)
    assert.ok(await button('진척 저장').isDisabled())
    await set('프론트엔드 배점', 50)
    await set('기획 진척', 100)
    await set('디자인 진척', 100)
    await set('프론트엔드 진척', 50)
    await click('진척 저장')
    await button('배점 조정').waitFor()
    assert.deepEqual(await meters(), ['0%', '0%', '100%'])
    const f = (await state()).features[0]
    cli.set({ wait: true })
    await click('AI로 진척 분석')
    await text('.estimateButton', '관련 파일')
    await click('분석 중지')
    await text('.toast:not(.bad)', '중지했어요')
    assert.deepEqual((await state()).features[0], f)
    await click('배점 조정')
    await click('기본 배점')
    await click('취소')
    assert.deepEqual((await state()).features[0], f)
    await click('검증')
    await click('직접 확인 기록')
    await page.getByPlaceholder('테스트 환경, 확인한 입력과 결과').fill('직접 동작 확인')
    await click('확인 결과 저장')
    await done()
    assert.deepEqual(await meters(), ['100%', '100%', '0%'])
    await click('기획')
    await click('배점 조정')
    await set('테스트 배점', 20)
    await set('프론트엔드 배점', 40)
    await click('진척 저장')
    await button('배점 조정').waitFor()
    assert.equal((await state()).features[0].status, 'verified')
    write('index.html', '<button>Update</button>')
    await click('변경 사항 분석')
    await see('0 / 1 통과')
    assert.deepEqual(await meters(), ['0%', '0%', '100%'])
    await click('버전')
    await text('.version', '단계별 진척과 배점 저장')
  },
)
