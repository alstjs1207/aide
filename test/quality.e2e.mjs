import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import { desktop } from './session.mjs'
import { launch } from './app.mjs'
import { about } from '../src/about.mjs'

const answer = {
  goal: '확인',
  reply: '정리했습니다.',
  scenes: [],
  features: [
    {
      title: '제목',
      condition: '제목이 표시된다.',
      check: '첫 화면 확인',
      reason: '제목을 표시합니다.',
      screen: 'V1',
      target: '#title',
      support: 'direct',
      evidence: 'S1',
      trace: '',
      expect: [],
      missingUI: '',
    },
  ],
}
// Loading takes long enough for a stop to arrive while a page is still opening.
const slow = (ms) =>
  '<!DOCTYPE html><meta charset="utf-8"><h1 id="title">느린 화면</h1><button id="a">하나</button><script>' +
  'const until=Date.now()+' +
  ms +
  ';while(Date.now()<until);</script>'
async function attach({ picker, click, project }) {
  await picker(project)
  await click('프로젝트')
  await click('폴더 추가')
  await click('폴더 선택')
}

desktop(
  'stop · every moment of the setup shows that the stop was taken and ends within two seconds',
  async (ctx) => {
    const { page, write, cli, click, button } = ctx
    write('index.html', slow(2500))
    write('other.html', slow(2500))
    cli.set({ answer, wait: true })
    await attach(ctx)
    const stop = page.locator('.autoStage button')
    const times = []
    for (const delay of [0, 300, 700, 1200, 2000, 2900, 4200, 6000]) {
      if (times.length) await click('AI 자동 설정 시작')
      await stop.waitFor()
      await page.waitForTimeout(delay)
      const from = Date.now()
      await stop.click()
      await page.waitForFunction(() => {
        const el = document.querySelector('.autoStage button')
        return !el || el.textContent.includes('중지하는 중')
      })
      const shown = Date.now() - from
      await stop.waitFor({ state: 'detached' })
      times.push(Date.now() - from)
      assert.ok(shown < 500, 'shown after ' + shown)
    }
    ctx.t.diagnostic('stop ' + times.join(', ') + ' ms')
    assert.ok(Math.max(...times) < 2000, times.join(', '))
    assert.ok(await button('AI 자동 설정 시작').isVisible())
  },
)

desktop(
  'startup · a project with changed files opens at once and repeats its checks afterwards',
  async (ctx) => {
    const { app, data, page, write, cli, state, text } = ctx
    write('index.html', slow(0))
    cli.set({ answer })
    await attach(ctx)
    await page.locator('.autoSummary').waitFor()
    assert.ok((await state()).automation.revision)
    await app.close()
    write('index.html', slow(4000).replace('느린 화면', '바뀐 화면'))
    const re = await launch(data, { cli, ready: '.splash, .workspace' })
    try {
      const from = Date.now()
      await re.page.locator('.workspace').waitFor()
      const opened = Date.now() - from
      ctx.t.diagnostic('workspace after ' + opened + ' ms')
      assert.ok(opened < 3500, String(opened))
      await re.page
        .locator('.toast')
        .filter({ hasText: /남은 검사|재검증/ })
        .waitFor()
      await re.page.waitForFunction(
        async () => {
          const { p } = await window.aide.request('boot')
          return p?.automation.revision && p.screens[0].pic?.nodes.some((n) => n.label === '바뀐 화면')
        },
        null,
        { timeout: 20000 },
      )
      assert.deepEqual(re.errors, [])
    } finally {
      await re.app.close()
    }
    void text
  },
)

for (const cache of ['no-store', 'max-age=3600'])
  desktop('server · stopped with ' + cache + ' says so and offers a retry', async (ctx) => {
    const { page, write, connect, click, text, state } = ctx
    write('index.html', '<h1>파일</h1>')
    const serve = async (port = 0) => {
      const server = http
        .createServer((req, res) => {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': cache })
          res.end('<!DOCTYPE html><h1>서버 화면</h1><button>주문</button>')
        })
        .listen(port, '127.0.0.1')
      await once(server, 'listening')
      return server
    }
    const stop = async (server) => {
      server.closeAllConnections()
      server.close()
      await once(server, 'close')
    }
    let server = await serve()
    const { port } = server.address()
    try {
      await connect()
      await click('설정')
      await page.locator('.settingRow').filter({ hasText: '미리보기' }).first().click()
      await page.getByLabel('서버 주소').fill('http://127.0.0.1:' + port)
      await click('연결하고 화면 확인')
      await page.locator('.focused .codeSurface[data-ready=true]').waitFor()
      await stop(server)
      server = null
      await click('변경 사항 분석')
      const banner = page.locator('.warning[role=alert]')
      await banner.filter({ hasText: '연결할 수 없어요' }).waitFor()
      assert.equal(await page.getByText('최신 상태예요.').count(), 0)
      await page.waitForFunction(
        () => !document.querySelector('.focused .frameStatus')?.textContent.includes('코드 실행 중'),
      )
      assert.equal((await state()).screens[0].error, undefined)
      server = await serve(port)
      await click('다시 연결', banner)
      await banner.waitFor({ state: 'detached' })
      await page.locator('.focused .codeSurface[data-ready=true]').waitFor()
      void text
    } finally {
      if (server) await stop(server)
    }
  })

// Reads what is really painted: the text colour over the nearest opaque background.
const lowContrast = () => {
  const parse = (v) => {
    const n = v.match(/[\d.]+/g).map(Number)
    const scale = v.startsWith('color(srgb') ? 255 : 1
    return [n[0] * scale, n[1] * scale, n[2] * scale, n[3] ?? 1]
  }
  const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1)
  const light = (c) =>
    [0.2126, 0.7152, 0.0722].reduce((sum, k, i) => {
      const v = c[i] / 255
      return sum + k * (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    }, 0)
  const rows = []
  const check = (el, color, text) => {
    const layers = []
    let faded = 1
    for (let e = el; e; e = e.parentElement) {
      const css = getComputedStyle(e)
      faded *= Number(css.opacity)
      layers.push(parse(css.backgroundColor))
      if (layers.at(-1)[3] === 1) break
      if (css.backgroundImage.includes('gradient')) {
        layers.push(parse('rgb(255, 230, 148)'))
        break
      }
    }
    const back = layers.reverse().reduce((under, layer) => over(layer, under), [255, 255, 255, 1])
    const front = over([...color.slice(0, 3), color[3] * faded], back)
    const [a, b] = [light(front), light(back)].sort((x, y) => y - x)
    const ratio = (a + 0.05) / (b + 0.05)
    if (ratio < 4.5)
      rows.push(
        text.slice(0, 40) + ' · ' + (el.className?.baseVal ?? el.className) + ' ' + ratio.toFixed(2),
      )
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const el = walker.currentNode.parentElement
    const text = walker.currentNode.textContent.trim()
    if (!text || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue
    if (el.closest(':disabled, [aria-hidden=true], script, style')) continue
    check(el, parse(getComputedStyle(el).color), text)
  }
  for (const el of document.querySelectorAll('input[placeholder], textarea[placeholder]'))
    if (el.checkVisibility() && !el.disabled)
      check(el, parse(getComputedStyle(el, '::placeholder').color), 'placeholder ' + el.placeholder)
  return [...new Set(rows)]
}

desktop(
  'reading · the purpose is stated on both first screens and every text on the way is at least 4.5:1',
  async ({ page, click, button, write, connect, cli, state, ipc, dimensions }) => {
    await dimensions(1440, 900)
    const bad = {}
    const audit = async (name) => {
      await page.waitForTimeout(250)
      const rows = await page.evaluate(lowContrast)
      if (rows.length) bad[name] = rows
    }
    await page.locator('.content > .about').filter({ hasText: about }).waitFor()
    await audit('처음 화면')
    await click('프로젝트 연결')
    await page.locator('.configInner > .about').filter({ hasText: about }).waitFor()
    await audit('연결 · Git')
    await click('폴더 추가')
    await audit('연결 · 폴더')
    await click('작업 공간으로')
    write('index.html', '<h1>주문</h1><button id="go">주문하기</button>')
    await connect()
    await audit('작업 공간')
    await click('완료 조건 추가')
    await page.locator('dialog[open]').waitFor()
    await audit('조건 추가')
    await page.keyboard.press('Escape')
    for (const name of ['기획', '검증', '버전']) {
      const tab = page.getByRole('tab', { name, exact: true })
      if (await tab.count()) {
        await tab.first().click()
        await audit(name)
      }
    }
    for (const name of ['기능 맵', '아키텍처', '마일스톤', '기획·정책', '설정']) {
      await click(name)
      await audit(name)
    }
    await click('캔버스')
    const p = await state()
    await ipc('add', {
      project: p.id,
      screen: p.selected,
      title: '버튼 이름',
      condition: '버튼이 기록이라고 표시된다.',
      status: 'build',
    })
    await page.reload()
    await page.locator('.account i.online').waitFor()
    cli.set({
      answer: {
        reply: '이름을 바꿉니다.',
        completion: { plan: 100, design: 100, build: 100, backend: 0, connect: 0 },
        excluded: [],
        reason: '문구 변경',
        edits: [{ file: 'index.html', find: '주문하기', replace: '기록' }],
      },
    })
    await click('구현')
    await page.getByLabel('메시지').fill('이름을 기록으로 바꿔 줘')
    await page.keyboard.press('Enter')
    await button('변경안 적용').waitFor()
    await audit('변경 검토 창')
    await page.keyboard.press('Escape')
    await page.locator('dialog[open]').waitFor({ state: 'detached' })
    await page.locator('.featureRow').first().getByRole('button').nth(1).click()
    await click('코드 근거 연결')
    await page.locator('.ledger .excerpt pre i').first().waitFor()
    await audit('판단 근거의 코드')
    await page.keyboard.press('Escape')
    // A neighbouring screen that is still starting shows its message at full strength.
    await page.evaluate(() => {
      const frame = document.querySelector('.frame')
      frame.className = 'frame ghost'
      const note = document.createElement('span')
      note.className = 'frameStatus'
      note.textContent = '코드 실행 중'
      frame.querySelector('.picture').append(note)
    })
    await audit('옆 화면 실행 중')
    assert.deepEqual(bad, {})
  },
)
