import { _electron as electron } from 'playwright'
import { mkdtempSync, mkdirSync, readFileSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fakeCodex } from './fixtures.mjs'
export const createRoot = () => realpathSync(mkdtempSync(path.join(tmpdir(), 'aide-test-')))
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
export async function launch(
  folder,
  { cli = fakeCodex(folder), ready = '.workspace', inspectCanvas } = {},
) {
  const executablePath =
    process.argv.includes('--packaged') || process.env.AIDE_PACKAGED === '1'
      ? path.resolve('release', version, 'Aide-darwin-arm64/Aide.app/Contents/MacOS/Aide')
      : process.env.AIDE_BINARY
  const app = await electron.launch({
    executablePath,
    args: executablePath ? [] : ['.'],
    env: { ...process.env, ...cli?.env, AIDE_DATA: folder },
    timeout: 24000,
  })
  const captures = inspectCanvas && (await observeCanvas(app, inspectCanvas))
  const errors = []
  let page
  try {
    page = await app.firstWindow({ timeout: 24000 })
  } catch (error) {
    await app.close()
    throw error
  }
  page.setDefaultTimeout(9000)
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(e.message)
  })
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(msg.text().slice(0, 450))
      console.log(msg.text().slice(0, 450))
    }
  })
  try {
    await page.locator(ready).waitFor({ timeout: 18000 })
  } catch (e) {
    console.log('Startup failed:', await page.locator('body').innerText())
    await app.close()
    throw e
  }
  async function screenshot(name, width = 1440, height = 900) {
    mkdirSync('.tmp', { recursive: true })
    await app.evaluate(
      ({ BrowserWindow }, size) =>
        BrowserWindow.getAllWindows()
          .find((w) => w.isVisible())
          .setContentSize(...size),
      [width, height],
    )
    await page.waitForFunction(
      ([w, h]) => window.innerWidth === w && window.innerHeight === h,
      [width, height],
    )
    await page.evaluate(async () => {
      await document.fonts.ready
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    })
    await page.screenshot({ path: '.tmp/' + name + '.png', scale: 'css', animations: 'disabled' })
  }
  return { app, page, errors, screenshot, cli, captures }
}

// The board drops its sandbox after capture. Observe the real DOM at the moment
// of capture instead of relying on a live iframe remaining in the visible window.
export async function observeCanvas(app, inspect, arg, failFirstState = null) {
  await app.evaluate(
    ({ app }, { code, failFirstState }) => {
      app.canvasObservations = []
      app.on('browser-window-created', (_, win) => {
        const wc = win.webContents
        const capture = wc.capturePage.bind(wc)
        wc.capturePage = async (...args) => {
          const frame = wc.mainFrame.frames.find((f) => f.url.startsWith('sf-render://'))
          if (frame) {
            const observation = await frame.executeJavaScript(code)
            app.canvasObservations.push(observation)
            if (failFirstState && observation?.state === failFirstState) {
              failFirstState = null
              throw Error('Simulated capture failure')
            }
          }
          return capture(...args)
        }
      })
    },
    { code: '(' + inspect.toString() + ')(' + JSON.stringify(arg ?? null) + ')', failFirstState },
  )
  return () => app.evaluate(({ app }) => app.canvasObservations)
}
