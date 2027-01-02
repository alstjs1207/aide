import assert from 'node:assert/strict'
import { desktop } from './session.mjs'

desktop(
  'safety · unsaved input is kept, search starts in its field, applied code is undone from the chat panel',
  async ({ page, click, button, connect, write, read, cli, state, text, dialog, ipc, changes }) => {
    write('index.html', '<button id="go">저장</button>')
    await connect('기록 화면')
    await page.keyboard.press('Meta+k')
    await dialog.waitFor()
    assert.equal(await page.evaluate(() => document.activeElement.type), 'search')
    await page.keyboard.type('없는 이름')
    // The first press clears the search field itself.
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })

    await click('완료 조건 추가')
    await dialog.waitFor()
    await dialog.locator('input').first().fill('버튼 이름')
    await page.mouse.click(5, 300)
    await text('.leaveNotice', '작성한 내용을 저장하지 않았어요')
    await click('계속 작성')
    assert.equal(await dialog.locator('input').first().inputValue(), '버튼 이름')
    await page.keyboard.press('Escape')
    await click('버리고 닫기')
    await dialog.waitFor({ state: 'hidden' })

    const p = await state()
    await ipc('add', {
      project: p.id,
      screen: p.selected,
      title: '버튼 이름',
      condition: '버튼이 기록이라고 표시된다.',
      status: 'build',
    })
    await page.reload()
    await page.locator('.workspace').waitFor()
    await page.locator('.account i.online').waitFor()
    cli.set({
      answer: {
        reply: '이름을 바꿉니다.',
        completion: { plan: 100, design: 100, build: 100, backend: 0, connect: 0 },
        excluded: [],
        reason: '문구 변경',
        edits: [{ file: 'index.html', find: '저장', replace: '기록' }],
      },
    })
    await click('구현')
    await page.getByLabel('메시지').fill('이름을 기록으로 바꿔 줘')
    await page.keyboard.press('Enter')
    // A proposal under review is still offered after the window starts again.
    await dialog.waitFor()
    await page.reload()
    await page.locator('.account i.online').waitFor()
    const input = page.getByLabel('메시지', { exact: true })
    await page.getByPlaceholder('변경안 적용하고 검증해 줘').waitFor()
    await changes([{ file: 'index.html', find: '저장', replace: '기록' }], async () => {
      await input.press('Tab')
      await input.press('Enter')
      await page.getByRole('button', { name: /적용한 코드 되돌리기/ }).waitFor()
    })
    assert.match(read('index.html'), /기록/)
    await page.getByRole('button', { name: /적용한 코드 되돌리기/ }).click()
    await changes([{ file: 'index.html', find: '기록', replace: '저장' }], async () => {
      await click('적용 전으로 되돌리기')
      await dialog.waitFor({ state: 'hidden' })
    })
    assert.match(read('index.html'), /저장/)
    await text('.talk', '적용하기 전 코드로 되돌렸어요')
    await click('설정')
    await text('.usageBlock', '오늘 AI 요청 1회')
    assert.ok(await button('설정').isVisible())
  },
)

desktop(
  'safety · a proposal the source left behind says so in the chat',
  async ({ page, click, connect, write, cli, state, dialog, ipc, text, button }) => {
    write('index.html', '<button id="go">저장</button>')
    await connect('기록 화면')
    const p = await state()
    await ipc('add', {
      project: p.id,
      screen: p.selected,
      title: '버튼 이름',
      condition: '버튼이 기록이라고 표시된다.',
      status: 'build',
    })
    await page.reload()
    await page.locator('.account i.online').waitFor()
    cli.set({
      answer: { reply: '바꿉니다.', edits: [{ file: 'index.html', find: '저장', replace: '기록' }] },
    })
    await click('구현')
    await page.getByLabel('메시지').fill('이름을 기록으로 바꿔 줘')
    await page.keyboard.press('Enter')
    await dialog.waitFor()
    await click('나중에')
    await dialog.waitFor({ state: 'hidden' })
    write('index.html', '<button id="go">저장하기</button>')
    await click('변경 사항 분석')
    await text('.talk', '적용하지 않은 변경안을 취소했어요')
    await text('.talk', '다시 구현해 줘')
    assert.equal(await page.getByPlaceholder('변경안 적용하고 검증해 줘').count(), 0)
  },
)
