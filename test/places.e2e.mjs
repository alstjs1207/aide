import assert from 'node:assert/strict'
import { desktop } from './session.mjs'

desktop(
  'answer links · canvas element, conditions, plan, policy and function map open from the answer',
  async ({ page, write, connect, cli, state, button, click, ipc, dialog, text, screenshot }) => {
    write(
      'index.html',
      '<meta charset="utf-8"><h1>작은 상점</h1><button id="buy">구매하기</button><p id="best">아직 기록 없음</p>',
    )
    write('.aide/project.json', JSON.stringify({ format: 'aide', version: 1 }))
    write('.aide/policies/retry.md', '# 결제 재시도 정책\n\n주문 번호는 한 번만 발급합니다.')
    await connect()
    const p = await state()
    for (const title of ['최고 점수 표시', '기록 없는 상품 안내'])
      await ipc('add', {
        project: p.id,
        screen: p.selected,
        title,
        condition: title + '가 보인다',
        status: 'check',
      })
    await ipc('select', { project: p.id, screen: p.selected, focus: null })
    await page.reload()
    await page.locator('.workspace').waitFor()
    await page.locator('.account i.online').waitFor()
    const nodes = (await state()).screens[0].pic.nodes
    const best = nodes.findIndex((n) => n.key === '#best') + 1
    const input = page.getByLabel('메시지', { exact: true })
    const ask = async (question, reply) => {
      cli.set({ answer: { reply } })
      await input.fill(question)
      await input.press('Enter')
      await page.locator('.talk .bubble').filter({ hasText: question }).last().waitFor()
      await page.locator('.talk .busy').waitFor({ state: 'hidden' })
      return page.locator('.talk .assistant').last()
    }
    let answer = await ask(
      '방금 만든 기능 어디야?',
      '[[S1.' +
        best +
        '|최고 점수]]가 표시돼요. 기준은 [[C1~2|완료 조건 2개]]와 [[D1|재시도 정책]], 흐름은 [[M1|기능 맵]]에 있어요.',
    )
    assert.match(cli.last().raw, /"places":\{"screens"/)
    assert.match(await answer.innerText(), /기준은\s+완료 조건 2개와/)
    assert.doesNotMatch(await answer.innerText(), /\[\[/)
    await screenshot('places-answer')
    // The element: the canvas shows it outlined and the conversation stays open.
    await input.fill('쓰던 문장')
    await answer.locator('.place').filter({ hasText: '최고 점수' }).click()
    const outline = page.locator('.highlight.located')
    await outline.waitFor()
    const a = await outline.boundingBox()
    const b = await button('영역 선택 아직 기록 없음').boundingBox()
    assert.ok(Math.abs(a.x - b.x) < 3 && Math.abs(a.y - b.y) < 3)
    await screenshot('places-element')
    // A condition: selected, with its plan. The unsent sentence comes along.
    await answer.locator('.placeList button').filter({ hasText: '기록 없는 상품 안내' }).click()
    await text('.topic h3', '기록 없는 상품 안내')
    const now = await state()
    assert.equal(now.features.find((f) => f.id === now.focus).title, '기록 없는 상품 안내')
    await click('대화', page.locator('.inspector .tabs'))
    assert.equal(await input.inputValue(), '쓰던 문장')
    await screenshot('places-condition')
    // A policy document: unfolded in its section.
    answer = page.locator('.talk .assistant').last()
    await answer.locator('.place').filter({ hasText: '재시도 정책' }).click()
    const doc = page.locator('.planningDocument.located')
    await doc.waitFor()
    assert.match(await doc.innerText(), /주문 번호는 한 번만/)
    assert.equal(await button('운영 정책').getAttribute('aria-pressed'), 'true')
    await screenshot('places-policy')
    await click('캔버스')
    await page.locator('.talk .assistant .place').filter({ hasText: '기능 맵' }).click()
    await page.locator('.atlas-map').waitFor()
    await screenshot('places-map')
    // Opening the page again by its menu does not repeat the jump.
    await click('기획·정책')
    await page.locator('.planningPanel').waitFor()
    assert.equal(await button('서비스 기획').getAttribute('aria-pressed'), 'true')
    await click('캔버스')
    // Condition numbers written as plain text are linked as well.
    answer = await ask('기준은?', '완료 조건은 1~2번에서 확인할 수 있어요.')
    assert.equal(await answer.locator('.placeList button').count(), 2)
    assert.equal(await dialog.count(), 0)
  },
)
