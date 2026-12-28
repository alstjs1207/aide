import { desktop } from './session.mjs'
import assert from 'node:assert/strict'

desktop(
  'scenes · same URL state capture, refresh protection, canvas points, scene-specific ledger and explicit retake',
  async ({
    write,
    connect,
    live,
    click,
    button,
    page,
    dialog,
    done,
    state,
    ipc,
    inPreview,
    viewCount,
    active,
    text,
    dimensions,
  }) => {
    write('package.json', '{}')
    write(
      'index.html',
      '<meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>시작</title><button id="next" onclick="this.textContent=\'끝\'">다음</button><canvas width="600" height="1000" style="display:block;width:300px;height:500px" aria-label="지도"></canvas>',
    )
    write('sound.wav', 'RIFF')
    for (let i = 0; i < 110; i++) write('art/scene-' + i + '.webp', 'fixture')
    write('qa/a.html', '<h1>테스트</h1>')
    write('tasks.md', '- [x] 첫 단추\n- [ ] 마지막 확인')
    await connect()
    await active()
    const initial = await state()
    assert.equal(initial.screens.length, 1)
    const original = initial.screens[0].pic
    assert.equal(original.w, 390)
    await page.locator('.scanLink').click()
    await dialog.locator('.projectLists summary').click()
    await text('.projectLists', '마지막 확인')
    await click('닫기', dialog)
    await live()
    assert.deepEqual(
      await inPreview("fetch('sound.wav').then(r=>[r.status,r.headers.get('content-type')])"),
      [200, 'audio/wav'],
    )
    await inPreview("document.querySelector('#next').click()")
    await page.getByLabel('장면 이름').fill('결과')
    await click('장면 추가')
    await text('.live', '결과 저장됨')
    assert.equal(await viewCount(), 1)
    await click('실행 종료')
    await page.locator('.live').waitFor({ state: 'hidden' })
    const p = await state()
    assert.equal(p.screens.length, 2)
    const [home, scene] = p.screens
    assert.equal(home.pic.src, original.src)
    assert.equal(scene.url, home.url)
    assert.notEqual(scene.id, home.id)
    assert.ok(scene.pic.nodes.some((n) => n.label === '끝'))
    await click('흐름')
    await click('결과 화면 열기')
    await button('영역 선택 지도').click()
    await click('대화에 추가')
    await text('.mentionLayer mark', /\(29\d|\(30\d/)
    await click('영역을 조건으로 추가')
    await dialog.getByPlaceholder('결제 재시도').fill('위치 확인')
    await dialog.getByPlaceholder('파일을 검색해 연결하세요').fill('art/scene-')
    await click('검색 결과 110개 모두 연결', dialog)
    await text('.fileLimit', '100개 표시')
    await click('검색 결과 110개 연결 해제', dialog)
    await click('검색 결과 110개 모두 연결', dialog)
    await click('완료 조건 추가', dialog)
    await done()
    assert.equal((await state()).features[0].screen, scene.id)
    assert.equal((await state()).features[0].files.length, 111)
    await click('흐름')
    await click('결과 검증 근거')
    await text('.ledgerFormula', '결과 · 연결된 조건 1개')
    await click('닫기', dialog)
    await click('결과 화면 열기')
    const area = button('영역 선택 지도')
    const bounds = await area.boundingBox()
    await area.click({
      position: { x: bounds.width / 2 + (13 * bounds.width) / 300, y: bounds.height / 2 },
    })
    await click('대화에 추가')
    await text('.mentionLayer mark', /\(32\d/)
    assert.equal((await state()).focus, (await state()).features[0].id)
    assert.ok(await button('구현', page.locator('.composer')).isEnabled())
    const named = await page.locator('.mentionLayer mark').count()
    await area.click({ position: { x: 30, y: 30 } })
    await click('대화에 추가')
    // A third point on the same element is one more place in the sentence.
    await page.waitForFunction(
      (named) =>
        document.querySelectorAll('.mentionLayer mark').length === named + 1 &&
        [...document.querySelectorAll('.mentionLayer mark')].every((m) =>
          m.textContent.includes('지도'),
        ) &&
        document.querySelector('.composer [title="코드 변경안 요청"]')?.disabled,
      named,
    )
    assert.equal((await state()).focus, null)
    assert.match((await ipc('capture', { project: p.id })).error, /저장한 장면/)
    write('index.html', '<title>시작</title><button id="again">처음부터</button>')
    await click('변경 사항 분석')
    await button('장면 변경됨 · 실행해서 갱신').waitFor()
    assert.equal((await state()).screens[1].pic.src, scene.pic.src)
    await click('실행')
    await button('이 장면 갱신').waitFor()
    await inPreview("document.querySelector('button').textContent='새 결과'")
    await click('이 장면 갱신')
    await page.locator('.live').waitFor({ state: 'hidden' })
    await button('영역 선택 새 결과').waitFor()
    const updated = await state()
    assert.equal(updated.screens.length, 2)
    assert.equal(updated.screens[0].pic.src, original.src)
    assert.equal(updated.screens[1].outdated, undefined)
    assert.equal(updated.screens[1].id, scene.id)
    assert.equal(updated.features[0].screen, scene.id)
    await dimensions(940, 655)
    await click('흐름')
    assert.ok(await page.locator('.overview').evaluate((n) => n.scrollWidth <= n.clientWidth))
  },
)
