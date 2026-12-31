import { maxText } from '../desktop/limits.mjs'
import net from 'node:net'
import { once } from 'node:events'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { fixture } from './fixtures.mjs'
import { Projects } from '../desktop/projects.mjs'

async function setup(t, { demo = false } = {}) {
  const files = fixture(t)
  const data = files.file('workspace'),
    root = files.file('shop')
  fs.mkdirSync(data)
  files.write('shop/index.html', '<title>홈</title><button>주문</button>')
  files.write('shop/done.html', '<title>완료</title>')
  files.write('shop/ui.js', 'export const value = 1')
  files.write('shop/icon.svg', '<svg/>')
  const preview = {
    async capture(p, s) {
      s.pic = { src: 'image-' + s.id, nodes: [], w: s.w, h: s.h }
      delete s.outdated
    },
    async hidden(p, s, fn) {
      const wc = new EventEmitter()
      wc.executeJavaScript = async (code) => {
        if (code.includes('.click()')) wc.emit('did-finish-load')
        return true
      }
      return fn(wc)
    },
  }
  const newManager = () => new Projects(data, path.resolve('example'), preview, () => {})
  const repo = newManager()
  const call = (op, a = {}) =>
    repo.request(op, { project: repo.p?.id, ...a }, new AbortController().signal)
  await call('boot')
  const example = repo.p
  if (!demo) await call('connect', { root })
  const p = repo.p,
    [one, two] = p.screens
  const add = async (obj = {}) => {
    await call('add', {
      title: '결제',
      condition: '주문을 생성한다',
      screen: one.id,
      status: 'plan',
      files: ['index.html'],
      ...obj,
    })
    return p.features.at(-1)
  }
  const check = (pass = true, note = '입력과 결과 확인') => call('proof', { note, pass })
  return { ...files, data, root, call, repo, example, p, one, two, add, check, newManager, preview }
}
test('connected files · a late asset change invalidates the whole reviewed set across restart', async (t) => {
  const { add, write, call, check, newManager } = await setup(t)
  const files = Array.from({ length: 110 }, (_, i) => 'art/' + i + '.webp')
  for (const file of files) write('shop/' + file, 'initial')
  await call('scan')
  const f = await add({ files: [...files, files[0], '../x.webp', 'missing.webp'] })
  assert.deepEqual(f.files, files)
  await check()
  const fresh = newManager()
  const { p, report } = await fresh.request('boot', {})
  assert.equal(p.features[0].proof.files.length, 110)
  assert.ok(report.rows[0].verified)
  write('shop/' + files[109], 'different size')
  const next = await call('scan')
  assert.equal(next.report.rows[0].verified, false)
  assert.deepEqual(next.report.rows[0].changes, [files[109]])
})
test('first launch, reconnect, switch, restart and demo reset keep exactly one recent record per project', async (t) => {
  const { repo, call, example, p, root, newManager } = await setup(t)
  assert.deepEqual(
    repo.all.list.map((x) => x.id),
    [p.id, example.id],
  )
  await call('goal', { name: '  결제  ' })
  await call('connect', { root })
  assert.equal(repo.p.id, p.id)
  assert.equal(repo.p.goal, '결제')
  assert.equal(repo.all.list.length, 2)
  await call('switch', { id: example.id })
  assert.equal(repo.p.demo, true)
  await call('reset')
  assert.notEqual(repo.p.id, example.id)
  assert.equal(repo.all.list.filter((x) => x.demo).length, 1)
  await call('switch', { id: p.id })
  const after = newManager()
  assert.equal((await after.request('boot')).p.goal, '결제')
  assert.equal((await after.request('boot')).p.id, p.id)
})
test('rejects incorrect project, malformed identifiers and missing focus before changing state', async (t) => {
  const { repo, call, p } = await setup(t)
  const before = structuredClone(p)
  assert.throws(() => repo.file('../x'))
  await assert.rejects(call('goal', { project: 'previous', name: 'oops' }), /변경/)
  await assert.rejects(call('switch', { id: 'none' }), /대상/)
  await assert.rejects(call('goal', { name: ' ' }), /목표/)
  await assert.rejects(call('add', { title: ' ' }), /기능 이름/)
  await assert.rejects(call('select', { screen: 'bad' }), /대상/)
  await assert.rejects(call('noSuchAction'), /지원/)
  for (const op of [
    'update',
    'remove',
    'decide',
    'demoEdit',
    'demoCheck',
    'proof',
    'record',
    'apply',
    'unlink',
  ])
    await assert.rejects(call(op), /완료 조건/)
  assert.deepEqual(p, before)
})
test('rejecting an invalid focus does not partially change the active screen', async (t) => {
  const { p, call, one, two, add } = await setup(t)
  await assert.rejects(call('select', { screen: two.id, focus: 'missing' }), /대상/)
  assert.equal(p.selected, one.id)
  const f = await add()
  await assert.rejects(call('select', { screen: two.id, focus: f.id }), /연결/)
  assert.equal(p.selected, one.id)
})
test('goal reset clears only new suggestions, screen creation validates and renames paths', async (t) => {
  const { p, call, add } = await setup(t)
  await add()
  p.proposals = [{ id: 'old' }]
  p.advice = 'old'
  await call('goal', { name: '목'.repeat(maxText.goal + 50) })
  assert.equal(p.goal.length, maxText.goal)
  assert.equal(p.features.length, 1)
  assert.deepEqual(p.proposals, [])
  assert.equal(p.advice, '')
  for (const url of ['abc', '//outside', '/a?x', '/a#fragment', '/a\\b'])
    await assert.rejects(call('screen', { url, title: 'new' }), /경로/)
  await call('screen', { url: '/checkout', title: '결제' })
  const saved = p.selected
  await call('screen', { url: '/checkout', title: '새 이름' })
  assert.equal(p.screens.length, 3)
  assert.equal(p.selected, saved)
  assert.equal(p.screens.at(-1).title, '새 이름')
  assert.equal(p.focus, null)
})
test('new conditions trim fields, filter missing files, deduplicate issues and cannot self-verify', async (t) => {
  const { p, add } = await setup(t)
  const f = await add({
    title: '  선택  ',
    condition: '',
    status: 'verified',
    files: ['ui.js', 'ui.js', 'none.js', '../private.js', 'icon.svg'],
    issues: ['plan', 'plan', 'check', 'backend'],
    box: [-1, 1, 1, 3],
  })
  assert.equal(f.title, '선택')
  assert.equal(f.condition, '선택')
  assert.equal(f.status, 'unknown')
  assert.deepEqual(f.issues, ['plan', 'backend'])
  assert.equal(f.box, null)
  assert.deepEqual(f.files, ['ui.js', 'icon.svg'])
  assert.equal(p.focus, f.id)
  assert.equal(f.version, 1)
})
test('planning notes, failed checks, passes, edits and stale checks retain their history', async (t) => {
  const { add, call, check } = await setup(t)
  const f = await add({ issues: ['connect'] })
  await assert.rejects(call('record', { text: ' ' }), /기록/)
  await call('record', { text: '택배만 지원' })
  await call('record', { text: '당일 출고' })
  assert.equal(f.plan, '택배만 지원\n당일 출고')
  assert.equal(f.status, 'build')
  await assert.rejects(check(true, ' '), /결과/)
  await check(false, '오류')
  assert.equal(f.status, 'failed')
  assert.deepEqual(f.issues, ['connect'])
  await check()
  assert.equal(f.proof.version, f.version)
  assert.equal(f.status, 'verified')
  assert.deepEqual(f.issues, [])
  await call('update', { ...f, condition: '출고 주문을 생성한다' })
  assert.equal(f.status, 'stale')
  assert.match(f.history[0].note, /주문을 생성한다 → 출고 주문/)
  await check()
  await call('record', { text: '변경' })
  assert.equal(f.status, 'stale')
  assert.equal(f.history.filter((h) => h.result).length, 3)
})
test('additional areas replace per screen, share proof, unlink and leave one condition', async (t) => {
  const { add, p, one, two, call, check } = await setup(t)
  const f = await add()
  const box = [0.1, 0.2, 0.3, 0.4],
    link = () => call('link', { id: f.id, box })
  await assert.rejects(call('link', { id: f.id, box: [] }), /영역/)
  await link()
  assert.deepEqual(f.box, box)
  await check()
  await call('select', { screen: two.id })
  await link()
  assert.equal(f.status, 'stale')
  await link()
  assert.equal(f.links.length, 1)
  assert.deepEqual(f.files, ['index.html', 'done.html'])
  assert.equal(p.features.length, 1)
  await check()
  await call('unlink', { screen: two.id })
  assert.equal(f.links.length, 0)
  assert.equal(p.selected, one.id)
  assert.equal(f.status, 'stale')
  await assert.rejects(call('unlink', { screen: one.id }), /연결/)
})
test('archive and restore preserve decisions and verification evidence but require rechecking', async (t) => {
  const { p, call, add, check } = await setup(t)
  const f = await add({ plan: '기획' })
  await check()
  const proof = structuredClone(f.proof)
  await call('remove')
  assert.equal(p.focus, null)
  assert.equal(p.features.length, 0)
  assert.equal(p.archived.length, 1)
  await call('restore', { id: f.id })
  assert.equal(p.archived.length, 0)
  assert.equal(p.focus, f.id)
  assert.equal(f.plan, '기획')
  assert.deepEqual(f.proof, proof)
  assert.equal(f.status, 'stale')
  await assert.rejects(call('restore', { id: f.id }), /대상/)
})
test('manual pass refuses edits during review and refuses files missing on later scans', async (t) => {
  const { add, write, file, check, call } = await setup(t)
  const f = await add()
  await check()
  write('shop/index.html', '<title>new</title>')
  await assert.rejects(check(), /변경/)
  assert.equal(f.status, 'stale')
  await check()
  fs.unlinkSync(file('shop/index.html'))
  await call('scan')
  await assert.rejects(check(), /찾을 수 없어요/)
  await check(false, '없음')
  assert.equal(f.status, 'failed')
})
test('read-only source viewer caps text, excludes assets and unindexed sources', async (t) => {
  const { write, call } = await setup(t)
  write('shop/readme.md', '한'.repeat(46000))
  await call('scan', { manual: true })
  assert.equal((await call('source', { file: 'readme.md' })).text, '한'.repeat(45000))
  for (const file of ['icon.svg', 'missing.md', '../private.js'])
    await assert.rejects(call('source', { file }), /소스/)
  assert.equal((await call('scan')).changed, 0)
})
test('offline reopen preserves notes, disallows writes, then rescan restores connectivity', async (t) => {
  const { root, file, newManager, add, p } = await setup(t)
  const f = await add()
  const other = newManager()
  fs.renameSync(root, file('moved'))
  const r = await other.request('boot')
  assert.equal(r.p.offline, true)
  assert.equal(r.p.focus, f.id)
  await assert.rejects(other.request('record', { project: p.id, text: 'change' }), /폴더/)
  fs.renameSync(file('moved'), root)
  const online = await other.request('scan', { project: p.id, manual: true })
  assert.equal(online.p.offline, false)
  assert.equal(online.p.features[0].plan, '')
})
test('index and project backups restore with notices, preserving the last good backup', async (t) => {
  const { call, repo, newManager, p } = await setup(t)
  await call('goal', { name: '처음' })
  await call('goal', { name: '다음' })
  fs.writeFileSync(repo.index, 'broken')
  fs.writeFileSync(repo.file(p.id), 'broken')
  const out = await newManager().request('boot')
  assert.equal(out.p.recovered, true)
  assert.equal(out.p.goal, '처음')
  assert.equal(out.p.id, p.id)
  assert.equal((await newManager().request('boot')).p.recovered, false)
})
test('reloading a project with altered root or mismatched id refuses untrusted state', async (t) => {
  const { repo, p, newManager } = await setup(t)
  fs.writeFileSync(repo.file(p.id), JSON.stringify({ ...p, root: '/bad' }))
  fs.writeFileSync(repo.file(p.id) + '.bak', JSON.stringify({ ...p, id: 'other' }))
  await assert.rejects(newManager().request('boot'), /보존/)
})
test('a failed refresh records an error and a successful one clears it', async (t) => {
  const { call, one, preview } = await setup(t)
  const capture = preview.capture
  preview.capture = async () => {
    throw Error('서버 응답 없음')
  }
  await call('scan', { capture: true })
  assert.equal(one.error, '서버 응답 없음')
  preview.capture = capture
  await call('capture', { width: 768 })
  assert.equal(one.pic.w, 768)
  assert.equal(one.error, undefined)
  await call('capture', { width: 123 })
  assert.equal(one.w, 768)
})
test('demo protects its initial three conditions and tracks each transition and screenshot', async (t) => {
  const { p, call, check } = await setup(t, { demo: true })
  const f = p.features[1]
  await assert.rejects(call('update', { ...f }), /예제/)
  await assert.rejects(call('remove'), /예제/)
  await assert.rejects(call('origin', { origin: '' }), /예제/)
  await assert.rejects(check(), /실행 검사/)
  await assert.rejects(call('demoEdit'), /재시도/)
  await assert.rejects(call('demoCheck'), /먼저 구현/)
  await assert.rejects(call('decide', { kind: 'other' }), /재시도/)
  await call('decide', { kind: 'back' })
  assert.equal(f.status, 'build')
  await assert.rejects(call('decide', { kind: 'here' }), /재시도/)
  await call('demoEdit')
  assert.equal(f.status, 'check')
  assert.deepEqual(f.history[0].files, ['retry.js', 'index.html', 'checkout.js'])
  assert.ok(f.history[0].before && f.history[0].after)
  assert.equal(p.features[0].status, 'stale')
  await call('demoCheck')
  assert.equal(f.status, 'verified')
  assert.equal(p.features[0].status, 'verified')
  await call('select', { screen: p.screens[2].id, focus: p.features[2].id })
  await call('demoCheck')
  assert.ok(p.features.every((v) => v.status === 'verified'))
})

test('keep retains focus on the same screen and clears it when navigating to a different one', async (t) => {
  const { p, call, preview, add, one, two } = await setup(t)
  const f = await add()
  const bounds = { x: 36, y: 90, width: 780, height: 520 }
  let opened
  preview.open = async (project, screen, area) => {
    opened = { id: project.id, screen: screen.id, area }
  }
  await call('live', { bounds })
  assert.deepEqual(opened, { id: p.id, screen: one.id, area: bounds })
  preview.keep = async () => one
  await call('keep')
  assert.equal(p.focus, f.id)
  two.error = 'previous'
  preview.keep = async () => two
  await call('keep')
  assert.equal(p.selected, two.id)
  assert.equal(p.focus, null)
  assert.equal(two.error, undefined)
})
test('changing preview origins does not leak captures or discard feature history', async (t) => {
  const { call, p, one, two, add, check } = await setup(t)
  const f = await add()
  await check()
  const before = f.version
  two.pic = { src: 'old' }
  two.error = 'old'
  await assert.rejects(call('origin', { origin: 'https://example.com' }), /로컬 서버/)
  assert.equal(two.pic.src, 'old')
  await call('origin', { origin: 'http://127.0.0.1:5173/' })
  assert.equal(p.origin, 'http://127.0.0.1:5173')
  assert.equal(one.pic, undefined)
  assert.equal(two.pic, undefined)
  assert.equal(two.error, undefined)
  assert.equal(f.version, before + 1)
  assert.equal(f.status, 'stale')
  assert.equal(f.history[1].result.note, '입력과 결과 확인')
  assert.equal((await call('boot')).report.verified.value, 0)
  const server = net.createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  await call('origin', { origin: 'http://127.0.0.1:' + server.address().port })
  await call('capture', { width: 390 })
  assert.deepEqual([one.pic.w, one.pic.h], [390, 794])
  await call('origin', { origin: '' })
  assert.equal(p.origin, '')
})
test('capture failure during first connection still permits working from a plan', async (t) => {
  const { preview, write, file, call, repo } = await setup(t)
  write('extra/index.html', 'test')
  preview.capture = async () => {
    throw Error('not ready')
  }
  await call('connect', { root: file('extra') })
  assert.equal(repo.p.screens[0].error, 'not ready')
  await call('goal', { name: '목표' })
  assert.equal(repo.p.goal, '목표')
})

test('disconnect · remove only the requested record, resume it across restarts and keep its files', async (t) => {
  const { call, example, p, root, newManager, add, file, read, write } = await setup(t)
  const f = await add()
  const source = read('shop/index.html')
  const record = read('shop/.aide/project.json')
  write('other/index.html', '<title>다른 프로젝트</title>')
  const other = (await call('connect', { root: file('other') })).p
  await assert.rejects(call('disconnect', { id: example.id }), /기본 예제/)
  await assert.rejects(call('disconnect', { id: 'missing' }), /대상/)
  await assert.rejects(call('disconnect', { project: p.id, id: other.id }), /변경/)
  const remaining = await call('disconnect', { id: p.id })
  assert.equal(remaining.p.id, other.id)
  assert.deepEqual(
    remaining.list.map((v) => v.id),
    [other.id, example.id],
  )
  await call('goal', { name: '다른 작업' })
  assert.equal((await call('disconnect', { id: other.id })).p.id, example.id)
  assert.equal(read('shop/index.html'), source)
  assert.equal(read('shop/.aide/project.json'), record)
  const next = newManager()
  const initial = await next.request('boot', {})
  assert.deepEqual(
    initial.list.map((v) => v.id),
    [example.id],
  )
  const resumed = await next.request('connect', { project: example.id, root })
  assert.equal(resumed.reconnected, true)
  assert.equal(resumed.p.id, p.id)
  assert.equal(resumed.p.features[0].id, f.id)
  assert.deepEqual(
    resumed.list.map((v) => v.id),
    [p.id, example.id],
  )
})

test('disconnect · records sharing a folder stay distinct, even with the folder offline', async (t) => {
  const { call, root, p, repo, file } = await setup(t)
  const other = (await call('connect', { root, fresh: true })).p
  fs.renameSync(root, file('moved'))
  const next = await call('disconnect', { id: other.id })
  assert.equal(next.p.id, p.id)
  assert.ok(next.p.offline)
  assert.ok(!next.list.some((m) => m.id === other.id))
  assert.ok((await call('disconnect', { id: p.id })).p.demo)
  assert.ok(fs.existsSync(repo.file(other.id)))
  assert.ok(fs.existsSync(repo.file(p.id)))
})

test('disconnect · keep the active project when the next record cannot be opened', async (t) => {
  const { call, repo, p, example, newManager } = await setup(t)
  const file = repo.file(example.id)
  fs.writeFileSync(file, 'invalid')
  fs.writeFileSync(file + '.bak', 'invalid')
  await assert.rejects(call('disconnect', { id: p.id }), /저장된 기록/)
  assert.equal(repo.p.id, p.id)
  assert.equal((await newManager().request('boot', {})).p.id, p.id)
})

test('code only · never open HTML on connect, refresh or restart and reject stale plan targets', async (t) => {
  const { call, repo, preview, root, newManager, write } = await setup(t, { demo: true })
  let runs = 0
  preview.capture = preview.hidden = () => {
    runs++
    throw Error('unexpected execution')
  }
  const initial = await call('connect', { root, automate: true, codeOnly: true })
  const screen = initial.p.selected
  const key = initial.codeElements[0].key
  const request = { screen, key, plan: '주문 전에 확인' }
  await call('recordElementPlan', request)
  const next = newManager()
  const restored = await next.request('boot')
  assert.equal(restored.p.codeOnly, true)
  assert.equal(restored.codeElements[0].key, key)
  assert.equal(restored.screenPlans[0].plan, request.plan)
  await repo.refresh(true)
  write('shop/index.html', '<title>홈</title><button>취소</button>')
  await assert.rejects(call('recordElementPlan', request), /코드 요소/)
  assert.equal(runs, 0)
})
