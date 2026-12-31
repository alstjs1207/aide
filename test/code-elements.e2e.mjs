import assert from 'node:assert/strict'
import { desktop } from './session.mjs'

desktop(
  'source controls · connect, find current policy, record a separate goal and rescan without a browser',
  async ({ write, page, picker, project, click, state, text, cli, viewCount }) => {
    const html =
      '<title>예약</title><button id="cancel" onclick="cancel()">예약 취소</button>\n<script>function cancel(){ if(days <= 10) removeBooking() }</script>'
    write('index.html', html)
    write('README.md', '원래 문서에는 30일이라고 기재')
    cli.set({
      answer: {
        goal: '예약 취소',
        reply: '코드만 확인',
        scenes: [],
        features: [],
        policies: [
          {
            table: '',
            screen: '/',
            targets: ['#cancel'],
            fields: [],
            title: '취소 가능 기간',
            rule: '10일 이내에 취소할 수 있다.',
            evidence: ['S1'],
          },
        ],
      },
    })
    await picker(project)
    await click('프로젝트 연결')
    await click('폴더 추가')
    await page.locator('.connectMore summary').click()
    await page.getByLabel('분석 방식').selectOption('code')
    await click('폴더 선택')
    const search = page.getByLabel('코드 요소 검색')
    await search.waitFor({ timeout: 18000 })
    await search.fill('예약 취소')
    await page.locator('.sourceChoices button').click()
    await text('.sourceControls .screenPlans > article', '10일 이내')
    await text('.sourcePath', 'index.html 1행')
    await page.locator('.sourcePath button').click()
    await text('dialog pre mark', '예약 취소')
    await page.keyboard.press('Escape')
    await page.locator('dialog[open]').waitFor({ state: 'hidden' })
    await text('.policySource', '실행 미확인')
    const before = await state()
    assert.equal(before.codeOnly, true)
    assert.equal(before.automation.explored, 0)
    assert.equal(before.agents, undefined)
    assert.ok(!before.screens[0].pic)
    assert.match(before.screenPlans[0].elements[0], /^code:/)
    assert.match(cli.last().raw, /codeElements/)
    assert.doesNotMatch(cli.last().raw, /원래 문서에는/)
    await page.getByLabel('요소 변경 기획').fill('30일로 연장')
    await click('사용자 기획 저장')
    await text('.sourceControls .screenPlans > article', '30일로 연장')
    write('index.html', '\n' + html.replace('10', '15'))
    await click('변경 사항 분석')
    await text('.sourcePath', 'index.html 2행')
    await text('.sourceControls .policySource', '이전 코드 기준')
    await text('.sourceControls .screenPlans > article', '30일로 연장')
    assert.equal(await viewCount(), 0)
    assert.ok(!(await state()).screens[0].pic)
  },
)
