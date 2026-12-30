import assert from 'node:assert/strict'
import fs from 'node:fs'
import { desktop } from './session.mjs'
import { checkDiscovered } from './self-discovery-check.mjs'

if (process.env.AIDE_LIVE_CANVAS !== '1') throw Error('Explicit opt-in to a live AI request is required')

desktop(
  'discover · real Codex finds both features in the original project with no saved conditions',
  async ({ page, click, picker, ipc, screenshot, done }) => {
    const out = 'aide-discovery'
    const folder = '.tmp/' + out
    fs.mkdirSync(folder, { recursive: true })
    const capture = async (name) => {
      await page.mouse.move(4, 120)
      await screenshot(out + '/' + name)
    }
    const root = fs.realpathSync(process.cwd())
    await picker(root)
    await click('프로젝트 연결')
    await click('폴더 추가')
    assert.ok(await page.locator('.autoDiscover input').isChecked())
    await page.getByLabel('분석 방식').selectOption('review')
    await click('폴더 선택')
    await page.locator('.configPage.discovery').waitFor()
    await capture('analysis')
    const review = page.locator('.reviewList')
    await review
      .or(page.locator('.reviewAlert'))
      .or(page.locator('.reviewEmpty .primary'))
      .first()
      .waitFor({ timeout: 500000 })
    if (!(await review.count())) throw Error(await page.locator('.configPage').innerText())
    const { p, report, discoveryStale } = await ipc('boot')
    assert.equal(p.demo, false)
    assert.equal(p.root, root)
    assert.equal(p.goal, '')
    assert.equal(p.features.length, 0)
    assert.equal(p.discovery.provider, 'codex')
    assert.equal(discoveryStale, false)
    assert.equal(report.total, 0)
    console.log(
      'fresh automatic analysis',
      p.discovery.items.map((r) => [r.title, r.reference, r.analysisRound]),
    )
    const check = await checkDiscovered(page, p, capture)
    // The only approval in this test occurs inside the temporary user profile.
    for (const f of check.found) {
      await page
        .locator('.reviewList button')
        .nth(f.index - 1)
        .click()
      await page.locator('.reviewSource input').check()
    }
    assert.equal((await ipc('boot')).report.total, 0)
    await click('선택 확정')
    await done()
    await page.locator('.growthCard[data-project=true]').waitFor()
    const final = await ipc('boot')
    assert.equal(final.report.total, 2)
    assert.equal(final.report.implemented.count, 2)
    assert.equal(final.report.verified.count, 0)
    assert.equal(final.p.discovery.items.length, check.suggestions - 2)
    for (const f of check.found) {
      const pin = final.p.features.find((item) => item.title === f.title)?.implementation
      assert.equal(pin?.file, f.file)
      assert.equal(pin.digest, f.digest)
      assert.equal(pin.start, f.start)
      assert.equal(pin.end, f.end)
    }
    await capture('confirmed')
    fs.writeFileSync(
      folder + '/result.json',
      JSON.stringify({ ...check, before: report, temporaryApproval: final.report }, null, 2) + '\n',
    )
  },
  { liveCanvas: true, timeout: 550000 },
)
