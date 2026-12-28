import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { launch } from './app.mjs'
import { desktop } from './session.mjs'

async function until(page, check) {
  for (let i = 0; i < 160; i++) {
    const { p } = await page.evaluate(() => window.aide.request('boot'))
    if (p && check(p)) return p
    await page.waitForTimeout(200)
  }
  throw Error('checkpoint timeout')
}
desktop(
  'agents · pause, prioritize, terminate during work, resume, reuse, restore in a separate profile',
  async ({ root, project, write, read, picker, page, cli, app, data, click, state }) => {
    const answer = {
      goal: '팀 설정',
      reply: '역할별로 설계합니다.',
      features: [],
      scenes: [],
      prototypes: [],
    }
    const scenario = { answer, latency: 1150 }
    const tasks = Array.from(
      { length: 11 },
      (_, i) => '- [ ] ‘업무' + (i + 1) + '’ 버튼 추가. 모달을 연다.',
    )
    write('index.html', '<h1>업무 대시보드</h1>')
    write('TASKS.md', tasks.join('\n'))
    cli.set(scenario)
    await picker(project)
    await click('프로젝트 연결')
    await click('폴더 추가')
    await click('폴더 선택')
    await page.locator('.agentHeader').waitFor({ timeout: 30000 })
    await page.locator('.agentHeader').click()
    await click('일시정지')
    await page.locator('.agents [role=status]').getByText('일시정지').waitFor()
    await page.locator('.agentTasks button').last().click()
    const first = await state()
    assert.equal(first.agents.priority, first.features.at(-1).id)
    assert.equal(first.agents.jobs.length, 11)
    assert.equal(first.agents.running.length, 0)
    await click('이어서 실행')
    const saved = await until(
      page,
      (p) => p.agents.jobs.at(-1).state === 'done' && p.agents.running.length > 0,
    )
    const protectedIds = saved.agents.jobs.filter((j) => j.state === 'done').map((j) => j.id)
    assert.ok(protectedIds.length && protectedIds.length < 11)
    await app.close()
    const calls = () =>
      fs
        .readFileSync(path.join(data, 'test-bin/agents.jsonl'), 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
    const n = calls().length
    cli.set({ answer, latency: 80 })
    const resumed = await launch(data, { cli })
    try {
      await resumed.page.getByText('모든 시안 검토 완료').waitFor({ timeout: 30000 })
      const result = await resumed.page.evaluate(() => window.aide.request('boot'))
      assert.equal(result.p.id, first.id)
      assert.ok(
        result.p.features.every(
          (f) => f.prototype.provider === 'codex' && f.flow && f.designReview && !f.proof,
        ),
      )
      assert.ok(
        calls()
          .slice(n)
          .every((c) => c.ids.every((id) => !protectedIds.includes(id))),
      )
      const marker = calls().length
      tasks[4] += ' 정렬을 지원한다.'
      write('TASKS.md', tasks.join('\n'))
      await resumed.page.getByRole('button', { name: '변경 사항 분석', exact: true }).click()
      await until(
        resumed.page,
        (p) =>
          p.features[4].condition.includes('정렬') && p.agents.jobs.every((j) => j.state === 'done'),
      )
      assert.deepEqual(
        calls()
          .slice(marker)
          .flatMap((c) => c.ids),
        Array(3).fill(first.features[4].id),
      )
      assert.equal(JSON.parse(read('.aide/project.json')).latest, first.id)
      assert.equal(JSON.parse(read('.aide/agents/' + first.id + '.json')).jobs.length, 11)
      assert.deepEqual(resumed.errors, [])
    } finally {
      await resumed.app.close()
    }
    const other = await launch(path.join(root, 'new-profile'))
    try {
      await other.app.evaluate(({ dialog }, folder) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
      }, project)
      for (const name of ['프로젝트 연결', '폴더 추가', '폴더 선택'])
        await other.page.getByRole('button', { name, exact: true }).first().click()
      await other.page.locator('.sfStored').waitFor()
      const { p } = await other.page.evaluate(() => window.aide.request('boot'))
      assert.notEqual(p.id, first.id)
      assert.equal(p.portable.id, first.id)
      assert.equal(p.features.length, 11)
      assert.ok(
        !p.agents && p.features.every((f) => !f.proof && f.prototype.provider === 'codex' && f.flow),
      )
      assert.deepEqual(other.errors, [])
    } finally {
      await other.app.close()
    }
  },
)
