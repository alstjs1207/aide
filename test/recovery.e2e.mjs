import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { launch, createRoot } from './app.mjs'

test('startup · both files unreadable, retry after repair and relaunch from backup', async () => {
  const folder = createRoot()
  const data = path.join(folder, 'workspace')
  fs.mkdirSync(data)
  const index = path.join(data, 'index.json')
  fs.writeFileSync(index, 'corrupt')
  fs.writeFileSync(index + '.bak', '{"list":false}')
  let ctx
  try {
    ctx = await launch(folder, { ready: '.splash button' })
    await ctx.page.getByText(/파일을 보존했습니다/).waitFor()
    assert.equal(fs.readFileSync(index, 'utf8'), 'corrupt')
    assert.equal(fs.readFileSync(index + '.bak', 'utf8'), '{"list":false}')
    fs.writeFileSync(index, '{"list":[]}')
    await ctx.page.getByRole('button', { name: '다시 열기' }).click()
    await ctx.page.locator('.workspace').waitFor()
    await ctx.page.getByRole('button', { name: '결제 요청', exact: true }).click()
    await ctx.page.locator('.sidebar .chosen').filter({ hasText: '결제 요청' }).waitFor()
    assert.deepEqual(ctx.errors, [])
    await ctx.app.close()
    ctx = null
    const info = JSON.parse(fs.readFileSync(index, 'utf8')).list[0]
    const project = path.join(data, info.id + '.json')
    const backup = JSON.parse(fs.readFileSync(project + '.bak', 'utf8'))
    fs.writeFileSync(project, 'broken')
    ctx = await launch(folder)
    await ctx.page.getByText(/이전 저장본에서 기록을 복원/).waitFor()
    const { p } = await ctx.page.evaluate(() => window.aide.request('boot'))
    assert.equal(p.id, info.id)
    assert.equal(p.focus, backup.focus)
    assert.equal(p.recovered, true)
    assert.deepEqual(ctx.errors, [])
  } finally {
    await ctx?.app.close()
    fs.rmSync(folder, { recursive: true, force: true })
  }
})
