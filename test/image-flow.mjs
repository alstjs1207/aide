import assert from 'node:assert/strict'
import fs from 'node:fs'
import { PNG } from 'pngjs'
import { desktop } from './session.mjs'

export function swatch(r, g, b, w = 64, h = 64) {
  const src = new PNG({ width: w, height: h })
  for (let i = 0; i < src.data.length; i += 4) src.data.set([r, g, b, 255], i)
  return PNG.sync.write(src)
}
export const productPage =
  '<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"><title>뮤즈 스토어</title><style>body{font-family:system-ui;margin:0;padding:45px;background:#fcfbff;color:#241d32}header{font-size:22px;font-weight:750;margin-bottom:45px}main{display:flex;max-width:900px;padding:26px;border:1px solid #e8e4ee;border-radius:28px;background:white;gap:38px;align-items:center}img{width:445px;height:445px;object-fit:cover;border-radius:22px}small{color:#8051d2;font-weight:600;letter-spacing:2px}h1{font-size:35px;letter-spacing:-1px}p{color:#726784;font-size:19px;line-height:1.7}button{padding:17px 45px;color:#fff;background:#7f52db;border:0;border-radius:14px;font-size:19px;font-weight:600}h2{margin:36px 0}</style></head><body><header>muse<span style="color:#9963ed">.</span></header><main><img src="original.png" alt="헤드폰 상품 이미지" id="product"><div><small>MUSE · AUDIO</small><h1>무드 헤드폰 H1</h1><p>당신의 하루에 어울리는<br>부드럽고 깊은 사운드</p><h2>129,000원</h2><button>장바구니에 담기</button></div></main></body></html>'

export async function draw(page, locator, points) {
  const r = await locator.boundingBox()
  const move = ([x, y]) => page.mouse.move(r.x + x * r.width, r.y + y * r.height, { steps: 6 })
  await move(points[0])
  await page.mouse.down()
  await move(points[1])
  await page.mouse.up()
}

export function imageWorkflow(live = false) {
  const directory = process.env.AIDE_IMAGE_EVIDENCE || 'verification12'
  desktop(
    'images · generate, review, apply, reselect, edit a region and preserve the original',
    async ({
      page,
      write,
      read,
      file,
      cli,
      button,
      click,
      connect,
      state,
      screenshot,
      dialog,
      done,
      text,
    }) => {
      const original = swatch(230, 224, 255)
      write('original.png', original)
      write('index.html', productPage)
      await connect('신상품 상세 화면 완성')
      await click('영역 선택 헤드폰 상품 이미지')
      await click('대화에 추가')
      await click('이미지 수정')
      await text('.artCaption', '이미지 교체')
      await click('새로 만들기')
      const prompt = page.getByLabel('이미지 요청', { exact: true })
      const request =
        '밝은 라일락 바탕 한가운데 연보라 오버이어 헤드폰 한 개를 크게 그려줘. 제품 소개용 정사각형 3D 일러스트, 부드러운 그림자, 글자와 로고 없이.'
      const waitImage = async () => {
        await page
          .locator('.artStatus,.toast.bad')
          .filter({ hasText: /적용 전|./ })
          .first()
          .waitFor({ timeout: 440000 })
        await page.locator('.artBusy').waitFor({ state: 'hidden', timeout: 440000 })
        if (await page.locator('.toast.bad').count())
          throw Error(await page.locator('.toast.bad').innerText())
        await button('이미지 적용').waitFor()
        await page.waitForFunction(() => document.querySelector('.artPhoto img')?.naturalWidth > 12)
      }
      await prompt.fill(request)
      if (!live) cli.set({ image: swatch(155, 108, 255).toString('base64') })
      await click('이미지 생성 요청')
      await waitImage()
      const first = (await state()).screens[0].images[0]
      if (!live) assert.equal(cli.last().reference, null)
      assert.equal(read('index.html'), productPage)
      assert.equal(fs.existsSync(file(first.asset)), false)
      assert.equal(first.target.file, 'index.html')
      await page.locator('.canvasArt').waitFor()
      await click('시안 이미지 선택')
      await dialog.locator('.artSelect').waitFor()
      await click('확인')
      await done()
      await click('캔버스 시안 숨기기')
      assert.equal(await page.locator('.canvasArt').count(), 0)
      await click('캔버스 시안 보기')
      await page.mouse.move(5, 130)
      if (live) await screenshot(directory + '/draft', 1440, 900)
      await click('이미지 적용')
      await text('.artStatus', '적용됨')
      const initial = fs.readFileSync(file(first.asset))
      assert.deepEqual(fs.readFileSync(file('original.png')), original)
      assert.equal(read('index.html'), productPage.replace('original.png', first.asset))
      await click('대화로 돌아가기')
      await click('영역 선택 헤드폰 상품 이미지')
      await click('대화에 추가')
      await click('이미지 수정')
      await click('이미지 확대 및 부분 선택')
      const surface = dialog.locator('.artSelect')
      await page.waitForFunction(() => document.querySelector('.artSelect img')?.naturalWidth > 12)
      await draw(page, surface, [
        [0.02, 0.32],
        [0.98, 0.99],
      ])
      assert.equal(await dialog.locator('.artBox').count(), 1)
      if (live) await screenshot(directory + '/region', 1440, 900)
      await click('선택한 부분 수정')
      await done()
      await prompt.fill(
        '선택 영역 안 양쪽 이어컵의 색만 따뜻한 오렌지색으로 바꿔줘. 모양과 배경, 구도는 유지해 줘.',
      )
      if (!live) cli.set({ image: swatch(240, 135, 60).toString('base64') })
      await click('이미지 수정 요청')
      await waitImage()
      const second = (await state()).screens[0].images[0]
      assert.ok(second.region)
      assert.equal(second.reference, first.src)
      if (!live) {
        assert.equal(cli.last().reference, initial.toString('base64'))
        assert.match(cli.last().raw, /rectangle/)
        assert.ok(!fs.existsSync(cli.last().cwd))
      }
      assert.ok(!fs.existsSync(file(second.asset)))
      await click('이미지 확대 및 부분 선택')
      await click('수정 전 보기')
      assert.equal(await dialog.locator('.artSelect img').getAttribute('src'), first.src)
      await click('결과 보기')
      await click('확인')
      await click('이미지 적용')
      await text('.artStatus', '적용됨')
      const after = fs.readFileSync(file(second.asset))
      const a = PNG.sync.read(initial),
        b = PNG.sync.read(after)
      assert.equal(a.width, b.width)
      assert.equal(a.height, b.height)
      const [x, y, w, h] = second.region
      let diff = 0
      for (let j = 0; j < a.height; j++)
        for (let i = 0; i < a.width; i++) {
          const offset = (j * a.width + i) * 4
          if (a.data.readUInt32BE(offset) !== b.data.readUInt32BE(offset)) {
            assert.ok(
              i >= Math.floor(x * a.width) &&
                i < Math.ceil((x + w) * a.width) &&
                j >= Math.floor(y * a.height) &&
                j < Math.ceil((y + h) * a.height),
            )
            diff++
          }
        }
      assert.ok(diff > 0)
      assert.equal(read('index.html'), productPage.replace('original.png', second.asset))
      assert.deepEqual(initial, fs.readFileSync(file(first.asset)))
      assert.deepEqual(fs.readFileSync(file('original.png')), original)
      const s = (await state()).screens[0]
      assert.ok(s.pic.nodes.some((n) => n.imagePath === second.asset))
      assert.equal(s.images.length, 2)
      if (live) {
        fs.writeFileSync('.tmp/' + directory + '/before.png', initial)
        fs.writeFileSync('.tmp/' + directory + '/after.png', after)
        console.log('Pixel comparison', a.width, a.height, diff)
        await page.mouse.move(4, 140)
        await page.locator('.toast').waitFor({ state: 'hidden' })
        await screenshot(directory + '/result', 1440, 900)
      }
    },
    { liveImage: live, timeout: live ? 925000 : 90000 },
  )
}
