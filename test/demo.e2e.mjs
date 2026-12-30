import { desktop } from './session.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

desktop(
  'demo · checking evidence before implementation cannot strand the guided exercise',
  async ({ click, page, button, state }) => {
    await click('검증')
    const verify = button('결제 재시도 검증하기')
    assert.ok(await verify.isDisabled())
    await click('대화')
    assert.equal((await state()).features[1].status, 'plan')
    await click('이 화면에서 바로 재시도')
    await click('검증')
    assert.ok(await button('결제 재시도 검증하기').isDisabled())
    await click('대화')
    await button('예제에 버튼 구현하기').waitFor()
  },
)
desktop(
  'demo · fail a real retry, restore it and complete the next milestone',
  async ({ state, click, page, text, button, see }) => {
    assert.equal(await page.title(), 'Aide')
    await page.waitForFunction(() => document.querySelector('.brand .mark')?.naturalWidth > 0)
    const jelly = page.locator('.goalHeading .jelly')
    const initialJelly = await jelly.getAttribute('src')
    await click('결제 요청')
    assert.equal(await button('다음 · 결제 재시도').count(), 0)
    await click('검증')
    await click('다음 · 결제 재시도')
    await click('이 화면에서 바로 재시도')
    await click('예제에 버튼 구현하기')
    await button('결제 재시도 검증하기').waitFor()
    const p = await state()
    const file = path.join(p.root, 'retry.js'),
      original = fs.readFileSync(file, 'utf8')
    fs.writeFileSync(file, original.replace('success.html', 'failed.html'))
    await click('결제 재시도 검증하기')
    await text('.topic .state', '검증 실패')
    await text('.pad', '예상한 결과')
    await see('1 / 3 통과')
    fs.writeFileSync(file, original)
    await click('결제 재시도 다시 검증')
    await text('.topic .state', '검증 통과')
    await see('2 / 3 통과')
    await click('다음 · 중복 주문 방지')
    await click('중복 주문 방지 검증하기')
    await see('3 / 3 통과')
    await page.waitForFunction(() => document.querySelector('.goalHeading .jelly')?.naturalWidth > 0)
    assert.notEqual(await jelly.getAttribute('src'), initialJelly)
    assert.equal((await state()).features[1].history.filter((x) => x.result).length, 2)
    await click('대화')
    await see('이번 목표를 모두 확인했어요.')
  },
)
desktop(
  'demo · changes to the shared order display invalidate prior payment evidence',
  async ({ state, click, see }) => {
    const p = await state()
    fs.appendFileSync(
      path.join(p.root, 'order.js'),
      '\ndocument.querySelector("#order").textContent = "wrong"',
    )
    await click('변경 사항 분석')
    await see('0 / 3 통과')
    const order = (await state()).features[0]
    assert.equal(order.status, 'stale')
    await click('결제 요청')
    await click('결제 요청 검증하기')
    await see('검증 실패')
  },
)
