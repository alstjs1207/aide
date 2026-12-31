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
    await page.getByLabel(/기존 기록은 원래 항목에 남기고/).waitFor({ state: 'attached' })
    await page.locator('.connectMore summary').click()
    await page.getByLabel(/기존 기록은 원래 항목에 남기고/).check()
    await page.locator('.autoDiscover input').uncheck()
    await click('폴더 선택')
    await page.locator('.configPage.projectGoal').waitFor()
    await page.keyboard.press('Escape')
    await done()
    const empty = await ipc('boot')
    assert.equal(empty.p.root, root)
    assert.equal(empty.p.features.length, 0)
    const { p, report, error } = await ipc('discover', { project: empty.p.id, provider: 'codex' })
    assert.equal(error, undefined)
    assert.equal(p.discovery.provider, 'codex')
    const check = checkDiscovered(p)
    assert.equal(report.verified.count, 0)
    await page.reload()
    await page.locator('.growthCard[data-project=true]').waitFor()
    await capture('registered')
    fs.writeFileSync(folder + '/result.json', JSON.stringify({ ...check, report }, null, 2) + '\n')
  },
  { liveCanvas: true, timeout: 550000 },
)
