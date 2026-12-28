import assert from 'node:assert/strict'
import { desktop } from './session.mjs'
desktop(
  'action map · zoom, select, time, count, sources, safe fallback and canvas handoff',
  async ({ page, click, connect, write, text, state, ipc, dimensions }) => {
    write(
      'index.html',
      `<meta charset="utf-8"><style>button{width:114px;height:60px;touch-action:none}</style>
 <button id="hit">종 치기</button><button id="stop">삭제</button><button>이전</button><button>다음</button><button>다섯 번째</button>
 <output>0회</output><script src="counter.js"></script>`,
    )
    write(
      'counter.js',
      `const hit=document.querySelector('#hit')
 const output=document.querySelector('output')
 hit.addEventListener('pointerdown',()=>{
  output.textContent='1회'
  localStorage.setItem('hits','1')
  const timer=setTimeout(()=>output.textContent='길게 누름',450)
  hit.onpointerup=()=>clearTimeout(timer)
 })
 document.querySelector('#stop').onclick=()=>output.textContent='삭제 실행'`,
    )
    await connect()
    await page.locator('.focused .codeSurface[data-ready=true]').waitFor()
    const p = await state()
    await click('기능 맵')
    const panel = page.locator('.actionMap')
    await page.locator('.atlasNode').first().click()
    assert.equal(await panel.count(), 0)
    for (let i = 0; i < 8 && !(await panel.count()); i++) await click('그래프 확대')
    await text('.actionStep', '0회 → 1회')
    await panel.locator('.canvasSnapshot[data-restored=true]').waitFor()
    await text('.actionCode [data-highlight]', 'localStorage')
    assert.equal(await page.locator('.actionHot').count(), 4)
    await click('다음 동작 묶음')
    await text('.actionPosition', '다섯 번째')
    await click('이전 동작 묶음')
    await click('동작 보기 삭제')
    await panel.locator('.actionCode').waitFor()
    assert.doesNotMatch(await panel.innerText(), /삭제 실행|브라우저 저장소에 기록/)
    await click('터치 영역 종 치기')
    await click('길게 누르기', panel)
    await text('.actionTimes', '0.45초')
    await text('.actionStep', '길게 누름')
    await click('다시 관찰', panel)
    await text('.actionStep', '길게 누름')
    await dimensions(940, 680)
    await page.waitForTimeout(180)
    assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await click('전체 화면')
    await page.locator('.atlasNode').first().dblclick()
    await panel.waitFor()
    assert.equal((await state()).selected, p.selected)
    assert.deepEqual((await state()).features, p.features)
    assert.ok(
      (
        await ipc('interaction', {
          scope: 'map',
          screen: p.selected,
          project: p.id,
          index: 0,
          pic: 'outdated',
        })
      ).error,
    )
    await click('길게 누르기', panel)
    await text('.actionStep', '길게 누름')
    await click('캔버스에서 선택', panel)
    await click('기획')
    await text('.touchReport', '길게 누름')
    await text('.touchReport', '종 치기')
    await page.locator('.focused .canvasSnapshot[data-restored=true]').waitFor()
  },
)
