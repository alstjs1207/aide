import assert from 'node:assert/strict'
import { desktop } from './session.mjs'
import fs from 'node:fs'
import { inside } from '../desktop/layout.mjs'
const pageSource = `<!doctype html><html lang="ko"><meta charset="utf-8"><title>주문 내역</title><style>
body{font-family:system-ui;color:#262334;background:#f7f6fa;margin:0}
header{background:white;display:flex;align-items:center;justify-content:space-between;padding:24px 7%;font-size:24px;font-weight:800;letter-spacing:-1px}
header i{color:#7e57d7} header span{font-size:15px;color:#655e7a;font-weight:530}
main{margin:6% 14%;} h1{font-size:30px;letter-spacing:-1px}
article{background:white;border:1px solid #e7e4ed;border-radius:22px;padding:6%;height:315px}
small{color:#6650bf;background:#f2eeff;font-size:16px;border-radius:10px;padding:8px 14px;font-weight:600}
h2{font-size:26px;margin-top:32px}p{font-size:19px;color:#706782}
#slot{position:absolute;left:19%;width:62%;top:58%;height:10%;}button{border:0;color:white;background:#6d43cd;width:100%;height:100%;border-radius:14px;font-size:21px;font-weight:650}
</style><body><header><b>studio<i>.</i></b><span>마이페이지</span></header><main><h1>주문 내역</h1><article><small>결제 완료</small><h2>세라믹 머그 · 오트밀</h2><p>주문번호 SF-1032　 /　 28,000원</p><div id="slot"></div></article></main></body></html>`
export const layout = {
  kind: 'button',
  label: '영수증 보기',
  detail: '영수증을 열 수 있다',
  items: [],
  x: 19,
  y: 58,
  width: 62,
  height: 10,
}
export const completion = { plan: 100, design: 100, build: 0, backend: 100, connect: 0 }
export const condition = {
  title: '영수증 보기',
  status: 'build',
  condition: '영수증 버튼으로 주문 금액을 확인할 수 있다.',
  reason: '주문서에 버튼을 넣을 자리만 있습니다.',
  route: '/',
  check: '버튼을 눌러 금액 확인',
  files: ['index.html', '기획.md'],
  layout,
  completion,
}
export function canvasWorkflow(live = false) {
  desktop(
    'canvas · ' +
      (live ? 'connected AI' : 'CLI fixture') +
      ' plans from source, estimates, animates, applies and verifies a missing action',
    async ({
      page,
      cli,
      write,
      connect,
      read,
      click,
      button,
      modal,
      dialog,
      done,
      text,
      see,
      state,
      screenshot,
      live: open,
      finish,
      inPreview,
    }) => {
      const provider = process.env.AIDE_LIVE_PROVIDER === 'claude' && live ? 'Claude' : 'Codex'
      const key = live ? provider.toLowerCase() : 'local'
      const save = async (name) => {
        const dir = process.env.AIDE_EVIDENCE
        if (!dir) return
        fs.mkdirSync('.tmp/' + dir, { recursive: true })
        await page.mouse.move(3, 200)
        await screenshot(dir + '/' + key + '-' + name, 1440, 900)
      }
      if (provider === 'Claude') {
        await click('설정')
        await click('Claude 사용')
        await page.locator('.providerCard.claude.selected').waitFor()
        await click('작업 공간으로')
      }
      const wait = async (selector) => {
        const element = page.locator(selector).first()
        await element
          .or(page.locator('.bad').first())
          .first()
          .waitFor({ timeout: live ? 245000 : 9000 })
        if (await page.locator('.bad').count())
          throw Error(await page.locator('.bad').first().innerText())
        await element.waitFor()
      }
      write('index.html', pageSource)
      write(
        '기획.md',
        '주문 내역 화면 / 에 영수증 보기 버튼 하나를 추가한다. 버튼은 빈 #slot을 채우며 누르면 버튼 문구가 28,000원으로 바뀐다. 서버나 외부 통신은 없으며 디자인과 기획은 완료됐다.',
      )
      await connect(null)
      await page.locator('.account .online').waitFor({ timeout: 14000 })
      await page
        .getByPlaceholder(/예\) 방문자/)
        .fill(
          '기획.md와 index.html을 분석해서 / 화면에 아직 없는 영수증 보기 버튼 한 개만 제안해 줘. 빈 #slot에 배치하고 CSS의 위치를 사용해 줘.',
        )
      if (!live) cli.set({ answer: { reply: 'UI 분석 결과', features: [condition] } })
      await click('AI로 조건 제안받기', page.locator('.projectGoal'))
      await wait('.proposal')
      const before = await state()
      assert.equal(before.features.length, 0)
      const q = before.proposals[0]
      console.log('planned', q.status, q.layout?.kind, q.box, q.values)
      assert.ok(inside(q.box))
      assert.ok(q.values.every((n) => n >= 0 && n <= 100))
      assert.ok(q.files.includes('index.html'))
      assert.equal(await page.locator('.positionHandle').count(), 1)
      if (!live) {
        assert.ok(cli.last().raw.includes('기획.md'))
        const handle = page.locator('.positionHandle')
        await handle.press('ArrowRight')
        await handle.press('Shift+ArrowLeft')
      }
      await page
        .locator('.positionPreview')
        .first()
        .evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await save('proposal')
      await click('목표에 추가')
      await text('.configPage h4', '포함한 조건 · 1')
      await click('작업 공간으로')
      await done()
      const f = (await state()).features[0]
      if (!live) assert.deepEqual(f.box, [0.2, 0.58, 0.61, 0.1])
      const metrics = () => page.locator('.sfMeter b').allTextContents()
      assert.deepEqual(await metrics(), ['0%', '0%', '100%'])
      await click('나란히')
      assert.equal(await page.locator('.focused').first().locator('.planned').count(), 0)
      await page.locator('.planned').click()
      await click('기획')
      if (!live)
        cli.set({ answer: { reply: '기획은 확정했고 화면 구현이 남았어요.', completion, layout } })
      await click('AI로 진척 분석')
      await wait('.phaseReason:has-text("저장 전")')
      assert.equal((await state()).features[0].version, f.version)
      assert.ok((await page.locator('.phaseRow input').count()) >= 11)
      await click('진척 저장')
      await button('배점 조정').waitFor()
      await page.locator('.pad').evaluate((el) => (el.scrollTop = 0))
      assert.deepEqual(await metrics(), ['0%', '0%', '100%'])
      await save('progress')
      await click('대화')
      await click('목표 시안')
      await page.locator('.planned').click()
      await click('이 영역 구현 요청')
      assert.equal(await button('구현').getAttribute('aria-pressed'), 'true')
      const msg = page.getByLabel('메시지', { exact: true })
      assert.match(await msg.inputValue(), /영수증/)
      const find = '<div id="slot"></div>',
        replace =
          '<div id="slot"><button onclick="this.textContent=\'28,000원\'">영수증 보기</button></div>'
      await msg.fill(
        '선택한 위치에 영수증 보기 버튼을 구현해 줘. index.html의 빈 #slot에 버튼 하나를 넣고 클릭하면 버튼 문구를 28,000원으로 바꿔 줘.',
      )
      if (!live) cli.set({ wait: true })
      await click('전송')
      await page.locator('.workArea.bounded.writing .skeleton').waitFor()
      const sweep = page.locator('.workArea .sweep')
      const transforms = await sweep.evaluate(async (el) => {
        const x = getComputedStyle(el).transform
        await new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))),
        )
        return [x, getComputedStyle(el).transform]
      })
      assert.notEqual(transforms[0], transforms[1])
      if (live)
        await page
          .locator('.workTitle time')
          .filter({ hasText: /[1-9]/ })
          .waitFor({ timeout: 4000 })
          .catch(() => {})
      await save('busy')
      if (!live) {
        await text('.busy', '관련 파일')
        assert.match(cli.last().raw, /"target":\{"kind":"button"/)
        await click('생성 중지')
        await text('.toast:not(.bad)', '중지')
        assert.equal(await page.locator('.workArea').count(), 0)
        assert.match(await msg.inputValue(), /영수증/)
        cli.set({
          answer: {
            reply: '영수증 버튼을 제안합니다.',
            completion: { ...completion, build: 95, connect: 100 },
            reason: '버튼과 클릭 동작을 추가했어요.',
            edits: [{ file: 'index.html', find, replace }],
          },
        })
        await click('전송')
      }
      await wait('dialog[aria-label="변경안 검토"]')
      await text('.forecast', '예상 작업 진척')
      assert.equal(read('index.html'), pageSource)
      assert.deepEqual(await metrics(), ['0%', '0%', '100%'])
      await save('review')
      await page.evaluate(() => {
        window.__fade = []
        document.addEventListener('animationstart', (e) => window.__fade.push(e.animationName))
      })
      await click('변경안 적용')
      await done()
      await button('영역 선택 영수증 보기').waitFor()
      await page.waitForFunction(() => window.__fade.includes('surfaceAppear'))
      assert.equal(await page.locator('.workArea').count(), 0)
      assert.equal(await page.locator('.planned').count(), 0)
      if (!live) {
        const applied = (await state()).features[0]
        assert.equal(applied.status, 'check')
        assert.equal(applied.effort.values[2], 95)
        assert.ok(applied.history[0].observedBox)
        assert.deepEqual(await metrics(), ['100%', '0%', '0%'])
      }
      assert.ok(read('index.html').includes('영수증 보기'))
      await see('0 / 1 통과')
      await save('applied')
      assert.deepEqual(await metrics(), ['100%', '0%', '0%'])
      await page.locator('.sfMeter.implemented').click()
      await text('.ledgerRecord', '적용 후 실행 화면')
      await text('.ledgerRecord', '영수증 보기')
      await page.waitForFunction(() => document.querySelector('.proofShot img')?.naturalWidth > 0)
      await save('observed')
      await click('닫기', dialog)
      await open()
      assert.equal(
        await inPreview(
          `document.querySelector('#slot button').click();document.querySelector('#slot button').textContent`,
        ),
        '28,000원',
      )
      await finish()
      await click('검증')
      await click('직접 확인 기록')
      await page
        .getByPlaceholder('테스트 환경, 확인한 입력과 결과')
        .fill('영수증 보기 클릭 후 주문 금액 28,000원 표시 확인')
      await click('확인 결과 저장')
      await done()
      await see('1 / 1 통과')
      assert.equal((await state()).features[0].status, 'verified')
      assert.deepEqual(await metrics(), ['100%', '100%', '0%'])
      await save('verified')
      await page.locator('.sfMeter.verified').click()
      await text('.ledgerReason', '28,000원')
      await text('.ledgerRecord', '직접 확인')
      await save('ledger')
      await click('닫기', dialog)
      console.log('checked button, amount, three meters and proof')
    },
    { liveCanvas: live, timeout: live ? 815000 : 90000 },
  )
}
