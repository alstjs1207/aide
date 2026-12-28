// Uses a temporary profile and the locally authenticated CLI status commands only.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { launch, createRoot } from './app.mjs'

test('live accounts · restart restores Claude, switching back restores Codex', async () => {
  const profile = createRoot()
  let ctx
  try {
    for (const provider of ['Codex', 'Claude', 'Codex']) {
      ctx = await launch(profile, { cli: null })
      const { page, app, errors } = ctx
      const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
      await page.locator('.account .online').waitFor({ timeout: 15000 })
      assert.equal((await page.locator('.account').innerText()).trim(), provider)
      await click('설정')
      await page.locator('.providerCard.' + provider.toLowerCase() + '.selected').waitFor()
      if (provider === 'Claude') {
        await page.mouse.move(5, 120)
        await ctx.screenshot('settings-claude11', 1320, 834)
      }
      const next = provider === 'Codex' ? 'Claude' : 'Codex'
      await click(next + ' 사용')
      await page.locator('.providerCard.' + next.toLowerCase() + '.selected').waitFor({ timeout: 15000 })
      assert.deepEqual(errors, [])
      await app.close()
      ctx = null
    }
  } finally {
    await ctx?.app.close()
    fs.rmSync(profile, { recursive: true, force: true })
  }
})
