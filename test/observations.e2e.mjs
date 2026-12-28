import assert from 'node:assert/strict'
import { desktop } from './session.mjs'
desktop(
  'observations · watch a manual project and reuse the untouched action in the same module',
  async ({ page, write, connect, click, ipc, text, read }) => {
    write(
      'index.html',
      '<meta charset="utf-8"><button id="a">종 치기</button><button id="b">북 치기</button><output>0회</output><script src="events.js"></script>',
    )
    const code = `const out=document.querySelector('output')
function bell(){out.textContent='1회'}
function drum(){out.textContent='3회'}
document.querySelector('#a').onclick=bell
document.querySelector('#b').onclick=drum`
    write('events.js', code)
    await connect()
    await click('기능 맵')
    await page.locator('.atlasNode').first().dblclick()
    await text('.actionStep', '0회 → 1회')
    await click('터치 영역 북 치기')
    await text('.actionStep', '0회 → 3회')
    const { p, observations } = await ipc('boot')
    assert.equal(observations.entries.length, 2)
    const file = '.aide/observations/' + p.id + '.json'
    assert.equal(JSON.parse(read(file)).items.length, 2)
    write('events.js', code.replace('1회', '2회'))
    await text('.obsShelf summary', '최근 재검증 1개')
    await page.locator('.obsShelf summary').click()
    await text('.obsRows button', '0회 → 2회')
    const next = (await ipc('boot')).observations
    assert.equal(next.last.kept, 1)
    assert.equal(next.entries[0].observedAt, observations.entries[0].observedAt)
    await page.locator('.obsRows button').filter({ hasText: '종 치기' }).click()
    await text('.obsDetail', '직전 결과와 달라짐')
    await text('.obsDetail', '0회 → 1회')
    await text('.actionStep', '0회 → 2회')
  },
)
