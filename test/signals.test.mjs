import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixtures.mjs'
import { analyze, projectFrom } from '../desktop/analyze.mjs'
import { adopt } from '../desktop/automation.mjs'
import { inventory } from '../desktop/discovery.mjs'
import { reportFor } from '../desktop/evidence.mjs'
import { missingSignals, shownSignals, signalRequest, signalsOf } from '../desktop/signals.mjs'

const names = ['사과', '바나나', '포도', '자두', '살구', '참외']
const play = `import { names } from './names.js'
const ROUND_SECONDS = 95
const FADE_TIME = 300
const lives = 3
const loop = { paused: false, pause() { this.paused = true } }
function leave() {
  if (document.hidden) loop.pause()
}
document.addEventListener('visibilitychange', leave)
window.addEventListener('blur', () => sound.mute())
document.querySelector('#name').addEventListener('blur', () => save())
window.onbeforeunload = (e) => { e.stopPropagation(); store.save() }
`
async function sample(t, files = {}) {
  const { root, write } = fixture(t)
  write('index.html', '<h1>과일</h1><script type="module" src="play.js"></script>')
  write('play.js', play)
  write(
    'names.js',
    `export const names = Object.freeze(${JSON.stringify(names)})\nexport const hues = ['red', 'blue', 'green']\n`,
  )
  for (const [name, text] of Object.entries(files)) write(name, text)
  const p = projectFrom(root, await analyze(root))
  const nodes = names.map((label, i) => ({
    tag: 'button',
    key: '#n' + i,
    label: label + ' 선택',
    box: [0, i * 40, 90, 30],
  }))
  const meta = { w: 400, h: 700, at: 1, title: '첫 화면', state: '', nodes }
  const views = [{ base: p.screens[0], ref: 'V1', meta, steps: [] }]
  return { p, views, list: shownSignals(signalsOf(p), views) }
}
test('signals · the source lists what happens on leaving, time limits, counts and choices', async (t) => {
  const { list } = await sample(t)
  const facts = signalRequest(list).map(({ labels, ...x }) => x)
  const at = (file, line) => ({ file, line })
  assert.deepEqual(
    facts.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line),
    [
      { kind: 'choices', ...at('names.js', 1), name: 'names', count: 6, screen: 'V1' },
      { kind: 'time', ...at('play.js', 2), name: 'ROUND_SECONDS', seconds: 95 },
      { kind: 'count', ...at('play.js', 4), name: 'lives', count: 3 },
      { kind: 'leave', ...at('play.js', 6), event: 'visibilitychange', does: ['pause'] },
      { kind: 'leave', ...at('play.js', 10), event: 'blur', does: ['mute'] },
      { kind: 'leave', ...at('play.js', 12), event: 'beforeunload', does: ['save'] },
    ],
  )
})
test('signals · times written in other units and inside a page are read as seconds', async (t) => {
  const { p } = await sample(t, {
    'more.js':
      'export const rules = { gameTimeLimit: 2 * 60 * 1000, pollTime: 60000, limitMinutes: 3 }\n',
    'page.html': '<p>\n</p><script>\nlet timeLeft = 75\n</script>',
  })
  const times = signalsOf(p).filter((s) => s.kind === 'time' && s.file !== 'play.js')
  assert.deepEqual(
    times.map((s) => [s.file, s.line, s.value]).sort(),
    [
      ['more.js', 1, 120],
      ['more.js', 1, 180],
      ['page.html', 3, 75],
    ].sort(),
  )
})
test('signals · only what no condition mentions is added', async (t) => {
  const { p, list } = await sample(t)
  const missing = (...conditions) =>
    missingSignals(
      p,
      list,
      conditions.map((condition) => ({ title: '', condition })),
      new Map(),
    )
      .map((f) => f.condition)
      .sort()
  assert.deepEqual(
    missing(),
    [
      '‘사과’, ‘바나나’ 등 6개 중에서 선택할 수 있다.',
      '다른 탭이나 앱으로 화면을 벗어나면 그때까지의 상태를 저장한다.',
      '다른 탭이나 앱으로 화면을 벗어나면 소리를 끈다.',
      '다른 탭이나 앱으로 화면을 벗어나면 자동으로 일시정지한다.',
      '제한 시간은 95초(1분 35초)이다.',
    ].sort(),
  )
  // Pausing by hand and running out of time are other rules.
  assert.equal(missing('일시정지를 누르면 멈춘다', '시간이 0이 되면 끝난다').length, 5)
  assert.deepEqual(
    missing(
      '과일 6종 중 하나를 고른다',
      '1분 35초 안에 끝내야 한다',
      '다른 앱으로 나가면 멈추고 소리가 꺼지며 기록을 저장한다',
    ),
    [],
  )
})
test('signals · what the analysis passed over becomes a condition with its code', async (t) => {
  const { p, views, list } = await sample(t)
  const input = { ...inventory(p), signals: list }
  adopt(p, { views, traces: [], runs: 1, issues: [] }, input, { scenes: [], features: [] }, 'codex')
  const f = p.features.find((x) => x.title === '화면을 벗어날 때 자동 일시정지')
  assert.equal(f.implementation.file, 'play.js')
  assert.deepEqual([f.implementation.start, f.implementation.end], [6, 9])
  const row = reportFor(p).rows.find((r) => r.id === f.id)
  assert.ok(row.implemented && !row.verified)
  assert.ok(p.features.some((x) => x.condition.includes('95초')))
  assert.ok(p.features.some((x) => x.condition.includes('6개')))
})
