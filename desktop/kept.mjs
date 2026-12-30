import { lastLine } from './limits.mjs'
import { hash, readText } from './analyze.mjs'
import { secret, sourceFiles } from './discovery.mjs'
import { canonical } from './planned.mjs'

// An analysis that picks features on its own tends to pass over small ones, such as a sound
// switch and the choice it remembers. The source says which exist: a control with an on and an
// off name, and a value written to the browser's storage. The list goes to the analysis, and a
// switch that still has no condition afterwards gets one.
const write =
  /\b(?:window\.)?((?:local|session)Storage|\w*[sS]torage)\s*\??\.\s*setItem\s*\(\s*([^,\n]{1,120}),/
const read = /[sS]torage\s*\??\.\s*getItem\s*\(\s*([^)\n]{1,120})\)/g
const pair = /(["'`])([^"'`\n]{1,30}?)\s?(켜기|끄기)\1/g
const english = /(["'`])(?:turn|switch)\s(on|off)\s(?:the\s)?([a-z ]{2,30})\1/gi
const kept =
  /저장|유지|기억|보존|새로고침|다시\s?(?:열|켜|실행|방문|접속)|최고|remember|persist|reload|keep/i
const switched = /켜|끄|켬|끔|음소거|토글|전환|on\s?\/\s?off|\bon\b|\boff\b|mute|toggle/i
const lineOf = (text, index) => text.slice(0, index).split('\n').length

export function keptValues(p) {
  const found = []
  for (const file of sourceFiles(p)) {
    let text
    try {
      text = readText(p.root, file)
      if (hash(text) !== p.scan.files[file].hash) continue
    } catch {
      continue
    }
    const lines = text.split(/\r?\n/)
    const restored = new Set([...text.matchAll(read)].map((m) => m[1].trim()))
    const writes = lines.flatMap((code, i) => {
      const m = code.length <= 500 && write.exec(code)
      return m ? [{ line: i + 1, key: m[2].trim(), restored: restored.has(m[2].trim()) }] : []
    })
    const switches = new Map()
    const add = (name, state, line) => {
      if (secret.test(name)) return
      const item = switches.get(canonical(name)) || { name, states: new Set(), line }
      item.states.add(state)
      switches.set(canonical(name), item)
    }
    for (const m of text.matchAll(pair)) add(m[2].trim(), m[3] === '켜기', lineOf(text, m.index))
    for (const m of text.matchAll(english))
      add(m[3].trim(), m[2].toLowerCase() === 'on', lineOf(text, m.index))
    const pairs = [...switches.values()].filter((s) => s.states.size === 2)
    for (const s of pairs) {
      // The value a switch remembers is written close to where its name changes.
      const near = writes
        .filter((w) => Math.abs(w.line - s.line) < 50)
        .sort((a, b) => Math.abs(a.line - s.line) - Math.abs(b.line - s.line))[0]
      if (near) near.taken = true
      found.push({ file, line: s.line, name: s.name, ...(near && { saved: near }) })
    }
    for (const w of writes) if (!w.taken) found.push({ file, line: w.line, saved: w })
  }
  return found.slice(0, 40)
}
// What the analysis reads: where each one is, never a stored value.
export const keptRequest = (list) =>
  list.map(({ file, line, name, saved }) => ({
    file,
    line,
    ...(name && { onOff: name }),
    ...(saved && { savedAt: saved.line, restored: saved.restored }),
  }))
// Switches the conditions do not mention, as conditions of their own. A value saved without a
// switch has no name a user would know, so it stays a hint for the analysis.
export function missingSwitches(p, list, features, ranges) {
  const said = features.map((f) => f.title + ' ' + f.condition)
  return list.flatMap((item) => {
    if (!item.name) return []
    const word = canonical(item.name.split(/\s+/).at(-1))
    const about = said.filter(
      (text) =>
        canonical(text).includes(word) ||
        (/소리|음|sound/i.test(item.name) && /음소거|mute/i.test(text)),
    )
    const toggles = about.some((text) => switched.test(text))
    const remembers = !item.saved?.restored || about.some((text) => kept.test(text))
    if (toggles && remembers) return []
    const start = Math.max(1, Math.min(item.line, item.saved?.line || item.line) - 1)
    const end = Math.max(item.line, item.saved?.line || item.line) + 1
    const { hash: digest } = p.scan.files[item.file]
    const total = readText(p.root, item.file).split(/\r?\n/).length
    const ref = 'SK' + (ranges.size + 1)
    ranges.set(ref, { file: item.file, start, end: Math.min(end, lastLine(start), total), digest })
    const both = item.name + ' 켜기·끄기'
    const keeps = item.saved?.restored
    const title = toggles ? item.name + ' 설정 유지' : both + (keeps ? '와 설정 유지' : '')
    const change = both + '를 누르면 상태와 버튼 이름이 바뀐다.'
    const keep = '마지막으로 고른 상태를 저장해 다시 열어도 유지한다.'
    return [
      {
        title,
        condition: toggles ? item.name + ': ' + keep : change + (keeps ? ' ' + keep : ''),
        check:
          both +
          '를 누르고 상태가 바뀌는지 확인합니다.' +
          (keeps ? ' 다시 열어 같은 상태인지 봅니다.' : ''),
        reason:
          '소스에서 켜고 끄는 조작' +
          (keeps ? '과 저장한 값을 다시 읽는 코드를' : '을') +
          ' 찾았습니다.',
        name: item.name,
        evidence: ref,
        support: 'direct',
        screen: '',
        target: '',
        trace: '',
        expect: [],
        missingUI: '',
      },
    ]
  })
}
