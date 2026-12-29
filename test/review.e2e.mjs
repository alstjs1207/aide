import assert from 'node:assert/strict'
import { desktop } from './session.mjs'
desktop(
  'user review · start in chat, inspect local UI and save a direct result without an AI claim',
  async ({ page, app, write, picker, project, cli, click, ipc, text, state, inPreview }) => {
    write(
      'index.html',
      '<meta charset=utf-8><style>body{padding:50px}button{height:50px;width:120px}</style><h1>소식</h1><button id="notify" onclick="document.querySelector(\'output\').textContent=\'테스트 기기 수신 완료\'">푸시 알림</button><output></output>',
    )
    cli.set({
      answer: {
        goal: '기기 확인',
        reply: '',
        scenes: [{ ref: 'V1', title: '소식' }],
        prototypes: [],
        features: [
          {
            title: '푸시 알림 받기',
            condition: '테스트 기기에 알림이 표시된다.',
            check: '테스트 기기 수신 완료 표시 확인',
            reason: '기기에서 직접 확인합니다.',
            support: 'direct',
            evidence: 'S1,H:device',
            trace: '',
            expect: [],
            screen: 'V1',
            target: '#notify',
            missingUI: '',
          },
        ],
      },
    })
    await picker(project)
    await click('프로젝트 연결')
    await click('폴더 추가')
    await click('폴더 선택')
    await click('검증', page.locator('.inspector'))
    await page.locator('.reviewList').waitFor({ timeout: 24000 })
    await text('.reviewList', '사용자 확인 필요')
    await click('대화')
    const send = async (value) => {
      const field = page.getByLabel('메시지', { exact: true })
      await field.fill(value)
      await field.press('Enter')
      await page.waitForFunction(() => !document.querySelector('textarea[aria-label="메시지"]').value)
    }
    cli.set({ answer: { reply: '화면 설명입니다.\n'.repeat(40) } })
    await send('화면 설명해줘')
    await text('.talk .assistant', '화면 설명입니다.')
    const reviewVisible = () => {
      const el = document.querySelector('.verification .reviewList')
      if (!el) return false
      const top = el.getBoundingClientRect().top
      const box = el.closest('.verification').getBoundingClientRect()
      return top >= box.top - 1 && top < box.bottom
    }
    assert.equal(await page.evaluate(reviewVisible), false)
    await page.locator('.reviewQueue').click()
    await page.waitForFunction(reviewVisible)
    cli.set({ error: 'unexpected AI request' })
    await page.locator('.verification .reviewList button').first().click()
    await text('.reviewDetail', '테스트 기기 수신 완료')
    await click('대화로 확인 시작')
    await text('.talk .assistant', '확인을 시작합니다')
    assert.equal(await page.locator('.talk .reviewDetail').count(), 0)
    await send('취소')
    await text('.talk', '중단했어요')
    await send('푸시 알림 확인하자')
    await click('검증', page.locator('.inspector'))
    await text('.reviewDetail', '사용자 확인 중')
    await page.locator('.reviewMark').waitFor()
    // Its outline lets the element through. Only the badge opens the check.
    await click('대화')
    await page.locator('.reviewMark span').click()
    await text('.reviewDetail', '사용자 확인 중')
    await page.getByRole('button', { name: '영역 선택 푸시 알림', exact: true }).click({ timeout: 4000 })
    await page.locator('.touchOutline').waitFor()
    await click('로컬 화면 실행')
    await page.getByRole('button', { name: '이 화면 가져오기' }).waitFor()
    assert.equal(
      await inPreview(
        "document.querySelector('button').click();document.querySelector('output').textContent",
      ),
      '테스트 기기 수신 완료',
    )
    await click('실행 종료')
    await click('대화')
    await send('아직 모르겠어')
    await text('.talk', '저장하지 않았어요')
    assert.equal((await state()).features[0].proof, null)
    await send('응, 정상적으로 됐어')
    await click('검증', page.locator('.inspector'))
    await text('.reviewDetail', '직접 확인 통과')
    const result = await ipc('boot')
    assert.equal(result.report.done, 1)
    assert.equal(result.p.features[0].proof.method, '사용자 직접 확인 · 대화')
    assert.equal(await page.locator('.reviewMark[data-state=verified]').count(), 1)
    await click('기능 맵')
    await text('.atlasInspector', '100%')
  },
)
