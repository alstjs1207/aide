import assert from 'node:assert/strict'
import fs from 'node:fs'
import { desktop } from './session.mjs'

if (process.env.AIDE_LIVE_CANVAS !== '1')
  throw Error('Requires explicit opt-in to one live AI request.')
const provider = process.env.AIDE_LIVE_PROVIDER === 'claude' ? 'Claude' : 'Codex'
desktop(
  'evidence · ' +
    provider +
    ' locates a real implementation, quoted lines require review and a source edit expires them',
  async ({ page, write, read, connect, click, dialog, state, done, text, screenshot }) => {
    if (provider === 'Claude') {
      await click('설정')
      await click('Claude 사용')
      await page.locator('.providerCard.claude.selected').waitFor()
      await click('작업 공간으로')
    }
    write('index.html', '<meta charset="utf-8"><title>쿠폰</title><h1>결제 금액 계산</h1>')
    const code = 'export function priceAfterCoupon(amount) {\n  return Math.max(0, amount - 3000)\n}\n'
    write('coupon.js', code)
    write('기획.md', '쿠폰 적용 금액은 주문 금액에서 3,000원을 뺀 값이다. 0원보다 작아지지 않는다.')
    await connect('쿠폰 적용 금액 계산')
    await page.locator('.account .online').waitFor({ timeout: 18000 })
    await click('완료 조건 추가')
    await page.getByPlaceholder('결제 재시도').fill('쿠폰 할인 계산')
    await page
      .getByPlaceholder(/결제 실패 후/)
      .fill(
        'coupon.js의 priceAfterCoupon은 주문 금액에서 3,000원을 빼고 음수이면 0을 반환한다. 할인 계산은 서버 연결 없이 동작한다.',
      )
    await dialog.getByRole('checkbox', { name: 'coupon.js' }).check()
    await click('완료 조건 추가', dialog)
    await done()
    await click('기획')
    await click('AI로 진척 분석')
    await page
      .locator('.phaseReason')
      .filter({ hasText: '저장 전' })
      .or(page.locator('.toast.bad'))
      .first()
      .waitFor({ timeout: 200000 })
    if (await page.locator('.toast.bad').count())
      throw Error(await page.locator('.toast.bad').innerText())
    await text('.phaseReason', '코드 후보')
    await click('진척 저장')
    await page.locator('.evidenceSummary').filter({ hasText: '코드 후보' }).waitFor()
    const f = (await state()).features[0]
    assert.equal(f.suggestion.method, provider)
    assert.equal(f.suggestion.file, 'coupon.js')
    assert.ok(f.suggestion.start <= 2 && f.suggestion.end >= 2)
    const metrics = () => page.locator('.sfMeter b').allTextContents()
    assert.deepEqual(await metrics(), ['0%', '0%', '100%'])
    await page.locator('.sfMeter.unknown').click()
    await click('코드 근거 연결')
    await text('.excerpt pre', 'Math.max(0, amount - 3000)')
    await page
      .getByLabel('판단 이유')
      .fill('주문 금액에서 3,000원을 빼고 결과의 하한을 0으로 제한합니다.')
    await click('검토한 코드 연결')
    await text('.ledgerDetail .verdict', '구현 근거')
    await page.locator('.ledgerTabs .implemented').click()
    await text('.ledgerFormula', '1점 ÷ 1점')
    await text('.ledgerRecord', 'Math.max')
    assert.deepEqual(await metrics(), ['100%', '0%', '0%'])
    const dir = process.env.AIDE_EVIDENCE
    if (dir) {
      fs.mkdirSync('.tmp/' + dir, { recursive: true })
      await page.mouse.move(4, 120)
      await screenshot(dir + '/' + provider.toLowerCase() + '-citation', 1440, 900)
    }
    await click('닫기', dialog)
    assert.equal(read('coupon.js'), code)
    write('coupon.js', code.replace('3000', '100'))
    // Opening the calculation must compare against disk even before the next auto-scan.
    await page.locator('.sfMeter.implemented').click()
    await text('.ledgerWarn', 'coupon.js')
    assert.deepEqual(await metrics(), ['0%', '0%', '100%'])
    console.log('reviewed ' + provider + ' citation in coupon.js, then invalidated by a disk edit')
  },
  { liveCanvas: true, timeout: 280000 },
)
