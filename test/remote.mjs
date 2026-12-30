// Optional integration check. The public sample is stored only inside this test's temporary folder.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { desktop } from './session.mjs'

desktop(
  'remote · public Git clone, branch error recovery and reopening without touching the working copy',
  async ({ data, click, page, dialog, state, done }) => {
    const url = 'https://github.com/octocat/Hello-World.git'
    const target = path.join(data, 'workspace', 'Aide', 'Hello-World')
    const addr = page.getByLabel('저장소 주소', { exact: true })
    const branch = page.getByPlaceholder('저장소의 기본 브랜치')
    await click('프로젝트 연결')
    await page.locator('.autoDiscover input').uncheck()
    await addr.fill(url)
    await branch.fill('aide-nonexistent-01890')
    await click('저장소 연결')
    await page.locator('.pageFeedback.bad').filter({ hasText: '브랜치' }).waitFor({ timeout: 60000 })
    assert.ok(!fs.existsSync(target))
    assert.deepEqual(fs.readdirSync(path.dirname(target)), [])
    await branch.fill('master')
    await click('저장소 연결')
    await page.locator('.configPage.projectGoal').waitFor({ timeout: 60000 })
    assert.equal(await dialog.count(), 0)
    const project = await state()
    assert.equal(project.root, target)
    assert.deepEqual(project.git, { branch: 'master', remote: url })
    assert.ok(project.scan.commits.length > 0)
    const readme = path.join(target, 'README')
    assert.ok(fs.existsSync(readme))
    fs.appendFileSync(readme, '\nAide fixture')
    await page.getByPlaceholder(/예\) 방문자/).fill('읽기 전용 분석 확인')
    await click('목표 저장')
    await done()
    await click('프로젝트 연결')
    await addr.fill(url)
    await click('저장소 연결')
    await done()
    assert.equal((await state()).id, project.id)
    assert.equal((await state()).goal, '읽기 전용 분석 확인')
    assert.match(fs.readFileSync(readme, 'utf8'), /Aide fixture/)
    assert.deepEqual(fs.readdirSync(path.dirname(target)), ['Hello-World'])
  },
  { timeout: 150000 },
)
