import assert from 'node:assert/strict'
import { desktop } from './session.mjs'

const style = (locator, ...names) =>
  locator.evaluate((el, names) => names.map((n) => getComputedStyle(el)[n]), names)
const butter = 'rgb(255, 223, 120)'
const mint = 'rgb(42, 165, 131)'

desktop(
  'picking · a condition around a panel leaves the cards, captions and small text inside selectable',
  async ({ page, write, connect, cli, state, button, click, ipc, active, screenshot }) => {
    write(
      'index.html',
      `<!doctype html><meta charset="utf-8"><style>
      body{margin:0}#picker{margin:60px;width:600px;height:420px;background:#123;color:#fff}
      button{width:90px;height:110px}</style>
      <section id="picker" aria-label="고양이 선택"><div><span>SELECT YOUR CAT</span></div>
      <div role="group" aria-label="고양이 목록"><button>치즈</button><button>복실이</button><button>삼색이</button></div>
      <div><small>점수는 <em>기기</em>에 저장돼요</small></div></section>`,
    )
    await connect()
    await active()
    const p = await state()
    const { nodes, w, h } = p.screens[0].pic
    const panel = nodes.find((n) => n.key === '#picker')
    // The stored capture, which the analysis and the checks read, does not change.
    assert.deepEqual(nodes.map((n) => n.label).sort(), ['고양이 선택', '복실이', '삼색이', '치즈'])
    await ipc('add', {
      project: p.id,
      screen: p.selected,
      title: '선택 화면 열기',
      condition: '선택 화면이 보인다',
      status: 'check',
      box: panel.box.map((v, i) => v / (i % 2 ? h : w)),
    })
    await page.reload()
    await page.locator('.workspace').waitFor()
    await page.locator('.account i.online').waitFor()
    const outline = page.locator('.focused .touchOutline')
    for (const mode of ['현재 화면', '목표 시안']) {
      await click(mode)
      await active()
      if (mode === '목표 시안') await button('선택 화면 열기 선택').waitFor()
      for (const name of ['복실이', '삼색이', 'SELECT YOUR CAT', '점수는 기기에 저장돼요']) {
        const target = button('영역 선택 ' + name)
        // A real click at its centre. It fails when something else lies on top.
        await target.click({ timeout: 4000 })
        await page.getByRole('toolbar', { name: name + ' 요소 메뉴' }).waitFor()
        const a = await target.boundingBox(),
          b = await outline.boundingBox()
        for (const k of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(a[k] - b[k]) < 1, name)
      }
      // A styled word stays part of its sentence.
      assert.equal(await button('영역 선택 기기').count(), 0)
    }
    assert.deepEqual(await style(outline, 'outlineStyle', 'outlineColor'), ['dashed', butter])
    await screenshot('picking-selected')
    // Small text goes into the message like any other element, and the request names it.
    await click('현재 화면')
    await button('영역 선택 SELECT YOUR CAT').click()
    await click('대화에 추가')
    cli.set({ answer: { reply: '네' } })
    const input = page.getByLabel('메시지', { exact: true })
    await input.press('End')
    await input.pressSequentially('바꿔줘')
    await input.press('Enter')
    await page.locator('.talk .assistant').filter({ hasText: '네' }).waitFor()
    assert.match(cli.last().raw, /"selection":"span SELECT YOUR CAT"/)
    // A new region is mint, before and after it is registered.
    cli.set({
      answer: {
        action: 'propose',
        reply: '여기 어때요?',
        title: '새 배너',
        plan: '',
        layout: {
          kind: 'card',
          label: '새 배너',
          detail: '안내',
          items: [],
          x: 10,
          y: 70,
          width: 50,
          height: 14,
        },
        collection: 0,
        position: 0,
        criteria: [],
        design: { kind: 'section', summary: '', sections: [] },
        target: 0,
        register: false,
        remaining: false,
        tests: [],
        edits: [],
      },
    })
    await input.fill('배너 추가하자')
    await input.press('Enter')
    const region = page.locator('.chatRegion')
    await region.waitFor()
    assert.deepEqual(await style(region, 'borderTopStyle', 'borderTopColor'), ['dashed', mint])
    await page.locator('.talk .busy').waitFor({ state: 'hidden' })
    await screenshot('picking-region')
  },
)

desktop(
  'picking · nothing behind an open dialog is offered',
  async ({ page, write, connect, button, active }) => {
    write(
      'index.html',
      `<!doctype html><meta charset="utf-8"><style>dialog{width:500px;height:400px}#back{margin:200px 0 0 45%}</style>
      <button id="back">뒤에 있는 버튼</button><button style="position:fixed;left:5px;top:5px">바깥 버튼</button>
      <dialog><h2>전체 랭킹</h2><span>상위 20명</span><button>닫기</button></dialog>
      <script>document.querySelector('dialog').showModal()</script>`,
    )
    await connect()
    await active()
    for (const name of ['상위 20명', '닫기']) await button('영역 선택 ' + name).click({ timeout: 4000 })
    assert.equal(await button('영역 선택 뒤에 있는 버튼').count(), 0)
    assert.equal(await button('영역 선택 바깥 버튼').count(), 1)
  },
)
