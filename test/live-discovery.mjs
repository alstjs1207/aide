import fs from 'node:fs'
import assert from 'node:assert/strict'
import { desktop } from './session.mjs'

if (process.env.AIDE_LIVE_CANVAS !== '1') throw Error('Explicit opt-in to a live AI request is required')
const provider = process.env.AIDE_LIVE_PROVIDER === 'claude' ? 'Claude' : 'Codex'
desktop(
  'discover · real ' +
    provider +
    ' finds the coupon feature, registers it with its code and claims no test',
  async ({ click, write, read, page, connect, state, text, screenshot }) => {
    if (provider === 'Claude') {
      await click('설정')
      await click('Claude 사용')
      await page.locator('.providerCard.claude.selected').waitFor()
      await click('작업 공간으로')
    }
    const source = 'export function applyCoupon(total) {\n  return Math.max(0, total - 3000)\n}'
    write('price.js', source)
    write(
      '기획.md',
      '작은 상점에서 쿠폰을 적용한다. 결제할 금액에 3,000원 할인을 적용하며 최저 금액은 0원이다.',
    )
    await connect()
    await click('AI 기능 분석')
    const ended = page.locator('.toast').filter({ hasText: /목록에 추가했어요|기능이 없어요/ })
    await ended.or(page.locator('.toast.bad')).first().waitFor({ timeout: 255000 })
    if (await page.locator('.toast.bad').count()) throw Error(await page.locator('.toast').innerText())
    const { discovery, features } = await state()
    assert.equal(discovery.name, provider)
    const found = features.find(
      (f) =>
        f.implementation?.file === 'price.js' &&
        /쿠폰|할인|금액|결제|coupon/i.test(f.title + f.condition),
    )
    assert.ok(found, JSON.stringify(features))
    // Reading the code is no test of it.
    assert.ok(features.every((f) => !f.proof))
    assert.equal(read('price.js'), source)
    await page.locator('.sfMeter.implemented').click()
    await text('.excerpt pre', 'total - 3000')
    const dir = process.env.AIDE_DISCOVERY
    if (dir) {
      fs.mkdirSync('.tmp/' + dir, { recursive: true })
      await screenshot(dir + '/' + provider.toLowerCase() + '-found', 1440, 900)
    }
    const { start, end } = found.implementation
    console.log('registered', provider, found.title, 'price.js', start, end)
  },
  { liveCanvas: true, timeout: 280000 },
)
