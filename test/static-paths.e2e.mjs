import { observeCanvas } from './app.mjs'
import assert from 'node:assert/strict'
import { desktop } from './session.mjs'

desktop(
  'folder preview · wait for delayed handlers, scroll and replay the sixth destination without archived pages',
  async ({ app, page, picker, project, click, write, cli, ipc }) => {
    write('package.json', '{"scripts":{"dev":"exit 1"}}')
    write('reference/provider.html', '<button>외부 제공처 로그인</button>')
    write(
      'public/assets/destinations.json',
      JSON.stringify(['one', 'two', 'three', 'four', 'five', 'six']),
    )
    write(
      'index.html',
      `<!doctype html><meta charset="utf-8">
      <body data-state="home"><h2>전체 목록</h2><p id="load-status">불러오는 중…</p>
      <main style="padding-top:850px">
      ${Array.from({ length: 6 }, (_, i) => '<button id="go' + i + '">상품 ' + (i + 1) + '</button>').join('')}
      </main><h1 id="view" hidden></h1>
      <script type="module">
      import {install} from '/gallery/actions.js'
      const names=await fetch('/assets/destinations.json').then(r=>r.json())
      setTimeout(()=>{ install(names);document.getElementById('load-status').hidden=true },630)
      </script>`,
    )
    write(
      'experiments/gallery/index.html',
      '<h1>Gallery</h1><script type="module" src="/gallery/actions.js"></script>',
    )
    write(
      'experiments/gallery/actions.js',
      `
      export function install(names){
        document.querySelectorAll('button').forEach((el,i)=>el.onclick=()=>{
          document.querySelector('main').hidden=true
          document.body.dataset.state=names[i]
          const view=document.getElementById('view')
          view.hidden=false
          view.textContent='상품 '+names[i]
        })
      }`,
    )
    cli.set({
      answer: {
        goal: '상품 선택',
        reply: '마지막 상품으로 이동합니다.',
        scenes: [
          { ref: 'V1', title: '목록' },
          { ref: 'V8', title: '여섯 번째 상품' },
        ],
        features: [
          {
            title: '마지막 상품',
            condition: '여섯 번째 상품이 열린다.',
            check: '상품 6 선택',
            reason: '상품 이동',
            screen: 'V8',
            target: '#view',
            support: 'none',
            evidence: '',
            trace: 'T8',
            expect: [1, 2],
            covers: [{ text: '여섯 번째 상품이 열린다', assert: '1' }],
            missingUI: '',
          },
        ],
      },
    })
    const captures = await observeCanvas(app, () => document.body.dataset.state || '')
    await picker(project)
    await click('프로젝트 연결')
    await click('폴더 추가')
    await click('폴더 선택')
    await page.locator('.autoSummary').waitFor({ timeout: 40000 })
    const { p } = await ipc('boot')
    assert.deepEqual(p.automation.unavailable, [])
    assert.equal(p.automation.passed, 1)
    assert.ok(p.features[0].proof.pass)
    assert.match(p.features[0].proof.note, /상품 6/)
    assert.equal(
      p.screens.some((s) => s.url.includes('reference/')),
      false,
    )
    assert.doesNotMatch(cli.last().raw, /외부 제공처 로그인/)
    await page.waitForFunction(
      () => document.querySelectorAll('.flowShot .codeSurface[data-ready=true]').length === 8,
      null,
      { timeout: 20000 },
    )
    const states = await captures()
    assert.ok(states.includes('six'))
  },
)
