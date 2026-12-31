import { desktop } from './session.mjs'
import { launch, observeCanvas } from './app.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const one = {
  title: '패널 열기',
  condition: '다음 버튼이 요약 패널을 연다.',
  check: '다음을 누르고 요약 화면 확인',
  reason: '버튼의 클릭 핸들러가 요약 상태를 지정합니다.',
  screen: 'V2',
  target: '#review',
  support: 'direct',
  evidence: 'S1',
  trace: 'T2',
  expect: [1, 2],
  covers: [{ text: '다음 버튼이 요약 패널을 연다', assert: '1' }],
  missingUI: '',
}
const answer = {
  goal: '상품 요약 보기',
  reply: '한 화면씩 확인합니다.',
  scenes: [
    { ref: 'V1', title: '목록' },
    { ref: 'V2', title: '요약' },
  ],
  features: [
    one,
    {
      ...one,
      title: '찜하기',
      condition: '목록에 찜하기가 표시된다.',
      reason: '목표 문서에만 있어요.',
      screen: 'V1',
      target: '',
      evidence: '',
      trace: '',
      expect: [],
      missingUI: '찜하기',
    },
  ],
}
const html = (message, match = true) =>
  '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body data-state="start"><button id="next">다음</button><h1>' +
  message +
  '</h1><button id="delete">삭제</button><p id="notify">api_key=abcd</p><input value="private-value"><section id="review" hidden>요약 목록</section><script>document.getElementById("next").onclick=()=>{document.body.dataset.state="' +
  (match ? 'review' : 'broken') +
  '";document.querySelector("#review").hidden=false;document.getElementById("next").hidden=true}</script></body></html>'
async function attach({ write, picker, cli, click, page, project }) {
  write('index.html', html('목록 A'))
  write('README.md', '- [ ] 찜하기')
  cli.set({ answer })
  await picker(project)
  await click('프로젝트 연결')
  await click('폴더 추가')
  assert.equal(await page.getByLabel('분석 방식').inputValue(), 'auto')
  assert.equal(await page.getByLabel('분석 방식').isVisible(), false)
  await click('폴더 선택')
  await page.locator('.autoSummary').waitFor({ timeout: 24000 })
}
desktop('automation · results stay in verification after replies and tab changes', async (ctx) => {
  const { page, click, cli, text } = ctx
  await attach(ctx)
  const talk = page.locator('.talk')
  await click('검증', page.locator('.inspector'))
  await page.locator('.verification .automaticResults').waitFor()
  await click('대화', page.locator('.inspector'))
  const checkOrder = async (count) => {
    assert.equal(await talk.locator('.automaticResults').count(), 0)
    assert.equal(await talk.locator('.bubble').count(), count)
    assert.equal(await talk.locator('.assistant').count(), count)
    await page.waitForFunction(() => {
      const el = document.querySelector('.talk')
      return el.scrollHeight > el.clientHeight && el.scrollHeight - el.clientHeight - el.scrollTop < 2
    })
  }
  const input = page.getByLabel('메시지', { exact: true })
  for (let i = 1; i <= 2; i++) {
    const reply = '답변 ' + i + '\n' + '요약 패널을 열어 확인하세요.\n'.repeat(20)
    cli.set({ answer: { reply } })
    await input.fill('화면 설명 ' + i)
    await input.press('Enter')
    await text('.talk .assistant', '답변 ' + i)
    await checkOrder(i)
  }
  await click('검증', page.locator('.inspector .tabs'))
  await click('대화', page.locator('.inspector .tabs'))
  await checkOrder(2)
})
desktop(
  'automation · one project conversation across canvas screens, conditions and restart',
  async (ctx) => {
    const { page, click, cli, text, app, data, state } = ctx
    await attach(ctx)
    const send = async (query, reply) => {
      cli.set({ answer: { reply } })
      await page.getByLabel('메시지', { exact: true }).fill(query)
      await click('전송')
      await text('.talk .assistant', reply)
    }
    await send('화면 구성', '첫 번째 설명')
    await click('요약 화면 열기')
    await text('.sidebar .chosen', '패널 열기')
    assert.equal(await page.locator('.talk .bubble').count(), 1)
    await send('패널 구성', '두 번째 설명')
    await click('흐름')
    await click('목록 화면 열기')
    await click('찜하기', page.locator('.sidebar'))
    await text('.sidebar .chosen', '찜하기')
    await send('목록 구성', '세 번째 설명')
    await click('흐름')
    await click('요약 화면 열기')
    await send('추가 설명', '네 번째 설명')
    const check = async (win) => {
      assert.equal(await win.locator('.chatContext').count(), 0)
      assert.equal(await win.locator('.topic h3').innerText(), '화면 구성')
      assert.deepEqual(await win.locator('.talk .bubble').allTextContents(), [
        '화면 구성',
        '패널 구성',
        '목록 구성',
        '추가 설명',
      ])
      const replies = await win.locator('.talk .assistant').allTextContents()
      assert.deepEqual(
        replies.slice(-4).map((v) => v.replace('Aide', '').trim()),
        ['첫 번째 설명', '두 번째 설명', '세 번째 설명', '네 번째 설명'],
      )
    }
    await check(page)
    const p = await state()
    assert.equal(p.features.find((f) => f.id === p.focus).messages.length, 4)
    await app.close()
    const re = await launch(data, { cli })
    try {
      await re.page.locator('.autoSummary').waitFor()
      await check(re.page)
    } finally {
      await re.app.close()
    }
  },
)
desktop(
  'automation · fresh connection, isolated code frames, a missing design, evidence, automatic regression and recovery on disk changes',
  async (ctx) => {
    const { page, click, cli, write, state, ipc, data, app, button } = ctx
    const photos = () => fs.readdirSync(path.join(data, 'workspace', 'shots')).sort()
    const initial = photos()
    const captures = await observeCanvas(app, () => ({
      state: document.body.dataset.state,
      heading: document.querySelector('h1')?.innerText,
      ipc: typeof window.aide + typeof window.process,
      visible: document.querySelector('#review')?.hidden === false,
    }))
    await attach(ctx)
    const { p, report, observations } = await ipc('boot')
    assert.ok(p.portable.head)
    assert.equal(observations.warning, null)
    assert.equal(observations.entries[0].checks[0].status, 'match')
    assert.equal(observations.entries[0].checks[0].expected, 'review')
    assert.equal(report.total, 2)
    assert.equal(report.verified.value, 50)
    assert.equal(p.automation.tests, 1)
    assert.equal(p.automation.passed, 1)
    assert.equal(p.screens.length, 2)
    assert.equal(p.features[0].proof.method, '자동 실행 검사')
    assert.equal(p.features[1].layout.label, '찜하기')
    assert.ok(!cli.last().raw.includes('private-value'))
    assert.ok(!cli.last().raw.includes('api_key=abcd'))
    const traces = JSON.parse(cli.last().raw.trim().split('\n').at(-1)).traces
    assert.deepEqual(
      traces.map((t) => t.action),
      ['열기', '다음'],
    )
    assert.deepEqual(photos(), initial)
    const frames = async () => (await captures()).filter((c) => c.heading?.startsWith('목록 '))
    const settled = () =>
      page.waitForFunction(
        () => document.querySelectorAll('.flowShot .codeSurface[data-ready=true]').length === 2,
      )
    await settled()
    assert.equal(await page.locator('.flowShot img').count(), 0)
    assert.deepEqual((await frames()).map((c) => c.state).sort(), ['review', 'start'])
    assert.ok((await frames()).every((c) => c.ipc === 'undefinedundefined'))
    await click('기능 맵')
    await page.waitForFunction(
      () => document.querySelectorAll('.screenCard .canvasSnapshot[data-restored=true]').length === 2,
    )
    await click('캔버스')
    await settled()
    assert.equal(await page.locator('.flowShot .canvasSnapshot[data-restored=true]').count(), 2)
    await click('요약 화면 열기')
    await ctx.active()
    const image = () => page.locator('.focused .canvasSnapshot').evaluate((el) => el.toDataURL())
    const scene = await image()
    const reviewCount = async () =>
      (await captures()).filter(
        (c) => c.state === 'review' && c.visible && c.ipc === 'undefinedundefined',
      ).length
    assert.equal(await reviewCount(), 1)
    const board = page.locator('.board .canvas')
    await board.dispatchEvent('wheel', { deltaX: 3000 })
    await page.locator('.frame.focused').waitFor({ state: 'detached' })
    await board.dispatchEvent('wheel', { deltaX: -3000 })
    await ctx.active()
    assert.equal(await image(), scene)
    assert.equal(await reviewCount(), 1)
    assert.deepEqual(photos(), initial)
    await click('흐름')
    await click('목록 화면 열기')
    await click('목표 시안')
    await page.locator('.focused .hot.blank.planned').waitFor()
    await click('흐름')
    const waitForResult = async (passed) =>
      page.waitForFunction(
        (passed) =>
          document.querySelector('.autoSummary')?.innerText.includes('자동 검사 ' + passed + ' / 1'),
        passed,
        { timeout: 25000 },
      )
    cli.set({ error: 'unexpected second request' })
    write('index.html', html('목록 B', false))
    await waitForResult(0)
    const bad = await ipc('boot')
    assert.equal(bad.report.verified.value, 0)
    assert.equal(bad.report.rows[0].state, 'failed')
    assert.ok(bad.p.features[0].proof.note.includes('broken'))
    await page.locator('.flowShot .codeSurface[data-ready=true]').waitFor()
    assert.equal((await frames()).at(-1).heading, '목록 B')
    write('index.html', html('목록 C'))
    await waitForResult(1)
    await settled()
    assert.equal((await frames()).at(-1).heading, '목록 C')
    const final = await state()
    assert.equal(final.features[0].id, p.features[0].id)
    assert.equal(final.features.length, 2)
    assert.equal(final.automation.revision !== p.automation.revision, true)
    assert.deepEqual(photos(), initial)
    assert.ok(!(await button('오류 닫기').isVisible()))
    await app.close()
    write('index.html', html('다시 시작', false))
    const re = await launch(data, { cli })
    try {
      await re.page.waitForFunction(() => !!document.querySelector('.autoSummary'))
      const boot = await re.page.evaluate(() => window.aide.request('boot'))
      assert.equal(boot.report.verified.value, 0)
      assert.equal(boot.p.features[0].id, p.features[0].id)
    } finally {
      await re.app.close()
    }
  },
)
desktop(
  'automation · cancellation preserves a clean project and retry needs no manual goals',
  async (ctx) => {
    const { write, picker, cli, click, page, project, state } = ctx
    write('index.html', html('목록 A'))
    await picker(project)
    cli.set({ wait: true })
    await click('프로젝트 연결')
    await click('폴더 추가')
    await click('폴더 선택')
    await page.locator('.autoStage').waitFor()
    await click('분석 중지', page.locator('.autoStage'))
    // Stopped on purpose: it is said, and it does not look like a failure.
    await page.locator('.toast').filter({ hasText: '중지했어요' }).waitFor()
    assert.equal(await page.locator('.toast.bad').count(), 0)
    assert.equal((await state()).features.length, 0)
    cli.set({ answer })
    await click('다시 시도')
    await page.locator('.autoSummary').waitFor({ timeout: 24000 })
    assert.equal((await state()).features.length, 2)
  },
)

desktop(
  'automation · Vite TypeScript from source without a running server, fresh reconnect leaves the previous record intact',
  async (ctx) => {
    const { page, write, picker, click, cli, project, ipc, state } = ctx
    const captures = await observeCanvas(ctx.app, () => ({
      state: document.body.dataset.state,
      text: document.querySelector('#review')?.innerText,
    }))
    write('package.json', JSON.stringify({ devDependencies: { vite: '1' }, scripts: { dev: 'exit 2' } }))
    write(
      'index.html',
      '<html><body data-state="start"><button id="next">다음</button><section id="review" hidden>요약</section><script type="module" src="/app.ts"></script></body></html>',
    )
    write(
      'app.ts',
      'const b:HTMLButtonElement=document.querySelector("#next")!;b.onclick=()=>{document.body.dataset.state="review";document.getElementById("review")!.hidden=false;b.hidden=true}',
    )
    cli.set({ answer })
    await picker(project)
    await click('프로젝트 연결')
    await click('폴더 추가')
    await click('폴더 선택')
    await page.locator('.autoSummary').waitFor({ timeout: 25000 })
    const old = await state()
    assert.equal(old.automation.passed, 1)
    assert.equal(old.origin, '')
    assert.equal(old.screens.length, 2)
    await page.locator('.flowItem').nth(1).locator('.codeSurface[data-ready=true]').waitFor()
    assert.equal((await captures()).find((c) => c.state === 'review')?.text, '요약')
    await click('프로젝트 연결', page.locator('nav'))
    await click('폴더 추가')
    await page.locator('.connectMore summary').click()
    const publicRead = page.getByLabel(/배포 사이트의 공개 목록/)
    assert.equal(await publicRead.isChecked(), false)
    await page.getByLabel(/기존 기록은 원래 항목에 남기고/).check()
    assert.equal(await publicRead.isChecked(), false)
    await click('폴더 선택')
    await page.locator('.autoStage').waitFor()
    await page.locator('.autoSummary').waitFor({ timeout: 25000 })
    const next = await ipc('boot')
    assert.notEqual(old.id, next.p.id)
    assert.notEqual(old.features[0].id, next.p.features[0].id)
    assert.equal(next.list.filter((x) => x.root === project).length, 2)
    assert.equal(
      (await ipc('switch', { project: next.p.id, id: old.id })).p.features[0].id,
      old.features[0].id,
    )
  },
)

desktop(
  'automation · an offscreen animation recovers from a paint failure without redoing verification',
  async ({ app, page, picker, cli, write, click, project, state }) => {
    write(
      'index.html',
      '<html><body data-state="start"><button id="next">다음</button><section id="review" hidden>요약</section><script>document.querySelector("#next").onclick=()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{document.body.dataset.state="review";document.querySelector("#review").hidden=false;document.querySelector("#next").hidden=true}))</script></body></html>',
    )
    await page.addStyleTag({ content: '.flowGrid{margin-top:140vh!important}' })
    // Reject the first readback for the replayed scene only, after the real probes have run.
    const captures = await observeCanvas(
      app,
      () => ({
        url: location.href,
        state: document.body.dataset.state,
        visible: !!document.querySelector('#review')?.getClientRects().length,
      }),
      null,
      'review',
    )
    cli.set({ answer })
    await picker(project)
    await click('프로젝트 연결')
    await click('폴더 추가')
    await click('폴더 선택')
    await page.locator('.autoSummary').waitFor({ timeout: 24000 })
    const card = page.locator('.flowItem').nth(1)
    await card.locator('.codeSurface[data-ready=true]').waitFor()
    const attempts = (await captures()).filter((c) => c.state === 'review')
    assert.equal(attempts.length, 2)
    assert.notEqual(attempts[0].url, attempts[1].url)
    assert.equal((await state()).automation.passed, 1)
    assert.ok(await card.evaluate((el) => el.getBoundingClientRect().y > innerHeight))
    assert.equal(attempts[1].visible, true)
    assert.equal(await card.locator('.canvasSnapshot').count(), 1)
  },
)

desktop(
  'automation · an open link that shows something else fails while the download still passes',
  async ({ picker, cli, write, click, page, project, state }) => {
    const card = (open) =>
      `<!DOCTYPE html><html><body data-state="done"><h1>결과</h1><a id="save" download="r.png">이미지 저장</a> <a id="open" target="_blank">새 탭에서 열기</a><script>
const c=document.createElement('canvas');c.width=60;c.height=40
const x=c.getContext('2d');x.fillStyle='#386';x.fillRect(4,4,30,20)
c.toBlob((b)=>{const u=URL.createObjectURL(b)
document.querySelector('#save').href=u
document.querySelector('#open').href=${open}})</script></body></html>`
    write('index.html', card("URL.createObjectURL(new Blob(['x'],{type:'text/plain'}))"))
    const feature = {
      ...one,
      title: '결과 이미지',
      condition: '결과 이미지를 저장하거나 새 탭에서 열 수 있다',
      screen: 'V1',
      target: '',
      evidence: 'X1,S1',
      trace: '',
      expect: [],
      covers: [],
    }
    cli.set({ answer: { ...answer, features: [feature] } })
    await picker(project)
    await click('프로젝트 연결')
    await click('폴더 추가')
    await click('폴더 선택')
    await page.locator('.autoSummary').waitFor({ timeout: 25000 })
    const saved = async () => (await state())?.features.find((f) => f.supplement?.kind === 'download')
    const broken = await saved()
    assert.equal(broken.status, 'failed')
    assert.match(broken.proof.note, /새 탭에서 열기’ 링크는 다른 결과/)
    write('index.html', card('u'))
    // The app answers nothing else while it checks the changed page.
    for (let i = 0; i < 60 && (await saved())?.status !== 'verified'; i++) await page.waitForTimeout(250)
    assert.match((await saved()).proof.note, /새 탭에서 열기’ 링크는 같은 이미지/)
  },
)

desktop(
  'automation · the canvas opens before the checks, answers meanwhile and goes on with them after a restart',
  async (ctx) => {
    const { page, click, cli, write, picker, project, state, text, app, data } = ctx
    const names = ['담기', '쿠폰', '주소', '배송', '취소', '후기', '찜', '알림']
    const press = (name, i) =>
      `document.getElementById("b${i}").onclick=()=>{document.body.dataset.state="s${i}";const out=document.querySelector("#out");out.hidden=false;out.textContent="${name} 완료"}`
    write(
      'index.html',
      '<!DOCTYPE html><meta charset="utf-8"><body data-state="start"><h1>상점</h1>' +
        names.map((name, i) => `<button id="b${i}">${name}</button>`).join('') +
        '<p id="out" hidden></p><script>' +
        names.map(press).join(';') +
        '</script></body>',
    )
    const features = names.map((name, i) => ({
      ...one,
      title: name + ' 버튼',
      condition: name + ' 버튼을 누르면 완료 안내가 보인다.',
      screen: 'V1',
      target: '#out',
      trace: 'T' + (i + 2),
      covers: [{ text: name + ' 버튼을 누르면 완료 안내가 보인다', assert: '1' }],
    }))
    cli.set({ answer: { ...answer, scenes: [{ ref: 'V1', title: '상점' }], features } })
    await picker(project)
    await click('프로젝트 연결')
    await click('폴더 추가')
    await click('폴더 선택')
    const checking = page.locator('.autoChecking')
    await checking.waitFor({ timeout: 40000 })
    // Every feature is in the list, and nothing is to be chosen or confirmed first.
    assert.equal(await page.locator('.autoStage').count(), 0)
    assert.equal(await page.locator('.configPage').count(), 0)
    assert.equal((await state()).features.length, names.length)
    assert.ok((await page.locator('.sidebar .state.checking').count()) > 0)
    await text('.foundFeatures', '기능 8개를 찾아')
    await text('.foundFeatures', '바로 시작해도 돼요')
    cli.set({ answer: { reply: '상점에서 주문하는 화면이에요.' } })
    await page.getByLabel('메시지', { exact: true }).fill('이 화면은 뭐야?')
    await click('전송')
    await text('.talk .assistant', '상점에서 주문하는 화면이에요.')
    const before = await state()
    await app.close()
    const re = await launch(data, { cli })
    try {
      await re.page.locator('.autoSummary').waitFor({ timeout: 40000 })
      const { p, report } = await re.page.evaluate(() => window.aide.request('boot'))
      assert.equal(p.id, before.id)
      assert.equal(p.automation.checking, undefined)
      assert.equal(p.automation.tests, p.automation.passed + p.automation.failed)
      assert.ok(report.done >= 7, JSON.stringify(report.rows))
      assert.equal(await re.page.locator('.state.checking').count(), 0)
      await re.page.locator('.talk .assistant').filter({ hasText: '주문하는 화면' }).waitFor()
      assert.deepEqual(re.errors, [])
    } finally {
      await re.app.close()
    }
  },
)
