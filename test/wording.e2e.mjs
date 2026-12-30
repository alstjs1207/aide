import assert from 'node:assert/strict'
import { desktop } from './session.mjs'
import { faintTexts } from './contrast.mjs'

// Every empty area says what is missing and holds the next step itself.
const nothing = async (page, words, label) => {
  const box = page.locator('.nothing').filter({ hasText: words })
  await box.waitFor()
  await box.getByRole('button', { name: label, exact: true }).waitFor()
  return box
}
desktop(
  'wording · an empty project says what is missing and what to do next',
  async ({ page, connect, click, write }) => {
    write('notes.txt', '메모')
    await connect()
    for (const tab of ['검증', '버전']) {
      await click(tab, page.locator('.inspector .tabs'))
      const box = await nothing(page, '완료 조건이 아직 없어요', '완료 조건 추가')
      await box.getByRole('button').click()
      await page.locator('dialog').waitFor()
      await page.keyboard.press('Escape')
      await page.locator('dialog').waitFor({ state: 'detached' })
    }
    await page.keyboard.press('Meta+k')
    await page.getByLabel('이름 검색').fill('없는화면')
    await click('검색어 지우기', await nothing(page, '‘없는화면’', '검색어 지우기'))
    assert.equal(await page.getByLabel('이름 검색').inputValue(), '')
    assert.equal(await page.locator('dialog .nothing').count(), 0)
  },
)

desktop(
  'wording · one name per result, readable disabled buttons and a short way to the review',
  async ({ page, write, connect, click, cli, ipc, state }) => {
    write(
      'index.html',
      '<!DOCTYPE html><meta charset="utf-8"><h1>주문</h1><button id="go">결제</button><script src="app.js"></script>',
    )
    write('app.js', 'export const total = 1\n')
    await connect()
    const p = await state()
    await ipc('add', {
      project: p.id,
      screen: p.selected,
      title: '결제 버튼',
      condition: '결제 버튼을 표시한다.',
      status: 'check',
      box: [0.1, 0.1, 0.2, 0.2],
    })
    await page.reload()
    await page.locator('.workspace').waitFor()
    await click('기능 맵')
    const search = page.locator('.atlasSearch input')
    await search.fill('없는항목')
    await click('검색어 지우기', await nothing(page, '‘없는항목’', '검색어 지우기'))
    assert.equal(await search.inputValue(), '')
    await page.keyboard.press('Escape')
    await click('캔버스')

    const names = await page.locator('.sideScore').allTextContents()
    await page.locator('.sideScore').first().click()
    await page.locator('.ledger').waitFor()
    const inside = await page.locator('.ledgerItem .verdict').allTextContents()
    assert.deepEqual(new Set(inside), new Set(names.slice(0, inside.length)))
    assert.deepEqual((await faintTexts(page)).rows, [])
    await page.keyboard.press('Escape')

    const input = page.getByLabel('메시지', { exact: true })
    cli.set({
      answer: {
        reply: '바꿨습니다.',
        completion: { plan: 100, design: 100, build: 100, backend: 0, connect: 0 },
        excluded: [],
        reason: '값 변경',
        edits: [{ file: 'app.js', find: 'total = 1', replace: 'total = 2' }],
      },
      latency: 2500,
    })
    await click('구현')
    await input.fill('합계를 바꿔줘')
    await page.keyboard.press('Enter')
    await page.locator('.talk .busy').waitFor()
    assert.deepEqual((await faintTexts(page)).rows, [])
    await page.locator('.talk .primary.block').waitFor({ timeout: 20000 })
    if (await page.locator('dialog').count()) await page.keyboard.press('Escape')
    await input.focus()
    await page.waitForFunction(
      () => getComputedStyle(document.querySelector('.composeBox')).borderColor === 'rgb(128, 90, 20)',
    )
    await page.keyboard.press('Tab')
    assert.match(await page.evaluate(() => document.activeElement.textContent), /^변경안 검토 열기/)
    await page.keyboard.press('Enter')
    await page.locator('dialog').filter({ hasText: '변경안 검토' }).waitFor()
  },
)
