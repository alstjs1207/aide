import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import { launch, createRoot } from './app.mjs'
import { changedPaths, changesOnly, fakeCodex } from './fixtures.mjs'

// Each case owns its workspace and fixture. Only the native folder picker and
// CLI executable are substituted. The renderer, main process, IPC and disk are real.
export function desktop(
  name,
  run,
  {
    loggedOut = false,
    claudeLoggedOut = false,
    liveImage = false,
    liveCanvas = false,
    timeout = 90000,
  } = {},
) {
  test(name, { timeout }, async (t) => {
    const root = createRoot()
    const data = path.join(root, 'data')
    const project = path.join(root, 'sample')
    fs.mkdirSync(data)
    fs.mkdirSync(project)
    const file = (name) => path.join(project, name)
    const write = (name, text) => {
      fs.mkdirSync(path.dirname(file(name)), { recursive: true })
      fs.writeFileSync(file(name), text)
    }
    const read = (name) => fs.readFileSync(file(name), 'utf8')
    const cli = fakeCodex(data)
    cli.set({ loggedOut, claudeLoggedOut })
    let ctx
    try {
      ctx = await launch(data, {
        cli:
          (liveImage && process.env.AIDE_LIVE_IMAGES === '1') ||
          (liveCanvas && process.env.AIDE_LIVE_CANVAS === '1')
            ? null
            : cli,
      })
      const { app, page, errors } = ctx
      const button = (name, scope = page) => scope.getByRole('button', { name, exact: true }).first()
      const click = async (name, scope) => button(name, scope).click()
      const dialog = page.locator('dialog[open]')
      const modal = (name) => page.getByRole('dialog', { name, exact: true }).waitFor()
      const done = async () => {
        await dialog.waitFor({ state: 'hidden' })
        await page.locator('.configPage').waitFor({ state: 'hidden' })
      }
      const see = (text, scope = page) => scope.getByText(text, { exact: true }).first().waitFor()
      const text = (selector, pattern) =>
        page.locator(selector).filter({ hasText: pattern }).first().waitFor()
      const ipc = (op, a = {}) => page.evaluate(([op, a]) => window.aide.request(op, a), [op, a])
      const state = async () => (await ipc('boot')).p
      const picker = (folder) =>
        app.evaluate(({ dialog }, folder) => {
          dialog.showOpenDialog = async () =>
            folder ? { canceled: false, filePaths: [folder] } : { canceled: true, filePaths: [] }
        }, folder)
      const connect = async (goal = '주문 화면 완성') => {
        await picker(project)
        await click('프로젝트 연결')
        await page.locator('.configPage.projects').waitFor()
        assert.equal(await dialog.count(), 0)
        assert.equal(await button('Git 저장소').getAttribute('aria-pressed'), 'true')
        await click('폴더 추가')
        await page.locator('.autoDiscover input').uncheck()
        await click('폴더 선택')
        const setup = page.locator('.configPage.projectGoal')
        await setup.waitFor()
        if (goal !== null) {
          await setup.getByPlaceholder(/예\) 방문자/).fill(goal)
          await click('목표 저장', setup)
          await done()
        }
      }
      // Runs only the analysis, for tests that need what it found and no checks after it.
      const analyzeOnly = async (goal) => {
        await connect(goal)
        const p = await state()
        const r = await ipc('discover', { project: p.id, provider: 'codex' })
        assert.equal(r.error, undefined)
        await page.reload()
        await page.locator('.workspace').waitFor()
      }
      const dimensions = (width, height) =>
        app.evaluate(
          ({ BrowserWindow }, size) => {
            BrowserWindow.getAllWindows()
              .find((w) => w.isVisible())
              .setContentSize(...size)
          },
          [width, height],
        )
      const active = async () =>
        page.waitForFunction(
          () => !!document.querySelector('.focused .codeSurface[data-ready=true] .canvasSnapshot'),
        )
      const live = async () => {
        await click('실행')
        await button('이 화면 가져오기').waitFor()
      }
      const finish = async () => {
        await click('이 화면 가져오기')
        await page.locator('.live').waitFor({ state: 'hidden' })
      }
      const inPreview = (script) =>
        app.evaluate(({ BrowserWindow }, script) => {
          const win = BrowserWindow.getAllWindows().find((w) => w.isVisible())
          return win.contentView.children[0].webContents.executeJavaScript(script)
        }, script)
      const viewCount = () =>
        app.evaluate(
          ({ BrowserWindow }) =>
            BrowserWindow.getAllWindows().find((w) => w.isVisible()).contentView.children.length,
        )
      await run({
        t,
        ...ctx,
        root,
        data,
        project,
        file,
        write,
        read,
        changes: (edits, act) => changesOnly(project, edits, act),
        changed: (act) => changedPaths(project, act),
        button,
        click,
        dialog,
        modal,
        done,
        see,
        text,
        ipc,
        state,
        picker,
        connect,
        analyzeOnly,
        dimensions,
        active,
        live,
        finish,
        inPreview,
        viewCount,
      })
      assert.deepEqual(errors, [], 'Unhandled renderer exception or console error')
    } catch (error) {
      if (ctx && !ctx.page.isClosed()) {
        t.diagnostic(
          (
            await ctx.page
              .locator('body')
              .innerText()
              .catch(() => '')
          ).slice(-950),
        )
      }
      throw error
    } finally {
      try {
        await ctx?.app.close()
      } finally {
        fs.rmSync(root, { recursive: true, force: true })
      }
    }
  })
}
