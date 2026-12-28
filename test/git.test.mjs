import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fixture, localRepository } from './fixtures.mjs'
import { branchName, repository, gitInfo, matchesRepo, cloneRepository } from '../desktop/git.mjs'
import { analyze } from '../desktop/analyze.mjs'

const url = 'https://example.invalid/group/sample.git'
test('Git address · HTTPS and SSH including scp, port, .git suffix and nested groups', () => {
  const repo = repository(' ' + url + '/ ')
  assert.equal(repo.name, 'sample')
  assert.equal(repo.identity, repository('https://example.invalid/group/sample').identity)
  assert.equal(
    repository('git@gitlab.com:a/b/sample.git').identity,
    repository('ssh://git@gitlab.com/a/b/sample').identity,
  )
  assert.equal(repository('ssh://git@example.invalid:2222/a/기획_22.git').name, '기획_22')
  assert.equal(branchName(' feature/공유-2.0 '), 'feature/공유-2.0')
  assert.equal(branchName(), '')
  assert.ok(matchesRepo({ remote: url, branch: 'main' }, repo, ''))
  assert.ok(!matchesRepo({ remote: url, branch: 'main' }, repo, 'other'))
  assert.ok(!matchesRepo({ remote: 'file:///example', branch: 'main' }, repo, ''))
})

test('Git address · reject local paths, protocol helpers, secrets, flags and traversal', () => {
  for (const value of [
    undefined,
    '',
    'file:///tmp/p',
    '/tmp/a.git',
    'https://host',
    'git://host/user/foo',
    'http://git.example/u/app.git',
    'ext::git upload-pack',
    '--upload-pack=bad',
    'git@-host:x/y',
    'ssh://-o/hack',
    'git@host:../outside',
    'https://a/../x',
    'https://a/.git',
    'https://a/--hooks',
    'https://a/b?token=SECRET',
    'https://@a/b',
    'https://SECRET@a/b',
    'https://a:b@host/path',
    'ssh://git:SECRET@host/path',
    'https://a/a%2Fsecret',
    'https://a/group/x;touch',
    'https://a/x\n${HOME}',
    'https://a/' + 'x'.repeat(220),
  ]) {
    assert.throws(
      () => repository(value),
      (e) => e.message.includes('HTTPS') && !e.message.includes('SECRET'),
      String(value),
    )
  }
  for (const ref of [
    '--flag',
    '../outside',
    'HEAD:x',
    'test..main',
    'a//b',
    'a.lock',
    'a/.b',
    'test/',
    'a b',
    'a~1',
    'feature/../foo',
  ])
    assert.throws(() => branchName(ref), /브랜치/)
})
test('Git connection · known destination reused, branch and remote conflicts preserve local work', async (t) => {
  const { file, root, write, read } = fixture(t)
  write('sample/local.txt', 'local changes')
  assert.equal(await gitInfo(file('sample')), null)
  const args = { url, parent: root, signal: new AbortController().signal }
  await assert.rejects(cloneRepository(args), /같은 이름/)
  const git = localRepository(file('sample'))
  assert.deepEqual(await gitInfo(file('sample')), { branch: 'main', remote: url })
  assert.equal(await cloneRepository({ ...args, branch: 'main' }), file('sample'))
  await assert.rejects(cloneRepository({ ...args, branch: 'other' }), /같은 이름/)
  git('remote', 'set-url', 'origin', 'https://secret@host/sample.git')
  assert.deepEqual(await gitInfo(file('sample')), { branch: 'main', remote: '' })
  await assert.rejects(cloneRepository(args), /같은 이름/)
  assert.equal(read('sample/local.txt'), 'local changes')
  assert.deepEqual(fs.readdirSync(root), ['sample'])
})

test('Git connection · symlinks, relative destinations and cancelled downloads cannot replace files', async (t) => {
  const { file, write, root, read } = fixture(t)
  write('original/keep', 'keep')
  fs.symlinkSync(file('original'), file('sample'))
  const args = { url, parent: root, signal: new AbortController().signal }
  await assert.rejects(cloneRepository(args), /같은 이름/)
  await assert.rejects(cloneRepository({ ...args, parent: 'relative' }), /저장 위치/)
  await assert.rejects(cloneRepository({ ...args, signal: AbortSignal.abort() }), /취소/)
  assert.equal(read('original/keep'), 'keep')
  const controller = new AbortController()
  await assert.rejects(
    cloneRepository({
      ...args,
      url: 'https://127.0.0.1:1/foo.git',
      signal: controller.signal,
      progress: () => controller.abort(),
    }),
    /취소/,
  )
  assert.deepEqual(fs.readdirSync(root).sort(), ['original', 'sample'])
})
test('Git connection · failed network request removes only its temporary files', async (t) => {
  const { root, write } = fixture(t)
  write('keep', 'untouched')
  await assert.rejects(
    cloneRepository({
      parent: root,
      url: 'https://127.0.0.1:1/demo.git',
      signal: new AbortController().signal,
    }),
    /가져오지 못했/,
  )
  assert.deepEqual(fs.readdirSync(root), ['keep'])
})
test('Git read · a connected folder whose config names a command as its remote cannot run it', async (t) => {
  const { file, write } = fixture(t)
  write('hostile/index.html', '<h1>Shop</h1>')
  const git = localRepository(file('hostile'))
  const marker = file('ran')
  git('config', 'extensions.partialClone', 'origin')
  git('config', 'remote.origin.promisor', 'true')
  git('config', 'remote.origin.url', 'ext::sh -c touch% ' + marker)
  git('config', 'protocol.ext.allow', 'always')
  // The checked-out branch names an object that only the "remote" could supply.
  fs.writeFileSync(file('hostile/.git/refs/heads/missing'), '1'.repeat(40) + '\n')
  git('symbolic-ref', 'HEAD', 'refs/heads/missing')
  const scan = await analyze(file('hostile'))
  assert.deepEqual(scan.commits, [])
  assert.deepEqual(await gitInfo(file('hostile')), { branch: 'missing', remote: '' })
  assert.equal(fs.existsSync(marker), false)
})
