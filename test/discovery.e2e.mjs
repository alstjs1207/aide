import { desktop } from './session.mjs'
import { localRepository } from './fixtures.mjs'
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
const attach = async ({ page, click, picker, project }) => {
  await picker(project)
  await click('프로젝트 연결')
  await click('폴더 추가')
  assert.ok(await page.locator('.autoDiscover input').isChecked())
  await page.getByLabel('분석 방식').selectOption('review')
  await click('폴더 선택')
  await page.locator('.configPage.discovery').waitFor()
}
const save = async ({ page, screenshot }, name, width = 1440, height = 900) => {
  const target = process.env.AIDE_DISCOVERY
  if (!target) return
  fs.mkdirSync('.tmp/' + target, { recursive: true })
  await page.mouse.move(5, 124)
  await screenshot(target + '/' + name, width, height)
}
const seed = ({ write, cli }) => {
  write('index.js', 'export function payment(order) {\n  return {id: order.id, total: order.amount}\n}')
  cli.set({ answer })
}
desktop(
  'discover · folder automatically analyzes, edits, selects evidence, defers, excludes, and counts only reviewed code',
  async (ctx) => {
    const { page, click, button, read, done, state, text, cli } = ctx
    seed(ctx)
    const original = read('index.js')
    await attach(ctx)
    await text('.reviewList', '주문 금액 계산')
    await text('.reviewSource pre', 'order.amount')
    assert.equal(await page.locator('.reviewList button').count(), 4)
    assert.equal((await state()).features.length, 0)
    assert.ok(await button('선택 확정').isDisabled())
    assert.ok(!cli.last().raw.includes(ctx.project))
    await save(ctx, 'review')
    const input = page.getByLabel('완료 조건', { exact: true })
    await input.fill('주문 번호와 금액을 함께 표시한다.')
    const code = page.locator('.reviewSource input')
    await code.check()
    await input.fill('주문 번호와 최종 결제 금액을 함께 표시한다.')
    assert.ok(!(await code.isChecked()))
    await code.check()
    await page.locator('.reviewList button').nth(1).click()
    await page.locator('.reviewCheck.adopt input').check()
    await page.locator('.reviewList button').nth(2).click()
    await text('.reviewSource', '코드 근거 미확인')
    assert.equal(await code.count(), 0)
    await click('제안 제외')
    await click('제외 취소')
    await click('제안 제외')
    await text('.reviewFoot', '선택 2개 · 코드 연결 1개 · 제외 1개')
    await page.locator('.reviewList button').first().click()
    await save(ctx, 'selected')
    await click('선택 확정')
    await done()
    const p = await state()
    assert.equal(p.features.length, 2)
    assert.equal(p.features[0].condition, '주문 번호와 최종 결제 금액을 함께 표시한다.')
    assert.equal(p.features[0].implementation.file, 'index.js')
    assert.ok(!p.features[0].proof && !p.features[1].implementation)
    assert.equal(p.discovery.items[0].title, '영수증 보기')
    assert.deepEqual(await page.locator('.sfMeter b').allTextContents(), ['50%', '0%', '50%'])
    await page.locator('.growthCard[data-project=true]').waitFor()
    await save(ctx, 'approved')
    await page.locator('.sfMeter.implemented').click()
    await text('.ledgerRecord pre', 'order.amount')
    await click('닫기', ctx.dialog)
    await page.locator('.reviewNav').click()
    await text('.reviewList', '영수증 보기')
    await click('나중에 검토')
    assert.equal(read('index.js'), original)
  },
)
desktop(
  'discover · Git repository defaults to Claude after a switch, works in compact window, reconnect and restart reuse review',
  async (ctx) => {
    const { app, click, cli, page, project, data, state, done, text, picker, dimensions } = ctx
    seed(ctx)
    const url = 'https://example.invalid/team/sample.git'
    localRepository(project, url)
    await click('설정')
    await click('Claude 사용')
    await page.locator('.providerCard.claude.selected').waitFor()
    await click('작업 공간으로')
    await dimensions(940, 658)
    await picker(ctx.root)
    await click('프로젝트 연결')
    await page.locator('.destination button').click()
    await page.getByLabel('저장소 주소', { exact: true }).fill(url)
    await page.getByLabel('분석 방식').selectOption('review')
    await click('저장소 연결')
    await text('.reviewSummary', 'Claude')
    assert.ok(cli.last().args.includes('--print'))
    assert.equal(
      await page.locator('.discovery').evaluate((el) => el.scrollWidth > el.clientWidth + 1),
      false,
    )
    await save(ctx, 'compact', 940, 658)
    const id = (await state()).discovery.id
    await click('나중에 검토')
    await done()
    cli.set({ error: 'quota' })
    await attach(ctx)
    await text('.reviewList', '주문 금액 계산')
    assert.equal((await state()).discovery.id, id)
    assert.equal(await page.locator('.reviewAlert').count(), 0)
    await click('나중에 검토')
    await app.close()
    const reopened = await launch(data, { cli })
    try {
      await reopened.page.locator('.reviewNav').click()
      await reopened.page.locator('.reviewList').waitFor()
      const current = await reopened.page.evaluate(() => window.aide.request('boot'))
      assert.equal(current.p.discovery.id, id)
      assert.equal(current.report.total, 0)
      assert.deepEqual(reopened.errors, [])
    } finally {
      await reopened.app.close()
    }
  },
)
desktop(
  'discover · cancellation, quota retry, file edit during review and fresh approval',
  async (ctx) => {
    const { page, click, cli, state, write, text, done } = ctx
    seed(ctx)
    cli.set({ wait: true })
    await attach(ctx)
    await text('.reviewEmpty', '관련 파일')
    await save(ctx, 'waiting')
    await click('분석 중지')
    await text('.reviewAlert', '중지')
    cli.set({ error: 'quota' })
    await click('AI로 다시 분석')
    await text('.reviewAlert', '한도')
    cli.set({ answer })
    await click('AI로 다시 분석')
    await text('.reviewSource pre', 'payment')
    await page.locator('.reviewSource input').check()
    write('index.js', 'export function payment(order) {return {id:order.id, total:order.amount+100}}')
    await click('선택 확정')
    await text('.reviewAlert', '바뀌었어요')
    assert.equal((await state()).features.length, 0)
    await save(ctx, 'stale')
    await click('AI로 다시 분석')
    await text('.reviewSource pre', 'amount+100')
    await page.locator('.reviewSource input').check()
    await click('선택 확정')
    await done()
    assert.equal((await state()).features.length, 1)
  },
)
desktop(
  'discover · logged out connection enables setup or manual entry without a fabricated result',
  async (ctx) => {
    seed(ctx)
    ctx.cli.set({ loggedOut: true })
    await attach(ctx)
    await ctx.text('.reviewAlert', '연결')
    assert.equal((await ctx.state()).discovery, undefined)
    await ctx.click('이번 목표 직접 정하기')
    await ctx.page.getByPlaceholder(/예\) 방문자/).fill('직접 정한 목표')
    await ctx.click('목표 저장')
    await ctx.done()
    assert.equal((await ctx.state()).goal, '직접 정한 목표')
    await ctx.page.locator('.reviewNav').click()
    await ctx.click('AI 연결 설정', ctx.page.locator('.reviewAlert'))
    await ctx.page.locator('.configPage.settings').waitFor()
  },
  { loggedOut: true },
)
desktop(
  'discover · existing match is preserved, explicit code confirmation after manual condition, no duplicate credit',
  async (ctx) => {
    const { page, cli, click, state, text, done } = ctx
    seed(ctx)
    await attach(ctx)
    await page.locator('.adopt input').check()
    await click('선택 확정')
    await done()
    const p = await state()
    assert.equal(p.features.length, 1)
    assert.equal(p.features[0].status, 'unknown')
    cli.set({ answer: { ...answer, features: [feature('주문 확인', 'S1', { existing: 1 })] } })
    await page.locator('.reviewNav').click()
    await click('AI로 다시 분석')
    await text('.existingCondition', '주문 금액 계산')
    await page.locator('.reviewSource input').check()
    await click('선택 확정')
    await done()
    const updated = await state()
    assert.equal(updated.features.length, 1)
    assert.equal(updated.features[0].id, p.features[0].id)
    assert.equal(updated.goal, p.goal)
    assert.deepEqual(await page.locator('.sfMeter b').allTextContents(), ['100%', '0%', '0%'])
    await page.locator('.reviewNav').click()
    await click('AI로 다시 분석')
    await text('.existingCondition', '판정이 있어')
    assert.equal(await page.locator('.reviewSource input').count(), 0)
    await click('제안 제외')
    await click('제외 확정')
    await done()
    assert.deepEqual((await state()).features, updated.features)
  },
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
