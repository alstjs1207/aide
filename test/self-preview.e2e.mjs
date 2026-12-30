import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { launch, createRoot } from './app.mjs'
import { analyze, projectFrom, feature } from '../desktop/analyze.mjs'

test('self preview · recover an empty Aide canvas and navigate without desktop privileges', async () => {
  const folder = createRoot()
  const dir = path.join(folder, 'workspace')
  fs.mkdirSync(dir)
  let ctx
  try {
    const root = fs.realpathSync(process.cwd())
    const p = projectFrom(root, await analyze(root))
    // Never write a portable record into the working repository.
    p.portable = { blocked: true }
    const home = p.screens.find((s) => s.file === 'index.html')
    const example = p.screens.find((s) => s.file === 'example/failed.html')
    home.title = 'Sideflow'
    p.selected = example.id
    p.features.push(
      feature({
        title: '기존 조건',
        condition: '저장된 조건 유지',
        files: ['src/main.jsx'],
        screen: home.id,
      }),
    )
    fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ list: [{ id: p.id, root }] }))
    fs.writeFileSync(path.join(dir, p.id + '.json'), JSON.stringify(p))
    ctx = await launch(folder, {
      inspectCanvas: () => ({
        bridge: typeof window.aide,
        connection: !!document.querySelector('.configPage.projects .connectGrid'),
        board: !!document.querySelector('.workspace .board .frame'),
        preview: !!document.querySelector('[data-aide-preview="read-only"]'),
      }),
    })
    const { page, app, captures } = ctx
    const ready = () =>
      page.locator('.focused .codeSurface[data-ready=true] .canvasSnapshot').first().waitFor()
    await ready()
    const state = async () => (await page.evaluate(() => window.aide.request('boot'))).p
    const current = await state()
    assert.equal(current.selected, home.id)
    assert.equal(current.features[0].id, p.features[0].id)
    assert.equal(current.screens[0].title, 'Aide')
    assert.ok(current.screens[0].pic.nodes.some((n) => n.label === '기능 맵'))
    assert.ok((await captures()).some((v) => v.board && v.preview && v.bridge === 'undefined'))
    const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
    await click('실행')
    await page.getByRole('button', { name: '이 화면 가져오기' }).waitFor()
    const inside = (code) =>
      app.evaluate(
        ({ BrowserWindow }, code) =>
          BrowserWindow.getAllWindows()
            .find((w) => w.isVisible())
            .contentView.children[0].webContents.executeJavaScript(code),
        code,
      )
    assert.equal(
      await inside('typeof window.aide + typeof process + typeof require'),
      'undefinedundefinedundefined',
    )
    for (const [i, label] of [
      '기능 맵',
      '아키텍처',
      '마일스톤',
      '기획·정책',
      '프로젝트 연결',
      '설정',
      '캔버스',
    ].entries()) {
      const index = (i + 1) % 7
      await inside('document.querySelectorAll(".titlebar nav button")[' + index + '].click()')
      const result =
        await inside(`new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve({
        label:document.querySelector('.titlebar nav [aria-pressed="true"]')?.innerText,
        content: (document.querySelector('.configPage')||document.querySelector('.workspace'))?.innerText,
      }))))`)
      assert.equal(result.label, label)
      assert.ok(result.content?.length > 10, label)
      if (label === '프로젝트 연결') {
        await page.getByLabel('장면 이름').fill('연결 페이지')
        await click('장면 추가')
        await page.locator('.live [role=status]').filter({ hasText: '연결 페이지' }).waitFor()
      }
    }
    await click('실행 종료')
    await page.locator('.live').waitFor({ state: 'hidden' })
    await page.locator('button.navrow').filter({ hasText: '연결 페이지' }).click()
    await page.locator('.focused .flabel').filter({ hasText: '연결 페이지' }).waitFor()
    await ready()
    assert.ok((await captures()).some((v) => v.connection && v.bridge === 'undefined'))
    const examples = current.screens.filter((s) => s.file.startsWith('example/'))
    assert.equal(examples.length, 3)
    for (const s of examples) {
      await page.locator('button.navrow[data-screen="' + s.url + '"]').click()
      await page.locator('.frame.focused .flabel').filter({ hasText: s.title }).waitFor()
      await ready()
      assert.ok((await state()).screens.find((item) => item.id === s.id).pic.nodes.length > 0)
    }
    assert.deepEqual(ctx.errors, [])
  } finally {
    await ctx?.app.close()
    fs.rmSync(folder, { recursive: true, force: true })
  }
})
