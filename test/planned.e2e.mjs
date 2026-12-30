import { observeCanvas } from './app.mjs'
import assert from 'node:assert/strict'
import { desktop } from './session.mjs'

desktop(
  'planned UI · blank render rejected, goal-only reflow follows the real nav and retires on implementation',
  async ({ app, page, cli, write, click, project, picker, ipc, active }) => {
    const captures = await observeCanvas(app, () =>
      [...document.querySelectorAll('nav button')].map((b) => {
        const r = b.getBoundingClientRect()
        return { x: r.x / innerWidth, width: r.width / innerWidth, text: b.innerText }
      }),
    )
    const nav = (present) =>
      `<!doctype html><meta charset="utf-8"><style>nav{display:flex;justify-content:center;gap:4px}button{width:94px;height:32px}</style><nav><button>계정</button>${present ? '<button>정산</button>' : ''}<button>도움말</button></nav>`
    write('index.html', nav(false))
    write('empty.html', '<!doctype html><title>empty</title><div id="root"></div>')
    write('TASKS.md', '- [ ] 계정과 도움말 사이에 ‘정산’ 메뉴 추가 (미구현)')
    cli.set({ answer: { goal: '탐색', reply: '', scenes: [], features: [] } })
    await picker(project)
    await click('프로젝트 연결')
    await click('폴더 추가')
    await click('폴더 선택')
    await page.locator('.autoSummary').waitFor({ timeout: 25000 })
    const { p, report } = await ipc('boot')
    const blank = p.screens.find((s) => s.file === 'empty.html')
    assert.ok(blank.error && !blank.pic)
    assert.equal(p.automation.scenes, 1)
    assert.equal(report.rows[0].state, 'missing')
    await click('정산 메뉴', page.locator('.sidebar'))
    await active()
    const ghost = page.locator('.focused .navDraft')
    await ghost.waitFor()
    const viewport = await page.locator('.focused .canvasSnapshot').boundingBox()
    const [left, right] = (await captures()).at(-1).map((b) => ({
      x: viewport.x + b.x * viewport.width,
      width: b.width * viewport.width,
    }))
    const box = await ghost.boundingBox()
    assert.ok(box.x >= left.x + left.width && box.x + box.width <= right.x)
    assert.ok(await ghost.evaluate((el) => Number(getComputedStyle(el).opacity) < 1))
    const board = page.locator('.board .canvas')
    const count = (await captures()).length
    await board.dispatchEvent('wheel', { deltaX: 3000 })
    await ghost.waitFor({ state: 'detached' })
    await board.dispatchEvent('wheel', { deltaX: -3000 })
    await active()
    assert.deepEqual(await ghost.boundingBox(), box)
    assert.equal((await captures()).length, count)
    await ghost.click()
    await click('기획')
    await page.locator('.pad .planSource').waitFor()
    await click('현재 화면', page.locator('.boardhead'))
    await active()
    assert.equal(await ghost.count(), 0)
    assert.equal((await captures()).at(-1).filter((b) => b.text === '정산').length, 0)
    write('index.html', nav(true))
    await click('변경 사항 분석')
    await page
      .locator('.toast')
      .filter({ hasText: /반영|최신/ })
      .waitFor({ timeout: 18000 })
    const after = await ipc('boot')
    assert.equal(after.report.rows[0].implemented, true)
    assert.equal(after.report.rows[0].verified, false)
    assert.equal(after.p.features[0].implementation.kind, 'control')
    await click('목표 시안', page.locator('.boardhead'))
    await active()
    assert.equal(await ghost.count(), 0)
    assert.equal((await captures()).at(-1).filter((b) => b.text === '정산').length, 1)
  },
)
