import { launch, createRoot } from './app.mjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
const dir = createRoot()
const project = path.join(dir, 'sample'),
  folder = path.join(dir, 'local')
fs.mkdirSync(project)
fs.mkdirSync(folder)
const file = path.join(project, 'index.html')
fs.writeFileSync(
  file,
  '<!doctype html><meta charset="utf-8"><title>작성</title><button id="save">저장하기</button><a href="status.html">상태 페이지</a>',
)
fs.writeFileSync(
  path.join(project, 'status.html'),
  '<!doctype html><meta charset="utf-8"><title>확인</title><h1>저장 상태</h1>',
)
const live = process.env.AIDE_LIVE_AI === '1'
const provider = process.env.AIDE_LIVE_PROVIDER === 'claude' ? 'Claude' : 'Codex'
const { app, page, errors } = await launch(folder, live ? { cli: null } : {})
const button = (name) => page.getByRole('button', { name, exact: true }).first()
const click = async (name) => button(name).click()
const waitForAI = async (selector) => {
  const result = await Promise.race([
    page
      .locator(selector)
      .first()
      .waitFor({ timeout: 245000 })
      .then(() => true),
    page
      .locator('.bad')
      .first()
      .waitFor({ timeout: 245000 })
      .then(() => false),
  ])
  if (!result)
    throw Error(
      'Live AI check failed for ' +
        provider +
        ' ' +
        (await page.locator('.bad').first().innerText()).slice(0, 220),
    )
}
try {
  if (live && provider === 'Claude') {
    await click('설정')
    await click('Claude 사용')
    await page.locator('.providerCard.claude.selected').waitFor()
    await click('작업 공간으로')
  }
  await app.evaluate(({ dialog }, project) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [project] })
  }, project)
  await click('프로젝트 연결')
  await click('폴더 추가')
  await page.locator('.autoDiscover input').uncheck()
  await click('폴더 선택')
  await page
    .getByPlaceholder(/예\) 방문자/)
    .fill(
      'index.html 첫 화면 (route 값은 /) 의 저장 버튼 문구를 기록하기로 바꾸고 확인한다. 완료 조건 한 개만 제안해줘.',
    )
  if (live) {
    await page.locator('.account .online').waitFor({ timeout: 15000 })
    await page.locator('.configPage').getByText('AI로 조건 제안받기').click()
    await waitForAI('.proposal')
    await click('목표에 추가')
    await click('작업 공간 열기')
    await page.locator('.sidebar .chosen').click()
    console.log('OK    live goal proposal and acceptance')
    await click('질문')
    await page
      .getByLabel('메시지', { exact: true })
      .fill('이 프로젝트 index.html의 현재 버튼 문구만 답해 주세요.')
    await click('전송')
    await waitForAI('.talk .bubble')
    await page
      .locator('.talk .assistant')
      .last()
      .getByText(/저장하기/)
      .waitFor()
    assert.ok(fs.readFileSync(file, 'utf8').includes('저장하기'))
    console.log('OK    live ' + provider + ' read-only question')
    await click('구현')
    await page
      .getByLabel('메시지', { exact: true })
      .fill(
        'index.html의 버튼 문구를 바꾸는 변경 하나만 제안해 주세요. find는 저장하기, replace는 기록하기입니다.',
      )
    await click('전송')
    await waitForAI('dialog[aria-label="코드 변경안"]')
    assert.ok(fs.readFileSync(file, 'utf8').includes('저장하기'))
    await click('변경안 적용')
    await button('영역 선택 기록하기').waitFor()
    assert.ok(fs.readFileSync(file, 'utf8').includes('기록하기'))
    await click('버전')
    await click('변경 전후 비교')
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll('.versionImg')].filter((i) => i.naturalWidth > 100).length === 2,
    )
    await click('닫기')
    console.log('OK    live ' + provider + ' proposal, preview, apply and re-render')
  } else {
    await click('목표 저장')
    await click('영역 선택 저장하기')
    await click('대화에 추가')
    await click('영역을 조건으로 추가')
    await click('+ 서버 미구현')
    await page.locator('dialog .primary').click()
    await click('기획')
    await page.locator('.issueList').getByText('서버 미구현').waitFor()
    await page.locator('.sidebar .navrow').filter({ hasText: '확인' }).first().click()
    await click('영역 선택 저장 상태')
    await click('대화에 추가')
    await click('영역을 조건으로 추가')
    await page.locator('dialog select').first().selectOption({ index: 1 })
    await click('기존 조건 연결')
    await click('기능 맵')
    await page.locator('.atlasGraph').waitFor()
    await click('목록 보기')
    await page.waitForFunction(() => document.querySelectorAll('.node.sel').length === 2)
    const { p } = await page.evaluate(() => window.aide.request('boot'))
    assert.equal(p.features.length, 1)
    assert.deepEqual(p.features[0].issues, ['backend'])
    assert.deepEqual(p.features[0].files, ['index.html', 'status.html'])
    await page.getByText('0 / 1 통과', { exact: true }).waitFor()
    console.log('OK    one condition from two screens and multiple gaps')
  }
  assert.deepEqual(errors, [])
} catch (err) {
  console.log((await page.locator('body').innerText()).slice(-800))
  throw err
} finally {
  await app.close()
  fs.rmSync(dir, { recursive: true, force: true })
}
