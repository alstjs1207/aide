import { desktop } from './session.mjs'
import assert from 'node:assert/strict'

desktop(
  'AI settings · signed out, login refresh, selected screen question, cancellation and retry',
  async ({ app, page, cli, connect, write, click, button, done, text, ipc, state, dimensions }) => {
    write('index.html', '<button id="buy">Buy</button>')
    await connect()
    await click('영역 선택 Buy')
    await click('대화에 추가')
    await button('이 영역에 완료 조건 추가').waitFor()
    assert.ok(await button('구현').isDisabled())
    assert.ok(await button('기록').isDisabled())
    const input = page.getByLabel('메시지', { exact: true })
    // The picked element stands in the sentence, and the request is typed behind it.
    assert.equal(await input.inputValue(), '@Buy ')
    await input.pressSequentially('이 영역 설명해줘')
    await click('전송')
    await page.locator('.configPage.settings').waitFor()
    await text('.providerCard.codex', '로그인 필요')
    const openAI = page.locator('.providerCard.codex')
    assert.doesNotMatch(await page.locator('.configPage.settings').innerText(), /codex/i)
    await app.evaluate(({ clipboard }) => {
      clipboard.writeText = (command) => {
        globalThis.copiedLoginCommand = command
      }
    })
    await click('로그인 명령 복사', openAI)
    await openAI.getByRole('status').filter({ hasText: '로그인 명령을 복사했어요' }).waitFor()
    assert.equal(await app.evaluate(() => globalThis.copiedLoginCommand), 'codex login')
    cli.set({})
    await click('연결 다시 확인')
    await page.locator('.providerCard.codex.selected').waitFor()
    await click('작업 공간으로')
    await done()
    const jelly = page.locator('.topic .chat-jelly')
    const phase = () => jelly.getAttribute('data-phase')
    const level = () =>
      jelly.evaluate((el) => Number(getComputedStyle(el).getPropertyValue('--jelly-fill')))
    assert.equal(await phase(), 'idle')
    assert.equal(await level(), 0)
    cli.set({ wait: true })
    await click('전송')
    await text('.talk .busy', '관련 파일을 읽고 있어요')
    assert.equal(await phase(), 'thinking')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const thinking = await level()
    assert.ok(thinking > 0 && thinking < 1)
    assert.equal(await jelly.evaluate((el) => el.getAnimations({ subtree: true }).length), 0)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await text('.toast.aiProgress', '관련 파일을 읽고 있어요')
    const notice = page.locator('.toast.aiProgress')
    const checkNotice = async () => {
      const box = await notice.boundingBox()
      const header = await page.locator('.boardhead').boundingBox()
      const { width, height, color, background } = await notice.evaluate((el) => ({
        width: innerWidth,
        height: innerHeight,
        color: getComputedStyle(el).color,
        background: getComputedStyle(el).backgroundColor,
      }))
      assert.ok(box.y >= header.y + header.height && box.y < height / 4)
      assert.ok(Math.abs(box.x + box.width / 2 - width / 2) < 1)
      assert.equal(background, 'rgb(255, 242, 197)')
      assert.equal(await notice.getByRole('button').count(), 0)
      assert.equal(color, 'rgb(53, 39, 6)')
    }
    await checkNotice()
    await dimensions(940, 658)
    await page.waitForFunction(() => innerWidth === 940)
    await checkNotice()
    assert.match(cli.last().raw, /#buy Buy/)
    assert.match((await ipc('boot')).error, /진행 중/)
    await click('생성 중지')
    await text('.toast:not(.bad)', '중지했어요')
    assert.equal(await phase(), 'idle')
    assert.equal(await notice.count(), 0)
    assert.equal(await input.inputValue(), '@Buy 이 영역 설명해줘')
    await click('닫기', page.locator('.toast'))
    cli.set({ error: 'quota exceeded' })
    await click('전송')
    await text('.toast.bad', '한도')
    assert.equal(await phase(), 'idle')
    cli.set({ answer: { reply: '버튼을 눌러 구매해요.' } })
    await click('전송')
    await text('.talk .assistant', '버튼을 눌러 구매해요.')
    assert.equal(await phase(), 'done')
    await page.waitForFunction(
      () =>
        getComputedStyle(document.querySelector('.chat-jelly')).getPropertyValue('--jelly-fill') === '1',
    )
    await page.locator('.chat-jelly[data-phase="idle"]').waitFor()
    await page.waitForFunction(
      () =>
        getComputedStyle(document.querySelector('.chat-jelly')).getPropertyValue('--jelly-fill') === '0',
    )
    assert.equal(await jelly.locator('.mint-glint').evaluate((el) => getComputedStyle(el).opacity), '0')
    assert.equal(await input.inputValue(), '')
    assert.equal((await state()).screens[0].messages.length, 2)
    await page.locator('.connection').click()
    await click('미리보기 설정', page.locator('.configPage'))
    await page.locator('.configPage.preview').waitFor()
  },
  { loggedOut: true },
)

desktop(
  'AI goals · stop, retry, reject, accept, preserve decisions and isolate feature drafts',
  async ({ page, cli, connect, write, dialog, click, text, see, done, state }) => {
    write('index.html', '<button>Buy</button>')
    await connect(null)
    const item = {
      title: '구매',
      condition: '구매할 수 있다',
      route: '/',
      files: ['index.html'],
      reason: '구매 흐름',
      check: '버튼 클릭',
      status: 'build',
    }
    await page.getByPlaceholder(/예\) 방문자/).fill('구매 과정 완성')
    cli.set({ wait: true })
    const setup = page.locator('.configPage.projectGoal')
    await click('AI로 조건 제안받기', setup)
    await text('.feedback', '관련 파일')
    await click('중지', setup)
    await text('.feedback:not(.bad)', '중지했어요')
    cli.set({
      answer: {
        reply: '조건을 고르세요',
        features: [item, { ...item, title: '주문 조회', condition: '주문을 본다', route: '/orders' }],
      },
    })
    await click('AI로 조건 제안받기', setup)
    await text('.configPage p', 'OpenAI 조건을 고르세요')
    assert.equal(await setup.locator('.proposal').count(), 2)
    await click('제외', setup.locator('.proposal').last())
    await page.waitForFunction(() => document.querySelectorAll('.proposal').length === 1)
    await click('목표에 추가', setup)
    await text('.configPage h4', '포함한 조건 · 1')
    await click('작업 공간으로', setup)
    await done()
    await see('0 / 1 통과')
    const input = page.getByLabel('메시지', { exact: true })
    await input.fill('미완 질문')
    await page.locator('.sidebar').getByRole('button', { name: '완료 조건 추가', exact: true }).click()
    await page.getByPlaceholder('결제 재시도').fill('내역')
    await dialog.locator('.primary').click()
    await done()
    assert.equal(await input.inputValue(), '')
    await click('구매', page.locator('.sidebar'))
    await text('.sidebar .chosen', '구매')
    assert.equal(await input.inputValue(), '미완 질문')
    await page.locator('.goal').click()
    await page.getByPlaceholder(/예\) 방문자/).fill('두 번째 목표')
    await click('목표 저장', dialog)
    await done()
    const p = await state()
    assert.equal(p.goal, '두 번째 목표')
    assert.equal(p.features.length, 2)
    assert.equal(p.features[0].plan, '구매 흐름')
  },
)

desktop(
  'AI diff · inspect additions and deletions, defer, discard, stale conflict and reviewed apply',
  async (ctx) => {
    const { page, write, read, connect, cli, click, button, dialog, done, text, see, modal } = ctx
    const { state, changes } = ctx
    write('index.html', '<button>Initial</button>')
    await connect()
    await click('영역 선택 Initial')
    await click('대화에 추가')
    await click('이 영역에 완료 조건 추가')
    await dialog.locator('.primary').click()
    await done()
    const message = page.getByLabel('메시지', { exact: true })
    const request = async (find) => {
      await click('구현')
      cli.set({
        answer: {
          reply: '검토해 주세요',
          edits: [
            { file: 'index.html', find, replace: 'Revised' },
            { file: 'status.js', find: '', replace: 'const ok=true' },
          ],
        },
      })
      await page.getByLabel('메시지', { exact: true }).fill('버튼 변경')
      await click('전송')
      await modal('변경안 검토')
      assert.equal(await dialog.locator('pre').count(), 2)
      await text('dialog .added', 'Revised')
      await text('dialog .removed', find)
      assert.match(read('index.html'), new RegExp(find))
    }
    await request('Initial')
    await click('나중에')
    await done()
    const bar = page.locator('.chatModels')
    await click('Claude', bar)
    await text('.modelMenu', '적용 전 변경안이 사라집니다')
    await click('취소', bar)
    await text('.chatServices [aria-pressed=true]', 'Codex')
    await click(/모델 선택$/, bar)
    await click('모델 ID 직접 입력', bar)
    const model = bar.getByLabel('모델 ID', { exact: true })
    await model.fill('gpt-test')
    await model.press('Enter')
    await text('.modelTrigger', 'gpt-test')
    // The chat offers to apply it in words. It shows neither the code nor a button for the review.
    assert.equal(await message.getAttribute('placeholder'), '변경안 적용하고 검증해 줘')
    assert.equal(await page.locator('.talk pre').count(), 0)
    assert.equal(await page.getByRole('button', { name: /변경안 검토/ }).count(), 0)
    await request('Initial')
    await click('변경안 폐기')
    await done()
    assert.notEqual(await message.getAttribute('placeholder'), '변경안 적용하고 검증해 줘')
    await request('Initial')
    write('index.html', '<button>Updated</button>')
    await changes([], async () => {
      await click('변경안 적용')
      await text('dialog .bad', '원본이 변경')
    })
    assert.equal(read('index.html'), '<button>Updated</button>')
    await click('변경안 폐기')
    await done()
    await request('Updated')
    const edits = [
      { file: 'index.html', find: 'Updated', replace: 'Revised' },
      { file: 'status.js', find: '', replace: 'const ok=true' },
    ]
    await changes(edits, async () => {
      await click('변경안 적용')
      await done()
    })
    await button('영역 선택 Revised').waitFor()
    assert.equal(read('index.html'), '<button>Revised</button>')
    assert.equal(read('status.js'), 'const ok=true')
    await see('0 / 1 통과')
    await click('버전')
    await click('변경 전후 비교')
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll('.versionImg')].filter((img) => img.naturalWidth > 100).length ===
        2,
    )
    const beforeAfter = await dialog.locator('img').evaluateAll((images) => images.map((img) => img.src))
    assert.notEqual(beforeAfter[0], beforeAfter[1])
    await click('닫기', dialog)
    assert.equal((await state()).features[0].status, 'check')
  },
)
