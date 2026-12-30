import { imageWorkflow } from './image-flow.mjs'
imageWorkflow()

import assert from 'node:assert/strict'
import fs from 'node:fs'
import { desktop } from './session.mjs'
import { swatch, draw, productPage } from './image-flow.mjs'

desktop(
  'image placement · drag a blank slot, move the draft, re-open the result and choose a point',
  async (ctx) => {
    const { write, connect, click, button, cli, page, text, state, read, dialog, done } = ctx
    const { dimensions, changed } = ctx
    write('index.html', '<title>시작</title><main><h1>시작</h1></main>')
    await connect()
    await click('이미지 만들기')
    const rectangle = async (a, b) => {
      await click('위치 지정')
      await draw(page, page.locator('.draw'), [a, b])
      await text('.artCaption', '지정 위치에 배치')
    }
    await rectangle([0.16, 0.16], [0.42, 0.5])
    cli.set({ image: swatch(129, 70, 230).toString('base64') })
    await page.getByLabel('이미지 요청').fill('제품 이미지')
    await click('이미지 생성 요청')
    await button('이미지 적용').waitFor()
    const { asset, id } = (await state()).screens[0].images[0]
    await rectangle([0.5, 0.2], [0.8, 0.61])
    await page.waitForFunction(() => parseFloat(document.querySelector('.canvasArt')?.style.left) > 48)
    assert.equal((await state()).screens[0].images.at(0).id, id)
    const touched = await changed(async () => {
      await click('이미지 적용')
      await text('.artStatus', '적용됨')
    })
    assert.deepEqual(
      touched.filter((name) => !name.endsWith('/')),
      [asset, 'index.html'].sort(),
    )
    assert.ok(read('index.html').includes(asset))
    assert.match(read('index.html'), /position:absolute/)
    const img = (await state()).screens[0].pic.nodes.find((n) => n.tag === 'img')
    assert.ok(Math.abs(img.box[0] / 1024 - 0.5) < 0.01)
    await click('대화로 돌아가기')
    await page.locator('.area.imageArea').click()
    await click('대화에 추가')
    await click('이미지 수정')
    await dimensions(940, 658)
    await click('부분 선택')
    await dialog.locator('.artSelect').click()
    await click('선택한 부분 수정')
    await done()
    await text('.artMode', '부분 수정')
    await click('선택 해제')
    await text('.artMode', '이미지 수정')
    const bounds = await button('이미지 수정 요청').boundingBox()
    assert.ok(bounds.x + bounds.width <= 940 && bounds.y + bounds.height < 658)
    await click('대화로 돌아가기')
    await page.locator('.imageSnippet').click()
    await text('.artStatus', '적용됨')
  },
)

desktop(
  'image workflow · cancellation, quota, draft revision, stale HTML and explicit file-only save',
  async ({ cli, write, read, connect, file, button, click, page, text, state, changed }) => {
    write('index.html', productPage)
    write('original.png', swatch(255, 255, 255))
    await connect()
    await click('영역 선택 헤드폰 상품 이미지')
    await click('이미지')
    const input = page.getByLabel('이미지 요청')
    await input.fill('유지할 요청')
    cli.set({ wait: true })
    await click('이미지 수정 요청')
    await text('.artBusy', 'AI가 이미지를 수정하고 있어요')
    await page.locator('.workArea.writing .skeleton').waitFor()
    const [base, working] = await Promise.all(
      ['.area.imageArea', '.workArea'].map((sel) => page.locator(sel).boundingBox()),
    )
    for (const key of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(base[key] - working[key]) < 1)
    await click('이미지 생성 중지')
    await text('.toast:not(.bad)', '중지했어요')
    assert.equal(await page.locator('.workArea').count(), 0)
    assert.equal(await input.inputValue(), '유지할 요청')
    cli.set({ error: 'quota exceeded' })
    await click('이미지 수정 요청')
    await text('.toast.bad', '사용 한도')
    assert.equal((await state()).screens[0].images, undefined)
    cli.set({ image: swatch(40, 120, 250).toString('base64') })
    await click('이미지 수정 요청')
    await button('이미지 적용').waitFor()
    await input.fill('새 버전')
    cli.set({ image: swatch(40, 240, 100).toString('base64') })
    await click('이미지 수정 요청')
    await button('이미지 기록 2').waitFor()
    assert.deepEqual(cli.last().reference, swatch(40, 120, 250).toString('base64'))
    assert.equal(read('index.html'), productPage)
    await click('시안 버리기')
    await button('이미지 기록 2').waitFor({ state: 'hidden' })
    await click('이미지 기록 1')
    await button('이미지 적용').waitFor()
    const { asset } = (await state()).screens[0].images[0]
    write('index.html', productPage + '<!--local-->')
    await click('이미지 적용')
    await text('.toast.bad', /소스|원본|캡처/)
    assert.equal(read('index.html'), productPage + '<!--local-->')
    assert.ok(!fs.existsSync(file(asset)))
    await page.locator('.artDetails summary').click()
    const touched = await changed(async () => {
      await click('PNG 파일만 저장')
      await text('.artStatus', '저장됨')
    })
    assert.deepEqual(
      touched.filter((name) => !name.endsWith('/')),
      [asset],
    )
    assert.deepEqual(fs.readFileSync(file(asset)), swatch(40, 120, 250))
    assert.equal(read('index.html'), productPage + '<!--local-->')
  },
)

desktop(
  'images · no implicit provider switch and safe file fallback for dynamic sources',
  async ({ page, write, connect, click, button, state, text, cli, read, file }) => {
    const original = '<h1>앱</h1><img id="tile" alt="아이콘" src="tile.png" srcset="tile.png 1x">'
    write('index.html', original)
    write('tile.png', swatch(255, 128, 0))
    await connect()
    await click('설정')
    await click('Claude 사용')
    await page.locator('.providerCard.claude.selected').waitFor()
    await click('작업 공간으로')
    await click('영역 선택 아이콘')
    await click('대화에 추가')
    await click('이미지 수정')
    assert.equal(await page.getByLabel('이미지 요청').count(), 0)
    await click('설정에서 OpenAI 선택')
    await click('OpenAI 사용')
    await page.locator('.providerCard.codex.selected').waitFor()
    await click('작업 공간으로')
    await text('.artCaption', 'PNG 파일만')
    cli.set({ image: swatch(210, 120, 190).toString('base64') })
    await page.getByLabel('이미지 요청').fill('핑크로 변경')
    await click('이미지 수정 요청')
    await button('PNG 저장').waitFor()
    assert.equal(await button('이미지 적용').count(), 0)
    await click('PNG 저장')
    await text('.artStatus', '저장됨')
    const image = (await state()).screens[0].images[0]
    assert.ok(fs.existsSync(file(image.asset)))
    assert.equal(read('index.html'), original)
    assert.deepEqual(fs.readFileSync(file('tile.png')), swatch(255, 128, 0))
  },
)

desktop(
  'images · a secret in the request reaches neither the AI nor the draft, and the panel says so',
  async ({ page, write, connect, click, button, state, text, cli }) => {
    write('index.html', productPage)
    write('original.png', swatch(255, 255, 255))
    await connect()
    await click('영역 선택 헤드폰 상품 이미지')
    await click('이미지')
    const input = page.getByLabel('이미지 요청')
    const notice = page.locator('.artNote', { hasText: '[비공개]로 바꿔 AI에 보냈어요' })
    cli.set({ image: swatch(40, 120, 250).toString('base64') })
    await input.fill('파란 배너')
    await click('이미지 수정 요청')
    await button('이미지 적용').waitFor()
    assert.equal(await notice.count(), 0)
    const values = [
      'FakePw!Hunter42',
      'FakePw!Hunter43',
      'sk-' + 'proj-' + 'FAKE1234'.repeat(3),
      'gh' + 'p_' + 'FAKEfake12'.repeat(3),
      'FAKEKEYBODY1234567890',
    ]
    const [quoted, spoken, key, token, body] = values
    const pem = ['BEGIN', 'END'].map((word) => '-----' + word + ' PRIVATE' + ' KEY-----')
    await input.fill(
      [
        '초록 배너',
        "password = '" + quoted + "'",
        '비밀번호는 ' + spoken + '입니다',
        '키는 ' + key,
        '토큰 ' + token,
        pem.join('\n' + body + '\n'),
      ].join('\n'),
    )
    await click('이미지 수정 요청')
    await button('이미지 기록 2').waitFor()
    await notice.waitFor()
    await text('.artPrompt', '초록 배너')
    const sent = JSON.stringify(cli.last())
    const kept = JSON.stringify(await state())
    assert.match(sent, /초록 배너/)
    for (const value of values) {
      assert.ok(!sent.includes(value), value)
      assert.ok(!kept.includes(value), value)
    }
  },
)
