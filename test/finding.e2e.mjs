import assert from 'node:assert/strict'
import http from 'node:http'
import path from 'node:path'
import { once } from 'node:events'
import { desktop } from './session.mjs'
import { launch } from './app.mjs'
import { faintTexts } from './contrast.mjs'

const feature = (p, title, rest) => ({
  project: p.id,
  screen: p.selected,
  title,
  condition: title + ' 조건을 확인한다.',
  status: 'check',
  files: ['index.js'],
  ...rest,
})
const page1 = '<!DOCTYPE html><meta charset="utf-8"><h1>대여소</h1><button>빌리기</button>'
// Presses Tab until the focus is on the button. Returns how often it took.
async function tabsTo(page, label, most = 30) {
  const passed = []
  for (let n = 1; n <= most; n++) {
    await page.keyboard.press('Tab')
    const at = await page.evaluate(() => document.activeElement.textContent.trim())
    if (at.includes(label)) return n
    passed.push(at.slice(0, 20))
  }
  assert.fail(label + ' 없음 · ' + passed.join(' | '))
}
// The keyboard starts before the first control, as on a screen that just opened.
const top = (page) =>
  page.evaluate(() => {
    document.activeElement.blur()
    getSelection().removeAllRanges()
    scrollTo(0, 0)
  })

desktop(
  'empty · every tab, list and graph says what is missing and offers the next step',
  async (ctx) => {
    const { page, connect, click, button, dimensions, dialog } = ctx
    await dimensions(1440, 900)
    await connect(null)
    await click('작업 공간으로')
    const panel = page.locator('.inspector')
    const told = async (name, scope, state = /없어요|없습니다|없음/) => {
      const box = scope
        .locator('.nothing:visible, .hint:visible, .atlasEmpty:visible, .emptyThread:visible')
        .filter({
          hasText: state,
        })
      await box.first().waitFor({ timeout: 4000 })
      const text = await box.first().innerText()
      // The next step is a button in place or is named in the sentence.
      assert.ok(
        (await box.first().getByRole('button').count()) || /추가|선택|요청|누르|적어/.test(text),
        name + ' · ' + text,
      )
    }
    await told('사이드바 완료 조건', page.locator('.sidebar'))
    for (const tab of ['기획', '검증', '버전']) {
      await click(tab, panel.locator('.tabs'))
      await told('오른쪽 ' + tab, panel)
    }
    for (const view of ['기능 맵', '아키텍처', '마일스톤']) {
      await click(view, page.locator('.titlebar nav'))
      for (const mode of ['그래프 보기', '목록 보기']) {
        await click(mode)
        await told(view + ' ' + mode, page.locator('.workspace'))
      }
    }
    for (const [selector, name] of [
      ['.goal', '이번 목표'],
      ['.scanLink', '분석 결과'],
      ['.sideScore', '판단 근거'],
    ]) {
      if (!(await page.locator(selector).count())) continue
      await page.locator(selector).first().click()
      await dialog.waitFor()
      await told(name, dialog)
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'detached' })
    }
    assert.ok(await button('프로젝트 연결').isVisible())
  },
)

desktop(
  'names · a control opens what it says, and a condition has one state everywhere',
  async (ctx) => {
    const { page, write, connect, state, ipc, click, dialog, dimensions } = ctx
    await dimensions(1440, 900)
    write('index.html', page1)
    write('index.js', 'export const rent = 1\n')
    await connect()
    const p = await state()
    await ipc('add', feature(p, '빌리기'))
    await ipc('add', feature(p, '연체 안내', { status: 'build' }))
    await page.reload()
    await page.locator('.featureRow').first().getByRole('button').first().click()
    const plain = (text) => text.replace(/\s+/g, ' ').trim()
    // Every control outside a dialog that opens one.
    const opened = []
    for (const tab of ['대화', '기획', '검증', '버전']) {
      const tabbar = page.locator('.inspector .tabs')
      await click(tab, tabbar)
      const scopes = page.locator(
        '.sidebar button:not(:disabled), .inspector button:not(:disabled), .boardhead button:not(:disabled), .titlebar button:not(:disabled)',
      )
      const labels = await scopes.evaluateAll((all) =>
        all.map((el) => (el.getAttribute('aria-label') || el.title || '') + ' ' + el.textContent),
      )
      for (const [i, label] of labels.entries()) {
        // The pages, the checks and the folder picker have their own tests.
        if (!/판단 근거|추가|수정|기록|검색|목표|분석 결과|비교|제외|화면 선택/.test(label)) continue
        if (/AI|이미지|기록 [0-9]|대화 기록/.test(label) || opened.some((o) => o === label)) continue
        opened.push(label)
        const target = scopes.nth(i)
        if (!(await target.isVisible())) continue
        await target.click()
        await dialog.waitFor({ timeout: 700 }).catch(() => {})
        if (await dialog.count()) {
          const title = await dialog.getAttribute('aria-label')
          assert.ok(plain(label).includes(title), plain(label) + ' → ' + title)
          await page.keyboard.press('Escape')
          await dialog.waitFor({ state: 'detached' })
        }
        if ((await tabbar.getByRole('button', { name: tab, exact: true }).count()) === 0) break
        await click(tab, tabbar)
      }
    }
    assert.ok(opened.length > 6, opened.join(' | '))

    // The state of one condition in the list, on its card, in its tab and in the evidence.
    const row = page.locator('.featureRow').filter({ hasText: '빌리기' })
    const name = await row.locator('.state').first().getAttribute('title')
    await row.getByRole('button').first().click()
    const seen = { 근거: await row.getByRole('button').nth(1).innerText() }
    for (const tab of ['대화', '기획', '검증']) {
      await click(tab, page.locator('.inspector .tabs'))
      const badge = page.locator('.inspector .state:not(.planning)').first()
      if (await badge.count()) seen[tab] = await badge.innerText()
    }
    for (const [place, text] of Object.entries(seen)) assert.equal(plain(text), name, place)
    assert.ok(Object.keys(seen).length > 1)
  },
)

desktop('keyboard · the next thing to do is within 30 presses of Tab', async (ctx) => {
  const { page, write, cli, picker, project, click, t } = ctx
  write('README.md', '# 대여소\n\n한 사람은 최대 3권까지 빌릴 수 있습니다.\n')
  write('index.html', page1 + Array.from({ length: 30 }, (_, i) => `<button>${i}권</button>`).join(''))
  write('index.js', 'export function rent(books) {\n  return books.length <= 3\n}\n')
  await top(page)
  const counts = { '프로젝트 연결': await tabsTo(page, '프로젝트 연결') }
  cli.set({
    answer: {
      goal: '책을 빌린다.',
      reply: '한도를 비교했습니다.',
      mismatches: [
        {
          quote: '한 사람은 최대 3권까지 빌릴 수 있습니다.',
          title: '대여 한도',
          actual: '3권을 빌린 뒤에도 한 권을 더 빌릴 수 있다.',
          condition: '3권을 빌리면 더 빌릴 수 없다.',
          check: '네 번째 책을 빌려 확인',
          evidence: 'S1',
          screen: '/',
          existing: 0,
        },
      ],
      features: [],
    },
  })
  await picker(project)
  await page.keyboard.press('Enter')
  await click('폴더 추가')
  await page.getByLabel('분석 방식').selectOption('review')
  await click('폴더 선택')
  await page.locator('.mismatchNotice').waitFor()
  await click('작업 공간으로')
  // Many conditions, so that the chosen one would be far down the list.
  const { state, ipc } = ctx
  const p = await state()
  for (let i = 0; i < 24; i++) await ipc('add', feature(p, '조건 ' + i))
  await page.reload()
  await page.locator('.reviewNav:not(:disabled)').first().waitFor()
  await top(page)
  counts.불일치 = await tabsTo(page, '불일치 1건 보기')
  await page.keyboard.press('Enter')
  counts['기획이 맞아요'] = await tabsTo(page, '기획이 맞아요')
  await page.keyboard.press('Enter')
  await page.locator('.mismatchDone').filter({ hasText: '기획 기준' }).waitFor()

  // The condition of the decision is in sight in the list and named in its new conversation.
  await click('조건 보기')
  const row = page.locator('.featureRow.chosen')
  await row.filter({ hasText: '대여 한도' }).waitFor()
  await page.waitForFunction(() => {
    const a = document.querySelector('.featureRow.chosen').getBoundingClientRect()
    const b = document.querySelector('.sidebar .overflow').getBoundingClientRect()
    return a.top >= b.top && a.bottom <= b.bottom
  })
  await page.locator('.topicName').filter({ hasText: '대여 한도' }).waitFor()
  await page.locator('.emptyThread').filter({ hasText: '대여 한도' }).waitFor()

  await top(page)
  counts['판단 근거'] = await tabsTo(page, '판단 근거 보기')
  await page.keyboard.press('Enter')
  await page.getByRole('dialog', { name: '판단 근거' }).waitFor()
  t.diagnostic('Tab ' + JSON.stringify(counts))
})
desktop('files · a filter is not unsaved work, a written condition is', async (ctx) => {
  const { page, write, connect, click, dialog } = ctx
  write('index.js', "import { limit } from './limit.js'\nexport const rent = limit\n")
  write('limit.js', 'export const limit = 3\n')
  await connect()
  await click('아키텍처', page.locator('.titlebar nav'))
  await click('프로젝트 파일 전체 보기')
  await dialog.waitFor()
  await dialog.getByLabel('참조 필터').selectOption({ index: 1 })
  await dialog.locator('input[type=search]').fill('limit')
  await click('닫기', dialog)
  await dialog.waitFor({ state: 'detached' })
  await click('완료 조건 추가', page.locator('.sidebar'))
  await dialog.locator('input[type=search]').fill('limit')
  await click('닫기', dialog)
  await dialog.waitFor({ state: 'detached' })
  await click('완료 조건 추가', page.locator('.sidebar'))
  await dialog.locator('input').first().fill('대여 한도')
  await page.keyboard.press('Escape')
  await dialog.locator('.leaveNotice').waitFor()
  await click('버리고 닫기', dialog)
})

desktop(
  'restore · an earlier failure is shown where results are read, with the way to its history',
  async (ctx) => {
    const { app, page, root, project, write, connect, state, ipc, click, dialog, done } = ctx
    write('index.html', page1)
    write('index.js', 'export const rent = 1\n')
    await connect()
    await ipc('add', feature(await state(), '빌리기'))
    await page.reload()
    await page.locator('.featureRow').getByRole('button').first().click()
    await click('검증', page.locator('.inspector .tabs'))
    await click('직접 확인 기록')
    await click('실패', dialog)
    await dialog.locator('textarea').fill('빌리기가 동작하지 않음')
    await click('확인 결과 저장', dialog)
    await done()
    assert.equal((await state()).features[0].proof.pass, false)
    await app.close()
    const other = await launch(path.join(root, 'new-profile'))
    try {
      await other.app.evaluate(({ dialog }, folder) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
      }, project)
      for (const name of ['프로젝트 연결', '폴더 추가', '폴더 선택'])
        await other.page.getByRole('button', { name, exact: true }).first().click()
      await other.page.locator('.sfStored').waitFor()
      await other.page.locator('.sfRecheck').filter({ hasText: '1개가 실패' }).waitFor()
      await other.page.locator('.featureRow').getByRole('button').first().click()
      const tabs = other.page.locator('.inspector .tabs')
      await tabs.getByRole('button', { name: '검증', exact: true }).click()
      const box = other.page.locator('.earlierResult').filter({ hasText: '실패' })
      await box.waitFor()
      assert.equal(await other.page.getByText('실행 결과가 없어요').count(), 0)
      assert.deepEqual((await faintTexts(other.page)).rows, [])
      await box.getByRole('button').click()
      assert.equal(
        await tabs.getByRole('button', { name: '버전', exact: true }).getAttribute('aria-pressed'),
        'true',
      )
      assert.deepEqual(other.errors, [])
    } finally {
      await other.app.close()
    }
  },
)

for (const [way, act] of [
  ['the running screen', (ctx) => ctx.click('실행')],
  ['the refresh of the canvas', (ctx) => ctx.click('변경 사항 분석')],
])
  desktop('server · stopped, ' + way + ' offers to connect again at once', async (ctx) => {
    const { page, write, connect, click } = ctx
    write('index.html', '<h1>파일</h1>')
    const serve = async (port = 0) => {
      const server = http
        .createServer((req, res) => {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
          res.end(page1)
        })
        .listen(port, '127.0.0.1')
      await once(server, 'listening')
      return server
    }
    const stop = async (server) => {
      server.closeAllConnections()
      server.close()
      await once(server, 'close')
    }
    let server = await serve()
    const { port } = server.address()
    try {
      await connect()
      await click('설정')
      await page.locator('.settingRow').filter({ hasText: '미리보기' }).first().click()
      await page.getByLabel('서버 주소').fill('http://127.0.0.1:' + port)
      await click('연결하고 화면 확인')
      await page.locator('.focused .codeSurface[data-ready=true]').waitFor()
      await stop(server)
      server = null
      const from = Date.now()
      await act(ctx)
      const again = page.getByRole('button', { name: '다시 연결', exact: true })
      await again.first().waitFor()
      ctx.t.diagnostic('after ' + (Date.now() - from) + ' ms')
      assert.ok(Date.now() - from < 4000)
      server = await serve(port)
      await again.last().click()
      await page.waitForFunction(
        () =>
          ![...document.querySelectorAll('button')].some((b) => b.textContent.trim() === '다시 연결'),
      )
    } finally {
      if (server) await stop(server)
    }
  })
