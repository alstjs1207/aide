import assert from 'node:assert/strict'
import { desktop } from './session.mjs'
const section = (title, format, name) => ({
  title,
  format,
  description: title + '을 살펴보세요.',
  items: [{ name, detail: '이달의 내역', tag: '내역' }],
})
const design = {
  kind: 'page',
  summary: '월별 집계를 확인합니다.',
  sections: [
    section('매출', 'cards', '온라인 매출'),
    section('지출', 'table', '임대료'),
    section('신청', 'form', '항목'),
  ],
}
desktop(
  'prototype · one-click page, tabs and local form, contextual revision, restore, compare and flow',
  async ({ cli, click, ipc, active, page, write, read, project, picker, text }) => {
    const source =
      '<!doctype html><meta charset="utf-8"><style>body{margin:0}header{height:70px}nav{display:flex;gap:2px;justify-content:center}button{height:32px;width:100px}</style><header><nav><button>홈</button><button>설정</button></nav></header><main>첫 화면</main>'
    write('index.html', source)
    write(
      'TASKS.md',
      '- [ ] 홈과 설정 사이에 ‘회계’ 메뉴 추가. 클릭하면 매출, 지출과 신청을 확인하는 별도 페이지를 연다.',
    )
    cli.set({
      answer: {
        goal: '조회',
        reply: '제안',
        scenes: [],
        features: [],
        prototypes: [],
      },
      design,
    })
    await picker(project)
    await click('프로젝트 연결')
    await click('폴더 추가')
    await click('폴더 선택')
    await page.locator('.autoSummary').waitFor({ timeout: 25000 })
    await page.locator('.agents').getByText('모든 시안 검토 완료').waitFor()
    const before = await ipc('boot')
    assert.equal(before.report.total, 1)
    assert.equal(before.p.features[0].prototype.provider, 'codex')
    assert.ok(cli.last().raw.includes('"plannedUI"'))
    const draft = page.locator('.focused .prototype')
    assert.equal(await draft.count(), 0)
    await page.locator('.focused .navDraft').click()
    await draft.waitFor()
    const viewport = await page.locator('.focused .canvasSnapshot').boundingBox()
    const offset = await page.locator('.focused .protoLayer').boundingBox()
    assert.ok(Math.abs((offset.y - viewport.y) / viewport.height - 70 / 760) < 0.003)
    const opacity = await draft.evaluate((el) => Number(getComputedStyle(el).opacity))
    assert.ok(opacity > 0 && opacity < 1)
    await click('영역 선택 홈')
    await draft.waitFor({ state: 'hidden' })
    await click('대화에 추가')
    await text('.mentionLayer mark', '@홈')
    await page.locator('.focused .navDraft').click()
    await draft.waitFor()
    await click('신청', draft)
    await draft.getByRole('textbox').fill('private input')
    await click('결과 미리보기', draft)
    await draft.locator('.protoReceipt').waitFor()
    await click('지출', draft)
    await draft.locator('.table .protoItem').click()
    const revised = structuredClone(design)
    revised.sections[1] = section('지출', 'list', '사무실 임대료')
    cli.set({ answer: { reply: '목록으로 수정했어요.', design: revised } })
    assert.equal(
      await page.getByRole('button', { name: '자동', exact: true }).getAttribute('aria-pressed'),
      'true',
    )
    await click('시안 수정')
    await page.getByLabel('메시지', { exact: true }).fill('목록으로 바꿔줘')
    await click('전송')
    await draft.locator('.list .protoItem').waitFor()
    assert.match(cli.last().raw, /지출 · 임대료/)
    assert.doesNotMatch(cli.last().raw, /private input/)
    assert.ok(cli.last().args.includes('shell_tool'))
    assert.equal(read('index.html'), source)
    await click('이전 시안으로 복원')
    await click('지출', draft)
    await draft.locator('.table .protoItem').waitFor()
    await click('나란히')
    await page.waitForFunction(
      () => document.querySelectorAll('.focused .codeSurface[data-ready=true]').length === 2,
    )
    assert.equal(await page.locator('.focused').first().locator('.prototype').count(), 0)
    assert.equal(await draft.count(), 1)
    await click('이전 화면', draft)
    await draft.waitFor({ state: 'hidden' })
    await click('흐름')
    await click('회계 화면 시안 열기')
    await active()
    await draft.waitFor()
    await click('현재 화면')
    await active()
    assert.equal(await draft.count(), 0)
    const after = await ipc('boot')
    assert.deepEqual(after.report, before.report)
    assert.equal(after.p.screens.length, 1)
    assert.equal(after.p.features[0].proof, null)
    assert.equal(read('index.html'), source)
  },
)
