import assert from 'node:assert/strict'
import { desktop } from './session.mjs'

const source = `<!doctype html><meta charset="utf-8"><title>목록</title>
<style>body{margin:0}button{height:40px}#box{height:60px;overflow:hidden}.tall{height:3000px}</style>
<button id="more">더 보기</button><button id="cut">안내 열기</button>
<div id="list"></div><div id="box"><div id="inner"></div></div><script>
more.onclick = () => { list.innerHTML = '<div class="tall"></div><aside id="last" aria-label="목록의 끝">열 번째 주문</aside>' }
cut.onclick = () => { inner.innerHTML = '<div class="tall"></div><aside id="lost">가려진 안내</aside>' }
</script>`

desktop(
  'checks · a result below the fold is found, and one that is cut off is not',
  async ({ page, cli, write, connect, active, text, state }) => {
    write('index.html', source)
    await connect()
    await active()
    const item = (title, condition) => ({ number: 0, title, condition, check: '' })
    const requested = [
      item('열 번째 주문', '더 보기를 누르면 열 번째 주문이 보인다'),
      item('가려진 안내', '안내 열기를 누르면 가려진 안내가 보인다'),
    ]
    const check = (number, button, key, label) => ({
      number,
      kind: 'visible',
      steps: [button],
      key,
      label,
      covers: [requested[-number - 1].condition],
    })
    cli.set({
      answer: {
        action: 'implement',
        reply: '제목을 바꿀게요.',
        title: '제목',
        plan: '',
        layout: { kind: 'none', label: '', detail: '', items: [], x: 0, y: 0, width: 0, height: 0 },
        criteria: [],
        design: { kind: 'section', summary: '', sections: [] },
        edits: [{ file: 'index.html', find: '<title>목록', replace: '<title>주문' }],
        collection: 0,
        position: 0,
        target: 0,
        register: false,
        remaining: false,
        hold: false,
        requested,
        tests: [
          check(-1, { key: '#more', label: '더 보기' }, '#last', '열 번째 주문'),
          check(-2, { key: '#cut', label: '안내 열기' }, '#lost', '가려진 안내'),
        ],
      },
    })
    const input = page.getByLabel('메시지', { exact: true })
    await input.fill('제목을 주문으로 바꿔줘')
    await input.press('Enter')
    await text('.talk', /실행 검사/)
    await page.locator('.talk .busy').waitFor({ state: 'hidden' })
    const status = Object.fromEntries((await state()).features.map((f) => [f.title, f.status]))
    assert.deepEqual(status, { '열 번째 주문': 'verified', '가려진 안내': 'failed' })
  },
)
