import assert from 'node:assert/strict'
import { desktop } from './session.mjs'

const source = `<!doctype html><meta charset="utf-8"><title>시작</title>
<style>body{margin:0}aside{display:none}@media(max-width:500px){aside{display:block}}</style>
<nav><a href="#/">시작</a><a href="#/orders">주문 관리</a></nav><aside>좁은 화면</aside>
<p>여기는 <span id="place"></span></p><main></main><script>
const draw = () => {
  const orders = location.hash === '#/orders'
  document.querySelector('#place').textContent = orders ? '주문 관리' : '시작'
  document.querySelector('main').innerHTML = orders ? '<button id="order">주문 42</button>' : '<button id="go">둘러보기</button>'
}
addEventListener('hashchange', draw)
draw()
</script>`

desktop(
  'hash screens · each address has its own picture, runs at a chosen width, and a request is saved at once',
  async ({ page, cli, write, read, connect, active, click, text, state, live, inPreview }) => {
    write('index.html', source)
    await connect()
    await active()
    const row = page.locator('button:visible').filter({ hasText: '주문 관리' }).first()
    await row.click()
    await active()
    const p = await state()
    const orders = p.screens.find((s) => s.url === '/#/orders')
    assert.equal(orders.title, '주문 관리')
    assert.ok(orders.pic.nodes.some((n) => n.key === '#order'))
    assert.ok(!orders.pic.nodes.some((n) => n.key === '#go'))
    assert.equal(orders.pic.nodes.find((n) => n.key === '#place').label, '주문 관리')

    await live()
    assert.equal(await inPreview('location.hash'), '#/orders')
    assert.ok((await inPreview('innerWidth')) > 500)
    await page.getByLabel('실행 화면 폭').selectOption('390')
    for (let i = 0; i < 40 && (await inPreview('innerWidth')) !== 390; i++) await page.waitForTimeout(50)
    assert.equal(await inPreview('innerWidth'), 390)
    assert.equal(await inPreview('getComputedStyle(document.querySelector("aside")).display'), 'block')
    await click('실행 종료')
    await page.locator('.live').waitFor({ state: 'hidden' })

    cli.set({
      answer: {
        action: 'implement',
        reply: '주문 번호를 바꿀게요.',
        title: '주문 번호',
        plan: '',
        layout: { kind: 'none', label: '', detail: '', items: [], x: 0, y: 0, width: 0, height: 0 },
        criteria: [],
        design: { kind: 'section', summary: '', sections: [] },
        edits: [{ file: 'index.html', find: '주문 42', replace: '주문 43' }],
        collection: 0,
        position: 0,
        target: 0,
        register: false,
        remaining: false,
        hold: false,
        tests: [],
        requested: [{ number: 0, title: '주문 번호', condition: '버튼에 주문 43이 보인다', check: '' }],
      },
    })
    const input = page.getByLabel('메시지', { exact: true })
    await input.fill('주문 번호를 43으로 바꿔줘')
    await input.press('Enter')
    await text('.talk', /요청한 변경을 저장했어요/)
    assert.match(read('index.html'), /주문 43/)
    const f = (await state()).features.find((v) => v.title === '주문 번호')
    assert.equal(f.screen, orders.id)
  },
)
