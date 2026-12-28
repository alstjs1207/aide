import { desktop } from './session.mjs'
import assert from 'node:assert/strict'

const names = { shop: '상점', club: '모임', help: '도움' }
const rule = (name, i) =>
  `export function ${name}Rule${i}(value) { return value > ${i} ? '${name} ${i} 완료' : '${name} ${i} 대기' }`
const feature = (title, screen, target) => ({
  title,
  condition: title + ' 화면이 표시된다.',
  check: '메뉴를 누르고 확인',
  reason: '메뉴에서 화면을 엽니다.',
  screen,
  target,
  support: 'none',
  evidence: '',
  trace: '',
  expect: [],
  missingUI: '',
})
desktop('parts · a large app is analyzed by screen, reviewed, and shows what was read', async (ctx) => {
  const { write, picker, cli, click, page, project, text } = ctx
  const keys = Object.keys(names)
  write(
    'index.html',
    '<!doctype html><html><head><meta charset="utf-8"><title>동네</title></head><body data-state="home"><nav>' +
      keys.map((k) => `<button class="menu" data-open="${k}">${names[k]}</button>`).join('') +
      '</nav><main id="screen"><h1>동네</h1></main><script type="module" src="src/main.js"></script></body></html>',
  )
  write(
    'src/main.js',
    keys.map((k) => `import { open as ${k} } from './${k}/index.js'`).join('\n') +
      `\nconst screens = { ${keys.join(', ')} }\nfor (const b of document.querySelectorAll('nav button')) b.onclick = () => screens[b.dataset.open](document.querySelector('#screen'))`,
  )
  for (const k of keys) {
    write(
      `src/${k}/index.js`,
      `import { ${k}Rule1 } from './rules.js'\nexport function open(root) { document.body.dataset.state = '${k}'; root.innerHTML = '<h1>${names[k]} 화면</h1><p id="${k}-info">' + ${k}Rule1(3) + '</p>' }`,
    )
    write(`src/${k}/rules.js`, Array.from({ length: 1300 }, (_, i) => rule(k, i)).join('\n'))
  }
  const answer = {
    goal: '묶음 목표',
    reply: '일부 분석',
    scenes: [],
    policies: [],
    prototypes: [],
    mismatches: [],
    features: [],
  }
  cli.set({
    answer,
    parts: {
      shop: { features: [feature('상점 열기', 'V2', '#shop-info'), feature('상점 진입', 'V2', '')] },
      club: { features: [feature('모임 열기', 'V3', '#club-info')] },
      help: { features: [feature('도움 열기', 'V4', '#help-info')] },
    },
    review: {
      goal: '동네 서비스를 이용한다',
      reply: '세 화면을 확인했습니다.',
      changes: [
        { kind: 'feature', number: 4, verdict: 'duplicate', of: 1, note: '같은 화면 진입입니다.' },
      ],
    },
  })
  await picker(project)
  await click('프로젝트 연결')
  await click('폴더 추가')
  await click('폴더 선택')
  await page.locator('.autoSummary').waitFor({ timeout: 30000 })
  await text('.goalCard', /동네 서비스를 이용한다/)
  const { p } = await page.evaluate(() => window.aide.request('boot', {}))
  const titles = p.features.map((f) => f.title)
  for (const k of keys) assert.ok(titles.includes(names[k] + ' 열기'), titles.join())
  assert.equal(p.automation.source.parts.failed.length, 0)
  assert.equal(p.automation.source.parts.changes.length, 1)
  // All three menu screens were opened, although the buttons share one style.
  assert.ok(p.screens.filter((s) => s.pic).length >= 4)
  await click(/^분석 결과/)
  await text('.sourceCoverage', /개 묶음으로 나눠 분석/)
  await page.getByText('검토에서 정리한 항목 1개').click()
  await text('.sourceCoverage', /중복 제외[\s\S]*같은 화면 진입/)
})
