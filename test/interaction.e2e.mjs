import assert from 'node:assert/strict'
import { desktop } from './session.mjs'
desktop(
  'canvas interaction · isolated touch, timed changes, source, hold, drag, disallowed actions',
  async ({ page, write, click, connect, state, ipc, text, active }) => {
    write(
      'index.html',
      `<meta charset="utf-8"><style>button{width:130px;height:60px;touch-action:none}</style>
 <button id="hit" aria-description="강도 조절. 현재 10%">타격</button><button id="blocked">삭제</button><output>0회</output>
 <canvas width="150" height="90" aria-label="지도"></canvas>
 <script src="events.js"></script>`,
    )
    write(
      'events.js',
      `const output=document.querySelector("output")
 const hit=document.querySelector("#hit")
 const value=text=>output.textContent=text
 let hold
 hit.addEventListener("pointerdown",()=>{
   value("1회")
   localStorage.setItem("hits","1")
   hold=setTimeout(()=>{value("길게 누름");hit.setAttribute("aria-description","강도 조절. 현재 50%")},500)
 })
 hit.onpointerup=()=>clearTimeout(hold)
 hit.onpointermove=()=>value("끌기")
 document.querySelector('canvas').onclick=()=>value("좌표 선택")
 document.querySelector('#blocked').onclick=()=>value("삭제 실행")
 `,
    )
    await connect()
    await active()
    const p = await state()
    const screen = p.screens[0]
    const report = page.locator('.touchReport')
    const select = async (label) => {
      await click('영역 선택 ' + label)
      await click('기획 보기')
      await report.locator('.traceHead').filter({ hasText: label }).waitFor()
      await report.locator('.traceFoot').waitFor()
    }
    await select('타격')
    await text('.touchReport', '0회 → 1회')
    await text('.touchReport', '브라우저 저장소에 기록')
    await page.locator('.touchOutline').waitFor()
    await report.locator('.traceRef').filter({ hasText: '로컬 저장' }).click()
    await text('.traceField .excerpt pre', 'localStorage.setItem')
    await click('길게 누르기', report)
    await text('.touchReport', '길게 누름')
    await text('.touchReport', '현재 10% → 현재 50%')
    await text('.traceField', '타이머 예약 0.5초')
    await click('드래그', report)
    await text('.touchReport', '끌기')
    await select('삭제')
    assert.doesNotMatch(await report.innerText(), /삭제 실행|입력 재현/)
    await select('지도')
    await text('.touchReport', '좌표 선택')
    await page.keyboard.press('Escape')
    assert.equal(await report.count(), 0)
    const args = { project: p.id, screen: screen.id, index: 0, pic: screen.pic.src }
    assert.ok((await ipc('interaction', { ...args, pic: 'old' })).error)
    assert.ok((await ipc('interaction', { ...args, gesture: 'unknown' })).error)
    assert.ok((await ipc('interaction', { ...args, point: [-1, 500] })).error)
    assert.deepEqual((await state()).features, p.features)
  },
)
