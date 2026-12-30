import assert from 'node:assert/strict'
import { desktop } from './session.mjs'
import { localRepository } from './fixtures.mjs'

desktop(
  'projects · cancel, disconnect current and inactive, reconnect from folder and Git',
  async ({
    page,
    write,
    read,
    connect,
    state,
    dialog,
    click,
    project,
    done,
    dimensions,
    screenshot,
  }) => {
    const url = 'https://example.invalid/group/sample.git'
    localRepository(project, url)
    write('index.html', '<button>프로젝트</button>')
    await connect('저장된 목표')
    const first = await state()
    await click('프로젝트 연결')
    await dimensions(920, 645)
    const detach = () => click('sample 연결 해제')
    const confirm = async () => {
      await click('연결 해제', dialog)
      await dialog.waitFor({ state: 'hidden' })
      await page.locator('.recentRow').filter({ hasText: 'sample' }).waitFor({ state: 'hidden' })
      assert.equal(await page.locator('.recent .count').innerText(), '1')
      assert.equal(read('index.html'), '<button>프로젝트</button>')
    }
    if (process.env.AIDE_FEEDBACK_SHOTS) await screenshot('connect-list', 920, 645)
    await detach()
    if (process.env.AIDE_FEEDBACK_SHOTS) await screenshot('connect-dialog', 920, 645)
    assert.ok((await dialog.innerText()).includes(project))
    await click('취소', dialog)
    assert.equal((await state()).id, first.id)
    await detach()
    await confirm()
    const demo = await state()
    assert.ok(demo.demo)
    await click('폴더 추가')
    await page.locator('.autoDiscover input').check()
    await click('폴더 선택')
    await done()
    assert.equal((await state()).id, first.id)
    assert.equal((await state()).goal, '저장된 목표')
    await click('프로젝트 연결')
    await page.locator('.recentItem').filter({ hasText: 'Morrow Store' }).click()
    await done()
    await click('프로젝트 연결')
    await detach()
    await confirm()
    assert.equal((await state()).id, demo.id)
    await page.getByLabel('저장소 주소', { exact: true }).fill(url)
    await click('저장소 연결')
    await done()
    assert.equal((await state()).id, first.id)
  },
)

desktop(
  'setup · progress aligns with the title through resizing and both panel toggles',
  async ({ write, picker, project, cli, click, page, dimensions, t, app, screenshot }) => {
    write('index.html', '<h1>첫 화면</h1>')
    await picker(project)
    cli.set({ wait: true })
    await click('프로젝트 연결')
    await click('폴더 추가')
    await click('폴더 선택')
    const bar = page.locator('.autoStage .toast.aiProgress')
    await bar.filter({ hasText: '관련 파일' }).waitFor()
    // Hold the long message from the planning stage through all layouts.
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.isVisible())
        .webContents.send(
          'progress',
          'AI가 8개 화면과 소스에서 정책, 완료 조건과 검증 절차를 찾고 있어요',
        ),
    )
    await bar.filter({ hasText: '검증 절차' }).waitFor()
    if (process.env.AIDE_FEEDBACK_SHOTS) await screenshot('connect-centered')
    const check = async () => {
      const [banner, title, pane, icon, stop] = await Promise.all(
        [bar, ...['h2', '', '> svg', 'button'].map((s) => page.locator(('.autoStage ' + s).trim()))].map(
          (el) => el.boundingBox(),
        ),
      )
      const center = (b) => b.x + b.width / 2
      t.diagnostic('pane ' + pane.width + ' offset ' + (center(banner) - center(title)))
      assert.ok(Math.abs(center(banner) - center(title)) < 1)
      assert.ok(banner.x >= pane.x && banner.x + banner.width <= pane.x + pane.width)
      assert.ok(banner.y + banner.height <= icon.y)
      assert.ok(stop.y + stop.height <= pane.y + pane.height)
    }
    await check()
    await dimensions(920, 645)
    await page.waitForFunction(() => innerWidth === 920)
    if (process.env.AIDE_FEEDBACK_SHOTS) await screenshot('connect-compact', 920, 645)
    await check()
    for (const label of ['사이드바 전환', '오른쪽 패널 전환', '사이드바 전환', '오른쪽 패널 전환']) {
      await click(label)
      await check()
    }
    await click('설정 중지')
    await page.locator('.autoStage').waitFor({ state: 'hidden' })
  },
)
