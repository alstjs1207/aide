import { launch, createRoot } from './app.mjs'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import sharp from 'sharp'
const folder = createRoot()
let instance
try {
  instance = await launch(folder)
  const { page } = instance
  async function screenshot(name, width = 1440, height = 900) {
    await page.waitForFunction(() =>
      [...document.querySelectorAll('.codeSurface')].every((el) => el.dataset.ready === 'true'),
    )
    await instance.screenshot(name, width, height)
    const image = sharp('.tmp/' + name + '.png')
    const metadata = await image.metadata()
    assert.deepEqual([metadata.width, metadata.height], [width, height], name)
    const stats = await image.resize(160).stats()
    assert.ok(
      stats.channels.slice(0, 3).every((channel) => channel.stdev > 5),
      name + ' must not be blank',
    )
    const problems = await page.evaluate(() => {
      const issues = []
      const rect = (selector) => document.querySelector(selector)?.getBoundingClientRect()
      const board = rect('.board')
      if (
        !board ||
        board.width < 300 ||
        board.left < rect('.sidebar').right - 1 ||
        board.right > rect('.inspector').left + 1
      )
        issues.push('overlapping panels')
      const inspectorBody = document.querySelector(
        '.inspector .tabs button:first-child[aria-pressed=true]',
      )
        ? '.composeBox'
        : '.inspector .pad'
      for (const selector of [
        '.titlebar nav',
        '.sidebar footer',
        '.boardhead',
        '.inspector .tabs',
        '.tools',
        inspectorBody,
      ]) {
        const r = rect(selector)
        if (!r && selector === '.tools' && document.querySelector('.graph')) continue
        if (
          !r ||
          !r.width ||
          r.left < 0 ||
          r.top < 0 ||
          r.right > innerWidth + 1 ||
          r.bottom > innerHeight + 1
        )
          issues.push(selector)
      }
      const actions = rect('.headActions')
      if (actions && rect('.segment').right > actions.left + 1) issues.push('toolbar overlap')
      if (
        [...document.querySelectorAll('.focused .codeSurface')].some((i) => i.dataset.ready !== 'true')
      )
        issues.push('code frame not ready')
      if (
        document.documentElement.scrollWidth > innerWidth ||
        document.documentElement.scrollHeight > innerHeight
      )
        issues.push('document overflow')
      return issues
    })
    assert.deepEqual(problems, [], name + ' layout')
  }
  await page.waitForFunction(
    () => !!document.querySelector('.focused .codeSurface[data-ready=true] .canvasSnapshot'),
  )
  await screenshot('workspace')
  await screenshot('small', 940, 658)
  const button = (name) => page.getByRole('button', { name, exact: true }).first()
  for (const [name, key] of [
    ['기능 맵', 'map'],
    ['아키텍처', 'architecture'],
    ['마일스톤', 'milestone'],
  ]) {
    await button(name).click()
    await screenshot(key, 1250, 824)
  }
  await button('캔버스').click()
  await button('나란히').click()
  await screenshot('compare', 1300, 820)
  await button('목표 시안').click()
  await button('주문 확인').click()
  await screenshot('checkout', 1300, 820)
  await button('결제 재시도').click()
  await button('이 화면에서 바로 재시도').click()
  await button('예제에 버튼 구현하기').click()
  await button('결제 재시도 검증하기').waitFor()
  await screenshot('implemented', 1360, 876)
  await button('결제 재시도 검증하기').click()
  await page.getByText('2 / 3 통과', { exact: true }).waitFor()
  await screenshot('verified', 1360, 876)
  await page.keyboard.press('Meta+k')
  await page.locator('dialog').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('dialog').waitFor({ state: 'hidden' })
  await page.keyboard.press('Meta+b')
  await page.locator('.sidebar').waitFor({ state: 'hidden' })
  assert.deepEqual(instance.errors, [])
  console.log('OK   desktop views, inspector and keyboard shortcuts')
} finally {
  await instance?.app.close()
  fs.rmSync(folder, { recursive: true, force: true })
}
