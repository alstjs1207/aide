import { launch, createRoot, observeCanvas } from './app.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
if (process.env.AIDE_LIVE_CANVAS !== '1')
  throw Error('Set AIDE_LIVE_CANVAS=1 to use the selected CLI subscription.')
if (!process.argv[2]) throw Error('Pass the project folder to analyze.')
const root = fs.realpathSync(process.argv[2])
const data = process.env.AIDE_FRESH_PROFILE || createRoot()
assert.ok(!fs.existsSync(data) || fs.readdirSync(data).length === 0, 'Use an empty profile')
fs.mkdirSync(data, { recursive: true })
const output = process.env.AIDE_REPORT || '.tmp/v17'
fs.mkdirSync(output, { recursive: true })
const { app, page, errors } = await launch(data, { cli: null })
const button = (name, scope = page) => scope.getByRole('button', { name, exact: true }).first()
const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const click = async (name, scope) => button(name, scope).click()
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const status = () => page.evaluate(() => window.aide.request('boot'))
const unavailable = new Set()
app.on('window', (win) =>
  win.on('response', (resp) => {
    if (resp.status() >= 400 && resp.url().startsWith('sf-render:'))
      unavailable.add(new URL(resp.url()).pathname)
  }),
)
const shot = async (key) => {
  await page.mouse.move(4, 130)
  await wait(400)
  await page.screenshot({ path: path.join(output, key + '.png'), scale: 'css', animations: 'disabled' })
}
console.log('test profile', data)
try {
  const clean = await status()
  assert.ok(clean.list.every((x) => x.demo))
  const before = fs.readdirSync(path.join(data, 'workspace', 'shots')).sort()
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((w) => w.isVisible())
      .setContentSize(1580, 1000),
  )
  // Native directory selection is the only replacement. No task, goal, clicks in the project or CLI fixtures.
  await app.evaluate(({ dialog }, root) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] })
  }, root)
  await click('프로젝트 연결')
  await click('폴더 추가')
  assert.ok(await page.locator('.autoDiscover input').isChecked())
  assert.equal(await page.getByLabel('분석 방식').inputValue(), 'auto')
  if (process.env.AIDE_PUBLIC_READ === '1') await page.getByLabel(/배포 사이트의 공개 목록/).check()
  await shot('connect')
  const start = Date.now()
  const captures = await observeCanvas(app, () => ({
    dialogs: [...document.querySelectorAll('dialog[open]')].map((x) => x.id),
    state: document.body.dataset.state || document.documentElement.dataset.state || '',
    canvases: document.querySelectorAll('canvas').length,
    dom: document.body.children.length,
    ipc: typeof window.aide,
    counters: Object.fromEntries(
      [...document.querySelectorAll('[id],output,strong')]
        .filter((el) => /^\d{1,10}$/.test(el.innerText))
        .map((el) => [el.id ? '#' + el.id : el.localName, el.innerText]),
    ),
  }))
  await click('폴더 선택')
  await page.locator('.autoStage,.toast.bad,.pageFeedback.bad').first().waitFor({ timeout: 18000 })
  let last = ''
  const shots = new Set()
  while (Date.now() - start < 425000) {
    const error = page.locator('.toast.bad,.pageFeedback.bad').first()
    if (await error.isVisible()) throw Error(await error.innerText())
    if (await page.locator('.autoSummary').isVisible()) break
    const step = await page
      .locator('.autoStage p')
      .textContent({ timeout: 1200 })
      .catch(() => '')
    if (step && last !== step) {
      console.log(Math.round((Date.now() - start) / 1000), step)
      last = step
      const key = step.includes('완료 조건')
        ? 'planning'
        : step.includes('재실행')
          ? 'verify'
          : 'explore'
      if (!shots.has(key)) {
        await shot(key)
        shots.add(key)
      }
    }
    await wait(550)
  }
  await page.locator('.autoSummary').waitFor()
  const { p, report } = await status()
  assert.equal(p.root, root)
  assert.equal(p.demo, false)
  assert.equal(p.automation.provider, 'codex')
  assert.ok(p.automation.tests > 0)
  assert.ok(p.features.every((f) => f.history.some((h) => h.label.includes('완료 조건 자동 설정'))))
  const extraShots = fs
    .readdirSync(path.join(data, 'workspace', 'shots'))
    .filter((x) => !before.includes(x))
  const scenes = p.screens.map((s) => ({
    title: s.title,
    state: s.pic?.state,
    steps: s.steps?.map((x) => x.label),
    nodes: s.pic?.nodes.length,
    error: s.error,
  }))
  const checks = p.features.map((f, i) => ({
    title: f.title,
    condition: f.condition,
    screen: f.unplaced ? '화면 미지정' : p.screens.find((s) => f.screen === s.id)?.title,
    status: report.rows[i].state,
    method: f.proof?.method,
    related: f.implementation?.related,
    supplemental: f.supplement?.kind,
    unplaced: f.unplaced,
    observed: f.proof?.note,
    code: f.implementation && [f.implementation.file, f.implementation.start, f.implementation.end],
    reason: f.implementation?.note || f.plan,
  }))
  const details = {
    fresh: clean.list.every((x) => x.demo),
    seconds: Math.round((Date.now() - start) / 1000),
    project: p.name,
    goal: p.goal,
    ...p.automation,
    extraShots,
    scenes,
    checks,
    metrics: {
      count: report.total,
      implemented: report.implemented,
      verified: report.verified,
      unknown: report.unknown,
    },
  }
  console.log(
    details.metrics,
    scenes.map((s) => s.state),
    checks.map((f) => [f.title, f.status]),
  )
  const save = () =>
    fs.writeFileSync(path.join(output, 'result.json'), JSON.stringify(details, null, 2) + '\n')
  save()
  assert.deepEqual(extraShots, [])
  const waitFrames = async () => {
    await page.waitForFunction(
      () =>
        document.querySelector('.codeSurface') &&
        [...document.querySelectorAll('.codeSurface')].every(
          (x) =>
            x.dataset.ready === 'true' ||
            x.textContent.includes('없어요') ||
            x.textContent.includes('확인하세요'),
        ),
      null,
      { timeout: 36000 },
    )
  }
  await waitFrames()
  await wait(3700)
  await shot('flow')
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((w) => w.isVisible())
      .setContentSize(1610, 1150),
  )
  await wait(500)
  await shot('overview')
  assert.equal(await page.locator('.board img[src^="sf-shot"]').count(), 0)
  details.rendered = (await captures()).map(({ counters, ...fact }) => fact)
  details.unavailableOnCanvas = [...unavailable]
  console.log('rendered', details.rendered)
  save()
  assert.equal(await page.locator('.codeSurface[data-ready=false]').count(), 0)
  assert.equal(details.rendered.length, scenes.filter((s) => s.nodes).length)
  assert.ok(details.rendered.every((x) => x.ipc === 'undefined'))
  assert.deepEqual(
    details.rendered.map((x) => x.state).sort(),
    scenes
      .filter((s) => s.nodes)
      .map((x) => x.state)
      .sort(),
  )
  const item =
    p.features.find((f) => f.autoTest?.rules.some((r) => r.kind === 'increase') && f.proof?.pass) ||
    p.features.find((f) => f.proof?.pass)
  assert.ok(item)
  await click(new RegExp(' · ' + escaped(item.title) + ' 판단 근거 보기$'), page.locator('.sidebar'))
  await page.locator('dialog[open] .ledgerFormula').waitFor()
  await shot('evidence')
  await click('닫기', page.locator('dialog[open]'))
  const increase = item.autoTest.rules.find((r) => r.kind === 'increase')
  await click(item.title, page.locator('.sidebar'))
  await click('현재 화면', page.locator('.boardhead'))
  await page.locator('.focused .codeSurface[data-ready=true]').waitFor({ timeout: 28000 })
  await waitFrames()
  if (increase) {
    const current = await status()
    const target = current.example || current.p.screens.find((s) => s.id === current.p.selected)
    const value = (await captures()).findLast((c) => c.state === target.pic.state)?.counters[
      increase.key
    ]
    console.log('replayed value', increase.key, value)
    assert.ok(Number(value) > 0)
    details.replayed = { key: increase.key, value }
    save()
  }
  await shot('detail')
  await page.locator('.sidebar .overflow').evaluate((el) => (el.scrollTop = 0))
  await click('흐름', page.locator('.boardhead'))
  await waitFrames()
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((w) => w.isVisible())
      .setContentSize(1780, 1190),
  )
  await wait(450)
  await shot('wide')
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((w) => w.isVisible())
      .setContentSize(1540, 1030),
  )
  await click('마일스톤', page.locator('nav'))
  await page.locator('.atlasGraph').waitFor()
  await wait(450)
  await shot('milestones')
  const modes = new Set()
  for (const f of p.features) {
    if (!f.supplement || modes.has(f.supplement.kind)) continue
    modes.add(f.supplement.kind)
    await click(new RegExp(' · ' + escaped(f.title) + ' 판단 근거 보기$'), page.locator('.sidebar'))
    await page.locator('.ledgerDetail').waitFor()
    if (f.proof?.pass)
      assert.ok((await page.locator('.ledgerDetail').innerText()).includes(f.proof.method))
    if (report.rows.find((r) => r.id === f.id).activePin) {
      await page.waitForFunction(
        (n) => document.querySelectorAll('.ledgerDetail .excerpt pre').length === n,
        1 + (f.implementation?.related?.length || 0),
      )
    }
    await shot(f.supplement.kind + '-proof')
    await click('닫기', page.locator('dialog[open]'))
  }
  const expected404 = errors.filter((msg) => msg.includes('404 (Not Found)'))
  assert.deepEqual(
    errors.filter((msg) => !expected404.includes(msg)),
    [],
  )
  if (expected404.length) assert.ok(details.unavailableOnCanvas.length)
  details.localNotices = expected404.length
  save()
  console.log('browser notices', errors.length)
} catch (error) {
  await shot('failed').catch(() => {})
  console.log((await page.locator('body').innerText()).slice(0, 900))
  throw error
} finally {
  await app.close()
}
