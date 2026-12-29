// Places an answer can point at: the canvas, a condition, a plan or policy, the maps, a source
// file. The assistant wraps words of its reply in a mark such as [[C41|최고 점수 표시]]. The app
// checks each mark against the project, keeps only what exists, and stores a stable identity,
// so a link still leads to the same place after the numbers shift.
import { cleanObservation } from './portable.mjs'
import { conditions, findPlaces, nameOf, noteSection, same } from './place-targets.mjs'

const sections = [
  ['planning', '서비스 기획'],
  ['features', '기능 명세'],
  ['policies', '운영 정책'],
  ['proposals', '운영 정책'],
  ['decisions', '의사결정 이력'],
]
export const documentList = (documents) =>
  sections.flatMap(([group, section]) =>
    (documents?.[group] || []).map(({ file, title }) => ({ file, title, section })),
  )

const typed = ['input', 'textarea', 'select', 'form']
// What the assistant may point at, by number. Conditions are numbered in the order of the project.
export function placeContext(p, { docs = [], recent = [] } = {}, numbered = false) {
  let room = 400
  const current = p.screens.find((s) => s.id === p.selected)
  const listed = new Map()
  for (const page of [current, ...p.screens.filter((s) => s !== current)].filter(Boolean)) {
    const nodes = (page.pic?.nodes || [])
      .map((n, i) => [i + 1, n])
      .filter(([, n]) => n.label && !typed.includes(n.tag))
      .slice(0, Math.min(room, page === current ? 80 : 30))
    room -= nodes.length
    listed.set(
      page,
      nodes.map(([i, n]) => [i, String(n.key ?? '').slice(0, 80), n.label.slice(0, 80)]),
    )
  }
  // A policy read from code that has changed since is offered as a place only, never as a current rule.
  const isCurrent = ({ sources }) =>
    !sources || (sources.length > 0 && sources.every((r) => p.scan.files[r.file]?.hash === r.digest))
  const notes = (p.screenPlans || [])
    .map((note, i) => [isCurrent(note), [i + 1, noteSection(note), note.screen, note.title]])
    .slice(0, 160)
  const outdated = notes.filter(([ok]) => !ok).map(([, row]) => row)
  const numbers = recent.map((id) => p.features.findIndex((f) => f.id === id) + 1).filter(Boolean)
  return cleanObservation({
    screens: p.screens.slice(0, 60).map((page, i) => ({
      number: i + 1,
      title: page.title,
      ...(page === current && { current: true }),
      elements: listed.get(page),
    })),
    ...(numbered && { conditions: p.features.map((f, i) => [i + 1, f.title]) }),
    notes: notes.filter(([ok]) => ok).map(([, row]) => row),
    ...(outdated.length && { notesToRecheck: outdated }),
    documents: docs.map((d, i) => [i + 1, d.section, d.title]),
    ...(numbers.length && { recentlyImplemented: numbers }),
  })
}

export const placeGuide =
  'reply에서 앱 안에서 열어 볼 수 있는 곳을 말할 때는 그 표현을 [[기호|문장에 보일 말]]로 감싸세요. 앱이 누르면 이동하는 위치 링크로 바꿉니다. 기호의 종류: C번호 완료 조건(캔버스와 기획 탭), S번호 캔버스 화면, S번호.요소번호 화면 안의 버튼·문구 하나, N번호 저장된 기획·정책(places.notes, places.notesToRecheck), D번호 프로젝트 문서(places.documents), P번호 기획·정책 메뉴의 기능 명세에 있는 완료 조건, M 기능 맵 전체, M번호 기능 맵의 해당 화면, M번호.요소번호 기능 맵의 해당 동작, T 마일스톤 전체, T번호 마일스톤에서 해당 완료 조건이 속한 목표, F:상대경로 소스 파일. 완료 조건 번호는 targets.number 또는 places.conditions, 화면과 요소 번호는 places.screens에 있는 것만 쓰고 지어내지 마세요. 완료 조건 여러 개는 C41~46이나 C3,5,9처럼 묶을 수 있고, 앱이 제목 목록으로 펼칩니다. places.notesToRecheck는 근거 코드가 바뀌어 다시 확인해야 하는 정책입니다. 묻는 주제와 가장 가까우면 이 위치를 안내하되 재확인이 필요하다고 밝히고, 그 내용을 현재 규칙으로 단정하지 마세요. 예: [[S2.5|최고 점수]]는 [[S2|고양이 선택 화면]]에서 볼 수 있고, 기준은 [[C41~46|완료 조건 6개]]에 있어요. ' +
  '어디에 있는지 묻는 질문에는 사용자가 물은 종류에 맞는 위치를 반드시 넣으세요. 화면에서 보이는 곳은 S, 기획·정책은 N·D·P, 기능 맵은 M, 완료 조건은 C입니다. 방금 만든 기능은 places.recentlyImplemented의 완료 조건과 그 결과가 보이는 화면 요소로 안내하세요. 다른 답변에도 관련 위치가 있으면 가장 구체적인 위치를 넣고, 같은 위치는 한 번만 표시하세요. 설명하는 답변은 1~4개면 충분하지만, 남은 조건이나 정책처럼 여러 항목을 나열할 때는 개수와 관계없이 나열한 항목을 빠짐없이 표시하세요. 41번처럼 번호만 적거나 메뉴 이름만 알려 주지 마세요. 문장에 보일 말은 짧은 이름으로 쓰고 기호나 내부 번호를 넣지 마세요. 소스 파일은 코드 위치를 물었을 때만 표시합니다. 관련 위치가 없으면 표시하지 말고, reply가 아닌 필드에는 이 표시를 쓰지 마세요.'

function targetOf(p, docs, type, ref) {
  if (type === 'F') {
    const file = ref.replace(/^:/, '').trim()
    return Object.hasOwn(p.scan?.files || {}, file) && p.scan.files[file].type !== 'asset'
      ? { kind: 'file', file }
      : null
  }
  if (!ref) return type === 'M' ? { kind: 'map' } : type === 'T' ? { kind: 'goal' } : null
  // Conditions that are not next to each other: C3,5,9~11
  if (type === 'C' && ref.includes(',')) {
    const parts = ref.split(',').map((part) => targetOf(p, docs, 'C', part.trim().replace(/^C/, '')))
    const ids = [...new Set(parts.flatMap((to) => to?.ids || (to?.id ? [to.id] : [])))]
    return ids.length > 1
      ? { kind: 'conditions', ids }
      : ids.length
        ? { kind: 'condition', id: ids[0] }
        : null
  }
  const range = /^(\d+)(?:\s*[~∼–-]\s*C?(\d+))?$/.exec(ref)
  const pair = /^(\d+)\.(\d+)$/.exec(ref)
  if (type === 'S' || type === 'M') {
    const kind = type === 'M' ? 'map' : 'screen'
    const page = p.screens[(pair || range)?.[1] - 1]
    if (!page) return null
    const node = pair && page.pic?.nodes?.[pair[2] - 1]
    if (!node?.label) return { kind, id: page.id }
    const element = { key: node.key, name: node.label }
    return type === 'M'
      ? { kind, id: page.id, ...element }
      : { kind: 'element', id: page.id, ...element }
  }
  if (!range) return null
  const [first, last] = [Number(range[1]), Number(range[2] || range[1])]
  if (type === 'N')
    return p.screenPlans?.[first - 1] ? { kind: 'note', id: p.screenPlans[first - 1].id } : null
  if (type === 'D') {
    const doc = docs[first - 1]
    return doc ? { kind: 'document', file: doc.file, section: doc.section, name: doc.title } : null
  }
  return conditions(p, first, last, { C: 'condition', P: 'spec', T: 'goal' }[type])
}
const mark = /\[\[([CSNDPMTF])([^\]|[]*)(?:\|([^\][]*))?\]\]/g
// A reply cut at the length limit can end inside a mark.
const torn = /\[\[[CSNDPMTF][^\]]*\]?$/
export const withoutMarks = (text) =>
  typeof text === 'string' ? text.replace(mark, (_, a, b, label) => label || '').replace(torn, '') : text

export function readPlaces(p, reply, docs = []) {
  let text = ''
  let at = 0
  const places = []
  const source = String(reply ?? '')
    .trim()
    .replace(torn, '')
  for (const m of source.matchAll(mark)) {
    text += source.slice(at, m.index)
    at = m.index + m[0].length
    const to = targetOf(p, docs, m[1], m[2].trim())
    const label = (m[3]?.trim() || (to && nameOf(p, to)) || '').slice(0, 200)
    if (to && label && !places.some((v) => same(v.to, to)))
      places.push({ start: text.length, end: text.length + label.length, to })
    text += label
  }
  text += source.slice(at)
  return { text, places: findPlaces(p, text, places) }
}
