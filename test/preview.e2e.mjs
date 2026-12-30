import { desktop } from './session.mjs'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'

async function serve(t, respond) {
  const requests = []
  const server = http.createServer((req, res) => {
    requests.push(req.url)
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    respond(req, res)
  })
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  t.after(
    () =>
      new Promise((resolve) => {
        server.close(resolve)
        server.closeAllConnections()
      }),
  )
  return { url: 'http://127.0.0.1:' + server.address().port, requests }
}
desktop(
  'preview · real HTML, viewport presets, DOM visibility, isolated local resources and live resize',
  async ({
    write,
    connect,
    active,
    page,
    app,
    click,
    modal,
    dialog,
    done,
    live,
    inPreview,
    viewCount,
    state,
    dimensions,
    button,
  }) => {
    write(
      'index.html',
      '<meta charset="utf-8"><title>홈</title><button>실행 테스트</button><input type="password" placeholder="암호"><h2 hidden>숨김</h2><img alt="Logo" src="logo.svg" width="70" height="70">',
    )
    write('logo.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"/>')
    write('data.json', '{"ok":true}')
    write('secret.json', '{}')
    await connect()
    await active()
    await button('영역 선택 실행 테스트').waitFor()
    await button('영역 선택 Logo').waitFor()
    for (const name of ['숨김', '암호']) assert.equal(await button('영역 선택 ' + name).count(), 0)
    for (const [w, h] of [
      [390, 794],
      [768, 800],
      [1280, 800],
    ]) {
      await click('미리보기 설정', page.locator('.headActions'))
      await page.locator('.configPage.preview').waitFor()
      await page.locator('.configPage select').selectOption(String(w))
      await click('연결하고 화면 확인')
      await done()
      const { pic } = (await state()).screens[0]
      assert.deepEqual([pic.w, pic.h], [w, h])
      assert.match(pic.src, /^sf-shot:\/\/img\/[a-f0-9]{20}\.png$/)
    }
    await live()
    assert.equal(await viewCount(), 1)
    assert.equal(
      await inPreview('typeof window.aide + typeof process + typeof require'),
      'undefinedundefinedundefined',
    )
    assert.deepEqual(await inPreview("fetch('data.json').then(r=>r.json())"), { ok: true })
    assert.equal(await inPreview("fetch('secret.json').then(r=>r.status)"), 404)
    assert.equal(await inPreview("fetch('missing.html').then(r=>r.status)"), 404)
    assert.equal(await inPreview("fetch('data.json',{method:'POST'}).then(r=>r.status)"), 404)
    const before = await inPreview('innerWidth')
    await dimensions(946, 660)
    await page.waitForFunction(() => innerWidth === 946)
    const viewBounds = () =>
      app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
          .find((w) => w.isVisible())
          .contentView.children[0].getBounds(),
      )
    const b = await viewBounds()
    assert.ok(b.x + b.width <= 946 && b.y + b.height <= 660 && b.y >= 52)
    assert.ok(b.width < before)
    await click('실행 종료')
    await page.locator('.live').waitFor({ state: 'hidden' })
    assert.equal(await viewCount(), 0)
    await live()
    await page.keyboard.press('Escape')
    await page.locator('.live').waitFor({ state: 'hidden' })
    assert.equal(await viewCount(), 0)
  },
)
desktop(
  'preview · live navigation to a Korean filename reuses its existing screen',
  async ({ write, connect, live, finish, app, state, text, button }) => {
    write('index.html', '<a href="상품 상세.html">go</a>')
    write('상품 상세.html', '<meta charset="utf-8"><title>상세</title><h1>상품 정보</h1>')
    await connect()
    const initial = await state()
    assert.equal(initial.screens.length, 2)
    await live()
    await followLink(app)
    await finish()
    await text('.crumb', '상세')
    await button('영역 선택 상품 정보').waitFor()
    const p = await state()
    assert.equal(p.screens.length, 2)
    assert.equal(p.selected, initial.screens[1].id)
  },
)
async function followLink(app) {
  return app.evaluate(({ BrowserWindow }) => {
    const wc = BrowserWindow.getAllWindows().find((w) => w.isVisible()).contentView.children[0]
      .webContents
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('local navigation timed out')), 4500)
      wc.once('did-finish-load', () => {
        clearTimeout(timer)
        resolve(true)
      })
      wc.executeJavaScript("document.querySelector('a').click()").catch(reject)
    })
  })
}
desktop(
  'server · connect once, block a second origin, capture a new SPA route and disconnect',
  async ({
    t,
    write,
    connect,
    live,
    finish,
    inPreview,
    page,
    click,
    dialog,
    done,
    state,
    text,
    button,
  }) => {
    const other = await serve(t, (_, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.end('other')
    })
    const main = await serve(t, (req, res) =>
      res.end(req.url === '/api' ? 'ok' : '<title>Server</title><button>Server view</button>'),
    )
    write('index.html', '<title>Local</title><button>Local</button>')
    await connect()
    const settings = async (address) => {
      await click('미리보기 설정', page.locator('.headActions'))
      await page.getByPlaceholder('http://localhost:5173').fill(address)
      await click('연결하고 화면 확인')
      await done()
    }
    await settings(main.url)
    await button('영역 선택 Server view').waitFor()
    await page.locator('.focused .codeSurface[data-ready=true]').waitFor()
    // One isolated inspection and one code-rendered canvas, both without an external origin.
    assert.equal(main.requests.filter((r) => r === '/').length, 2)
    await live()
    assert.equal(await inPreview("fetch('/api').then(r=>r.text())"), 'ok')
    const script = 'fetch(' + JSON.stringify(other.url) + ').then(()=>"unexpected",()=>"blocked")'
    assert.equal(await inPreview(script), 'blocked')
    assert.deepEqual(other.requests, [])
    await inPreview(
      "history.pushState({}, '', '/orders/3?demo=1#receipt'); document.title='Receipt';document.body.innerHTML='<h1>Receipt</h1>'",
    )
    await finish()
    await text('.crumb', 'Receipt')
    const p = await state()
    assert.equal(p.screens.length, 2)
    assert.equal(p.screens[1].url, '/orders/3')
    assert.equal(p.focus, null)
    await button('영역 선택 Receipt').waitFor()
    await page.locator('.sidebar .navrow[data-screen="/"]').click()
    await text('.crumb', 'Local')
    await settings('')
    await button('영역 선택 Local').waitFor()
    assert.equal((await state()).origin, '')
  },
)
desktop(
  'server · errors are visible, stale captures do not impersonate a new one and recovery works',
  async ({ t, write, connect, click, page, dialog, done, text, button, state, viewCount }) => {
    let status = 200
    const server = await serve(t, (_, res) => {
      res.statusCode = status
      res.end('<button>Server</button>')
    })
    write(
      'package.json',
      JSON.stringify({ devDependencies: { vite: '1' }, scripts: { dev: 'vite --host localhost' } }),
    )
    write('index.html', '<div id="root"></div>')
    await connect()
    await click('실행')
    await text('.configPage code', 'vite --host localhost')
    await page.getByPlaceholder('http://localhost:5173').fill(server.url)
    await click('연결하고 화면 확인')
    await done()
    await button('영역 선택 Server').waitFor()
    const old = (await state()).screens[0].pic.src
    status = 404
    await click('변경 사항 분석')
    await button('실행 실패 · 미리보기 설정 확인').waitFor()
    assert.equal((await state()).screens[0].pic.src, old)
    await click('실행')
    await text('.liveArea', '화면을 열 수 없어요')
    assert.equal(await viewCount(), 0)
    await click('닫기', page.locator('.live'))
    status = 200
    await click('실행 실패 · 미리보기 설정 확인')
    await click('연결하고 화면 확인')
    await done()
    assert.equal((await state()).screens[0].error, undefined)
  },
)
desktop(
  'preview · HTML URL containing reserved characters opens the intended local file',
  async ({ write, connect, click, page, button, file, state }) => {
    write('index.html', '<title>Home</title>')
    write('docs/A#B%20.html', '<title>Detail</title><button>Reserved</button>')
    await connect()
    await page.locator('.sidebar .navrow[data-screen="/docs/A#B%20.html"]').click()
    await button('영역 선택 Reserved').waitFor()
    assert.equal(fs.readFileSync(file('docs/A#B%20.html'), 'utf8').includes('Reserved'), true)
    const p = await state()
    assert.equal(p.selected, p.screens[1].id)
  },
)

desktop(
  'preview · navigating to a missing page cannot replace a valid screenshot with an error',
  async ({ write, connect, live, app, click, text, page, state }) => {
    write('index.html', '<a href="missing.html">missing</a>')
    await connect()
    const p = await state()
    await live()
    await followLink(app)
    await click('이 화면 가져오기')
    await text('.liveArea', '실행 화면을 다시 열어')
    await click('실행 종료')
    await page.locator('.live').waitFor({ state: 'hidden' })
    const after = await state()
    assert.equal(after.screens.length, 1)
    assert.equal(after.screens[0].pic.src, p.screens[0].pic.src)
  },
)
