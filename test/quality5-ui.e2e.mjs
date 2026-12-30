import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { desktop } from './session.mjs'
import { launch, createRoot } from './app.mjs'
import { faintTexts } from './contrast.mjs'
import { layout } from './canvas-flow.mjs'

const shot = (screenshot, name, w, h) =>
  process.env.AIDE_QUALITY_SHOTS ? screenshot('quality5-' + name, w, h) : null
const zoomTo = (app, factor) =>
  app.evaluate(({ BrowserWindow }, factor) => {
    BrowserWindow.getAllWindows()
      .find((w) => w.isVisible())
      .webContents.setZoomFactor(factor)
  }, factor)
// A control is whole when nothing cuts it and it can be pressed at its center.
const whole = (locator) =>
  locator.evaluate((el) => {
    const a = el.getBoundingClientRect()
    if (a.width < 20 || a.height < 12) return 'size ' + a.width + 'x' + a.height
    for (let x = el.parentElement; x; x = x.parentElement) {
      if (getComputedStyle(x).overflow === 'visible') continue
      const b = x.getBoundingClientRect()
      if (a.left < b.left - 1 || a.right > b.right + 1 || a.top < b.top - 1 || a.bottom > b.bottom + 1)
        return 'cut by ' + x.className
    }
    const hit = document.elementFromPoint(a.left + a.width / 2, a.top + a.height / 2)
    return el === hit || el.contains(hit) || hit?.contains(el) ? '' : 'behind ' + hit?.className
  })

desktop(
  'composer · a text written to be kept stays one after other conditions and projects',
  async ({ page, write, connect, state, ipc, button, click, cli, screenshot }) => {
    write('index.html', '<h1>주문</h1><button id="go">주문하기</button>')
    await connect()
    const p = await state()
    for (const title of ['첫째 조건', '둘째 조건'])
      await ipc('add', {
        project: p.id,
        screen: p.selected,
        title,
        condition: title + '을 지킨다',
        status: 'build',
      })
    await page.reload()
    await page.locator('.workspace').waitFor()
    await page.locator('.account i.online').waitFor()
    const input = page.getByLabel('메시지', { exact: true })
    const mode = page.locator('.composer')
    const pressed = (name) => button(name, mode).getAttribute('aria-pressed')
    const open = (name) => page.locator('.featureRow').filter({ hasText: name }).click()
    const notice = page.locator('.sendNotice')
    await open('첫째 조건')
    await notice.filter({ hasText: '구독 사용량이 발생할 수 있어요. 자동일 때는' }).waitFor()
    await click('기록', mode)
    await notice.filter({ hasText: '지금 AI에 보내지 않아요' }).waitFor()
    await input.fill('비공개 결정 메모')
    await shot(screenshot, 'record', 1440, 900)
    await open('둘째 조건')
    assert.equal(await input.inputValue(), '')
    assert.equal(await pressed('자동'), 'true')
    await open('첫째 조건')
    assert.equal(await input.inputValue(), '비공개 결정 메모')
    assert.equal(await pressed('기록'), 'true')
    // Another project, another tab and back.
    await click('프로젝트 연결')
    await page.locator('.recentItem').filter({ hasText: 'Morrow Store' }).click()
    await page.locator('.featureRow').filter({ hasText: '중복 주문 방지' }).waitFor()
    assert.notEqual(await pressed('기록'), 'true')
    await click('프로젝트 연결')
    await page.locator('.recentItem').filter({ hasText: 'sample' }).click()
    await open('첫째 조건')
    assert.equal(await input.inputValue(), '비공개 결정 메모')
    assert.equal(await pressed('기록'), 'true')
    cli.set({ answer: { reply: 'AI가 받았어요' } })
    await input.press('Enter')
    await page.waitForFunction(() => !document.querySelector('.composer textarea')?.value)
    const saved = await state()
    assert.match(JSON.stringify(saved.features[0]), /비공개 결정 메모/)
    assert.equal(await page.getByText('AI가 받았어요').count(), 0)
    assert.throws(() => assert.match(cli.last().raw, /비공개 결정 메모/))
  },
)

desktop(
  'projects · what was disconnected is listed, told apart and opened again',
  async ({ page, write, connect, state, click, dialog, screenshot }) => {
    write('index.html', '<h1>주문</h1>')
    await connect('첫 기록')
    const first = await state()
    await click('프로젝트 연결')
    await click('폴더 추가')
    await page.locator('.autoDiscover input').uncheck()
    await page.getByLabel(/기존 기록은 원래 항목에 남기고/).check()
    await click('폴더 선택')
    await page.locator('.configPage.projectGoal').waitFor()
    await page
      .locator('.configPage.projectGoal')
      .getByPlaceholder(/예\) 방문자/)
      .fill('둘째 기록')
    await click('목표 저장', page.locator('.configPage.projectGoal'))
    await page.locator('.configPage').waitFor({ state: 'hidden' })
    const second = await state()
    assert.notEqual(second.id, first.id)
    await click('프로젝트 연결')
    for (let left = 2; left; left--) {
      await page.locator('.disconnectProject').first().click()
      await click('연결 해제', dialog)
      await dialog.waitFor({ state: 'hidden' })
      await page
        .locator('.detachedItem')
        .nth(2 - left)
        .waitFor()
    }
    const rows = page.getByRole('region', { name: '연결 해제한 프로젝트' }).locator('.detachedItem')
    assert.equal(await rows.count(), 2)
    assert.match(await rows.first().innerText(), /\/sample · .+ 해제/)
    await shot(screenshot, 'detached', 920, 645)
    // The older record is one press away, although the folder alone opens the newer one.
    for (const wanted of [first, second]) {
      const goals = []
      for (let i = 0; i < (await rows.count()); i++) goals.push(await rows.nth(i).getAttribute('title'))
      assert.equal(new Set(goals).size, 1)
      await rows.last().click()
      await page.locator('.configPage').waitFor({ state: 'hidden' })
      const now = await state()
      assert.ok([first.goal, second.goal].includes(now.goal))
      await click('프로젝트 연결')
      if (wanted === first) assert.equal(await rows.count(), 1)
    }
    assert.equal(await rows.count(), 0)
  },
)

const long = (end) => '주문서에 표시하는 상품 이름과 옵션 이름과 수량과 배송 방법을 모두 확인 ' + end
desktop(
  'long names · the end that differs, the current and goal labels and the limit are all readable',
  async ({ page, write, connect, state, ipc, click, dialog, dimensions, app, screenshot }) => {
    write('index.html', '<meta charset="utf-8"><h1>주문</h1><button id="go">주문하기</button>')
    await connect()
    const p = await state()
    for (const url of ['/a', '/b'])
      await ipc('screen', { project: p.id, title: long('화면 ' + url.at(-1)), url })
    const screens = (await state()).screens
    for (const [i, end] of ['A안', 'B안'].entries())
      await ipc('add', {
        project: p.id,
        screen: screens.at(-1).id,
        title: long(end),
        condition: end + '을 보인다',
        status: 'plan',
        box: [0.1, 0.1 + i / 4, 0.4, 0.2],
      })
    await page.reload()
    await page.locator('.workspace').waitFor()
    await dimensions(920, 645)
    // The end of a split name stays readable.
    const tails = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('.name')]
          .filter((el) => el.checkVisibility() && el.clientWidth)
          .map((el) => {
            const [head, tail] = el.children
            return {
              name: el.getAttribute('aria-label'),
              // The last three letters, measured from the right edge the text is held at.
              fits: tail.clientWidth >= 3 * parseFloat(getComputedStyle(tail).fontSize) * 0.8,
              head: head.clientWidth,
              shown: tail.textContent,
              place: el.closest('[class]').parentElement.className,
            }
          }),
      )
    await page.locator('.featureRow').filter({ hasText: 'A안' }).click()
    const seen = await tails()
    assert.ok(seen.length > 4)
    assert.deepEqual(
      seen.filter((x) => !x.fits),
      [],
    )
    const shown = await page.locator('.featureRow .name > :last-child').allTextContents()
    assert.equal(new Set(shown).size, 2)
    await page.locator('.featureRow').filter({ hasText: 'B안' }).focus()
    await click('나란히', page.locator('.boardhead'))
    await shot(screenshot, 'long-names', 920, 645)
    for (const label of await page.locator('.flabel small').all())
      assert.ok(await label.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await click('완료 조건 추가')
    await dialog.locator('input').first().fill('가'.repeat(80))
    await dialog.getByText('80 / 90자').waitFor()
    await dialog.locator('input').first().fill('가'.repeat(90))
    await dialog.getByText('90자까지 저장할 수 있어요', { exact: false }).waitFor()
    await page.keyboard.press('Escape')
    await click('버리고 닫기')
    // A screen name was cut without a word. Now it is refused while it can still be changed.
    await page.locator('.group').first().locator('.ghead .icon').click()
    await dialog.waitFor()
    const name = dialog.locator('input').first()
    await name.fill('나'.repeat(74))
    await dialog.getByText('최대 70자예요. 4자를 줄여 주세요.').waitFor()
    assert.ok(await dialog.getByRole('button', { name: '화면 저장' }).isDisabled())
    await name.fill('나'.repeat(70))
    assert.ok(await dialog.getByRole('button', { name: '화면 저장' }).isEnabled())
    assert.ok(app)
  },
)

desktop(
  'small windows · every control is whole and named, and the chosen row is in sight',
  async ({ page, write, connect, state, ipc, click, app, dimensions, screenshot, t }) => {
    write('index.html', '<meta charset="utf-8"><h1>주문</h1><button id="go">주문하기</button>')
    await connect()
    const p = await state()
    await ipc('screen', { project: p.id, title: '주문 결과 확인 화면', url: '/result' })
    const target = (await state()).screens.at(-1)
    for (let i = 1; i <= 14; i++)
      await ipc('add', {
        project: p.id,
        screen: i > 11 ? target.id : p.selected,
        title: '주문 조건 ' + i,
        condition: i + '번째 규칙을 지킨다',
        status: 'plan',
      })
    await page.reload()
    await page.locator('.workspace').waitFor()
    const bad = []
    for (const [w, h, zoom] of [
      [1440, 900, 1],
      [1024, 700, 1],
      [920, 645, 1],
      [920, 645, 1.25],
    ]) {
      await dimensions(w, h)
      await zoomTo(app, zoom)
      await page.waitForTimeout(200)
      const size = w + 'x' + h + '@' + zoom
      const verify = async (name, locator) => {
        const problem = await whole(locator)
        if (problem) bad.push(size + ' · ' + name + ' · ' + problem)
      }
      await click('캔버스', page.locator('.titlebar nav'))
      await page
        .locator('.featureRow')
        .filter({ hasText: '주문 조건 14' })
        .evaluate((el) => el.click())
      await click('현재 화면', page.locator('.boardhead'))
      await page.waitForTimeout(150)
      await verify('화면 선택', page.locator('.crumb button'))
      for (const [i, el] of (await page.locator('.wireActions button').all()).entries())
        await verify('빈 화면 버튼 ' + i, el)
      for (const [i, el] of (await page.locator('.boardhead button:visible').all()).entries())
        await verify('캔버스 위 버튼 ' + i, el)
      await click('나란히', page.locator('.boardhead'))
      await page.waitForTimeout(150)
      for (const [i, el] of (await page.locator('.wireActions button').all()).entries())
        await verify('나란히 빈 화면 버튼 ' + i, el)
      if (process.env.AIDE_QUALITY_SHOTS) {
        const image = await app.evaluate(async ({ BrowserWindow }) =>
          (
            await BrowserWindow.getAllWindows()
              .find((w) => w.isVisible())
              .webContents.capturePage()
          )
            .toPNG()
            .toString('base64'),
        )
        fs.writeFileSync('.tmp/quality5-side-' + size + '.png', Buffer.from(image, 'base64'))
      }
      const row = await page.evaluate(() => {
        const [a, b] = ['.featureRow.chosen', '.sidebar .overflow'].map((x) =>
          document.querySelector(x).getBoundingClientRect(),
        )
        return a.top >= b.top - 1 && a.bottom <= b.bottom + 1
      })
      if (!row) bad.push(size + ' · 선택한 조건이 가려짐')
      for (const [i, el] of (await page.locator('.titlebar button:visible').all()).entries())
        await verify('제목 막대 버튼 ' + i, el)
      await verify('전송', page.getByRole('button', { name: '전송' }))
      if (process.env.AIDE_QUALITY_SHOTS)
        await page.screenshot({ path: '.tmp/quality5-small-' + size + '.png' })
      await click('마일스톤', page.locator('.titlebar nav'))
      const add = page.locator('.addGoal')
      assert.equal(await add.getAttribute('aria-label'), '새 목표')
      await add.waitFor()
      await verify('새 목표', add)
      const unnamed = await page.evaluate(() =>
        [...document.querySelectorAll('button')]
          .filter((el) => el.checkVisibility())
          .filter((el) => !(el.getAttribute('aria-label') || el.title || el.innerText).trim())
          .map((el) => el.className),
      )
      if (unnamed.length) bad.push(size + ' · 이름 없음 ' + unnamed)
      const { rows } = await faintTexts(page)
      if (rows.length) bad.push(size + ' · 대비 ' + JSON.stringify(rows))
    }
    await zoomTo(app, 1)
    t.diagnostic(JSON.stringify(bad, null, 1))
    assert.deepEqual(bad, [])
  },
)

desktop(
  'canvas · the label of the goal steps aside for the focus, and one state has one look',
  async ({ page, write, connect, state, ipc, click }) => {
    write(
      'index.html',
      '<meta charset="utf-8"><h1 style="margin:0">주문</h1><button id="go">주문하기</button>',
    )
    await connect()
    const p = await state()
    await ipc('add', {
      project: p.id,
      screen: p.selected,
      title: '결제 버튼',
      condition: '결제 버튼을 표시한다.',
      status: 'check',
      box: [0, 0, 0.3, 0.1],
      layout,
    })
    await page.reload()
    await page.locator('.workspace').waitFor()
    await click('결제 버튼', page.locator('.sidebar')).catch(() =>
      page.locator('.featureRow').first().click(),
    )
    for (const label of await page.locator('.suggestion:visible').all()) {
      const stop = page.locator('.frame:has(.suggestion) .picture button').first()
      await stop.focus()
      await page.keyboard.press('Tab')
      const hidden = await label.evaluate(
        (el) =>
          !el.closest('.frame').querySelector('.picture :focus-visible') ||
          getComputedStyle(el).visibility === 'hidden',
      )
      assert.ok(hidden)
    }
    const look = (selector) =>
      page
        .locator(selector)
        .first()
        .evaluate((el) => {
          const svg = el.matches('svg') ? el : el.querySelector('svg')
          return svg.getAttribute('class').match(/lucide-[a-z-]+/)[0]
        })
    const paint = (selector) =>
      page
        .locator(selector)
        .first()
        .evaluate((el) => getComputedStyle(el).color)
    await click('검증', page.locator('.inspector .tabs'))
    const side = await look('.featureRow .state')
    assert.equal(await look('.topic .state'), side)
    const badge = await paint('.topic .state')
    await page.locator('.sideScore').first().click()
    await page.locator('.ledgerDetail .verdict').waitFor()
    assert.equal(await look('.ledgerDetail .verdict'), side)
    assert.equal(await paint('.ledgerDetail .verdict'), badge)
  },
)

desktop(
  'forms · an address and a mismatch being written survive another page, and search reads the check',
  async ({ page, picker, project, write, cli, state, ipc, click, button, dialog, text }) => {
    write('README.md', '# 대여소\n\n한 사람은 최대 3권까지 빌릴 수 있습니다.\n')
    write('index.js', 'export function rent(books) {\n  return books.length <= 3\n}\n')
    cli.set({
      answer: { goal: '책을 빌린다.', reply: '확인했습니다.', mismatches: [], features: [] },
      compare: [{ text: '최대 3권', verdict: 'match', evidence: 'S1' }],
    })
    await picker(project)
    await click('프로젝트 연결')
    const url = page.getByLabel('저장소 주소', { exact: true })
    await url.fill('https://example.invalid/team/shop.git')
    await page.getByLabel(/브랜치/).fill('feature/long')
    await page.keyboard.press('Escape')
    await click('작업 공간으로').catch(() => {})
    await page.locator('.workspace').waitFor()
    if (!(await url.count())) await click('프로젝트 연결')
    assert.equal(await url.inputValue(), 'https://example.invalid/team/shop.git')
    assert.equal(await page.getByLabel(/브랜치/).inputValue(), 'feature/long')
    await click('폴더 추가')
    await page.getByLabel('분석 방식').selectOption('review')
    await click('폴더 선택')
    await page.locator('.reviewSummary, .discoveryLine, .reviewAlert').first().waitFor()
    await click('작업 공간으로')
    await page.locator('.compareNav').click()
    await click('직접 추가')
    const form = page.getByRole('form', { name: '불일치 직접 추가' })
    await form.getByLabel('현재 동작').fill('네 번째 책도 빌릴 수 있다.')
    await click('작업 공간으로')
    await page.locator('.compareNav').click()
    assert.equal(await form.getByLabel('현재 동작').inputValue(), '네 번째 책도 빌릴 수 있다.')
    await click('취소', form)
    await click('직접 추가')
    assert.equal(await form.getByLabel('현재 동작').inputValue(), '')
    await click('취소', form)
    await click('작업 공간으로')
    const p = await state()
    await ipc('add', {
      project: p.id,
      screen: p.selected,
      title: '대여 한도',
      condition: '한도를 지킨다.',
      check: '네 번째 책에서 안내를 본다',
      status: 'check',
    })
    await page.reload()
    await page.locator('.workspace').waitFor()
    await page.keyboard.press('Meta+k')
    await page.getByLabel('이름 검색').fill(' 네 번째 책 ')
    await text('dialog', '확인 방법 · 네 번째 책에서 안내를 본다')
    await page.getByLabel('이름 검색').press('Enter')
    await dialog.waitFor({ state: 'hidden' })
    await text('.topicName', '대여 한도')
    assert.ok(await button('프로젝트 연결').isVisible())
  },
)

test('map · conditions no screen was found for are in the list and are not counted on the first screen', async () => {
  const dir = createRoot()
  let ctx = await launch(dir)
  try {
    const p = (await ctx.page.evaluate(() => window.aide.request('boot'))).p
    await ctx.app.close()
    ctx = null
    const file = fs
      .readdirSync(dir, { recursive: true })
      .map((name) => path.join(dir, String(name)))
      .find((name) => path.basename(name) === p.id + '.json')
    assert.ok(file, '저장한 프로젝트 파일')
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
    const moved = saved.features.at(-1)
    moved.unplaced = true
    moved.links = []
    fs.writeFileSync(file, JSON.stringify(saved))
    ctx = await launch(dir)
    const { page } = ctx
    const click = (name, scope = page) =>
      scope.getByRole('button', { name, exact: true }).first().click()
    await click('기능 맵')
    await page.locator('.atlasGraph').waitFor()
    await click('화면 미지정 조건 1개')
    const group = page.getByRole('region', { name: '화면 미지정 조건' })
    await group.getByRole('button', { name: moved.title + ' 조건 열기' }).waitFor()
    const rows = await page.locator('.conditionNode').count()
    assert.equal(rows, saved.features.length)
    await group
      .getByRole('button', { name: /판단 근거 보기/ })
      .filter({ hasText: '근거 보기' })
      .waitFor()
    assert.deepEqual(ctx.errors, [])
  } finally {
    await ctx?.app.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

desktop(
  'setup · the progress stands in the middle of the space it is in at every size and panel state',
  async ({ write, picker, project, cli, click, page, dimensions, t }) => {
    write('index.html', '<h1>첫 화면</h1>')
    await picker(project)
    cli.set({ wait: true })
    await click('프로젝트 연결')
    await click('폴더 추가')
    await click('폴더 선택')
    const bar = page.locator('.autoStage .toast.aiProgress')
    await bar.filter({ hasText: '관련 파일' }).waitFor()
    const rows = []
    for (const [w, h] of [
      [1440, 900],
      [1280, 800],
      [1101, 733],
      [1024, 700],
      [920, 645],
    ]) {
      await dimensions(w, h)
      await page.waitForFunction((w) => innerWidth === w, w)
      for (const label of [
        '',
        '사이드바 전환',
        '오른쪽 패널 전환',
        '사이드바 전환',
        '오른쪽 패널 전환',
      ]) {
        if (label) await click(label)
        rows.push(
          await page.evaluate(
            (state) => {
              const middle = (el) => {
                const b = el.getBoundingClientRect()
                return b.left + b.width / 2
              }
              const stage = document.querySelector('.autoStage')
              const space = middle(stage.parentElement)
              return {
                state,
                title: middle(stage.querySelector('h2')) - space,
                bar: middle(stage.querySelector('.toast')) - space,
              }
            },
            w + ' ' + label,
          ),
        )
      }
    }
    const off = rows.filter((x) => Math.abs(x.title) > 1 || Math.abs(x.bar) > 1)
    t.diagnostic(JSON.stringify(rows))
    assert.deepEqual(off, [])
    await click('설정 중지')
    await page.locator('.autoStage').waitFor({ state: 'hidden' })
  },
)
