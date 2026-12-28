import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixtures.mjs'
import { analyze } from '../desktop/analyze.mjs'
import { interactionSources, traceData, summarizeTouch } from '../desktop/interaction.mjs'

test('touch evidence · keep only trace locations on the private preview host and reject stale files', async (t) => {
  const { write, root } = fixture(t)
  write('index.html', '<button id="tap">Hit</button>')
  write('counter.js', 'function increment() {\n count++\n localStorage.setItem("counter",count)\n}')
  write('counter.test.js', '// Hit')
  const p = { root, scan: await analyze(root) }
  const call = {
    kind: 'storage',
    event: 'pointerdown',
    stack: [
      'at increment (sf-local://fixture/counter.js?v=3:3:9)',
      'at sf-local://other/secret.js:1:2',
      'at https://example.invalid/other.js:2:2',
    ],
  }
  const calls = traceData(
    JSON.stringify([
      call,
      { ...call, kind: 'bogus' },
      { ...call, stack: ['sf-local://fixture/%ZZ:2:2'] },
    ]),
    'fixture',
  )
  assert.deepEqual(calls[0].frames, [{ file: 'counter.js', line: 3 }])
  assert.equal(calls.length, 1)
  const sources = () =>
    interactionSources(p, { file: 'index.html' }, { key: '#tap', label: 'Hit', tag: 'button' }, calls)
  const refs = sources()
  assert.equal(refs.length, 2)
  assert.equal(refs[0].live, true)
  assert.equal(refs[0].line, 3)
  assert.equal(refs[1].live, false)
  write('counter.js', '// changed')
  assert.equal(
    sources().some((x) => x.live),
    false,
  )
  assert.deepEqual(traceData('{', 'fixture'), [])
})
test('touch evidence · distinguish transition duration, scheduled timeout and observed changes', () => {
  const report = summarizeTouch({
    calls: [
      { kind: 'timer', ms: 5000, event: 'click' },
      { kind: 'timer', ms: 8000, event: 'click' },
    ],
    animations: [{ ms: 600, overlay: true, opacity: [0, 0.9] }],
    first: { changes: ['꺼짐 → 켜짐'] },
    later: { hidden: 3, elapsed: 5322, changes: ['꺼짐 → 켜짐', '완료'] },
  })
  assert.deepEqual(report.events, ['click'])
  assert.match(report.timing.join(' '), /0.6초.*5초.*8초.*만료 미관찰.*버튼 3개/)
  assert.deepEqual(report.changes, ['검은 오버레이 불투명도 0% → 90%', '꺼짐 → 켜짐', '완료'])
})
