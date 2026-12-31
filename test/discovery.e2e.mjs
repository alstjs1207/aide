import { desktop } from './session.mjs'
import { auditImports } from './reference-audit.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { launch } from './app.mjs'
const feature = (title, evidence, extra = {}) => ({
  title,
  evidence,
  condition: title + ' 후 처리 결과가 보인다.',
  check: '주문 화면에서 버튼을 눌러 결과 확인',
  route: '/',
  reason: '주문 번호와 결제 금액을 반환합니다.',
  existing: 0,
  ...extra,
})
const answer = {
  goal: '주문 후 결제 내역을 다시 확인할 수 있다.',
  reply: '주문 금액을 계산하는 코드가 있습니다. 쿠폰과 취소는 실행 결과를 확인해야 합니다.',
  features: [
    feature('주문 금액 계산', 'S1'),
    feature('쿠폰 적용', 'S1'),
    feature('결제 취소', 'bogus'),
    feature('영수증 보기', ''),
  ],
}
const seed = ({ write, cli }) => {
  write('index.js', 'export function payment(order) {\n  return {id: order.id, total: order.amount}\n}')
  cli.set({ answer })
}
desktop(
  'discover · one click puts every feature found into the list, without a page to review them on',
  async (ctx) => {
    const { page, click, connect, read, state, text, cli } = ctx
    seed(ctx)
    const original = read('index.js')
    await connect()
    await ctx.ipc('add', {
      project: (await state()).id,
      screen: (await state()).selected,
      title: '주문 금액 계산',
      condition: '직접 적은 조건',
      status: 'check',
    })
    await page.reload()
    await page.locator('.workspace').waitFor()
    const before = await state()
    await click('AI 기능 분석')
    await text('.toast', '새 기능 3개를 목록에 추가했어요')
    assert.equal(await page.locator('.configPage').count(), 0)
    const p = await state()
    assert.deepEqual(
      p.features.map((f) => f.title),
      ['주문 금액 계산', '쿠폰 적용', '결제 취소', '영수증 보기'],
    )
    // What the user wrote stays, and gets the code it lacked.
    assert.equal(p.features[0].condition, '직접 적은 조건')
    assert.equal(p.features[0].implementation.file, 'index.js')
    assert.equal(p.features[0].implementation.start, 1)
    assert.ok(p.features.every((f) => !f.proof))
    assert.equal(p.features[2].implementation, undefined)
    assert.equal(p.goal, before.goal)
    assert.ok(!cli.last().raw.includes(ctx.project))
    for (const title of ['쿠폰 적용', '결제 취소', '영수증 보기']) await text('.sidebar', title)
    await click('AI 기능 분석')
    await text('.toast', '새로 찾은 기능이 없어요')
    assert.equal((await state()).features.length, 4)
    assert.equal(read('index.js'), original)
  },
)
desktop(
  'discover · a project with features but no scenes gets its screen flow from the same button',
  async (ctx) => {
    const { app, page, write, cli, connect, click, state, ipc, text, data } = ctx
    write(
      'index.html',
      '<!DOCTYPE html><meta charset="utf-8"><title>대여소</title><body data-state="home"><h1>대여소</h1><button id="map" class="m">지도 보기</button><button id="list" class="l">목록 보기</button><p id="out" hidden></p><script>for(const id of ["map","list"])document.getElementById(id).onclick=()=>{document.body.dataset.state=id;const out=document.querySelector("#out");out.hidden=false;out.textContent=id}</script></body>',
    )
    cli.set({ answer: { ...answer, features: [feature('지도 보기', 'S1')] } })
    await connect()
    const { id, selected } = await state()
    await ipc('add', {
      project: id,
      screen: selected,
      title: '기존 기능',
      condition: '그대로 둔다.',
      status: 'check',
    })
    await page.reload()
    await page.locator('.workspace').waitFor()
    assert.equal((await state()).screens.length, 1)
    // A quota ends the analysis after the screens were opened, and leaves the project as it was.
    cli.set({ error: 'quota' })
    await click('AI 기능 분석')
    await text('.toast.bad', '한도')
    assert.equal((await state()).screens.length, 1)
    cli.set({ answer: { ...answer, features: [feature('지도 보기', 'S1')] } })
    await click('AI 기능 분석')
    await text('.toast', '새 기능 1개와 화면')
    const p = await state()
    const titles = p.screens.map((s) => s.title)
    assert.ok(titles.includes('지도 보기') && titles.includes('목록 보기'), titles.join())
    assert.deepEqual(
      p.features.map((f) => f.title),
      ['기존 기능', '지도 보기'],
    )
    assert.equal(p.selected, selected)
    const drawn = (win) =>
      win.waitForFunction(
        (n) => document.querySelectorAll('.flowShot .codeSurface[data-ready=true]').length === n,
        p.screens.length,
      )
    await drawn(page)
    await click('AI 기능 분석')
    await text('.toast', '새로 찾은 기능이 없어요')
    assert.equal((await state()).screens.length, p.screens.length)
    await app.close()
    const re = await launch(data, { cli })
    try {
      await drawn(re.page)
      assert.deepEqual(re.errors, [])
    } finally {
      await re.app.close()
    }
  },
)
desktop('discover · stopping or a quota keeps the list, and the next try works', async (ctx) => {
  const { page, click, cli, state, connect, text } = ctx
  seed(ctx)
  await connect()
  await ctx.ipc('add', {
    project: (await state()).id,
    screen: (await state()).selected,
    title: '배송 조회',
    condition: '배송 상태가 보인다.',
    status: 'check',
  })
  await page.reload()
  await page.locator('.workspace').waitFor()
  cli.set({ wait: true })
  await click('AI 기능 분석')
  await click('분석 중지', page.locator('.toast'))
  await text('.toast', '중지했어요')
  assert.equal((await state()).features.length, 1)
  cli.set({ error: 'quota' })
  await click('AI 기능 분석')
  await text('.toast.bad', '한도')
  assert.equal((await state()).features.length, 1)
  cli.set({ answer })
  await click('AI 기능 분석')
  await text('.toast', '새 기능 4개')
  assert.equal((await state()).features.length, 5)
})
desktop(
  'discover · proposals left by an earlier version join the list when the app opens',
  async (ctx) => {
    const { app, connect, cli, data, state } = ctx
    seed(ctx)
    await connect()
    const { id } = await state()
    await app.close()
    const find = (dir) =>
      fs
        .readdirSync(dir, { recursive: true })
        .map((f) => path.join(dir, String(f)))
        .filter((f) => path.basename(f) === id + '.json' && fs.statSync(f).isFile())
    const [file] = find(path.join(data, 'workspace'))
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
    saved.discovery = {
      id: 'old',
      goal: '',
      items: ['쿠폰 적용', '영수증 보기'].map((title) => ({
        id: title,
        title,
        condition: title + ' 결과가 보인다.',
        check: '눌러 본다.',
        reason: '코드에 있다.',
        route: '/',
        match: '',
        candidate: null,
      })),
    }
    fs.writeFileSync(file, JSON.stringify(saved))
    const re = await launch(data, { cli })
    try {
      await re.page.locator('.toast').filter({ hasText: '기능 2개를 목록에 추가' }).waitFor()
      await re.page.locator('.sidebar').getByText('영수증 보기').first().waitFor()
      const { p } = await re.page.evaluate(() => window.aide.request('boot'))
      assert.equal(p.features.length, 2)
      assert.deepEqual(p.discovery.items, [])
      assert.deepEqual(re.errors, [])
    } finally {
      await re.app.close()
    }
  },
)
desktop(
  'discover · without a connected AI the canvas says what is missing and leads to the settings',
  async (ctx) => {
    const { page, picker, project, click, text, state } = ctx
    seed(ctx)
    await picker(project)
    await click('프로젝트 연결')
    await click('폴더 추가')
    await click('폴더 선택')
    await text('.toast.bad', '연결')
    assert.equal((await state()).features.length, 0)
    await click('AI 연결 설정', page.locator('.toast'))
    await page.locator('.configPage.settings').waitFor()
  },
  { loggedOut: true },
)
desktop(
  'architecture · connect original Aide sources, inspect all four recovered edges and follow to real code',
  async (ctx) => {
    const { page, click, picker, state, dialog, text } = ctx
    // A copy: connecting this folder itself would let a failing run rewrite its real record.
    const own = path.join(ctx.root, 'aide')
    const left = /^(?:node_modules|dist|release|\.git|\.tmp)$/
    fs.cpSync(process.cwd(), own, {
      recursive: true,
      filter: (file) => !left.test(path.relative(process.cwd(), file)),
    })
    const within = (name) => path.join(own, name)
    const manifest = within('.aide/project.json')
    const latest = fs.existsSync(manifest) && JSON.parse(fs.readFileSync(manifest)).latest
    const record = latest && within('.aide/history/' + latest + '.json')
    const previous = latest && fs.readFileSync(record, 'utf8')
    await picker(own)
    await click('프로젝트 연결')
    await click('폴더 추가')
    await page.locator('.autoDiscover input').uncheck()
    await click('폴더 선택')
    if (latest) await page.locator('.sfStored').waitFor()
    else {
      await page.locator('.configPage.projectGoal').waitFor()
      await page.keyboard.press('Escape')
    }
    await ctx.done()
    const p = await state()
    assert.equal(p.root, own)
    if (latest) {
      assert.equal(p.portable.id, latest)
      assert.ok(p.portable.restored)
      assert.equal(fs.readFileSync(record, 'utf8'), previous)
    }
    const refs = auditImports(p.root, p.scan.edges)
    console.log('graph inventory', refs.length, 'of', refs.length)
    await click('아키텍처')
    await page.locator('.atlasGraph').waitFor()
    await click('목록 보기')
    const base = page.getByLabel('기준 파일')
    await base.selectOption('desktop/projects.mjs')
    for (const target of ['analyze', 'evidence', 'progress'])
      await text('.archRow .node', 'desktop/' + target + '.mjs')
    await base.selectOption('src/Progress.jsx')
    await page.locator('.archRow .node').filter({ hasText: 'desktop/progress.mjs' }).click()
    assert.equal(await base.inputValue(), 'desktop/progress.mjs')
    await text('.archRow .node', 'src/Progress.jsx')
    await page.locator('.archRow .screenNode').click()
    await text('dialog pre', 'export const')
    await click('닫기', dialog)
  },
)
