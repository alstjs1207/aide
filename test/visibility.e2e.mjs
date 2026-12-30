import assert from 'node:assert/strict'
import { desktop } from './session.mjs'
import { faintTexts, focusStops } from './contrast.mjs'

const files = ({ write }) => {
  write('README.md', '# 대여소\n\n최대 3권까지 빌릴 수 있다.\n')
  write(
    'index.html',
    `<!DOCTYPE html><meta charset="utf-8"><title>대여소</title><style>body{margin:0;background:#fff}
     .dark{background:#111;color:#fff;padding:30px}.dark button{background:#111;color:#fff;border:0}</style>
     <h1>대여소</h1><button id="rent">빌리기</button><div class="dark"><button id="back">돌려주기</button></div>
     <script src="index.js"></script>`,
  )
  write('rules.html', '<title>규칙</title><h1>대여 규칙</h1><a href="index.html">처음</a>')
  write('index.js', "import { limit } from './lib/limit.js'\nexport const rent = (n) => n <= limit\n")
  write('lib/limit.js', 'export const limit = 5\n')
  write('lib/limit.test.js', "import { limit } from './limit.js'\nif (limit !== 5) throw Error()\n")
  write(
    'server.js',
    "import http from 'node:http'\nimport { limit } from './lib/limit.js'\nhttp.createServer().listen(limit)\n",
  )
  write('vite.config.js', "import { limit } from './lib/limit.js'\nexport default { limit }\n")
  write('scripts/seed.js', "import { limit } from '../lib/limit.js'\nexport const seed = limit\n")
  write('scripts/run.js', "import { seed } from './seed.js'\nconsole.log(seed)\n")
}
const add = async ({ ipc, state }, title, status, box) => {
  const p = await state()
  await ipc('add', {
    project: p.id,
    screen: p.selected,
    title,
    condition: title + ' 조건을 확인한다.',
    status,
    files: ['index.js'],
    ...(box && { box }),
  })
}
// The screens a project is worked on with, each opened the way a user opens it.
async function tour(ctx, visit) {
  const { page, click, dialog } = ctx
  const close = async () => {
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
  }
  await visit('작업 공간')
  for (const tab of ['기획', '검증', '버전']) {
    await click(tab, page.locator('.inspector .tabs'))
    await visit('오른쪽 ' + tab)
  }
  await click('대화', page.locator('.inspector .tabs'))
  for (const mode of ['현재 화면', '나란히', '흐름', '목표 시안']) {
    await click(mode, page.locator('.boardhead'))
    await visit('캔버스 ' + mode)
  }
  for (const [selector, name] of [
    ['.goal', '이번 목표'],
    ['.scanLink', '분석 결과'],
    ['.sideScore', '판단 근거'],
  ]) {
    await page.locator(selector).first().click()
    await dialog.waitFor()
    await visit(name)
    await close()
  }
  await page.keyboard.press('Meta+k')
  await dialog.waitFor()
  await visit('화면과 조건 검색')
  await close()
  await click('이미지 만들기', page.locator('.tools'))
  await page.locator('.inspector').getByText('이미지').first().waitFor()
  await visit('이미지 만들기')
  await page.keyboard.press('Escape')
  await page.locator('.group').last().locator('.ghead .icon').click()
  await dialog.waitFor()
  await visit('조건 추가')
  await close()
  for (const view of ['기능 맵', '아키텍처', '마일스톤']) {
    await click(view, page.locator('.titlebar nav'))
    await click('그래프 보기')
    await visit(view + ' 그래프')
    await click('목록 보기')
    await visit(view + ' 목록')
  }
  await click('아키텍처', page.locator('.titlebar nav'))
  await click('그래프 보기')
  await click('프로젝트 파일 전체 보기')
  await dialog.waitFor()
  await visit('프로젝트 파일')
  await close()
  for (const name of ['기획·정책', '프로젝트 연결', '설정']) {
    await click(name, page.locator('.titlebar nav'))
    await visit(name)
  }
  await click('작업 공간으로')
  await click('캔버스', page.locator('.titlebar nav'))
}
async function open(ctx) {
  const { page, connect, dimensions } = ctx
  await dimensions(1440, 900)
  files(ctx)
  await connect()
  await add(ctx, '빌리기 버튼', 'check', [0.05, 0.1, 0.1, 0.05])
  await add(ctx, '연체 안내', 'build')
  await add(ctx, '정산 메뉴', 'plan')
  await page.reload()
  await page.locator('.focused .codeSurface[data-ready=true]').waitFor()
  await page.locator('.account i').waitFor()
}

desktop('reading · every text on every screen is at least 4.5:1, also what is disabled', async (ctx) => {
  const { page, cli, click } = ctx
  await open(ctx)
  const bad = {}
  let measured = 0
  const audit = async (name) => {
    const { rows, count } = await faintTexts(page)
    assert.ok(count > 5, name)
    measured += count
    if (rows.length) bad[name] = rows
    // The same screen as it stands while something is running.
    await page.evaluate(() => {
      for (const el of document.querySelectorAll('button, input, select, textarea'))
        if (!el.disabled) {
          el.disabled = true
          el.dataset.held = '1'
        }
    })
    const held = await faintTexts(page)
    await page.evaluate(() => {
      for (const el of document.querySelectorAll('[data-held]')) {
        el.disabled = false
        delete el.dataset.held
      }
    })
    const more = held.rows.filter((r) => !rows.includes(r))
    if (more.length) bad[name + ' · 처리 중'] = more
  }
  await tour(ctx, audit)
  cli.set({ wait: true })
  await page.locator('.featureRow').first().getByRole('button').first().click()
  await page.getByLabel('메시지', { exact: true }).fill('무엇이 남았어?')
  await page.keyboard.press('Enter')
  await page.locator('.talk .busy').waitFor()
  await audit('AI 응답 대기')
  await click('생성 중지')
  await page.locator('.talk .busy').waitFor({ state: 'detached' })
  assert.ok(measured > 1000, String(measured))
  assert.deepEqual(bad, {})
})

for (const [part, wanted] of [
  ['the workspace and its dialogs', (n) => !/그래프|목록|프로젝트|설정|기획·정책/.test(n)],
  ['the graphs, lists and pages', (n) => /그래프|목록|프로젝트|설정|기획·정책/.test(n)],
])
  desktop('keyboard · the focus stands out by 3:1 at every stop of ' + part, async (ctx) => {
    const { page } = ctx
    await open(ctx)
    const bad = {}
    const seen = new Set()
    await tour(ctx, async (name) => {
      if (!wanted(name)) return
      // The menus around a view are the same everywhere and are walked once.
      const area = (await page.locator('dialog[open]').count())
        ? 'dialog'
        : name.startsWith('오른쪽')
          ? '.inspector'
          : name === '작업 공간'
            ? null
            : (await page.locator('.configPage').count())
              ? '.configPage'
              : '.board, .atlasInspector'
      const first = area && area !== 'dialog' && (await page.$(area + ' button:not(:disabled)'))
      const { stops, weak } = await focusStops(ctx, {
        within: area,
        start: first || undefined,
        limit: 70,
      })
      stops.forEach((s) => seen.add(s))
      if (weak.length) bad[name] = weak
    })
    assert.ok(seen.size > 40, String(seen.size))
    assert.deepEqual(bad, {})
  })
