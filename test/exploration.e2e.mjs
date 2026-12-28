import assert from 'node:assert/strict'
import { desktop } from './session.mjs'

desktop(
  'exploration · booking, saving and cancelling run in the private copy, leaving the app does not',
  async ({ click, write, cli, state, picker, project, page }) => {
    const button = (id, label, result) =>
      '<button class="act" id="' + id + '" onclick="show(\'' + result + '\')">' + label + '</button>'
    write(
      'index.html',
      '<!doctype html><meta charset="utf-8"><title>예약</title><h1>좌석</h1>' +
        button('book', '예약하기', '예약 완료') +
        button('stop', '예약 취소', '취소 완료') +
        button('pay', '결제하기', '결제 시작') +
        '<p id="result">대기</p><script>const show=(t)=>{localStorage.last=t;document.querySelector("#result").textContent=t}</script>',
    )
    cli.set({
      answer: {
        goal: '좌석 예약',
        reply: '예약 결과 확인',
        scenes: [{ ref: 'V1', title: '좌석' }],
        features: [
          {
            title: '좌석 제목',
            condition: '좌석 화면에 예약하기가 표시된다',
            check: '예약하기 버튼 확인',
            screen: 'V1',
            target: '#book',
            reason: '첫 화면',
            support: 'direct',
            evidence: 'S1',
            trace: '',
            expect: [],
            missingUI: '',
          },
        ],
        policies: [],
      },
    })
    await picker(project)
    await click('프로젝트 연결')
    await click('폴더 추가')
    await click('폴더 선택')
    await page.locator('.autoSummary').waitFor({ timeout: 25000 })
    const { raw } = cli.last()
    const observed = raw.slice(raw.indexOf('"traces"'))
    assert.match(observed, /예약 완료/)
    assert.match(observed, /취소 완료/)
    // The source contains this text, but no trace ever pressed the button.
    assert.doesNotMatch(observed, /‘결제 시작’ 표시/)
    assert.ok((await state()).automation.scenes >= 1)
  },
)
