import fs from 'node:fs'
import assert from 'node:assert/strict'
import { desktop } from './session.mjs'

if (process.env.AIDE_LIVE_CANVAS !== '1') throw Error('Explicit opt-in to a live AI request is required')
const provider = process.env.AIDE_LIVE_PROVIDER === 'claude' ? 'Claude' : 'Codex'
desktop(
  'discover · real ' +
    provider +
    ' finds the coupon feature automatically and only a reviewed excerpt gets credit',
  async ({ click, write, read, page, picker, project, state, done, text, screenshot }) => {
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
    await picker(project)
    await click('프로젝트 연결')
    await click('폴더 추가')
    await page.getByLabel('분석 방식').selectOption('review')
    await click('폴더 선택')
    const review = page.locator('.reviewList')
    await review
      .or(page.locator('.reviewAlert'))
      .or(page.locator('.reviewEmpty .primary'))
      .first()
      .waitFor({ timeout: 255000 })
    if (!(await review.count())) throw Error(await page.locator('.configPage').innerText())
    const { discovery, features } = await state()
    assert.equal(features.length, 0)
    assert.equal(discovery.name, provider)
    const n = discovery.items.findIndex(
      (q) =>
        q.candidate?.file === 'price.js' && /쿠폰|할인|금액|결제|coupon/i.test(q.title + q.condition),
    )
    assert.ok(n >= 0, JSON.stringify(discovery.items))
    await review.locator('button').nth(n).click()
    await text('.reviewSource pre', 'total - 3000')
    const save = async (name) => {
      const dir = process.env.AIDE_DISCOVERY
      if (dir) {
        fs.mkdirSync('.tmp/' + dir, { recursive: true })
        await page.mouse.move(6, 100)
        await screenshot(dir + '/' + provider.toLowerCase() + '-' + name, 1440, 900)
      }
    }
    await save('discovery')
    const code = page.locator('.reviewSource input')
    await code.check()
    await save('choice')
    assert.equal((await state()).features.length, 0)
    await click('선택 확정')
    await done()
    await page.locator('.growthCard[data-project=true]').waitFor()
    assert.equal((await state()).features.length, 1)
    assert.deepEqual(await page.locator('.sfMeter b').allTextContents(), ['100%', '0%', '0%'])
    assert.equal(read('price.js'), source)
    await page.locator('.sfMeter.implemented').click()
    await text('.excerpt pre', 'total - 3000')
    await save('credit')
    console.log(
      'confirmed',
      provider,
      discovery.items[n].title,
      'price.js',
      discovery.items[n].candidate.start,
      discovery.items[n].candidate.end,
    )
  },
  { liveCanvas: true, timeout: 280000 },
)
