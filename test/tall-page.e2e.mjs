import assert from 'node:assert/strict'
import { desktop } from './session.mjs'

const cards = Array.from(
  { length: 6 },
  (_, i) =>
    `<article id="card${i + 1}"><h2>추천 ${i + 1}</h2><button id="add${i + 1}">담기 ${i + 1}</button></article>`,
).join('')
const source = `<!doctype html><meta charset="utf-8"><title>홈</title><style>
*{box-sizing:border-box}body{margin:0;background:#fff}
header{position:sticky;top:0;height:60px;background:rgb(200,0,0);z-index:2}
#hero{height:calc(100vh - 60px);background:rgb(0,0,200)}
#help{position:fixed;right:20px;bottom:20px;width:120px;height:40px;background:rgb(0,160,0)}
article{height:300px;padding:20px;background:rgb(240,200,40)}button{width:160px;height:48px}
</style><header>모아</header><section id="hero">첫 화면</section><div id="help">도움말</div>${cards}<footer id="end">페이지 끝</footer>`

desktop(
  'tall page · everything under the first view is drawn, picked, planned and followed',
  async ({ page, cli, write, read, connect, active, button, click, state, done }) => {
    write('index.html', source)
    await connect()
    await active()
    const { pic } = (await state()).screens[0]
    assert.equal(pic.h, 760, 'the page still runs in a window of its own size')
    assert.ok(pic.full > 760 + 6 * 300 && pic.full < 760 + 6 * 300 + 60, String(pic.full))
    assert.ok(!pic.nodes.some((n) => n.key === '#add4') && pic.below.some((n) => n.key === '#add4'))

    // The pixels have to be where the areas are, and what sticks to the window appears once.
    // The bar at the edge belongs to the window too.
    const edge = await page.evaluate((pic) => {
      const canvas = document.querySelector('.focused .canvasSnapshot')
      const k = canvas.width / pic.w
      const { data } = canvas
        .getContext('2d')
        .getImageData(canvas.width - 12 * k, 800 * k, 11 * k, 1700 * k)
      return data.filter((v, i) => i % 4 === 2 && Math.abs(v - 40) > 30).length
    }, pic)
    assert.equal(edge, 0)
    const colors = await page.evaluate((pic) => {
      const canvas = document.querySelector('.focused .canvasSnapshot')
      const context = canvas.getContext('2d')
      const at = (x, y) => [
        ...context.getImageData((x / pic.w) * canvas.width, (y / pic.full) * canvas.height, 1, 1).data,
      ]
      const near = (a, b) => b.every((v, i) => Math.abs(v - a[i]) < 30)
      const rows = Array.from({ length: Math.floor(pic.full / 10) }, (_, i) => i * 10 + 5)
      const length = (x, color) => rows.filter((y) => near(at(x, y), color)).length * 10
      return {
        header: length(600, [200, 0, 0]),
        hero: length(600, [0, 0, 200]),
        help: length(pic.w - 130, [0, 160, 0]),
        cards: length(600, [240, 200, 40]),
      }
    }, pic)
    assert.deepEqual(colors, { header: 60, hero: 700, help: 40, cards: 1800 })

    const offset = await page.evaluate((pic) => {
      const sheet = document.querySelector('.focused .canvasSnapshot').getBoundingClientRect()
      const area = document
        .querySelector('.focused [aria-label="영역 선택 담기 5"]')
        .getBoundingClientRect()
      const [x, y] = pic.below.find((n) => n.key === '#add5').box
      const k = sheet.width / pic.w
      return [area.x - sheet.x - x * k, area.y - sheet.y - y * k]
    }, pic)
    assert.ok(
      offset.every((v) => Math.abs(v) < 0.5),
      String(offset),
    )

    // By hand: wheel down to it and press it where it is seen.
    const board = await page.locator('.canvas').boundingBox()
    const middle = [board.x + board.width / 2, board.y + board.height / 2]
    await page.mouse.move(...middle)
    const spot = button('영역 선택 담기 5')
    const before = await spot.boundingBox()
    await page.mouse.wheel(0, before.y + before.height / 2 - middle[1])
    await page.waitForFunction(
      ([y]) =>
        document.querySelector('.focused [aria-label="영역 선택 담기 5"]').getBoundingClientRect().y < y,
      [before.y - 20],
    )
    const seen = await spot.boundingBox()
    await page.mouse.click(seen.x + seen.width / 2, seen.y + seen.height / 2)
    await page.getByRole('toolbar', { name: '담기 5 요소 메뉴' }).waitFor()
    await button('대화에 추가').click()

    // The answer changes that element, and the canvas shows where.
    const empty = { kind: 'none', label: '', detail: '', items: [], x: 0, y: 0, width: 0, height: 0 }
    cli.set({
      answer: {
        action: 'implement',
        reply: '문구를 바꿨어요.',
        title: '담기 문구',
        plan: '다섯 번째 추천의 단추 문구를 바꾼다',
        layout: empty,
        criteria: [{ title: '담기 문구', condition: '장바구니 담기가 보인다', check: '' }],
        design: { kind: 'section', summary: '', sections: [] },
        edits: [{ file: 'index.html', find: '담기 5', replace: '장바구니 담기' }],
        collection: 0,
        position: 0,
        target: 0,
        register: false,
        remaining: false,
        hold: false,
        requested: [],
        tests: [],
      },
    })
    const input = page.getByLabel('메시지', { exact: true })
    await input.fill((await input.inputValue()) + '문구를 장바구니 담기로 바꿔줘')
    await input.press('Enter')
    await page
      .locator('.talk .busy')
      .waitFor({ state: 'visible' })
      .catch(() => {})
    await page.locator('.talk .busy').waitFor({ state: 'hidden', timeout: 30000 })
    assert.match(read('index.html'), /장바구니 담기/)
    // What was picked is sent. The rest of what is further down is not.
    assert.match(cli.last().raw, /담기 5/)
    assert.doesNotMatch(cli.last().raw, /담기 4/)
    const p = await state()
    const f = p.features.find((x) => x.title === '담기 문구')
    const [, y] = f.box
    const placed = p.screens[0].pic.below.find((n) => n.key === '#add5').box[1] / 760
    assert.ok(y > 1 && Math.abs(y - placed) < 0.01, 'the condition points at the element: ' + f.box)
    const mark = page.locator('.focused :is(.outcomeMark, .highlight)').first()
    await mark.waitFor()
    const shown = await mark.boundingBox()
    assert.ok(
      shown.y > board.y && shown.y + shown.height < board.y + board.height,
      JSON.stringify(shown),
    )
  },
)

desktop(
  'tall page · an area drawn under the first view is kept there',
  async ({ page, write, connect, active, click, state, button, modal, done }) => {
    write('index.html', source)
    await connect()
    await active()
    const board = await page.locator('.canvas').boundingBox()
    await page.mouse.move(board.x + board.width / 2, board.y + board.height / 2)
    await page.mouse.wheel(0, 600)
    await click('빈 영역 그리기')
    await active()
    const sheet = await page.locator('.focused .sheet').boundingBox()
    const [x, y] = [board.x + board.width / 2 - 80, board.y + 200]
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 160, y + 90, { steps: 4 })
    await page.mouse.up()
    const dialog = page.locator('dialog[open]')
    await dialog.waitFor()
    await dialog.getByRole('textbox').first().fill('새 배너')
    await dialog.locator('button[type=submit], button.primary').last().click()
    await done()
    const f = (await state()).features.find((v) => v.title === '새 배너')
    assert.ok(Math.abs(f.box[1] - (y - sheet.y) / sheet.height) < 0.01, JSON.stringify(f.box))
    assert.ok(f.box[1] > 1)
  },
)

desktop('tall page · a page that does not scroll ends with its first view', async (t) => {
  const { write, connect, active, state, page } = t
  write(
    'index.html',
    '<!doctype html><meta charset="utf-8"><title>고정</title><style>html,body{height:100%;margin:0;overflow:hidden}div{height:3000px}</style><button>보임</button><div></div><button>못 봄</button>',
  )
  await connect()
  await active()
  const { pic } = (await state()).screens[0]
  assert.equal(pic.full, undefined)
  assert.equal(await page.getByRole('button', { name: '영역 선택 못 봄' }).count(), 0)
})
