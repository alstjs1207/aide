import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixtures.mjs'
import { analyze, projectFrom } from '../desktop/analyze.mjs'
import { adopt } from '../desktop/automation.mjs'
import { inventory } from '../desktop/discovery.mjs'
import { reportFor } from '../desktop/evidence.mjs'
import { keptRequest, keptValues, missingSwitches } from '../desktop/kept.mjs'

const sound = `const place = 'sound'
let on = localStorage.getItem(place) !== 'off'
const button = document.querySelector('#sound')
function label() {
  button.setAttribute('aria-label', on ? '게임 소리 끄기' : '게임 소리 켜기')
}
button.onclick = () => {
  on = !on
  label()
  localStorage.setItem(place, on ? 'on' : 'off')
}
`
async function sample(t) {
  const { root, write } = fixture(t)
  write('index.html', '<button id="sound">♪</button><script src="sound.js"></script>')
  write('sound.js', sound)
  write('grid.js', "export const name = (shown) => (shown ? '격자 끄기' : '격자 켜기')\n")
  write('best.js', "export const keep = (n) => localStorage.setItem('best', n)\n")
  const p = projectFrom(root, await analyze(root))
  return { p, list: keptValues(p) }
}
test('switches · the source lists on and off controls and the values it saves', async (t) => {
  const { list } = await sample(t)
  assert.deepEqual(keptRequest(list), [
    { file: 'best.js', line: 1, savedAt: 1, restored: false },
    { file: 'grid.js', line: 1, onOff: '격자' },
    { file: 'sound.js', line: 5, onOff: '게임 소리', savedAt: 10, restored: true },
  ])
})
test('switches · only what no condition mentions is added', async (t) => {
  const { p, list } = await sample(t)
  const missing = (...conditions) =>
    missingSwitches(
      p,
      list,
      conditions.map((condition) => ({ title: '', condition })),
      new Map(),
    ).map((f) => f.title)
  assert.deepEqual(missing(), ['격자 켜기·끄기', '게임 소리 켜기·끄기와 설정 유지'])
  assert.deepEqual(missing('격자를 켜고 끈다', '게임 소리를 켜고 끌 수 있다'), ['게임 소리 설정 유지'])
  assert.deepEqual(missing('격자를 켜고 끈다', '소리 설정을 토글하면 저장되어 유지된다'), [])
  // A sentence that only mentions a sound does not describe its switch.
  assert.ok(missing('봉지를 뜯으면 소리가 난다').includes('게임 소리 켜기·끄기와 설정 유지'))
})
test('switches · one the analysis passed over becomes a condition with its code', async (t) => {
  const { p, list } = await sample(t)
  const input = { ...inventory(p), kept: list }
  const node = { tag: 'button', key: '#sound', label: '게임 소리 끄기', box: [0, 0, 90, 30] }
  const meta = { w: 400, h: 700, at: 1, title: '첫 화면', state: '', nodes: [node] }
  const view = { base: p.screens[0], ref: 'V1', meta, steps: [] }
  adopt(
    p,
    { views: [view], traces: [], runs: 1, issues: [] },
    input,
    { scenes: [], features: [] },
    'codex',
  )
  const f = p.features.find((x) => x.title === '게임 소리 켜기·끄기와 설정 유지')
  assert.equal(f.screen, p.screens[0].id)
  assert.equal(f.implementation.file, 'sound.js')
  assert.ok(f.implementation.start <= 5 && f.implementation.end >= 10)
  const row = reportFor(p).rows.find((r) => r.id === f.id)
  assert.ok(row.implemented && !row.verified)
})
