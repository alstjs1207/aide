import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { PNG } from 'pngjs'
import { createRoot, launch } from './app.mjs'

test('image storage · restart with pending draft, apply to sample SVG slot, restart and reselect the PNG', async () => {
  const profile = createRoot()
  const data = new PNG({ width: 120, height: 120 })
  data.data.fill(223)
  const png = PNG.sync.write(data)
  let ctx
  const start = async () => {
    ctx = await launch(profile)
    await ctx.page.locator('.account .online').waitFor()
  }
  const click = async (name) => ctx.page.getByRole('button', { name, exact: true }).first().click()
  const state = async () => (await ctx.page.evaluate(() => window.aide.request('boot'))).p
  const quit = async () => {
    assert.deepEqual(ctx.errors, [])
    await ctx.app.close()
    ctx = null
  }
  try {
    await start()
    const p = await state()
    const markup = path.join(p.root, 'failed.html')
    const source = fs.readFileSync(markup, 'utf8')
    const original = fs.readFileSync(path.join(p.root, 'declined.svg'))
    await click('영역 선택 결제 오류')
    await click('대화에 추가')
    await click('이미지 수정')
    await ctx.page.getByLabel('이미지 요청').fill('원본을 유지하고 새 이미지로 변경')
    ctx.cli.set({ image: png.toString('base64') })
    await click('이미지 수정 요청')
    await ctx.page.locator('.canvasArt').waitFor()
    const reference = PNG.sync.read(Buffer.from(ctx.cli.last().reference, 'base64'))
    assert.ok(reference.width < 360 && reference.height < 650)
    const draft = (await state()).screens[1].images[0]
    assert.equal(fs.readFileSync(markup, 'utf8'), source)
    await quit()
    await start()
    await ctx.page.locator('.imageSnippet').click()
    await ctx.page.waitForFunction(() => document.querySelector('.artPhoto img')?.naturalWidth === 120)
    await click('이미지 적용')
    await ctx.page.locator('.artSaved').waitFor()
    assert.equal(fs.readFileSync(markup, 'utf8'), source.replace('declined.svg', draft.asset))
    assert.deepEqual(fs.readFileSync(path.join(p.root, 'declined.svg')), original)
    await quit()
    await start()
    assert.equal((await state()).screens[1].images[0].linked, true)
    await click('영역 선택 결제 오류')
    await click('대화에 추가')
    await click('이미지 수정')
    await ctx.page.waitForFunction(() => document.querySelector('.artPhoto img')?.naturalWidth === 120)
    assert.deepEqual(fs.readFileSync(path.join(p.root, draft.asset)), png)
    await quit()
  } finally {
    await ctx?.app.close()
    fs.rmSync(profile, { force: true, recursive: true })
  }
})
