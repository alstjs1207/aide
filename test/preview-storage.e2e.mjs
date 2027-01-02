import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { createRoot, launch } from './app.mjs'
import { desktop } from './session.mjs'

test(
  'preview storage survives restart and stays separate between projects',
  { timeout: 90000 },
  async () => {
    const root = createRoot()
    const profile = path.join(root, 'profile')
    const source = `<!doctype html><meta charset="utf-8"><title>저장 확인</title>
<output id="status"></output><button id="count">알림 토글</button>
<script>
  const status = document.querySelector('#status')
  status.textContent = localStorage.getItem('notifications') || '끔'
  document.querySelector('#count').onclick = () => {
    status.textContent = status.textContent === '끔' ? '켬' : '끔'
    localStorage.setItem('notifications', status.textContent)
  }
</script>`
    let ctx
    const click = (name) => ctx.page.getByRole('button', { name, exact: true }).first().click()
    const connect = async (name) => {
      const folder = path.join(root, name)
      fs.mkdirSync(folder)
      fs.writeFileSync(path.join(folder, 'index.html'), source)
      await ctx.app.evaluate(
        ({ dialog }, filePaths) => {
          dialog.showOpenDialog = async () => ({ canceled: false, filePaths })
        },
        [folder],
      )
      await click('프로젝트 연결')
      await click('폴더 추가')
      await ctx.page.locator('.autoDiscover input').uncheck()
      await click('폴더 선택')
      await ctx.page.getByPlaceholder(/예\) 방문자/).fill('저장 상태 확인')
      await click('목표 저장')
      await ctx.page.locator('.workspace').waitFor()
    }
    const read = (code) =>
      ctx.app.evaluate(({ BrowserWindow }, script) => {
        const win = BrowserWindow.getAllWindows().find((w) => w.isVisible())
        return win.contentView.children[0].webContents.executeJavaScript(script)
      }, code)
    const open = async () => {
      await click('실행')
      await ctx.page.getByRole('button', { name: '이 화면 가져오기' }).waitFor()
    }
    try {
      ctx = await launch(profile)
      await connect('첫 프로젝트')
      await open()
      assert.equal(await read("document.querySelector('#status').textContent"), '끔')
      await read("document.querySelector('#count').click()")
      await click('이 화면 가져오기')
      await ctx.page.locator('.live').waitFor({ state: 'hidden' })
      await ctx.app.close()
      ctx = await launch(profile)
      await open()
      assert.equal(await read("document.querySelector('#status').textContent"), '켬')
      await click('이 화면 가져오기')
      await ctx.page.locator('.live').waitFor({ state: 'hidden' })
      await connect('둘째 프로젝트')
      await open()
      assert.equal(await read("document.querySelector('#status').textContent"), '끔')
    } finally {
      await ctx?.app.close()
      fs.rmSync(root, { recursive: true, force: true })
    }
  },
)

desktop(
  'preview scenes replay a native filter before opening an order',
  async ({ page, write, connect, active, button, click, ipc, live, inPreview, state }) => {
    write(
      'index.html',
      `<!doctype html><meta charset="utf-8"><title>주문</title>
    <select id="filter" aria-label="주문 필터"><option value="all">전체</option><option value="ready" selected>배송 준비</option></select>
    <button id="order" hidden>MOA-270102 상세 보기</button>
    <script>
      filter.onchange = () => { order.hidden = filter.value !== 'all' }
      order.onclick = () => { document.body.dataset.state = 'order-270102' }
    </script>`,
    )
    await connect()
    await active()
    await live()
    await inPreview(`{
      const select = document.querySelector('#filter')
      select.value = 'all'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    }`)
    assert.equal(await inPreview("document.querySelector('#order').hidden"), false)
    await inPreview("document.querySelector('#order').click()")
    await click('장면 추가')
    await page.locator('.live [role=status]').filter({ hasText: '저장됨' }).waitFor()
    await button('실행 종료').click()
    const p = await state()
    const scene = p.screens.find((s) => s.scene)
    assert.deepEqual(scene.steps[0], { type: 'select', key: '#filter', value: 'all' })
    const selected = await ipc('select', { project: p.id, screen: scene.id })
    assert.ok(!selected.error, selected.error)
    const result = await ipc('capture', { project: p.id, width: 390 })
    assert.ok(!result.error, result.error)
    const refreshed = (await state()).screens.find((s) => s.id === scene.id)
    assert.equal(refreshed.pic.state, 'order-270102')
    assert.equal(refreshed.pic.w, 390)
  },
)
