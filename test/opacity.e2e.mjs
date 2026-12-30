import assert from 'node:assert/strict'
import { desktop } from './session.mjs'

// Measure the paint rather than the whole element. The text must remain legible.
function paint(locator) {
  return locator.evaluate((el) => {
    const ctx = document.createElement('canvas').getContext('2d')
    const alpha = (color) => {
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = color
      ctx.fillRect(0, 0, 1, 1)
      return Math.round((100 * ctx.getImageData(0, 0, 1, 1).data[3]) / 255)
    }
    const style = getComputedStyle(el)
    return {
      background: alpha(style.backgroundColor),
      text: alpha(style.color) * Number(style.opacity),
      duration: style.transitionDuration,
      focused: el.matches(':focus-visible'),
      rect: el.getBoundingClientRect().toJSON(),
    }
  })
}

desktop(
  'opacity · distinguish planned controls, selected menu, keyboard focus, translucent content and current mode',
  async ({ page, cli, write, picker, project, click }) => {
    write(
      'index.html',
      '<meta charset="utf-8"><style>nav{display:flex;gap:4px;justify-content:center}button{width:100px;height:34px}</style><nav><button>홈</button><button>설정</button></nav><main>주간 일정</main>',
    )
    write(
      'TASKS.md',
      [
        '홈과 설정 사이에 ‘일정’ 메뉴 추가. 별도 페이지를 연다.',
        '‘만들기’ 버튼 추가. 모달을 연다.',
        '‘찾기’ 버튼 추가. 모달을 연다.',
      ]
        .map((s) => '- [ ] ' + s)
        .join('\n'),
    )
    cli.set({ answer: { goal: '일정 관리', reply: '설계', scenes: [], features: [], prototypes: [] } })
    await picker(project)
    await click('프로젝트 연결')
    await click('폴더 추가')
    await click('폴더 선택')
    await page.getByText('모든 시안 검토 완료').waitFor({ timeout: 30000 })
    const frame = page.locator('.focused .picture')
    const menu = frame.locator('.navDraft')
    const actions = frame.locator('.hot.blank.planned:not(.navDraft)')
    await menu.waitFor()
    await page.mouse.move(8, 80)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const idle = await paint(menu)
    assert.equal(idle.background, 45)
    assert.ok(idle.text >= 85)
    assert.equal(idle.duration, '0s')
    assert.equal((await paint(actions.first())).background, 45)
    assert.equal((await paint(actions.first().locator('.sketch'))).background, 0)
    await actions.first().focus()
    await page.keyboard.press('Tab')
    const focus = await paint(actions.last())
    assert.ok(focus.focused)
    assert.equal(focus.background, 65)
    await menu.hover()
    assert.equal((await paint(menu)).background, 65)
    assert.deepEqual((await paint(menu)).rect, idle.rect)
    await menu.click()
    await page.mouse.move(8, 80)
    const panel = frame.locator('.prototype')
    await panel.waitFor()
    assert.equal((await paint(menu)).background, 65)
    assert.equal((await paint(panel)).background, 60)
    assert.equal((await paint(panel)).duration, '0s')
    const card = panel.locator('.protoItem').first()
    assert.equal((await paint(card)).background, 45)
    await card.hover()
    assert.equal((await paint(panel)).background, 70)
    await card.click()
    await page.mouse.move(8, 80)
    assert.equal((await paint(card)).background, 65)
    await click('이전 화면', panel)
    await panel.waitFor({ state: 'hidden' })
    await actions.first().click()
    await page.mouse.move(8, 80)
    const modal = frame.locator('.proto-modal .prototype')
    await modal.waitFor()
    assert.equal((await paint(modal)).background, 60)
    await click('현재 화면', page.locator('.boardhead'))
    await panel.waitFor({ state: 'hidden' })
    assert.equal(await frame.locator('.hot.blank').count(), 0)
  },
)
