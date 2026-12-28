import assert from 'node:assert/strict'
import { desktop } from './session.mjs'

desktop(
  'mismatch · plan and code are compared, one side is chosen, undone and kept after reload',
  async ({ page, click, button, picker, project, write, read, cli, state, text }) => {
    const readme = '# 대여소\n\n한 사람은 최대 3권까지 빌릴 수 있습니다.\n'
    write('README.md', readme)
    write('index.js', 'export function rent(books) {\n  return books.length <= 3\n}\n')
    cli.set({
      answer: {
        goal: '책을 빌린다.',
        reply: '한도를 비교했습니다.',
        mismatches: [
          {
            quote: '한 사람은 최대 3권까지 빌릴 수 있습니다.',
            title: '대여 한도',
            actual: '3권을 빌린 뒤에도 한 권을 더 빌릴 수 있다.',
            condition: '3권을 빌리면 더 빌릴 수 없다.',
            check: '네 번째 책을 빌려 확인',
            evidence: 'S1',
            screen: '/',
            existing: 0,
          },
        ],
        features: [],
      },
    })
    await picker(project)
    await click('프로젝트')
    await click('폴더 추가')
    await page.getByLabel('분석 방식').selectOption('review')
    await click('폴더 선택')
    await text('.mismatchNotice', '1건')
    assert.equal((await state()).features.length, 0)
    await click('불일치 확인')
    const card = page.locator('.mismatchCard')
    await card.getByText('한 사람은 최대 3권까지 빌릴 수 있습니다.', { exact: true }).waitFor()
    await card.locator('summary').click()
    await card.locator('.excerpt pre').filter({ hasText: 'books.length <= 3' }).waitFor()
    if (process.env.AIDE_SHOT) await page.screenshot({ path: process.env.AIDE_SHOT })
    await click('기획이 맞아요', card)
    await text('.mismatchDone', '기획 기준')
    let p = await state()
    assert.equal(p.features[0].condition, '3권을 빌리면 더 빌릴 수 없다.')
    assert.equal(read('README.md'), readme)
    await click('결정 취소')
    await card.waitFor()
    assert.equal((await state()).features.length, 0)
    await click('코드가 맞아요', card)
    await text('.mismatchDone', '코드 기준')
    await page.reload()
    await page.locator('.workspace').waitFor()
    assert.equal(await page.locator('.mismatchNav').count(), 0)
    await click('기획·정책')
    await click('의사결정 이력')
    await text('.planningTable', '대여 한도 · 코드 기준')
    p = await state()
    assert.equal(p.features[0].condition, '3권을 빌린 뒤에도 한 권을 더 빌릴 수 있다.')
    assert.ok(await button('기획·정책').isVisible())
  },
)
