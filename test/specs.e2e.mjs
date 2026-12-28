import assert from 'node:assert/strict'
import { desktop } from './session.mjs'
desktop(
  'code comparison · expected vs actual timed return, accessible counter and divergence',
  async ({ write, connect, page, click, text, ipc }) => {
    write(
      'index.html',
      `<meta charset="utf-8"><body data-state="list"><button id="peek">작품 보기</button>
 <button id="less">차감</button><button id="wrong">오류 예시</button><div id="credits" role="img" aria-label="이용권 4개">••••</div>
 <script>
 const root=document.body.dataset
 document.getElementById('peek').onclick=()=>{root.state='picture';setTimeout(()=>root.state='list',650)}
 let credits=4
 document.getElementById('less').onclick=()=>{credits--;document.getElementById('credits').setAttribute('aria-label','이용권 '+credits+'개')}
 document.getElementById('wrong').onclick=()=>{credits--;document.getElementById('credits').setAttribute('aria-label','이용권 1개')}
 </script></body>`,
    )
    await connect()
    await click('기능 맵')
    await page.locator('.atlasNode').first().dblclick()
    await click('동작 보기 작품 보기')
    await text('.specPanel', /0\.65초 후 .*list/)
    await page.locator('.specPanel [data-verdict=match]').nth(1).waitFor()
    await click('동작 보기 차감')
    await text('.specPanel', '이용권 4개 → 이용권 3개')
    await click('동작 보기 오류 예시')
    await text('.specPanel', '불일치')
    const { observations, p } = await ipc('boot')
    assert.equal(observations.entries.find((e) => e.label === '오류 예시').checks[0].status, 'mismatch')
    assert.equal(p.features.length, 0)
    await click('전체 화면')
    await text('.obsShelf', '불일치 1건')
  },
)
