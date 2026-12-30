import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import { once } from 'node:events'
import { fixture } from './fixtures.mjs'
import { reachable } from '../desktop/reach.mjs'
import { failureKind, failureText, timeoutText } from '../desktop/agent.mjs'
import { Projects } from '../desktop/projects.mjs'

async function serve(port = 0) {
  const server = http.createServer((_, res) => res.writeHead(503).end()).listen(port, '127.0.0.1')
  await once(server, 'listening')
  return server
}
const stop = async (server) => {
  server.closeAllConnections()
  server.close()
  await once(server, 'close')
}

test('server · any answer counts as running, a closed port does not', async () => {
  const server = await serve()
  const origin = 'http://127.0.0.1:' + server.address().port
  assert.equal(await reachable(origin), true)
  await stop(server)
  assert.equal(await reachable(origin), false)
})

test('server · a stopped server keeps screens and results, says so, and recovers on retry', async (t) => {
  const ctx = fixture(t)
  ctx.write('site/index.html', '<button>주문</button>')
  fs.mkdirSync(ctx.file('profile'))
  let shots = 0
  const preview = {
    async capture(p, s) {
      s.pic = { src: 'shot-' + ++shots, nodes: [], w: s.w, h: s.h }
    },
  }
  const repo = new Projects(ctx.file('profile'), '', preview, () => {})
  const { analyze, projectFrom } = await import('../desktop/analyze.mjs')
  const p = (repo.p = projectFrom(ctx.file('site'), await analyze(ctx.file('site'))))
  const call = (op, a = {}) => repo.request(op, { project: p.id, ...a }, new AbortController().signal)
  let server = await serve()
  const { port } = server.address()
  await call('origin', { origin: 'http://127.0.0.1:' + port })
  await call('capture')
  const [s] = p.screens
  assert.equal(s.pic.src, 'shot-1')
  await stop(server)
  const down = await call('scan', { capture: true, manual: true })
  assert.equal(down.p.originDown, true)
  assert.equal(s.pic.src, 'shot-1')
  assert.equal(s.error, undefined)
  await assert.rejects(call('capture'), /서버 주소에 연결할 수 없어요/)
  server = await serve(port)
  const back = await call('scan', { capture: true, manual: true })
  assert.equal(back.p.originDown, undefined)
  assert.equal(s.pic.src, 'shot-2')
  await stop(server)
})

test('AI failure · the reported cause decides the next step', () => {
  for (const [error, log, answered, kind] of [
    ['', 'ERROR: unexpected status 401 Unauthorized', false, 'login'],
    ['Failed to authenticate. API Error: 401', '', false, 'login'],
    ['Not logged in · Please run /login', '', false, 'login'],
    ["You've hit your usage limit. Try again at 3pm.", '', false, 'limit'],
    ['API Error: 429 rate_limit_error', '', false, 'limit'],
    ['API Error: 529 Overloaded', '', false, 'busy'],
    ['stream disconnected before completion: error sending request', '', false, 'network'],
    ['', 'getaddrinfo ENOTFOUND api.example.com', false, 'network'],
    ["The model 'nope-1' does not exist or you do not have access to it.", '', false, 'model'],
    ['', 'WARN network proxy ignored', true, 'answer'],
    ['something new', 'network retry', false, 'unknown'],
    ['', '', false, 'unknown'],
  ])
    assert.equal(failureKind(error, log, answered), kind, error || log)
  const texts = ['login', 'limit', 'busy', 'network', 'model', 'answer', 'unknown'].map((k) =>
    failureText(k, { title: 'OpenAI' }),
  )
  assert.equal(new Set(texts).size, 7)
  assert.match(timeoutText('unknown', false, 'OpenAI'), /작업 범위/)
  assert.match(timeoutText('unknown', true, 'OpenAI'), /연결이 끊겨/)
  assert.match(timeoutText('network', false, 'OpenAI'), /연결이 끊겨/)
  assert.deepEqual(
    texts.filter((x) => /로그인/.test(x)),
    [texts[0]],
  )
})
