import assert from 'node:assert/strict'
import { desktop } from './session.mjs'
import { launch } from './app.mjs'

desktop(
  'threads · explicit canvas attachments, history management and isolated conversations across restart',
  async ({ page, connect, write, click, cli, text, button, app, data, state }) => {
    write(
      'index.html',
      '<meta charset="utf-8"><style>button{width:160px;height:55px;margin:30px}</style><button id="one">구매</button><button id="two">취소</button>',
    )
    await connect()
    const input = page.getByLabel('메시지', { exact: true })
    const sidebar = page.locator('.sidebar')
    assert.deepEqual(await page.locator('.inspector .tabs button').allTextContents(), [
      '대화',
      '기획',
      '검증',
      '버전',
    ])
    await input.fill('주문 방법')
    await click('영역 선택 구매')
    assert.equal(await page.locator('.chiprow,.touchReport,.talk .automaticResults').count(), 0)
    await click('기획 보기')
    await text('.touchReport', '구매')
    await click('대화에 추가')
    // The element joins what was already written, and looking at another one does not replace it.
    assert.equal(await input.inputValue(), '주문 방법 @구매 ')
    await text('.mentionLayer mark', '@구매')
    await click('영역 선택 취소')
    assert.equal(await input.inputValue(), '주문 방법 @구매 ')
    cli.set({ answer: { reply: '구매를 누르세요.' } })
    await click('전송')
    await text('.talk .assistant', '구매를 누르세요.')
    assert.match(cli.last().raw, /#one 구매/)
    await text('.topic h3', '주문 방법 @구매')
    await input.fill('보류한 문장')
    await click('대화 기록', sidebar)
    assert.equal(await sidebar.locator('input').count(), 0)
    assert.equal(await button('새 대화', sidebar).count(), 0)
    await click('새 대화', page.locator('.inspector'))
    await text('.topic h3', '새 대화')
    assert.equal(await input.inputValue(), '')
    assert.equal(await page.locator('.bubble,.chiprow,.touchReport').count(), 0)
    cli.set({ answer: { reply: '주소를 확인하세요.' } })
    await input.fill('배송 정보')
    await input.press('Enter')
    await text('.talk .assistant', '주소를 확인하세요.')
    assert.doesNotMatch(cli.last().raw, /주문 방법|구매를 누르세요/)
    await click('주문 방법 @구매 대화 메뉴')
    await click('이름 변경')
    await page.getByLabel('대화 이름').fill('결제 시작')
    await click('이름 저장')
    await click('결제 시작 대화 메뉴')
    await click('고정', sidebar)
    await text('.threadList h4', '고정됨')
    await click('결제 시작', sidebar)
    await text('.talk .assistant', '구매를 누르세요.')
    assert.equal(await input.inputValue(), '보류한 문장')
    assert.equal(await page.locator('.talk .bubble').count(), 1)
    assert.equal((await state()).threads.length, 2)
    await app.close()
    const reopened = await launch(data, { cli })
    try {
      const win = reopened.page
      const press = async (name) => win.getByRole('button', { name, exact: true }).click()
      await win.locator('.topic h3').filter({ hasText: '결제 시작' }).waitFor()
      await press('대화 기록')
      await press('배송 정보')
      await win.locator('.talk .assistant').filter({ hasText: '주소를 확인하세요.' }).waitFor()
      await press('배송 정보 대화 메뉴')
      await press('삭제')
      await press('대화 삭제')
      await win.locator('.topic h3').filter({ hasText: '결제 시작' }).waitFor()
      assert.equal(await win.locator('.threadRow').count(), 1)
      assert.deepEqual(reopened.errors, [])
    } finally {
      await reopened.app.close()
    }
  },
)
