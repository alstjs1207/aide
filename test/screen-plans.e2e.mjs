import assert from 'node:assert/strict'
import { desktop } from './session.mjs'
import { launch } from './app.mjs'

desktop(
  'screen plans · save while drafting, cancel only the draft, follow two bindings after restart',
  async ({ write, connect, page, click, cli, state, app, data, text }) => {
    write(
      'index.html',
      '<meta charset="utf-8"><h3 id="slow">느린 단계</h3><h3 id="fast">빠른 단계</h3><button id="help">설명</button>',
    )
    await connect()
    const input = page.getByLabel('메시지', { exact: true })
    const plan = '느린 단계는 초당 1칸, 빠른 단계는 초당 3칸 움직인다.'
    async function send(action, query, extra = {}) {
      cli.set({
        answer: {
          action,
          target: 0,
          reply: '응답',
          title: '이동 속도',
          plan,
          collection: 0,
          position: 0,
          register: false,
          remaining: false,
          criteria: [],
          edits: [],
          tests: [],
          design: { kind: 'section', summary: '', sections: [] },
          layout: {
            kind: 'none',
            label: '',
            detail: '',
            items: ['#slow', '#fast'],
            x: 0,
            y: 0,
            width: 0,
            height: 0,
          },
          ...extra,
        },
      })
      await input.fill(query)
      await input.press('Enter')
      await text('.bubble', query)
      return state()
    }
    const draft = (await send('propose', '버튼 만들자', { title: '새 버튼' })).screens[0].chatDraft
    const saved = await send('plan', '기획에 정보 넣어줘')
    assert.deepEqual(saved.screens[0].chatDraft, draft)
    assert.equal(saved.features.length, 0)
    assert.equal(saved.screenPlans[0].plan, plan)
    await text('.talk', '기획·정책 → 서비스 기획')
    await page.getByText('저장한 기획 보기', { exact: true }).click()
    await text('.talk .chatPending div', plan)
    const cancelled = await send('cancel', '버튼 취소해줘')
    assert.equal(cancelled.screens[0].chatDraft, undefined)
    assert.deepEqual(cancelled.screenPlans, saved.screenPlans)
    assert.match(cli.last().raw, /초당 3칸/)
    await click('새 대화', page.locator('.inspector'))
    await app.close()
    const reopened = await launch(data, { cli })
    try {
      const win = reopened.page
      const press = (name) => win.getByRole('button', { name, exact: true }).first().click()
      for (const label of ['느린 단계', '빠른 단계', '설명']) {
        await press('영역 선택 ' + label)
        await press('기획 보기')
        const related = win.locator('.screenPlans > article')
        await win.locator('.touchReport').filter({ hasText: label }).waitFor()
        if (label === '설명') assert.equal(await related.count(), 0)
        else assert.equal(await related.locator('p').innerText(), plan)
      }
      await press('기획·정책')
      await win.locator('.planningDocument summary').filter({ hasText: '이동 속도' }).click()
      await win.locator('.planningBody').filter({ hasText: plan }).waitFor()
      assert.deepEqual(reopened.errors, [])
    } finally {
      await reopened.app.close()
    }
  },
)
