import assert from 'node:assert/strict'
import { desktop } from './session.mjs'
import { condition } from './canvas-flow.mjs'
import fs from 'node:fs'
const meters = (page) => page.locator('.sfMeter b').allTextContents()
const save = async (screenshot, name, width = 1440, height = 900) => {
  if (!process.env.AIDE_EVIDENCE) return
  const dir = process.env.AIDE_EVIDENCE
  fs.mkdirSync('.tmp/' + dir, { recursive: true })
  await screenshot(dir + '/' + name, width, height)
}
desktop(
  'evidence · every meter, keyboard, source lines, tree, map and recorded demo execution',
  async ({ page, dialog, text, modal, click, done, dimensions, screenshot }) => {
    assert.deepEqual(await meters(page), ['67%', '33%', '0%'])
    await page.locator('.sfMeter.implemented').press('Enter')
    await modal('판단 근거')
    await text('.ledgerFormula', '2점 ÷ 3점')
    await text('.ledgerRecord', '예제 실행 검사')
    await text('.ledgerReason', '129,000원')
    await page.locator('.ledgerItem').filter({ hasText: '중복 주문 방지' }).click()
    await text('.excerpt pre', 'paid.has(id)')
    await save(screenshot, 'code')
    await page.locator('.ledgerTabs .unknown').click()
    await text('.ledgerFormula', '0점 ÷ 3점')
    await page.locator('.ledgerItem').filter({ hasText: '결제 재시도' }).click()
    await text('.ledgerReason', '#retry-slot')
    await page.keyboard.press('Escape')
    await done()
    await click('기능 맵')
    await page.locator('.atlasGraph').waitFor()
    await click('목록 보기')
    await click(/중복 주문 방지 판단 근거/, page.locator('.mapNodes'))
    await text('.excerpt pre', 'receipts.push')
    await click('닫기', dialog)
    await click('마일스톤')
    await page.locator('.atlasGraph').waitFor()
    await click('목록 보기')
    for (const id of ['implemented', 'verified', 'unknown']) {
      await page.locator('.treeMetrics .' + id).click()
      assert.equal(await dialog.locator('.ledgerTabs .' + id).getAttribute('aria-pressed'), 'true')
      await click('닫기', dialog)
    }
    await dimensions(940, 658)
    await page.locator('.sfMeter.verified').click()
    await text('.ledgerFormula', '1점 ÷ 3점')
    assert.ok(
      await dialog.evaluate(
        (d) => d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().right <= innerWidth,
      ),
    )
    await click('조건 보기')
    await done()
    await text('.sidebar .chosen', '결제 요청')
    await text('.pad', '예제 실행 검사')
  },
)
desktop(
  'evidence · five accepted conditions, live interaction, weighted totals, AI quote, missing, changed dependency',
  async ({
    page,
    cli,
    write,
    connect,
    click,
    dialog,
    text,
    done,
    button,
    state,
    screenshot,
    live,
    inPreview,
    finish,
    see,
  }) => {
    const api = 'export function pay(amount) {\n  return { amount, paid: true }\n}\n'
    write(
      'index.html',
      '<!doctype html><meta charset=utf-8><title>주문 결제</title><style>body{background:#f5f5fb;color:#28263a;margin:0;font:20px system-ui}header{background:white;padding:22px 9%;font-weight:800;color:#5332a2}main{max-width:62%;margin:62px auto}article{background:white;border-radius:22px;padding:29px 38px 42px;box-shadow:0 3px 18px #2920450b}h1{font-size:29px;margin:0 0 22px}p{margin:8px 0 20px}#total{font-size:30px;font-weight:700}button{padding:16px 40px;width:100%;border-radius:14px;background:#493197;color:white;border:0;font-size:19px;font-weight:600}</style><header>Morrow Store</header><main><h1>주문 결제</h1><article><p>세라믹 머그 · 오트밀</p><p id="total">28,000원</p><button onclick="this.textContent=\'결제 완료\'">결제하기</button></article></main>',
    )
    write('server/pay.js', api)
    write('기획.md', '결제 실패 시 재시도')
    await connect(null)
    const setup = page.locator('.configPage.projectGoal')
    await setup.getByPlaceholder(/예\) 방문자/).fill('주문과 결제 흐름 완성')
    const q = (title, goal, extra = {}) => ({
      ...condition,
      title,
      condition: goal,
      reason: '현재 실행 화면과 관련 파일을 확인합니다.',
      status: 'check',
      check: goal,
      files: ['index.html'],
      ...extra,
    })
    const features = [
      q('결제 화면', '주문 합계 28,000원이 화면에 표시된다.'),
      q('결제 버튼', '결제하기를 누르면 결제 완료가 표시된다.'),
      q('결제 API', '서버가 결제 금액과 처리 결과를 반환한다.', {
        files: ['server/pay.js'],
        citation: { file: 'server/pay.js', quote: api.trim(), reason: '결제 금액과 상태를 반환합니다.' },
        excluded: ['design', 'build'],
      }),
      q('실패 처리', '결제에 실패하면 다시 시도할 수 있다.', {
        status: 'build',
        reason: '결제 실패 후 재시도할 버튼이 없습니다.',
        layout: { ...condition.layout, y: 67, label: '다시 시도하기' },
      }),
      q('중복 방지', '결제 요청이 중복 처리되지 않는다.', {
        status: 'unknown',
        citation: { file: 'server/pay.js', quote: 'rejectDuplicate()', reason: '근거 없는 주장' },
      }),
    ]
    cli.set({ answer: { reply: '다섯 가지 완료 조건', features } })
    await click('AI로 조건 제안받기', setup)
    await text('.proposal', '코드 후보')
    for (let i = 0; i < 5; i++) {
      await click('목표에 추가', setup.locator('.proposal').first())
      await text('.configPage h4', '포함한 조건 · ' + (i + 1))
    }
    await click('작업 공간으로', setup)
    await done()
    assert.deepEqual(await meters(page), ['0%', '0%', '100%'])
    const start = await state()
    assert.equal(start.features[4].suggestion, undefined)
    assert.equal(start.features[2].effort.weights[2], 0)
    assert.equal(start.features[2].effort.weights[1], 0)
    await click('결제 화면', page.locator('.sidebar'))
    await live()
    assert.equal(await inPreview('document.querySelector("#total").textContent'), '28,000원')
    assert.equal(
      await inPreview(
        'document.querySelector("button").click();document.querySelector("button").textContent',
      ),
      '결제 완료',
    )
    await finish()
    const verify = async (name, note) => {
      await click(name, page.locator('.sidebar'))
      await click('검증')
      await click('직접 확인 기록')
      await page.getByPlaceholder('테스트 환경, 확인한 입력과 결과').fill(note)
      await click('확인 결과 저장')
      await done()
    }
    await verify('결제 화면', '실행 화면에서 주문 합계 28,000원을 확인했습니다.')
    await verify('결제 버튼', '결제하기를 눌러 결제 완료 문구를 확인했습니다.')
    await click(/실패 처리 판단 근거/)
    await click('미구현 기록')
    await page.getByLabel('판단 이유').fill('결제 실패 시 다시 시도하는 버튼 없음')
    await click('미구현 기록 저장')
    await text('.ledgerDetail .verdict', '미구현')
    await click('닫기', dialog)
    await click(/결제 API 판단 근거/)
    await text('.ledgerRecord', '코드 후보')
    await click('코드 근거 연결')
    await text('.excerpt pre', 'paid: true')
    assert.ok(await button('검토한 코드 연결').isDisabled())
    await page.getByLabel('판단 이유').fill('pay가 주문 금액과 결제 처리 결과를 반환합니다.')
    await click('검토한 코드 연결')
    await text('.ledgerDetail .verdict', '구현 확인')
    await click('닫기', dialog)
    assert.deepEqual(await meters(page), ['60%', '40%', '20%'])
    await click('실패 처리', page.locator('.sidebar'))
    await click('기획')
    await save(screenshot, 'overview')
    await page.locator('.sfMeter.implemented').click()
    await text('.ledgerFormula', '3점 ÷ 5점')
    await page.locator('.ledgerItem').filter({ hasText: '결제 API' }).click()
    await text('.excerpt pre', 'paid: true')
    await save(screenshot, 'evidence')
    await click('작업 규모 1점')
    await click('3점')
    await click('규모 저장')
    await text('.ledgerFormula', '5점 ÷ 7점')
    assert.deepEqual(await meters(page), ['71%', '29%', '14%'])
    await page.locator('.ledgerTabs .unknown').click()
    await text('.ledgerDetail h3', '중복 방지')
    await save(screenshot, 'unknown')
    write('server/pay.js', 'export function pay() { return null }')
    await click('변경 사항 분석', page.locator('dialog'))
    await text('.ledgerFormula', '4점 ÷ 7점')
    await page.locator('.ledgerItem').filter({ hasText: '결제 API' }).click()
    await text('.ledgerWarn', 'server/pay.js')
    assert.equal(await page.locator('.ledgerDetail pre').count(), 0)
    await save(screenshot, 'stale')
    await click('닫기', dialog)
    assert.deepEqual(await meters(page), ['29%', '29%', '57%'])
    await see('2 / 5 통과')
  },
)
desktop(
  'evidence · manual lines, stale preview rejection, clear and negative findings, report drill-down and safe cancellation',
  async ({ page, write, connect, click, dialog, done, text, button, state }) => {
    write('index.html', '<button>Save</button>')
    write('lib.js', '// TODO\nfunction save() { return 1 }')
    await connect()
    await click('영역 선택 Save')
    await click('대화에 추가')
    await click('이 영역에 완료 조건 추가')
    await dialog.locator('.primary').click()
    await done()
    await page.locator('.sfMeter.unknown').click()
    await click('코드 근거 연결')
    // Nothing is proposed for this condition, so no file and no line is chosen for the user.
    assert.equal(await dialog.getByLabel('구현 파일').inputValue(), '')
    await dialog.getByLabel('구현 파일').selectOption('lib.js')
    assert.equal(await dialog.getByLabel('시작 행').inputValue(), '')
    await dialog.getByLabel('시작 행').fill('1')
    await text('.ledgerWarn', '빈 줄')
    await dialog.getByLabel('판단 이유').fill('저장 함수')
    assert.ok(await button('검토한 코드 연결').isDisabled())
    await dialog.getByLabel('시작 행').fill('2')
    await text('.excerpt pre', 'return 1')
    write('lib.js', '// TODO\nfunction save() { return 2 }')
    await click('검토한 코드 연결')
    await text('dialog .feedback', '달라졌어요')
    assert.equal((await state()).features[0].implementation, undefined)
    await click('취소', dialog)
    await click('변경 사항 분석', page.locator('dialog'))
    await page.locator('.feedback').waitFor({ state: 'hidden' })
    await click('코드 근거 연결')
    await dialog.getByLabel('구현 파일').selectOption('lib.js')
    await dialog.getByLabel('시작 행').fill('2')
    await text('.excerpt pre', 'return 2')
    await dialog.getByLabel('판단 이유').fill('저장 함수의 반환값 확인')
    await click('검토한 코드 연결')
    await text('.ledgerDetail .verdict', '구현 확인')
    assert.deepEqual(await meters(page), ['100%', '0%', '0%'])
    await click('근거 해제')
    await text('.ledgerDetail .verdict', '확인 필요')
    await click('미구현 기록')
    await click('취소', dialog)
    await click('닫기', dialog)
    assert.deepEqual(await meters(page), ['0%', '0%', '100%'])
    await click('기획')
    await click('기획 추정 근거')
    await text('.phaseReason', '구현율에는 반영되지 않아요')
    await page.locator('.evidenceSummary').click()
    await text('.ledgerDetail .verdict', '확인 필요')
  },
)
