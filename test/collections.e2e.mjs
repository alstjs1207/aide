import { observeCanvas } from './app.mjs'
import assert from 'node:assert/strict'
import { desktop } from './session.mjs'

const answer = {
  action: 'propose',
  title: '새 전시',
  reply: '전시 카드 목록에 추가해요.',
  plan: '',
  layout: { kind: 'card', label: '새 전시', detail: '', items: [], x: 1, y: 1, width: 25, height: 10 },
  collection: 1,
  position: 0,
  criteria: [],
  target: 0,
  register: false,
  remaining: false,
  tests: [],
  edits: [],
  design: { kind: 'section', summary: '', sections: [] },
}

desktop(
  'collections · use the last row below the fold, wrap, reposition and preserve the current screen',
  async ({ app, page, cli, write, read, connect, active, click, state }) => {
    const captures = await observeCanvas(app, () => {
      const rect = (el) => {
        if (!el) return null
        const { x, y, width, height } = el.getBoundingClientRect()
        return { x, y, width, height }
      }
      return {
        y: scrollY,
        card: rect(document.querySelector('.cards article')),
        second: rect(document.querySelectorAll('.cards button')[1]),
        width: innerWidth,
        box: rect(document.querySelector('.cards div')),
        footer: rect(document.querySelector('footer')),
        height: innerHeight,
      }
    })
    const source = `<!doctype html><meta charset="utf-8"><style>
  body{margin:0} header{height:780px;background:navy}
  .cards,nav{display:grid;grid-template-columns:repeat(2,250px);gap:20px 14px;justify-content:center}
  article{height:175px;background:#456;border-radius:12px}
  footer{height:75px}</style>
  <header><nav><article>첫째</article><article>둘째</article></nav></header>
  <section class="cards"><h2 style="grid-column:1/-1">전시 목록</h2>${Array.from({ length: 4 }, (_, i) => '<article class="exhibit-card"><button ' + (i === 3 ? 'disabled' : '') + '>개인정보' + i + '</button></article>').join('')}<article hidden>숨김</article></section>
  <footer>아래 영역</footer>`
    write('index.html', source)
    await connect()
    await active()
    const image = () => page.locator('.focused .canvasSnapshot').evaluate((el) => el.toDataURL())
    const original = await image()
    // A long page is captured view by view. Places are measured in the first one.
    const inspect = async () => (await captures()).filter((v) => v?.y === 0).at(-1)
    const initial = await inspect()
    assert.equal(initial.y, 0)
    assert.equal(initial.box, null)
    const input = page.getByLabel('메시지', { exact: true })
    async function send(text, data = {}) {
      cli.set({ answer: { ...answer, ...data } })
      await input.fill(text)
      await input.press('Enter')
      await page.locator('.talk .bubble').filter({ hasText: text }).last().waitFor()
      await page.locator('.talk .busy').waitFor({ state: 'hidden' })
      await active()
    }
    await send('전시 하나 추가하자')
    const ctx = JSON.parse(cli.last().raw.trim().split('\n').at(-3))
    assert.equal(ctx.collections.length, 1)
    assert.equal(ctx.collections[0].count, 4)
    assert.equal(ctx.collections[0].columns, 2)
    assert.doesNotMatch(cli.last().raw, /개인정보/)
    assert.equal((await state()).features.length, 0)
    const region = page.locator('.itemRegion')
    await region.waitFor()
    let view = await inspect()
    assert.ok(view.box.y > view.height, 'the page itself is not scrolled to the place')
    const [board, placed] = [await page.locator('.canvas').boundingBox(), await region.boundingBox()]
    assert.ok(
      placed.y > board.y && placed.y + placed.height < board.y + board.height,
      'the canvas moves to the place',
    )
    assert.equal(view.box.width, view.card.width)
    assert.equal(view.box.height, view.card.height)
    assert.equal(view.box.x, view.card.x)
    assert.equal(view.box.y, view.card.y + 390)
    assert.ok(view.box.y + 175 <= view.footer.y)
    async function selectSecond(view) {
      const canvas = await page.locator('.focused .canvasSnapshot').boundingBox()
      const { x, y, width, height } = view.second
      const left = canvas.x + (x * canvas.width) / view.width
      const top = canvas.y + (y * canvas.width) / view.width
      await page.mouse.click(
        left + ((width / 2) * canvas.width) / view.width,
        top + ((height / 2) * canvas.width) / view.width,
      )
      await click('대화에 추가')
      await page.locator('.chiprow .anchor').filter({ hasText: '개인정보1' }).waitFor({ timeout: 2500 })
      const outline = await page.locator('.focused .touchOutline').boundingBox()
      assert.ok(Math.abs(outline.x - left) < 1 && Math.abs(outline.y - top) < 1)
    }
    await selectSecond(view)
    assert.equal((await state()).screens[0].chatDraft.layout.collection.position, 5)
    await click('기획 보기')
    await page.locator('.touchReport .traceHead').filter({ hasText: '목표 시안' }).waitFor()
    await click('대화')
    await send('선택한 버튼 설명해줘', { action: 'answer', collection: 0 })
    const followup = JSON.parse(cli.last().raw.trim().split('\n').at(-3))
    assert.match(followup.selection, /개인정보1/)
    assert.ok(Math.abs(followup.selectionBox[0] * view.width - view.second.x) <= 1)
    assert.ok(Math.abs(followup.selectionBox[1] * view.height - view.second.y) <= 1)
    assert.equal(await page.locator('.chiprow').count(), 0)
    await send('두 번째에 두자', { action: 'move', position: 2 })
    view = await inspect()
    assert.equal(view.box.y, view.card.y)
    assert.equal(view.box.x, view.card.x + 264)
    await selectSecond(view)
    await click('영역 선택 해제')
    await send('기획해줘', {
      action: 'plan',
      collection: 0,
      criteria: [{ title: '새 전시', condition: '전시 카드 표시', check: '내용 확인' }],
    })
    await send('등록해줘', { action: 'register', collection: 0 })
    const f = (await state()).features[0]
    assert.equal(f.layout.collection.position, 2)
    await page.locator('.hot.blank.planned').waitFor()
    await selectSecond(await inspect())
    await click('현재 화면')
    await active()
    assert.equal(await page.locator('.touchOutline').count(), 0)
    assert.equal(await image(), original)
    assert.equal(read('index.html'), source)
  },
)

desktop(
  'collections · a moved control keeps its original identity after a cached restore',
  async ({ page, cli, write, connect, active, click, text, state }) => {
    write(
      'index.html',
      `<meta charset="utf-8"><style>
      main{display:grid;grid-template-columns:180px 180px;gap:15px}
      article{height:110px}button{width:100px;height:36px}</style>
      <main><article><button>처음</button></article><article aria-label="두 번째 카드">
      <button id="second" onclick="document.querySelector('output').textContent='변경됨'">다음</button>
      </article></main><output>기본</output>`,
    )
    await connect()
    await active()
    const pic = (await state()).screens[0].pic
    const original = pic.nodes.find((n) => n.key === '#second')
    cli.set({ answer: { ...answer, position: 1 } })
    await page.getByLabel('메시지', { exact: true }).fill('첫 칸에 전시 추가')
    await click('전송')
    await page.locator('.itemRegion').waitFor()
    await click('현재 화면')
    await active()
    await click('목표 시안')
    await page.locator('.focused .canvasSnapshot[data-restored=true]').waitFor()
    await click('영역 선택 다음')
    await click('기획 보기')
    await text('.touchReport', '변경됨')
    const top = await page.locator('.touchOutline').evaluate((el) => parseFloat(el.style.top))
    assert.ok(Math.abs((top * pic.h) / 100 - original.box[1] - 125) < 1)
    assert.equal((await state()).screens[0].chatDraft.layout.collection.position, 1)
  },
)
