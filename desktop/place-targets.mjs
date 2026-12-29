// Shared with the renderer, so nothing here may touch the disk.
export const noteSection = (note) => (note.sources ? '운영 정책' : '서비스 기획')

// A capture is replaced whenever the code changes. Find the same element again by its name.
export function locateElement(page, to) {
  const nodes = page?.pic?.nodes || []
  const only = (test) => {
    const hits = nodes.flatMap((n, i) => (test(n) ? [i] : []))
    return hits.length === 1 ? hits[0] : -1
  }
  const exact = nodes.findIndex((n) => n.key === to.key && n.label === to.name)
  if (exact >= 0) return exact
  const byId = to.key?.startsWith('#') ? only((n) => n.key === to.key) : -1
  return byId >= 0 ? byId : only((n) => n.label === to.name)
}

// Where a link leads, in the words of the menus. Null when the place is gone.
export function trailOf(p, to) {
  const page = (id) => p.screens.find((s) => s.id === id)
  const f = (id) => p.features.find((v) => v.id === id)
  switch (to?.kind) {
    case 'condition':
      return f(to.id) && '캔버스 › ' + (page(f(to.id).screen)?.title || '화면') + ' › ' + f(to.id).title
    case 'spec':
      return f(to.id) && '기획·정책 › 기능 명세 › ' + f(to.id).title
    case 'goal':
      return to.id ? f(to.id) && '마일스톤 › ' + f(to.id).title : '마일스톤'
    case 'conditions':
      return to.ids.some(f) ? '완료 조건' : null
    case 'screen':
      return page(to.id) && '캔버스 › ' + page(to.id).title
    case 'element':
      return page(to.id) && '캔버스 › ' + page(to.id).title + ' › ' + to.name
    case 'map':
      return to.id
        ? page(to.id) && '기능 맵 › ' + page(to.id).title + (to.name ? ' › ' + to.name : '')
        : '기능 맵'
    case 'note': {
      const note = p.screenPlans?.find((n) => n.id === to.id)
      return note && '기획·정책 › ' + noteSection(note) + ' › ' + note.title
    }
    case 'document':
      return '기획·정책 › ' + to.section + ' › ' + to.name
    case 'file':
      return Object.hasOwn(p.scan.files, to.file) ? '소스 › ' + to.file : null
  }
  return null
}

export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
export function conditions(p, first, last, kind = 'condition') {
  if (first < 1 || last < first || last > p.features.length || last - first > 60) return null
  const ids = p.features.slice(first - 1, last).map((f) => f.id)
  return ids.length === 1 ? { kind, id: ids[0] } : { kind: 'conditions', ids }
}
export function nameOf(p, to) {
  if (to.name) return to.name
  if (to.kind === 'conditions') return '완료 조건 ' + to.ids.length + '개'
  if (to.kind === 'file') return to.file
  if (['condition', 'spec', 'goal'].includes(to.kind) && to.id)
    return p.features.find((f) => f.id === to.id)?.title
  if (to.kind === 'note') return p.screenPlans?.find((n) => n.id === to.id)?.title
  if (to.id) return p.screens.find((s) => s.id === to.id)?.title
  return to.kind === 'map' ? '기능 맵' : '마일스톤'
}

// Not every reply carries marks, and older ones have none. A condition number written as such
// and an exact name are certain enough to link. Anything ambiguous stays ordinary text.
const counted =
  /^\s*(?:째|만|씩|이상|이하|연속|반복|더|정도|클릭|탭|터치|누르|눌|시도|실행|확인(?:했|하면)|검사(?:했|하면))/
const topic = /조건|기획|항목|명세/
export function findPlaces(p, text, known = []) {
  const places = [...known]
  const free = (start, end) => !places.some((v) => start < v.end && end > v.start)
  const add = (start, end, to) => {
    if (to && places.length < 12 && free(start, end) && !places.some((v) => same(v.to, to)))
      places.push({ start, end, to })
  }
  for (const m of text.matchAll(
    /(?<![\d.])(\d{1,3})\s*번?\s*[~∼–-]\s*(\d{1,3})\s*번|(?<![\d.~∼–-])(\d{1,3})\s*번/g,
  )) {
    const end = m.index + m[0].length
    if (counted.test(text.slice(end))) continue
    const before = text
      .slice(0, m.index)
      .split(/[.!?\n]/)
      .at(-1)
    const after = text.slice(end).split(/[.!?\n]/)[0]
    if (m[1]) {
      if (topic.test(before + after)) add(m.index, end, conditions(p, +m[1], +m[2]))
    } else if (
      /(?:조건|항목|명세)(?:은|는|의)?\s*$/.test(before) ||
      /^\s*(?:완료\s*)?(?:조건|항목|명세)/.test(after)
    )
      add(m.index, end, conditions(p, +m[3], +m[3]))
  }
  const only = (list) => (list.length === 1 ? list[0] : null)
  const screenNamed = (name) => only(p.screens.filter((s) => s.title === name))
  // In quotes: a visible element first, then a condition, a screen or a saved plan.
  for (const m of text.matchAll(/[‘“「『'"]([^‘’“”「」『』'"\n]{2,90})[’”」』'"]/g)) {
    const name = m[1].trim()
    const start = m.index + 1
    const current = p.screens.find((s) => s.id === p.selected)
    const holding = p.screens.flatMap((s) =>
      (s.pic?.nodes || []).filter((n) => n.label === name).map((n) => ({ s, n })),
    )
    const hit = only(holding.filter((h) => h.s === current)) || only(holding)
    const f = only(p.features.filter((v) => v.title === name))
    const s = screenNamed(name)
    const note = only((p.screenPlans || []).filter((v) => v.title === name))
    add(
      start,
      start + m[1].length,
      hit
        ? { kind: 'element', id: hit.s.id, key: hit.n.key, name: hit.n.label }
        : f
          ? { kind: 'condition', id: f.id }
          : s
            ? { kind: 'screen', id: s.id }
            : note && { kind: 'note', id: note.id },
    )
  }
  const names = [
    ...p.features
      .filter((f) => f.title?.length >= 6 && f.title.includes(' '))
      .map((f) => [f.title, () => only(p.features.filter((v) => v.title === f.title)), 'condition']),
    ...p.screens
      .filter((s) => s.title)
      .map((s) => [
        s.title.endsWith('화면') ? s.title : s.title + ' 화면',
        () => screenNamed(s.title),
        'screen',
      ]),
  ].sort((a, b) => b[0].length - a[0].length)
  for (const [name, find, kind] of names) {
    const start = text.indexOf(name)
    if (start < 0 || /[\p{L}\p{N}]/u.test(text[start - 1] || '')) continue
    const row = find()
    if (row) add(start, start + name.length, { kind, id: row.id })
  }
  return places.sort((a, b) => a.start - b.start)
}
