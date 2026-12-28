import assert from 'node:assert/strict'
import { desktop } from './session.mjs'

desktop(
  'atlas · real node drag, keyboard, zoom, layout persistence, conditions, evidence and list switching',
  async ({ page, click, dialog, modal, done, state }) => {
    const p = await state()
    await click('기능 맵')
    const nodes = page.locator('.atlas-map .atlasNode')
    assert.equal(await nodes.count(), 3)
    const target = nodes.nth(1)
    const position = () => target.evaluate((el) => [el.style.left, el.style.top])
    const start = await position()
    const card = await target.boundingBox()
    const x = card.x + card.width / 2,
      y = card.y + card.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 45, y - 60, { steps: 7 })
    await page.mouse.up()
    const saved = await position()
    assert.notDeepEqual(saved, start)
    const zoom = page.locator('.atlasZoom')
    const percent = async () => parseInt(await zoom.innerText())
    const pre = await percent()
    await click('그래프 확대')
    assert.ok((await percent()) > pre)
    await click('그래프에 맞추기')
    await click('마일스톤')
    await click('기능 맵')
    assert.deepEqual(await position(), saved)
    await click('자동 배치 복원')
    assert.deepEqual(await position(), start)
    await target.focus()
    await page.keyboard.press('Shift+ArrowDown')
    assert.notDeepEqual(await position(), start)
    await click('자동 배치 복원')
    await nodes.last().click()
    await click('중복 주문 방지 판단 근거', page.locator('.atlasInspector'))
    await modal('진척 판단 근거')
    await dialog.locator('.excerpt pre').filter({ hasText: 'paid.has(id)' }).waitFor()
    await click('닫기', dialog)
    await done()
    await click('목록 보기')
    assert.equal(await page.locator('.mapNodes .nodeRow').count(), 3)
    await click('그래프 보기')
    await nodes.first().click()
    await click('캔버스에서 열기')
    await page.locator('.canvas').waitFor()
    assert.equal((await state()).selected, p.screens[0].id)
  },
)
desktop(
  'atlas · file search, drilldown, code, complete inventory and isolated file navigation',
  async ({ page, click, dialog, done, write, connect }) => {
    write('index.html', '<body><script src="./app.js"></script></body>')
    write('app.js', "import { foo } from './lib/foo.js'")
    write('lib/foo.js', 'export const foo=456')
    write('spare.js', 'export const untouched=true')
    await connect()
    await click('아키텍처')
    assert.equal(await page.locator('.atlasEdge').count(), 2)
    const search = page.getByPlaceholder('파일 경로 검색')
    await search.fill('app.js')
    await search.press('Enter')
    await page.locator('.moduleCard[data-file=true]').first().waitFor()
    assert.equal(await page.locator('.atlasNode').count(), 3)
    await page.locator('.atlasNode').filter({ hasText: 'foo.js' }).click()
    await click('소스 보기')
    await dialog.locator('pre').filter({ hasText: 'foo=456' }).waitFor()
    await click('닫기', dialog)
    await done()
    await click('프로젝트 파일 전체 보기')
    await dialog.getByLabel('참조 필터').selectOption('isolated')
    await dialog.getByRole('button', { name: /spare.js/ }).click()
    await done()
    assert.equal(await page.locator('.atlasNode').count(), 1)
    assert.match(await page.locator('.atlasInspector').innerText(), /직접 참조를 찾지/)
    await click('전체 구조', page.locator('.atlasInspector'))
    assert.equal(await page.locator('.atlasEdge').count(), 2)
  },
)
desktop(
  'atlas · milestone ownership, prerequisite override, cycle protection, scope, restore and compact layouts',
  async ({ page, click, state, dialog, done, dimensions, ipc }) => {
    const p = await state()
    const totals = async () => (await ipc('boot')).report.verified
    const old = await totals()
    await click('마일스톤')
    await click('새 목표 만들기')
    await dialog.getByPlaceholder('예) 첫 게임 완주').fill('재시도 준비')
    await dialog.getByRole('checkbox', { name: '결제 재시도', exact: true }).check()
    await dialog.getByLabel('선행 조건').selectOption(p.features[0].id)
    await click('목표 저장', dialog)
    await done()
    await page.locator('.atlasInspector h2').filter({ hasText: '재시도 준비' }).waitFor()
    assert.match(await page.locator('.atlasInspector').innerText(), /직접 지정 · 통과/)
    assert.deepEqual(await totals(), old)
    await page.locator('.focusScore').click()
    await dialog.locator('.ledgerFormula').filter({ hasText: '재시도 준비' }).waitFor()
    assert.equal(await dialog.locator('.ledgerItem').count(), 1)
    await click('닫기', dialog)
    await done()
    const card = page.locator('.atlasNode')
    await card.filter({ hasText: p.screens[0].title }).click()
    await click('목표 편집')
    await dialog.getByLabel('선행 조건').selectOption(p.features[1].id)
    await click('목표 저장', dialog)
    await dialog.locator('.bad').filter({ hasText: '순환' }).waitFor()
    await click('취소', dialog)
    await done()
    assert.equal((await state()).roadmap.length, 1)
    await card.filter({ hasText: '재시도 준비' }).click()
    await click('목표 편집')
    await click('목표 해제 · 화면별로 복원', dialog)
    await done()
    assert.deepEqual((await state()).roadmap, [])
    assert.deepEqual(await totals(), old)
    await dimensions(920, 645)
    for (const label of ['기능 맵', '아키텍처', '마일스톤']) {
      await click(label)
      await page.waitForTimeout(220)
      assert.ok(
        await page.evaluate(() =>
          ['.boardhead', '.atlasBar', '.atlasFooter', '.atlasInspector .pad'].every((sel) => {
            const el = document.querySelector(sel)
            return el.clientWidth >= el.scrollWidth - 1
          }),
        ),
        label,
      )
    }
  },
)
