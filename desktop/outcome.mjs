// What a proposed change looks like once it is made. The files of the proposal are laid over the
// project in memory and the page runs from there, so nothing is written before the user applies it.
import { builtFile, buildModule, prepareModules } from './compiler.mjs'
import { hash } from './analyze.mjs'
import { picture, revision } from './automation.mjs'
import { selectionBox } from './layout.mjs'
import { elementsOf, heightOf, placeOf } from './targets.mjs'
import { recordedEntry, testSteps } from './chat-steps.mjs'

export async function overlayFor(p, changes) {
  const files = new Map(changes.map((c) => [c.file, c.after]))
  if (!builtFile(p.root, 'index.html')) await prepareModules(p, revision(p))
  if (!builtFile(p.root, 'index.html')) return { files }
  const known = { ...p.scan.files }
  for (const file of files.keys()) known[file] ??= { type: 'code' }
  return { files, output: await buildModule(p.root, { ...p.scan, files: known }, files) }
}

const area = ([, , w, h]) => w * h
const extent = (n) => n.whole || n.box
const holds = ([x, y, w, h], [a, b, c, d]) =>
  a >= x - 1 && b >= y - 1 && a + c <= x + w + 1 && b + d <= y + h + 1
const sign = (n) => JSON.stringify([n.tag, n.key, n.label, n.more, n.pressed])
// The elements that are new, say something else or have another size, without the containers
// that differ only because of what is in them.
export function differences(before = [], after = []) {
  const known = Map.groupBy(before, sign)
  const fresh = []
  const kept = []
  for (const n of after) {
    const old = known.get(sign(n))?.shift()
    if (old) kept.push([old, n])
    else fresh.push(n)
  }
  const resized = kept
    .filter(([old, n]) => [2, 3].some((i) => Math.abs(extent(old)[i] - extent(n)[i]) > 2))
    .map(([, n]) => n)
  const list = fresh.length ? fresh : resized
  return list.filter(
    (n) =>
      !list.some((m) => m !== n && holds(extent(n), extent(m)) && area(extent(m)) < area(extent(n))),
  )
}
export const boxesOf = (nodes, pic) =>
  nodes
    .map((n) => placeOf(n, pic))
    .filter((box) => selectionBox(box, heightOf(pic)))
    .slice(0, 8)
// Where two pictures of a page differ. One kept by an earlier version ends with the first view, so
// nothing further down can be compared with it.
export function changedBoxes(before, pic) {
  const first = ({ whole, ...n }) => n
  const [old, now] = before?.complete
    ? [elementsOf(before), elementsOf(pic)]
    : [before?.nodes, pic.nodes.map(first)]
  return boxesOf(differences(old, now), pic)
}

// Start with the current change's checks and the state the user opened in Run.
function waysTo(p, f, page, checks) {
  const near = f.layout?.near
  const entry = recordedEntry(page)
  const scenarios = (checks || [])
    .filter(
      (c) =>
        !c.regress &&
        (c.id === f.id || !c.resolved) &&
        c.test?.steps?.length &&
        !p.features.some((condition) => condition.id === c.id && condition.screen !== page.id),
    )
    .map((c) => testSteps(c.test))
  if (near?.tag === 'button') scenarios.push([{ type: 'click', key: near.key, label: near.label }])
  const ways = [
    ...scenarios.map((steps) => [...entry, ...steps]),
    ...(entry.length ? [entry] : []),
    ...(!page.scene && !page.auto && entry.length ? scenarios : []),
    ...(!page.scene && !page.auto ? [[]] : []),
  ]
  // Keep the base and the user's entry among candidates even with many new conditions.
  const unique = [...new Map(ways.map((w) => [JSON.stringify(w), w])).values()]
  return unique.length <= 6 ? unique : [...unique.slice(0, 3), ...unique.slice(-3)]
}

// With `applied` the project already holds the change and the overlay is what was there before.
export async function outcomeOf(p, f, changes, { preview, checks, applied, signal }) {
  const page = p.screens.find((s) => s.id === f.screen)
  if (p.origin) throw Error('서버 주소로 연결한 화면은 적용한 뒤에 바뀐 모습을 볼 수 있어요.')
  if (p.offline || p.codeOnly || !page?.pic || page.kind !== 'html')
    throw Error('현재 화면을 먼저 불러와야 변경안 화면을 그릴 수 있어요.')
  if (page.scene && !Array.isArray(page.steps)) throw Error('실행에서 장면을 다시 저장해 주세요.')
  const base = (page.auto && p.screens.find((s) => s.id === page.auto.base)) || page
  let draft
  try {
    draft = await overlayFor(
      p,
      applied
        ? changes.filter((c) => c.before !== null).map((c) => ({ ...c, after: c.before }))
        : changes,
    )
  } catch {
    throw Error('변경안의 코드를 빌드하지 못했어요. 다시 요청해 주세요.')
  }
  const other = { ...p, draft }
  const [old, changed] = applied ? [other, p] : [p, other]
  const tried = []
  const missing = new Set()
  let compared = true
  let first
  for (const path of waysTo(p, f, page, checks)) {
    const [now, next] = await Promise.all([
      preview.probe(old, base, path, signal).catch(() => null),
      preview.probe(changed, base, path, signal).catch(() => null),
    ])
    if (signal?.aborted) throw Error('요청을 중지했어요.')
    if (!next) continue
    if (!now) compared = false
    const pressed = path.map((s) => (s.type === 'input' ? s.label + ' 입력' : s.label || s.key))
    if (path.length) tried.push(pressed.join(' → '))
    for (const url of next.unavailable || []) missing.add(url)
    const pic = picture(next, 'draft-' + hash(JSON.stringify([changes, path])))
    const boxes = changedBoxes(now || first?.pic || page.pic, pic)
    const found = { draft, screen: page.id, steps: path, pressed, pic, boxes }
    first ??= found
    if (boxes.length) return found
  }
  if (!first) throw Error('변경안을 적용한 화면이 열리지 않아요. 다시 요청해 주세요.')
  return { ...first, tried, missing: [...missing], compared }
}

// Said in the chat after applying when the canvas looks the same, so nobody has to guess whether
// the code arrived. Only what was tried and what did not answer is stated as a fact.
export function unseenNote({ tried = [], missing = [] }) {
  return [
    '코드는 저장했지만 캔버스 화면에서는 달라진 요소를 찾지 못했어요.',
    tried.length
      ? '화면을 열고 ' + tried.map((t) => '‘' + t + '’').join(', ') + '까지 눌러 비교했어요.'
      : '화면을 처음 연 상태만 비교했어요.',
    missing.length
      ? '이 화면이 ' +
        missing.slice(0, 3).join(', ') +
        ' 응답을 받지 못해, 그 값으로 바뀌는 부분은 보이지 않아요.'
      : '캔버스는 로그인이나 계정 연결 없이 화면을 열어요. 연결한 뒤에 보이거나, 다른 조작이 필요하거나, 색만 바뀐 변경일 수 있어요.',
    '실제로 쓰는 환경에서 직접 확인해 주세요.',
  ].join(' ')
}
