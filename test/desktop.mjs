import { launch, createRoot } from './app.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'

const dir = createRoot(),
  folder = path.join(dir, 'data'),
  project = path.join(dir, 'fixture')
fs.mkdirSync(folder)
fs.mkdirSync(project)
const source = path.join(project, 'index.html')
fs.writeFileSync(
  source,
  '<!doctype html><meta charset="utf-8"><title>내 페이지</title><h1>오늘</h1><button id="send">보내기</button>',
)
const server = http.createServer((req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.end(fs.readFileSync(source))
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
let ctx, app, page
async function start() {
  ctx = await launch(folder)
  app = ctx.app
  page = ctx.page
}
const button = (name) => page.getByRole('button', { name, exact: true })
const click = (name) => button(name).first().click()
const text = (content) => page.getByText(content, { exact: true }).first().waitFor()
const consoleErrors = []
async function quit() {
  consoleErrors.push(...ctx.errors)
  await app.close()
  app = null
}
async function verifyDemo(back) {
  await page.locator('.hot.blank').click()
  await click(back ? '주문 확인으로 돌아가기' : '이 화면에서 바로 재시도')
  await click('예제에 버튼 구현하기')
  await click('결제 재시도 검증하기')
  await text('2 / 3 통과')
  await click('버전')
  await click('변경 전후 비교')
  await page.waitForFunction(
    () => [...document.querySelectorAll('.versionImg')].filter((i) => i.naturalWidth > 100).length === 2,
  )
  const pair = await page.locator('.versionImg').evaluateAll((images) => images.map((img) => img.src))
  assert.notEqual(pair[0], pair[1])
  await click('닫기')
  await click('중복 주문 방지')
  await click('중복 주문 방지 검증하기')
  await text('3 / 3 통과')
  const { p } = await page.evaluate(() => window.aide.request('boot'))
  assert.equal(p.features[1].decision, back ? 'back' : 'here')
  assert.ok(
    p.features.every(
      (f) => f.status === 'verified' && f.proof.pass && f.proof.method === '예제 실행 검사',
    ),
  )
  assert.match(p.features[2].proof.note, /2건.*1건/)
}
try {
  await start()
  await text('1 / 3 통과')
  await verifyDemo(false)
  await click('설정')
  await click('새 예제로 다시 시작')
  await click('다시 시작')
  await text('1 / 3 통과')
  await verifyDemo(true)
  console.log('OK    two retry paths, duplicate check, pre/post captures and progress')
  await click('기능 맵')
  await page.locator('.atlasGraph').waitFor()
  await click('목록 보기')
  await page.locator('.mapNodes').waitFor()
  await click('아키텍처')
  await page.locator('.atlasGraph').waitFor()
  await click('목록 보기')
  await page.locator('.archRow').waitFor()
  await click('마일스톤')
  await page.locator('.atlasGraph').waitFor()
  await click('목록 보기')
  await page.locator('.treeRoot').waitFor()
  await click('캔버스')
  await click('나란히')
  assert.equal(await page.locator('.frame.focused').count(), 2)
  await click('현재 화면')
  await click('주문 확인')
  await click('실행')
  await click('이 화면 가져오기')
  await page.locator('.live').waitFor({ state: 'hidden' })
  console.log('OK    graphs, compare and live capture')
  await app.evaluate(({ dialog }, project) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [project] })
  }, project)
  await click('프로젝트 연결')
  await click('폴더 추가')
  await page.locator('.autoDiscover input').uncheck()
  await click('폴더 선택')
  await page.getByPlaceholder(/예\) 방문자/).fill('사용자가 메시지를 보낼 수 있다')
  await click('목표 저장')
  await click('영역 선택 보내기')
  await click('대화에 추가')
  await click('이 영역에 완료 조건 추가')
  await page.getByPlaceholder('결제 재시도').fill('메시지 전송')
  await page.locator('dialog').getByRole('button', { name: '완료 조건 추가', exact: true }).click()
  await text('0 / 1 통과')
  await click('검증')
  await click('직접 확인 기록')
  await page.getByPlaceholder('테스트 환경, 확인한 입력과 결과').fill('로컬에서 메시지 전송 확인')
  await click('확인 결과 저장')
  await text('1 / 1 통과')
  fs.appendFileSync(source, '\n<p>내용 변경</p>')
  await click('변경 사항 분석')
  await text('0 / 1 통과')
  await text('확인 필요')
  await click('미리보기 설정')
  await page.getByPlaceholder('http://localhost:5173').fill('https://example.com')
  await click('연결하고 화면 확인')
  await page
    .locator('.feedback.bad')
    .getByText(/로컬 서버/)
    .waitFor()
  await page.getByPlaceholder('http://localhost:5173').fill('http://127.0.0.1:' + server.address().port)
  await click('연결하고 화면 확인')
  await page.locator('.configPage').waitFor({ state: 'hidden' })
  await click('실행')
  await button('이 화면 가져오기').waitFor()
  const isolated = await app.evaluate(async ({ BrowserWindow }) => {
    const wc = BrowserWindow.getAllWindows().find((w) => w.isVisible()).contentView.children[0]
      .webContents
    return wc.executeJavaScript(
      'typeof window.aide === "undefined" && typeof require === "undefined" && typeof process === "undefined"',
    )
  })
  assert.equal(isolated, true)
  await click('이 화면 가져오기')
  await page.locator('.live').waitFor({ state: 'hidden' })
  console.log(
    'OK    folder, goal, real DOM selection, manual verification, invalidation, loopback server',
  )
  await quit()
  await start()
  await text('메시지 전송')
  await click('검증')
  await text('확인 필요')
  await click('버전')
  await text('로컬에서 메시지 전송 확인')
  assert.equal(fs.readFileSync(source, 'utf8').endsWith('내용 변경</p>'), true)
  assert.deepEqual(consoleErrors.concat(ctx.errors), [])
  console.log('OK    restored project and verification history after restart')
} catch (e) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(-1100))
    await page.screenshot({ path: '.tmp/failure.png', scale: 'css' })
  }
  throw e
} finally {
  if (app) await quit()
  server.close()
  fs.rmSync(dir, { recursive: true, force: true })
}
