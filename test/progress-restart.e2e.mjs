import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { launch, createRoot } from './app.mjs'
import { condition, layout } from './canvas-flow.mjs'
test('progress · persist a planned page, custom weighting, proof and legacy demo history across restart', async () => {
  const dir = createRoot()
  let ctx
  const start = async () => {
    ctx = await launch(dir)
    await ctx.page.locator('.account .online').waitFor()
  }
  const request = async (op, args = {}) => {
    const r = await ctx.page.evaluate(
      async ([op, args]) => {
        const boot = await window.aide.request('boot')
        return op === 'boot' ? boot : window.aide.request(op, { project: boot.p.id, ...args })
      },
      [op, args],
    )
    assert.ok(!r.error, r.error)
    return r.p
  }
  const stop = async () => {
    assert.deepEqual(ctx.errors, [])
    await ctx.app.close()
    ctx = null
  }
  try {
    await start()
    const legacy = (await request('boot')).features[0]
    const q = {
      ...condition,
      files: ['order.js'],
      route: '/ticket',
      layout: { ...layout, kind: 'list', items: ['상품', '금액'] },
    }
    ctx.cli.set({ answer: { reply: '구매 내역', features: [q] } })
    const proposed = await request('ai', { mode: 'plan', text: '영수증' })
    const added = await request('approve', { id: proposed.proposals[0].id })
    const f = added.features.at(-1)
    const next = await request('effort', {
      id: f.id,
      version: f.version,
      values: [100, 100, 40, 100, 0],
      weights: [10, 10, 50, 0, 10, 20],
    })
    await stop()
    await start()
    const restored = await request('boot')
    assert.deepEqual(restored.features[0], legacy)
    assert.deepEqual(restored.features.at(-1), next.features.at(-1))
    await ctx.page.locator('.planned .sketch.list').waitFor()
    assert.equal(await ctx.page.locator('.navrow.chosen .sideScore').innerText(), '확인 필요')
    assert.deepEqual(await ctx.page.locator('.sfMeter b').allTextContents(), ['50%', '25%', '25%'])
    await ctx.page.locator('.sfMeter.unknown').click()
    await ctx.page.locator('.ledgerDetail').getByText(q.title, { exact: true }).waitFor()
    await ctx.page.locator('.ledgerTabs .implemented').click()
    await ctx.page.locator('.ledgerItem').filter({ hasText: '중복 주문 방지' }).click()
    await ctx.page
      .locator('.excerpt pre')
      .getByText(/paid.has/)
      .first()
      .waitFor()
    await stop()
  } finally {
    await ctx?.app.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
