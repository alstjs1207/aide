import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixtures.mjs'
import { feature, projectFrom, analyze } from '../desktop/analyze.mjs'
import { Projects } from '../desktop/projects.mjs'
import { anchorFor, reviewKind, reviewIntent, purpose, needsReview } from '../desktop/review.mjs'

async function setup(t) {
  const repo = fixture(t),
    data = fixture(t)
  repo.write(
    'index.html',
    '<link rel="canonical" href="https://shop.example.com/"><button id="enter">로그인</button>',
  )
  const projects = new Projects(data.root, '', {}, () => {})
  const p = (projects.p = projectFrom(repo.root, await analyze(repo.root)))
  const [auth, share] = (p.features = ['로그인', '결과 공유'].map((title) =>
    feature({
      screen: p.selected,
      title,
      condition: title + '에 성공한다',
      status: 'check',
      files: ['index.html'],
    }),
  ))
  const ask = (text) => {
    const f = p.features.find((f) => f.id === p.focus)
    return projects.request(
      'ai',
      { text, project: p.id, mode: 'chat', feature: f?.id, version: f?.version },
      new AbortController().signal,
    )
  }
  return { repo, p, auth, share, ask, projects }
}
test('a local conversation binds one condition and accepts only explicit results', async (t) => {
  const { p, auth, share, ask } = await setup(t)
  assert.ok(needsReview(auth))
  assert.equal(reviewIntent(p, auth, '통과'), undefined)
  await ask('로그인 기능 확인하자')
  assert.equal(p.focus, auth.id)
  assert.equal(p.reviewSession.url, 'https://shop.example.com')
  for (const message of [
    '응',
    '확인했어',
    '아직 확인 못했어',
    '통과했어?',
    '공유 성공',
    '인증번호 123456',
    '성공했지만 오류가 났어',
  ]) {
    assert.equal((await ask(message)).direct, 'clarify')
    assert.equal(auth.proof, null)
  }
  assert.doesNotMatch(JSON.stringify(auth.messages), /123456/)
  const out = await ask('응, 정상적으로 됐어.')
  assert.equal(out.report.done, 1)
  assert.equal(auth.proof.method, '사용자 직접 확인 · 대화')
  assert.equal(needsReview(auth), false)
  assert.equal(share.proof, null)
  assert.equal(p.reviewSession, undefined)
  await ask('기록 공유 확인해줘')
  await ask('공유 안됐어')
  assert.equal(share.status, 'failed')
  assert.ok(needsReview(share))
  await ask('다시 확인하자')
  await ask('취소')
  assert.equal(share.status, 'failed')
  assert.equal(p.reviewSession, undefined)
})
test('scope, selection or version changes reject old attestations', async (t) => {
  const { p, ask, auth, share, projects, repo } = await setup(t)
  await ask('로그인 확인하자')
  await projects.request('select', { project: p.id, screen: p.selected, focus: share.id })
  assert.equal(p.reviewSession, undefined)
  await ask('로그인 기능 확인하자')
  repo.write('index.html', '<button>바뀐 화면</button>')
  await ask('통과')
  assert.equal(p.reviewSession, undefined)
  assert.equal(auth.proof, null)
  await ask('다시 확인하자')
  auth.version++
  await ask('통과')
  assert.equal(auth.proof, null)
})
test('only visible unambiguous actions are marked and device terms respect word boundaries', () => {
  const node = { key: '#login', label: '로그인', tag: 'button', box: [10, 20, 30, 40] }
  const page = { pic: { nodes: [node], w: 100, h: 100 } }
  assert.deepEqual(anchorFor(page, 'auth').box, [0.1, 0.2, 0.3, 0.4])
  page.pic.nodes.push({ ...node })
  assert.equal(anchorFor(page, 'auth'), undefined)
  page.pic.nodes = [node, { tag: 'dialog' }]
  assert.equal(anchorFor(page, 'auth'), undefined)
  assert.equal(purpose('카드 숨기기', '시선 반대로 끌기'), undefined)
  assert.equal(purpose('로그인 실패 안내', '잘못된 계정 안내'), undefined)
  assert.equal(purpose('글 등록', '공개 서버에 저장'), 'write')
  assert.equal(reviewKind({ title: '도움말', condition: '정보', reviewKind: 'device' }), 'device')
  assert.equal(reviewKind({ title: '로그인', autoTest: {} }), undefined)
})
test('specific queries choose the right server action and ambiguous requests cannot grant a pass', async (t) => {
  const { p, ask } = await setup(t)
  const [read, personal, write] = [
    '전체 랭킹 조회하기',
    '내 순위와 최고 기록 조회하기',
    '랭킹에 기록 등록하기',
  ].map((title) =>
    feature({ title, screen: p.selected, status: 'check', condition: title, files: ['index.html'] }),
  )
  p.features.push(read, personal, write)
  assert.equal(reviewIntent(p, null, '랭킹 조회 확인하자').target, read)
  assert.equal(reviewIntent(p, null, '내 순위 확인하자').target, personal)
  assert.equal(reviewIntent(p, null, '랭킹 등록 확인하자').target, write)
  await ask('랭킹 조회 확인하자')
  assert.equal((await ask('랭킹 등록 성공했어')).direct, 'clarify')
  assert.equal((await ask('조회 확인하자')).direct, 'choose')
  assert.ok(!p.reviewSession && !read.proof && !personal.proof && !write.proof)
  const page = {
    pic: { w: 390, h: 750, nodes: [{ key: '#r', tag: 'button', label: '랭킹', box: [10, 10, 30, 30] }] },
  }
  assert.equal(anchorFor(page, 'read', '#r', personal.title), undefined)
})
test('the portable project carries the confirmation category but never an active review session', async (t) => {
  const { savePortable, restorePortable } = await import('../desktop/portable.mjs')
  const { p, auth, ask } = await setup(t)
  auth.reviewKind = 'auth'
  await ask('로그인 확인하자')
  savePortable(p)
  const q = projectFrom(p.root, await analyze(p.root))
  assert.ok(restorePortable(q))
  assert.equal(q.features[0].reviewKind, 'auth')
  assert.ok(!q.reviewSession && !q.features[0].proof)
})

test('a request to register a condition is never taken as a check of another one', async (t) => {
  const { p } = await setup(t)
  const write = feature({
    title: '랭킹에 기록 등록하기',
    screen: p.selected,
    status: 'check',
    condition: '랭킹 서버에 기록을 등록한다',
    files: ['index.html'],
  })
  p.features.push(write)
  for (const text of [
    '기록이 비어 있으면 안내하는 것을 완료 조건으로 등록하고 검증해 줘',
    '이 내용을 조건으로 등록한 뒤 확인해 줘',
    '랭킹 안내를 완료 조건에 등록하고 테스트해줘',
    '새 완료 조건으로 저장하고 바로 검증해줘',
    '랭킹 문구를 등록하고 검증해 줘',
  ])
    assert.equal(reviewIntent(p, null, text), undefined, text)
  for (const text of ['랭킹 등록 확인하자', '기록 등록 검증해 줘', '랭킹 등록 테스트해줘'])
    assert.equal(reviewIntent(p, null, text).target, write, text)
})
