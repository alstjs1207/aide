import assert from 'node:assert/strict'
import net from 'node:net'
import fs from 'node:fs'
import path from 'node:path'
import { desktop } from './session.mjs'
import { localRepository } from './fixtures.mjs'

desktop(
  'settings · signed out, login failure and retry, switch provider, persist and retain message authors',
  async ({ data, click, dialog, page, text, write, connect, cli, state, done }) => {
    write('index.html', '<button>로그인</button>')
    await click('설정')
    await page.locator('.configPage.settings').waitFor()
    assert.equal(await dialog.count(), 0)
    await text('.providerCard.claude', '로그인 필요')
    await text('.providerCard.codex', '로그인 필요')
    await click('OpenAI 연결')
    await page.locator('.providerCard.codex.selected').waitFor()
    cli.set({ claudeLoggedOut: true, waitLogin: true })
    await click('Claude 연결')
    await text('.pageFeedback', '로그인 중')
    await click('중지')
    await text('.pageFeedback:not(.bad)', '취소했어요')
    cli.set({ claudeLoggedOut: true, failLogin: true })
    await click('Claude 연결')
    await text('.pageFeedback.bad', '로그인을 완료하지')
    assert.equal(await page.locator('.providerCard.codex.selected').count(), 1)
    cli.set({ claudeLoggedOut: true })
    await click('Claude 연결')
    await page.locator('.providerCard.claude.selected').waitFor()
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(data, 'workspace/ai.json'), 'utf8')), {
      provider: 'claude',
    })
    await click('작업 공간으로')
    await connect()
    await text('.account', 'Claude')
    const input = page.getByLabel('메시지', { exact: true })
    await input.fill('이 화면을 설명해 줘')
    await click('전송')
    await text('.talk .assistant', 'Claude 답변입니다.')
    assert.ok(cli.last().args.includes('--print'))
    await input.fill('유지할 초안')
    await click('설정')
    await click('OpenAI 사용')
    await page.locator('.providerCard.codex.selected').waitFor()
    await page.keyboard.press('Escape')
    await done()
    assert.equal(await input.inputValue(), '유지할 초안')
    await click('전송')
    await text('.talk .assistant', '화면을 확인했어요.')
    assert.ok(cli.last().args.includes('exec'))
    const answers = (await state()).screens[0].messages.filter((m) => m.who === 'ai')
    assert.deepEqual(
      answers.map((m) => m.provider),
      ['Claude', 'OpenAI'],
    )
    assert.deepEqual(await page.locator('.assistant .who b').allTextContents(), ['Aide', 'Aide'])

    const { id } = await state()
    const savedFile = path.join(data, 'workspace', id + '.json')
    const saved = JSON.parse(fs.readFileSync(savedFile, 'utf8'))
    const lastAnswer = saved.screens[0].messages.at(-1)
    lastAnswer.provider = 'Codex'
    lastAnswer.text = '이 답변의 원문에는 Codex가 들어 있어요.'
    fs.writeFileSync(savedFile, JSON.stringify(saved))
    await click('프로젝트 연결')
    await page.locator('.recentItem').filter({ hasText: '현재' }).click()
    await text('.talk .assistant', lastAnswer.text)
    assert.equal(await page.locator('.assistant .who b').last().textContent(), 'Aide')
    assert.equal((await state()).screens[0].messages.at(-1).provider, 'Codex')
  },
  { loggedOut: true, claudeLoggedOut: true },
)

desktop(
  'project page · default Git form, validation, path picker, existing origin, deduplication and local changes',
  async ({ root, project, write, read, click, button, picker, page, dialog, text, state, done }) => {
    const url = 'https://example.invalid/group/sample.git'
    localRepository(project, url)
    write('index.html', '<button>연결</button>')
    await click('프로젝트 연결')
    await page.locator('.autoDiscover input').uncheck()
    await page.locator('.configPage.projects').waitFor()
    assert.equal(await dialog.count(), 0)
    assert.equal(await button('Git 저장소').getAttribute('aria-pressed'), 'true')
    assert.ok(await button('저장소 연결').isDisabled())
    const addr = page.getByLabel('저장소 주소', { exact: true })
    const ref = page.getByPlaceholder('저장소의 기본 브랜치')
    await addr.fill('https://placeholder@example.invalid/group/sample')
    await click('저장소 연결')
    await text('.pageFeedback.bad', '토큰')
    await addr.fill('git@example.invalid:group/sample.git')
    await ref.fill('--option')
    await click('저장소 연결')
    await text('.pageFeedback.bad', '브랜치')
    await text('.destination button', '/sample')
    await addr.fill(url)
    await picker(root)
    await page.locator('.destination button').click()
    await text('.destination button', project)
    await ref.fill('another')
    await click('저장소 연결')
    await text('.pageFeedback.bad', '같은 이름')
    await ref.fill('main')
    await click('저장소 연결')
    await page.locator('.configPage.projectGoal').waitFor()
    assert.equal(await dialog.count(), 0)
    await page.getByPlaceholder(/예\) 방문자/).fill('Git 목표')
    await click('목표 저장')
    await done()
    const p = await state()
    assert.equal(p.root, project)
    assert.deepEqual(p.git, { branch: 'main', remote: url })
    await click('설정')
    await text('.gitLine', url)
    await click('프로젝트 연결')
    await page.locator('.recentItem').filter({ hasText: 'Morrow Store' }).click()
    await done()
    await click('프로젝트 연결')
    await addr.fill(url.replace('.git', ''))
    await click('저장소 연결')
    await done()
    assert.equal((await state()).id, p.id)
    assert.equal((await state()).goal, 'Git 목표')
    assert.equal(read('index.html'), '<button>연결</button>')
    await click('프로젝트 연결')
    assert.equal(await page.locator('.recentItem').count(), 2)
    await click('폴더 추가')
    await picker(project)
    await click('폴더 선택')
    await done()
    assert.equal((await state()).id, p.id)
  },
)

desktop(
  'navigation · native menu and compact layout keep settings, Git and folder pages accessible',
  async ({ app, page, dialog, click, done, dimensions, button }) => {
    await dimensions(940, 658)
    const open = async (label, shortcut) =>
      app.evaluate(
        ({ Menu }, [label, shortcut]) => {
          const entry = Menu.getApplicationMenu().items[0].submenu.items.find((i) => i.label === label)
          if (entry?.accelerator !== shortcut) throw Error('Missing shortcut ' + shortcut)
          entry.click()
        },
        [label, shortcut],
      )
    const check = async (name, tab) => {
      await page.locator('.configPage.' + name).waitFor()
      assert.equal(await dialog.count(), 0)
      assert.equal(await button(tab).getAttribute('aria-pressed'), 'true')
      assert.equal(await page.locator('.workspace').isVisible(), false)
      const bad = await page.evaluate(() =>
        [...document.querySelectorAll('nav button,.configPage button,.configPage input')]
          .filter((e) => {
            const r = e.getBoundingClientRect()
            return r.left < 0 || r.right > innerWidth + 1 || r.width === 0
          })
          .map((e) => e.textContent),
      )
      assert.deepEqual(bad, [])
    }
    await open('설정…', 'CommandOrControl+,')
    await check('settings', '설정')
    await open('프로젝트 연결…', 'CommandOrControl+O')
    await check('projects', '프로젝트 연결')
    await click('폴더 추가')
    await check('projects', '프로젝트 연결')
    await click('기능 맵')
    await page.locator('.atlasGraph').waitFor()
    await click('목록 보기')
    await done()
    await page.locator('.mapNodes').waitFor()
    await click('설정')
    await click('작업 공간으로')
    await page.locator('.mapNodes').waitFor()
  },
)

desktop(
  'settings · switching AI discards pending edits only after a successful provider change',
  async ({ write, connect, read, dialog, done, click, cli, page, button, modal, text, ipc, state }) => {
    write('index.html', '<button>Save</button>')
    await connect()
    await click('영역 선택 Save')
    await click('대화에 추가')
    await click('이 영역에 완료 조건 추가')
    await dialog.locator('.primary').click()
    await done()
    await click('구현')
    cli.set({
      answer: { reply: '검토', edits: [{ file: 'index.html', find: 'Save', replace: 'Confirm' }] },
    })
    await page.getByLabel('메시지', { exact: true }).fill('수정')
    await click('전송')
    await modal('변경안 검토')
    await click('나중에')
    await done()
    const p = await state()
    const pending = await ipc('scan', { project: p.id })
    assert.ok(pending.diffKey)
    await click('설정')
    await text('.providerCard.claude', '변경안은 사라집니다')
    cli.set({ claudeLoggedOut: true })
    await click('Claude 사용')
    await text('.pageFeedback.bad', '연결을 먼저')
    assert.equal((await ipc('scan', { project: p.id })).diffKey, pending.diffKey)
    cli.set({})
    await click('Claude 사용')
    await page.locator('.providerCard.claude.selected').waitFor()
    await click('작업 공간으로')
    await done()
    assert.equal((await ipc('scan', { project: p.id })).diffKey, null)
    assert.match((await ipc('apply', { project: p.id, diffKey: pending.diffKey })).error, /변경안/)
    assert.equal(read('index.html'), '<button>Save</button>')
  },
)

desktop(
  'Git connection · stop interrupts a live transfer and removes only the temporary download',
  async ({ t, page, click, state, text, data, button }) => {
    let connected
    const started = new Promise((resolve) => {
      connected = resolve
    })
    const sockets = new Set()
    const server = net.createServer((socket) => {
      sockets.add(socket)
      socket.on('error', () => {})
      connected()
    })
    await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
    t.after(() => {
      for (const socket of sockets) socket.destroy()
      server.close()
    })
    const p = await state()
    await click('프로젝트 연결')
    await page
      .getByLabel('저장소 주소', { exact: true })
      .fill('https://127.0.0.1:' + server.address().port + '/sample.git')
    await click('저장소 연결')
    await button('중지').waitFor()
    await Promise.race([
      started,
      new Promise((_, reject) => {
        const timeout = setTimeout(() => reject(Error('Git did not start')), 8500)
        timeout.unref()
      }),
    ])
    await click('중지')
    await text('.pageFeedback:not(.bad)', '취소했어요')
    assert.equal((await state()).id, p.id)
    assert.deepEqual(fs.readdirSync(path.join(data, 'workspace', 'Aide')), [])
    assert.ok(await button('저장소 연결').isEnabled())
  },
)

desktop(
  'chat · select providers and models, keep drafts and route each message',
  async ({ page, cli, click, connect, text, write, state, dimensions }) => {
    write('index.html', '<button>저장</button>')
    fs.mkdirSync(cli.env.CODEX_HOME, { recursive: true })
    fs.writeFileSync(
      path.join(cli.env.CODEX_HOME, 'models_cache.json'),
      JSON.stringify({
        models: [
          {
            slug: 'gpt-test',
            display_name: 'GPT Test',
            visibility: 'list',
            service_tiers: [{ id: 'priority' }],
          },
          { slug: 'gpt-basic', display_name: 'GPT Basic', visibility: 'list', service_tiers: [] },
          { slug: 'gpt-private', display_name: 'Hidden', visibility: 'hide' },
        ],
      }),
    )
    await connect()
    await dimensions(1180, 740)
    const bar = page.locator('.chatModels')
    const input = page.getByLabel('메시지', { exact: true })
    const pick = (name) => click(name, bar)
    const verifyArg = (id) => {
      const { args } = cli.last()
      assert.ok(args.includes('--model'))
      assert.equal(args[args.indexOf('--model') + 1], id)
    }
    await input.fill('어떤 화면인가요?')
    await pick('Claude')
    await text('.chatServices [aria-pressed=true]', 'Claude')
    await pick(/모델 선택$/)
    for (const name of ['Sonnet 5.6', 'Opus 5.6', 'Haiku 5.5', 'Fable 5.2'])
      assert.equal(await bar.getByRole('button', { name, exact: true }).count(), 1)
    await pick('Sonnet 5.6')
    await text('.modelTrigger', 'Sonnet 5.6')
    assert.equal(await input.inputValue(), '어떤 화면인가요?')
    await click('전송')
    await text('.talk .assistant', 'Claude 답변입니다.')
    verifyArg('claude-sonnet-5-6')
    await pick('Codex')
    await text('.chatServices [aria-pressed=true]', 'Codex')
    await pick(/모델 선택$/)
    assert.doesNotMatch(await bar.innerText(), /Hidden/)
    await pick('GPT Basic')
    await text('.modelTrigger', 'GPT Basic')
    assert.ok(await bar.locator('.fastMode').isDisabled())
    await pick(/모델 선택$/)
    await pick('GPT Test')
    await text('.modelTrigger', 'GPT Test')
    assert.ok(await bar.locator('.fastMode').isEnabled())
    assert.ok(await bar.evaluate((el) => el.scrollWidth <= el.clientWidth))
    await input.fill('어떤 버튼인가요?')
    await click('전송')
    await text('.talk .assistant', '화면을 확인했어요.')
    verifyArg('gpt-test')
    assert.deepEqual(
      (await state()).screens[0].messages.filter((m) => m.who === 'ai').map((m) => m.model),
      ['claude-sonnet-5-6', 'gpt-test'],
    )
    await pick('Claude')
    await text('.modelTrigger', 'Sonnet 5.6')
    await pick(/모델 선택$/)
    await pick('모델 ID 직접 입력')
    const custom = page.getByLabel('모델 ID', { exact: true })
    const id = 'claude-example-20261227-long-model-name'
    await custom.fill(id)
    await custom.press('Enter')
    await text('.modelTrigger', id)
    assert.ok(await bar.evaluate((el) => el.scrollWidth <= el.clientWidth))
    await pick(/모델 선택$/)
    await page.keyboard.press('Escape')
    assert.equal(await bar.locator('.modelMenu').count(), 0)
    await pick(/모델 선택$/)
    await pick('기본 모델')
    await text('.modelTrigger', '기본 모델')
    await pick('Codex')
    await text('.modelTrigger', 'GPT Test')
  },
)
