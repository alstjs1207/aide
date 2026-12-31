// What a proposed change looks like once it is made. The files of the proposal are laid over the
// project in memory and the page runs from there, so nothing is written before the user applies it.
import { builtFile, buildModule, prepareModules } from './compiler.mjs'
import { hash } from './analyze.mjs'
import { picture, revision } from './automation.mjs'
import { selectionBox } from './layout.mjs'

export async function overlayFor(p, changes) {
  const files = new Map(changes.map((c) => [c.file, c.after]))
  if (!builtFile(p.root, 'index.html')) await prepareModules(p, revision(p))
  if (!builtFile(p.root, 'index.html')) return { files }
  const known = { ...p.scan.files }
  for (const file of files.keys()) known[file] ??= { type: 'code' }
  return { files, output: await buildModule(p.root, { ...p.scan, files: known }, files) }
}

const area = ([, , w, h]) => w * h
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
    .filter(([old, n]) => [2, 3].some((i) => Math.abs(old.box[i] - n.box[i]) > 2))
    .map(([, n]) => n)
  const list = fresh.length ? fresh : resized
  return list.filter(
    (n) => !list.some((m) => m !== n && holds(n.box, m.box) && area(m.box) < area(n.box)),
  )
}
export const boxesOf = (nodes, pic) =>
  nodes
    .map((n) => n.box.map((v, i) => v / (i % 2 ? pic.h : pic.w)))
    .filter(selectionBox)
    .slice(0, 8)

const steps = (list) =>
  (list || []).filter((s) => s.key && s.label).map(({ key, label }) => ({ type: 'click', key, label }))
// The state a result shows in: the page as it opens, what the checks of this change press, and
// the element the user picked, since a menu shows its items only once it is open.
function waysTo(f, page, checks) {
  const near = f.layout?.near
  const ways = [
    [],
    ...(checks || []).filter((c) => c.id === f.id || !c.resolved).map((c) => steps(c.test?.steps)),
    near?.tag === 'button' ? steps([near]) : [],
  ]
  return [...new Map(ways.map((w) => [JSON.stringify(w), w])).values()].slice(0, 4)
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
    throw Error('변경안의 코드를 빌드하지 못했어요. 변경안을 검토하거나 다시 요청해 주세요.')
  }
  const other = { ...p, draft }
  const [old, changed] = applied ? [other, p] : [p, other]
  const entry = page.steps || []
  let first
  for (const way of waysTo(f, page, checks)) {
    const path = [...entry, ...way]
    const [now, next] = await Promise.all([
      preview.probe(old, base, path, signal).catch(() => null),
      preview.probe(changed, base, path, signal).catch(() => null),
    ])
    if (signal?.aborted) throw Error('요청을 중지했어요.')
    if (!next) {
      if (!first) throw Error('변경안을 적용한 화면이 열리지 않아요. 변경안을 검토해 주세요.')
      continue
    }
    const pic = picture(next, 'draft-' + hash(JSON.stringify([changes, path])))
    const boxes = boxesOf(differences((now || first?.pic || page.pic).nodes, next.nodes), pic)
    const found = { draft, screen: page.id, steps: path, pressed: way.map((s) => s.label), pic, boxes }
    first ??= found
    if (boxes.length) return found
  }
  return first
}
