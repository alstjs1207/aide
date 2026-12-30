import { desktop } from './session.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const { hidden, plain } = JSON.parse(
  fs.readFileSync(new URL('./secret-lines.json', import.meta.url), 'utf8'),
)
const page = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body data-state="start">
<h1>로그인</h1><button id="next">다음</button><section id="review" hidden>요약</section>
<script src="app.js"></script></body></html>`
const everything = (folder) =>
  fs
    .readdirSync(folder, { recursive: true })
    .map((name) => path.join(folder, name))
    .filter((name) => fs.statSync(name).isFile())
    .map((name) => fs.readFileSync(name, 'utf8'))
    .join('\n')

// Connecting a folder with the settings untouched sends a request without another question. The
// substitute CLI writes down what it received; nothing leaves this Mac.
desktop(
  'secrets · connecting with the default settings gives the AI no value from the plan or the source',
  async (ctx) => {
    const { write, picker, cli, click, page: view, project, data } = ctx
    const lines = hidden.slice(0, 60)
    const kept = plain.slice(0, 20)
    write('index.html', page)
    write(
      'app.js',
      lines.map(([line]) => '// ' + line + '\n').join('') +
        "document.getElementById('next').onclick = () => {\n  document.body.dataset.state = 'review'\n  document.getElementById('review').hidden = false\n}\n",
    )
    write(
      'README.md',
      '# 로그인\n\n- 다음 버튼은 요약을 연다.\n' + lines.map(([l]) => '- ' + l + '\n').join(''),
    )
    write('docs/PRD.md', '# 규칙\n\n' + kept.map((l) => '- ' + l + '\n').join(''))
    const feature = {
      title: '요약 열기',
      condition: '다음 버튼이 요약을 연다. ' + lines[0][0],
      check: '다음을 누른다',
      reason: '버튼의 클릭 핸들러가 요약을 표시합니다.',
      screen: 'V1',
      target: '#next',
      support: 'direct',
      evidence: 'S1',
      trace: '',
      expect: [],
      missingUI: '',
    }
    cli.set({
      answer: {
        goal: '로그인',
        reply: '확인했습니다.',
        scenes: [{ ref: 'V1', title: '로그인' }],
        features: [feature],
      },
    })
    await picker(project)
    await click('프로젝트 연결')
    await click('폴더 추가')
    assert.equal(await view.getByLabel('분석 방식').inputValue(), 'auto')
    await click('폴더 선택')
    await view.locator('.autoSummary').waitFor({ timeout: 40000 })
    const received = ['compare.jsonl', 'request.json'].map((name) =>
      fs.readFileSync(path.join(data, 'test-bin', name), 'utf8'),
    )
    assert.ok(received.every((text) => text.includes('다음')))
    const shared = everything(path.join(project, '.aide'))
    for (const [line, value] of lines) {
      const written = JSON.stringify(JSON.stringify(value)).slice(3, -3)
      for (const [i, text] of [...received, shared].entries())
        assert.ok(
          !text.includes(value) && !text.includes(written),
          ['compare', 'tour', 'record'][i] +
            ' · ' +
            line +
            text.slice(Math.max(0, text.indexOf(value) - 500), text.indexOf(value) + 30),
        )
    }
    assert.ok(received[0].includes('비밀번호는 12자 이상이어야'))
  },
)
