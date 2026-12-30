import { desktop } from './session.mjs'
import assert from 'node:assert/strict'
import http from 'node:http'

const ready = '.frame.focused .codeSurface[data-ready=true] .canvasSnapshot'
const pan = (page, deltaX) => page.locator('.board .canvas').dispatchEvent('wheel', { deltaX })
async function roundTrip(page) {
  await pan(page, 3000)
  await page.locator('.frame.focused').waitFor({ state: 'detached' })
  await pan(page, -3000)
  await page.locator(ready).waitFor()
  assert.equal(await page.locator(ready).getAttribute('data-restored'), 'true')
  assert.equal(await page.locator(ready).evaluate((el) => getComputedStyle(el).animationName), 'none')
}
const pixels = (page) =>
  page.locator(ready).evaluate((canvas) => {
    const ctx = canvas.getContext('2d')
    return [
      [10, 10],
      [canvas.width - 10, canvas.height - 10],
    ].map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data])
  })
function assertColor(actual, expected) {
  // The macOS display profile can shift a captured channel by one level.
  assert.equal(actual.length, 4)
  assert.ok(
    actual.every((channel, i) => Math.abs(channel - expected[i]) <= 2),
    actual.join(','),
  )
}
const observeLoading = (page, selector = '.board .canvas') =>
  page.evaluate((selector) => {
    window.loaders = 0
    new MutationObserver((changes) => {
      for (const record of changes)
        for (const node of record.addedNodes)
          if (node.matches?.('.frameStatus') || node.querySelector?.('.frameStatus')) window.loaders++
    }).observe(document.querySelector(selector), { childList: true, subtree: true })
  }, selector)

desktop(
  'canvas cache · no second load or spinner on pan, full pixels, refresh and selection',
  async ({ t, page, app, click, write, connect, done, button, state }) => {
    let loads = 0
    let color = '#116633'
    const server = http.createServer((req, res) => {
      if (req.url === '/') loads++
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(
        `<!doctype html><body style="margin:0;background:${color};display:grid;place-items:center;height:100vh"><button>선택</button><div style="position:fixed;inset:0 0 0 75%;background:#3366ee"></div></body>`,
      )
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    t.after(() => {
      server.close()
      server.closeAllConnections()
    })
    write('index.html', '<button>로컬</button>')
    await connect()
    await click('미리보기 설정', page.locator('.headActions'))
    await page
      .getByPlaceholder('http://localhost:5173')
      .fill('http://127.0.0.1:' + server.address().port)
    await click('연결하고 화면 확인')
    await done()
    await page.locator(ready).waitFor()
    const original = (await state()).screens[0].pic
    assert.equal(loads, 2)
    const expected = [
      [17, 102, 51, 255],
      [51, 102, 238, 255],
    ]
    ;(await pixels(page)).forEach((color, i) => assertColor(color, expected[i]))
    await observeLoading(page)
    for (let i = 0; i < 5; i++) await roundTrip(page)
    assert.equal(await page.evaluate(() => window.loaders), 0)
    assert.equal(loads, 2)
    ;(await pixels(page)).forEach((color, i) => assertColor(color, expected[i]))
    assert.equal(await page.locator('.frame iframe').count(), 0)
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1)
    await button('영역 선택 선택').click()
    await page.locator('.touchOutline').waitFor()
    color = '#bb1155'
    await click('현재 화면 새로고침')
    await page.waitForFunction(() => {
      const canvas = document.querySelector('.focused .codeSurface[data-ready=true] canvas')
      return Math.abs(canvas?.getContext('2d').getImageData(10, 10, 1, 1).data[0] - 187) < 3
    })
    assert.notEqual((await state()).screens[0].pic.at, original.at)
    const after = loads
    await roundTrip(page)
    assert.equal(loads, after)
    assertColor((await pixels(page))[0], [187, 17, 85, 255])
  },
)

desktop(
  'canvas cache · file change invalidates retained image, all visible neighbors return from cache',
  async ({ page, click, write, connect }) => {
    await page.waitForFunction(
      () => document.querySelectorAll('.frame .codeSurface[data-ready=true]').length === 3,
    )
    const images = () =>
      page.locator('.frame canvas').evaluateAll((els) => els.map((el) => el.toDataURL()))
    const before = await images()
    assert.equal(new Set(before).size, 3)
    await observeLoading(page)
    await roundTrip(page)
    assert.equal(await page.evaluate(() => window.loaders), 0)
    assert.deepEqual(await images(), before)
    const source = (color) => '<body style="background:' + color + '"><h1>Test</h1>'
    write('index.html', source('#2266bb'))
    await connect()
    await page.locator(ready).waitFor()
    assertColor((await pixels(page))[0], [34, 102, 187, 255])
    await pan(page, 3000)
    await page.locator('.frame.focused').waitFor({ state: 'detached' })
    write('index.html', source('#ff8855'))
    await click('변경 사항 분석')
    await page
      .locator('.toast')
      .filter({ hasText: /반영|최신/ })
      .waitFor()
    await pan(page, -3000)
    await page.locator(ready).waitFor()
    assertColor((await pixels(page))[0], [255, 136, 85, 255])
  },
)

desktop(
  'canvas cache · leaving before paint releases running captures and never caches unfinished pixels',
  async ({ page, app, write, connect }) => {
    write(
      'index.html',
      `<!doctype html><body style="background:#3388ee">
      <button>완료</button>
      <script>if (parent !== window) {
        document.body.setAttribute('aria-busy','true')
        setTimeout(() => document.body.removeAttribute('aria-busy'), 1000)
      }</script></body>`,
    )
    await connect()
    // Repeated cancellation must free both slots even if the frame never replied.
    const waitForCapture = () =>
      app.evaluate(async ({ BrowserWindow }) => {
        for (let i = 0; i < 100; i++) {
          const running = BrowserWindow.getAllWindows().some(
            (w) =>
              !w.isVisible() &&
              w.webContents.mainFrame.frames.some((f) => f.url.startsWith('sf-render://')),
          )
          if (running) return true
          await new Promise((resolve) => setTimeout(resolve, 25))
        }
        return false
      })
    for (let i = 0; i < 3; i++) {
      assert.equal(await waitForCapture(), true)
      await pan(page, 3000)
      await page.locator('.frame.focused').waitFor({ state: 'detached' })
      await pan(page, -3000)
      await page.locator('.focused .frameStatus').waitFor()
    }
    await page.locator(ready).waitFor()
    assertColor((await pixels(page))[0], [51, 136, 238, 255])
    await observeLoading(page)
    await roundTrip(page)
    assert.equal(await page.evaluate(() => window.loaders), 0)
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1)
  },
)

desktop(
  'project cache · canvas, map, list, compare, flow and menu round trips share the same scenes',
  async ({ page, app, click }) => {
    const readyCount = (selector, count) =>
      page.waitForFunction(
        ([selector, count]) =>
          document.querySelectorAll(selector + ' .codeSurface[data-ready=true] .canvasSnapshot')
            .length === count,
        [selector, count],
      )
    await readyCount('.board', 3)
    const images = () =>
      page.locator('.board .frame canvas').evaluateAll((nodes) => nodes.map((el) => el.toDataURL()))
    const initial = await images()
    await observeLoading(page, '.workspace')
    await app.evaluate(({ app }) => {
      app.newWindows = 0
      app.on('browser-window-created', () => app.newWindows++)
    })
    const nav = (name) => click(name, page.locator('.titlebar nav'))
    await nav('기능 맵')
    await readyCount('.screenCard', 3)
    await nav('캔버스')
    await readyCount('.board', 3)
    assert.deepEqual(await images(), initial)
    await nav('기능 맵')
    await click('목록 보기')
    await readyCount('.mapNodes', 3)
    await nav('아키텍처')
    await page.locator('.atlasGraph').waitFor()
    await nav('마일스톤')
    await page.locator('.atlasGraph').waitFor()
    await nav('캔버스')
    await readyCount('.board', 3)
    await click('나란히')
    await readyCount('.board', 2)
    await click('흐름')
    await readyCount('.flowGrid', 3)
    await nav('기능 맵')
    await readyCount('.screenCard', 3)
    await nav('캔버스')
    await readyCount('.flowGrid', 3)
    await click('현재 화면', page.locator('.boardhead'))
    await readyCount('.board', 3)
    assert.deepEqual(await images(), initial)
    assert.equal(await page.evaluate(() => window.loaders), 0)
    assert.equal(await app.evaluate(({ app }) => app.newWindows), 0)
  },
)

desktop(
  'project cache · returning to the same project after switching starts a fresh cache',
  async ({ page, click, write, connect, done, state }) => {
    await page.locator(ready).waitFor()
    write('index.html', '<body style="background:#295831"><button>프로젝트 전환</button></body>')
    await connect()
    await page.locator(ready).waitFor()
    const current = () => page.locator(ready).getAttribute('data-restored')
    assertColor((await pixels(page))[0], [41, 88, 49, 255])
    await click('기능 맵')
    await page.locator('.screenCard .canvasSnapshot[data-restored=true]').waitFor()
    const scanned = (await state()).scan.at
    await observeLoading(page, '.workspace')
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await page.waitForFunction(
      async (at) => (await window.aide.request('boot')).p?.scan.at > at,
      scanned,
    )
    await click('캔버스')
    assert.equal(await page.evaluate(() => window.loaders), 0)
    assert.equal(await current(), 'true')
    for (const name of ['Morrow Store', 'sample']) {
      await click('프로젝트 연결', page.locator('.titlebar nav'))
      await page.locator('.recentItem').filter({ hasText: name }).click()
      await done()
      await page.locator(ready).waitFor()
      assert.equal(await current(), 'false')
    }
    assertColor((await pixels(page))[0], [41, 88, 49, 255])
  },
)
