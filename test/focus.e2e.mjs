import assert from 'node:assert/strict'
import { desktop } from './session.mjs'

const active = () => {
  const el = document.activeElement
  if (!el || el === document.body) return null
  const { x, y, width, height } = el.getBoundingClientRect()
  return { name: el.getAttribute('aria-label') || el.textContent.trim(), box: { x, y, width, height } }
}
const lines = [
  '최대 3권까지 빌릴 수 있다.',
  '연체하면 7일 동안 빌릴 수 없다.',
  '예약은 2건까지 할 수 있다.',
]

desktop(
  'keyboard · focus stays visible on the canvas and goes on after a choice, a closed dialog and an applied change',
  async ({ page, click, button, picker, project, write, cli, state, ipc, dimensions, read }) => {
    await dimensions(1440, 900)
    write('README.md', '# 대여소\n\n' + lines.join('\n\n') + '\n')
    write(
      'index.html',
      '<h1 id="title">대여소</h1><button id="rent">빌리기</button><p id="limit">최대 5권</p><script src="index.js"></script>',
    )
    write('rules.html', '<h1>대여 규칙</h1><p>빌린 책은 2주 안에 돌려주세요.</p>')
    write('index.js', 'export function rent(books) {\n  return books.length <= 5\n}\n')
    cli.set({
      answer: {
        goal: '책을 빌린다.',
        reply: '비교했습니다.',
        mismatches: lines.map((quote, i) => ({
          quote,
          title: '차이 ' + (i + 1),
          actual: '코드에는 이 제한이 다르게 적혀 있다 ' + i,
          condition: quote,
          check: '직접 확인',
          evidence: 'S1',
          screen: '/',
          existing: 0,
        })),
        features: [],
      },
    })
    await picker(project)
    await click('프로젝트')
    await click('폴더 추가')
    await page.getByLabel('분석 방식').selectOption('review')
    await click('폴더 선택')
    await page.locator('.mismatchNotice').waitFor()
    await click('불일치 확인')
    const focused = () => page.evaluate(active)
    const settle = async (name) => {
      await page.waitForFunction(
        () => document.activeElement && document.activeElement !== document.body,
      )
      return (await focused()).name.includes(name)
    }

    // A decided card disappears. The next Tab stop is in the card that follows it.
    const card = (title) => page.locator('.mismatchCard').filter({ hasText: title })
    await button('코드가 맞아요', card('차이 1')).focus()
    await page.keyboard.press('Enter')
    await card('차이 1').waitFor({ state: 'detached' })
    await page.waitForFunction(() => document.activeElement?.closest('.mismatchCard'))
    assert.ok(await card('차이 2').locator(':focus').count())
    await button('기획이 맞아요', card('차이 2')).focus()
    await page.keyboard.press('Enter')
    await card('차이 2').waitFor({ state: 'detached' })

    // Opening the condition leads straight to the message.
    await page
      .locator('.mismatchDone li')
      .filter({ hasText: '차이 2' })
      .getByRole('button', { name: '조건 보기' })
      .focus()
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '메시지')

    // From the chosen condition two keys reach the message.
    const row = page.locator('.featureRow.chosen')
    await row.getByRole('button').first().focus()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    assert.equal((await focused()).name, '대화로 이동')
    const skip = await page.locator('.skip:focus').boundingBox()
    assert.ok(skip.width > 60 && skip.height > 20)
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '메시지')

    // Every stop on the way across the canvas changes what is painted there: elements,
    // conditions that are not chosen and the neighbouring screen.
    const p = await state()
    const { pic, id: screen } = p.screens.find((x) => x.id === p.selected)
    const node = pic.nodes.find((n) => n.key === '#rent')
    const box = node.box.map((v, i) => v / (i % 2 ? pic.h : pic.w))
    await ipc('add', {
      project: p.id,
      screen,
      title: '빌리기 버튼',
      condition: '빌리기 버튼이 있다.',
      status: 'check',
      box,
    })
    await page.reload()
    await page.locator('.featureRow').nth(2).getByRole('button').first().click()
    await page.locator('.featureRow').nth(0).getByRole('button').first().click()
    await button('목표 시안').click()
    await page.locator('.cover').first().waitFor()
    await page.locator('.focused .codeSurface[data-ready=true]').waitFor()
    await page.locator('.content > .skip').focus()
    const unseen = []
    let stops = 0
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press('Tab')
      if (await page.evaluate(() => !document.activeElement.closest('.board'))) break
      const { name, box } = await focused()
      const clip = {
        x: Math.max(0, box.x - 8),
        y: Math.max(0, box.y - 8),
        width: Math.min(box.width + 16, 1440 - Math.max(0, box.x - 8)),
        height: Math.min(box.height + 16, 900 - Math.max(0, box.y - 8)),
      }
      stops++
      if (clip.width <= 0 || clip.height <= 0) {
        unseen.push(name)
        continue
      }
      const shot = () => page.screenshot({ clip, animations: 'disabled', caret: 'hide' })
      const on = await shot()
      const el = await page.evaluateHandle(() => document.activeElement)
      await page.evaluate(() => {
        const mark = document.createElement('style')
        mark.id = 'nofocus'
        mark.textContent =
          ':focus-visible{outline-color:transparent!important;box-shadow:none!important}'
        document.head.append(mark)
      })
      const off = await shot()
      await page.evaluate(() => document.getElementById('nofocus').remove())
      if (on.equals(off)) unseen.push(name)
      await el.dispose()
    }
    assert.ok(stops > 3, 'stops ' + stops)
    assert.ok(await page.locator('.hot:not(.blank):not(.on)').count())
    assert.deepEqual(unseen, [])

    // A closed dialog gives the focus back to its opener.
    const opener = row.getByRole('button').nth(1)
    await opener.focus()
    await page.keyboard.press('Enter')
    await page.locator('dialog[open]').waitFor()
    await page.keyboard.press('Escape')
    await page.locator('dialog[open]').waitFor({ state: 'detached' })
    await settle('판단 근거')
    assert.ok(await opener.evaluate((el) => el === document.activeElement))

    // Applying a change removes the button that opened it. The message is next.
    cli.set({
      answer: {
        reply: '한도를 고칩니다.',
        completion: { plan: 100, design: 100, build: 100, backend: 0, connect: 0 },
        excluded: [],
        reason: '한도 변경',
        edits: [{ file: 'index.js', find: 'length <= 5', replace: 'length <= 3' }],
      },
    })
    await click('구현')
    await page.getByLabel('메시지').fill('한도를 고쳐 줘')
    await page.keyboard.press('Enter')
    await button('변경안 적용').waitFor()
    await button('변경안 적용').focus()
    await page.keyboard.press('Enter')
    await page.locator('dialog[open]').waitFor({ state: 'detached' })
    await page.waitForFunction(() => document.activeElement?.closest('.inspector'))
    assert.match(read('index.js'), /<= 3/)
    await page.locator('.featureRow').nth(2).waitFor()
  },
)
desktop('empty · each planning section says how it is filled and opens that place', async (ctx) => {
  const { page, write, connect, click, button } = ctx
  write('index.html', '<h1>주문</h1>')
  await connect(null)
  for (const [name, action, target] of [
    ['서비스 기획', '이번 목표 정하기', '.configPage.projectGoal'],
    ['기능 명세', '완료 조건 추가', 'dialog[open]'],
    ['운영 정책', 'AI 기능 분석', null],
    ['의사결정 이력', '대화로 이동', '.composer textarea:focus'],
  ]) {
    await click('기획·정책')
    await click(name)
    const box = page.locator('.planningEmpty')
    await box.locator('.hint').waitFor()
    assert.equal(await button(action, box).isEnabled(), true)
    if (!target) continue
    await click(action, box)
    await page.locator(target).waitFor()
    if (target.startsWith('dialog')) await page.keyboard.press('Escape')
  }
})
