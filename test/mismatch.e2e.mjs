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
    await click('프로젝트 연결')
    await click('폴더 추가')
    await page.getByLabel('분석 방식').selectOption('review')
    await click('폴더 선택')
    await text('.mismatchNotice', '1건')
    assert.equal((await state()).features.length, 0)
    await click('기획과 코드 불일치 확인')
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

desktop(
  'comparison · no difference still shows what was compared, and a missed one can be added by hand',
  async ({ page, click, button, picker, project, write, cli, state, text }) => {
    write(
      'README.md',
      '# 대여소\n\n한 사람은 최대 3권까지 빌릴 수 있습니다.\n\n반납은 7일 안에 합니다.\n',
    )
    write('index.js', 'export function rent(books) {\n  return books.length <= 3\n}\n')
    cli.set({
      answer: { goal: '책을 빌린다.', reply: '확인했습니다.', mismatches: [], features: [] },
      compare: [
        { text: '최대 3권', verdict: 'match', evidence: 'S1' },
        { text: '7일', verdict: 'missing', note: '반납 기한 코드가 없습니다.' },
      ],
    })
    await picker(project)
    await click('프로젝트 연결')
    await click('폴더 추가')
    await page.getByLabel('분석 방식').selectOption('review')
    await click('폴더 선택')
    await page.locator('.reviewSummary, .discoveryLine, .reviewAlert').first().waitFor()
    await click('작업 공간으로')
    await page.locator('.compareNav').filter({ hasText: '0' }).click()
    const range = page.getByRole('region', { name: '비교한 범위' })
    await range
      .getByText('문서 1개의 기획 문장 2개 중 2개를 코드와 비교했어요', { exact: false })
      .waitFor()
    await range.locator('summary').filter({ hasText: '구현을 찾지 못함' }).click()
    await range.getByText('반납 기한 코드가 없습니다.', { exact: false }).waitFor()
    await button('불일치로 추가 · 반납은 7일 안에 합니다.', range).click()
    const form = page.getByRole('form', { name: '불일치 직접 추가' })
    assert.equal(await form.getByLabel('기획 문장').inputValue(), '반납은 7일 안에 합니다.')
    await form.getByLabel('현재 동작').fill('반납 기한 없이 계속 빌릴 수 있다.')
    await click('불일치 추가', form)
    const card = page.locator('.mismatchCard')
    await card.getByText('직접 추가한 항목', { exact: false }).waitFor()
    await click('기획이 맞아요', card)
    await text('.mismatchDone', '기획 기준')
    assert.equal((await state()).features[0].condition, '반납은 7일 안에 합니다.')
    await click('직접 추가')
    await form.getByLabel('기획 문장').fill('문서에 없는 문장입니다.')
    await form.getByLabel('현재 동작').fill('다르다')
    await click('불일치 추가', form)
    await text('.pageFeedback.bad', '기획 문서에서 이 문장을 찾지 못했어요')
    assert.equal((await state()).mismatches.length, 1)
  },
)
