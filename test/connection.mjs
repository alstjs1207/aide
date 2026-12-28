// Optional live contract check. Only sends synthetic content from a disposable project.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { account, infer, prepare, applyChanges } from '../desktop/agent.mjs'
import { analyze, projectFrom, feature } from '../desktop/analyze.mjs'

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sf-ai-')))
try {
  const provider = process.argv.includes('--claude') ? 'claude' : 'codex'
  assert.ok((await account(provider)).ready)
  fs.writeFileSync(path.join(root, 'index.html'), '<title>연결 검사</title><button>저장하기</button>')
  const p = projectFrom(root, await analyze(root))
  p.goal = '버튼 문구 확인'
  const f = feature({
    title: '저장',
    condition: '저장 버튼이 보인다',
    screen: p.selected,
    files: ['index.html'],
  })
  const out = await infer({
    provider,
    p,
    f,
    mode: 'edit',
    query:
      '이 테스트 폴더의 index.html 버튼 안의 저장하기를 기록하기로 변경하는 단일 항목을 제안해 주세요. find는 저장하기, replace는 기록하기입니다. 이 요청은 연결 검사이므로 도구 호출과 파일 변경은 필요하지 않습니다.',
    signal: new AbortController().signal,
    data: root,
    progress: () => {},
  })
  assert.equal(out.edits.length, 1)
  const changes = prepare(root, out.edits)
  assert.equal(changes[0].after, '<title>연결 검사</title><button>기록하기</button>')
  applyChanges(root, changes)
  console.log(provider + ' received structured edit and applied to disposable fixture.')
} finally {
  fs.rmSync(root, { recursive: true, force: true })
}
