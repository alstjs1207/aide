import { maxText, maxLines, maxQuote } from './limits.mjs'
import { builtInExample, lineRange, sourceEligible } from './condition-rules.mjs'
import {
  hash,
  needsRecheck,
  pinStands,
  printOf,
  readText,
  record,
  resultStands,
  scopeOf,
} from './analyze.mjs'
import { renderedBox } from './layout.mjs'
import { elementsOf, placeOf } from './targets.mjs'
import { sizes, summarize, hasResult, unfinished } from './progress.mjs'

const rangeOf = (lines, start, end) => {
  if (!lineRange({ start, end }) || end > lines.length)
    throw Error('실제 파일에서 연속된 1~' + maxLines + '줄을 선택하세요.')
  const quote = lines.slice(start - 1, end).join('\n')
  if (quote.length > maxQuote) throw Error('선택한 코드가 너무 길어요. 범위를 줄이세요.')
  return quote
}
// Only a reviewed excerpt, never a filename, a plan, a test file or a CLI verdict.
function substantive(quote) {
  const body = quote
    .replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((l) => !/^\s*(?:\/\/|# |--|[*]|<!--|\/[*]|(?:TODO|FIXME)\b)/i.test(l))
    .join('')
    .trim()
  return (
    /[\p{L}$_]/u.test(body) &&
    !/^(?:pass|return|throw (?:new )?Error\(['"](?:TODO|Not implemented)['"]\))[; ]*$/i.test(body)
  )
}
export function sourceRange(p, { file, start, end, digest }) {
  if (!sourceEligible(p.scan, file))
    throw Error('분석된 구현 파일을 선택하세요. 문서·테스트·설정 파일은 제외됩니다.')
  const text = readText(p.root, file)
  const current = hash(text)
  if (current !== p.scan.files[file].hash || (digest && digest !== current))
    throw Error('코드가 달라졌어요. 변경 사항을 분석한 뒤 다시 확인하세요.')
  const lines = text.split(/\r?\n/)
  const quote = rangeOf(lines, start, end)
  return { file, start, end, digest: current, quote, total: lines.length, valid: substantive(quote) }
}
export function citationFor(p, citation, method) {
  if (
    !citation?.file ||
    !citation.quote?.trim() ||
    citation.quote.length > maxQuote ||
    !sourceEligible(p.scan, citation.file)
  )
    return
  try {
    const file = citation.file,
      text = readText(p.root, file).replaceAll('\r\n', '\n')
    const quote = citation.quote.replaceAll('\r\n', '\n').trim()
    const i = text.indexOf(quote)
    if (i < 0 || i !== text.lastIndexOf(quote) || !substantive(quote)) return
    const start = text.slice(0, i).split('\n').length,
      end = start + quote.split('\n').length - 1
    const range = sourceRange(p, { file, start, end })
    if (range.valid)
      return {
        file,
        start,
        end,
        digest: range.digest,
        method,
        note: citation.reason?.trim().slice(0, maxText.note) || '',
      }
  } catch {
    /* Files may move while a proposal is being prepared. */
  }
}
export function pin(p, f, values) {
  f.implementation = {
    ...values,
    ...(values.kind === 'code' && { print: printOf(p, values) }),
    at: Date.now(),
    version: values.version ?? f.version + 1,
    scope: scopeOf(p, f),
  }
  return f.implementation
}
export function recordImplementation(p, f, a) {
  if (builtInExample(p, f)) throw Error('예제는 실행 검사와 예제 코드로 판정합니다.')
  const note = String(a.note || '')
    .trim()
    .slice(0, maxText.note)
  if (a.kind !== 'clear' && !note) throw Error('판단 이유를 남겨 주세요.')
  if (a.kind === 'clear') {
    if (!f.implementation) throw Error('해제할 근거가 없어요.')
    delete f.implementation
    record(p, f, '구현 근거 해제')
    return
  }
  if (!['code', 'missing'].includes(a.kind)) throw Error('근거 유형을 확인하세요.')
  const values = { kind: a.kind, note, method: '직접 확인' }
  if (a.kind === 'code') {
    const { file, start, end, digest, valid } = sourceRange(p, a)
    if (!valid || digest !== a.digest) throw Error('화면에서 검토한 실제 구현 줄을 지정하세요.')
    if (!f.files.includes(file)) f.files.push(file)
    Object.assign(values, { file, start, end, digest, method: '직접 확인한 코드' })
  }
  if (a.kind === 'missing' || !f.proof?.files?.includes(a.file)) needsRecheck(f, { passOnly: true })
  if (a.kind === 'missing') f.status = unfinished(f) ? f.status : 'build'
  else if (!hasResult(f)) f.status = 'check'
  const evidence = pin(p, f, values)
  record(p, f, a.kind === 'code' ? '구현 코드 연결' : '미구현 확인', { note, evidence: { ...evidence } })
}

// Presence of a newly rendered target is narrower than a successful interaction.
export function observedControl(p, f, page, box) {
  if (!box || !page.pic?.at || page.outdated || page.error || !f.layout) return
  const node = elementsOf(page.pic).find((n) => placeOf(n, page.pic).every((v, i) => v === box[i]))
  if (!node || !['button', 'a', 'input', 'select', 'textarea'].includes(node.tag)) return
  return pin(p, f, {
    kind: 'control',
    method: '적용 후 실행 화면',
    screen: page.id,
    box,
    tag: node.tag,
    label: node.label,
    key: node.key,
    src: page.pic.src,
    observed: page.pic.at,
    note: '적용 전에는 없던 요소가 지정한 위치에 나타났어요. 클릭 결과는 별도 확인이 필요합니다.',
  })
}
function controlCurrent(p, f, pin) {
  const s = p.screens.find((s) => s.id === pin.screen)
  if (!s?.pic || s.outdated || s.error) return false
  const found = renderedBox({ ...f, box: pin.box }, s.pic)
  return (
    !!found &&
    elementsOf(s.pic).some(
      (n) =>
        n.tag === pin.tag &&
        n.key === pin.key &&
        n.label === pin.label &&
        placeOf(n, s.pic).every((v, i) => v === found[i]),
    )
  )
}
export function judgment(p, f) {
  const scope = scopeOf(p, f)
  const pin = f.implementation,
    proof = f.proof
  const tested = resultStands(p, f, scope)
  const activePin =
    !!pin &&
    Number.isInteger(pin.version) &&
    pin.version <= f.version &&
    !!pin.note &&
    pinStands(pin, scope) &&
    ((pin.kind === 'code' &&
      sourceEligible(p.scan, pin.file) &&
      f.files.includes(pin.file) &&
      p.scan.files[pin.file].hash === pin.digest &&
      lineRange(pin)) ||
      (pin.kind === 'control' && controlCurrent(p, f, pin)) ||
      pin.kind === 'missing')
  let state = 'unknown',
    reason = '채택한 조건이지만 아직 확인한 구현 코드나 동작 기록이 없어요.'
  if (p.offline) reason = '프로젝트 폴더를 열 수 없어 이전 기록을 집계에서 보류했습니다.'
  else if (tested && proof.pass) {
    state = 'verified'
    reason = proof.method + ' 통과 · ' + proof.note
  } else if (tested && !proof.pass) {
    state = 'failed'
    reason = '마지막 동작 확인이 실패했어요. 수정 후 다시 확인하세요.'
  } else if (activePin) {
    state = pin.kind === 'missing' ? 'missing' : 'implemented'
    reason = pin.note
  } else if (proof || pin || f.status === 'stale') {
    reason = '이전 근거가 현재 조건·파일 또는 실행 화면과 일치하지 않아요. 다시 확인하세요.'
  } else if (f.suggestion) {
    reason = '코드 후보가 있습니다. 조건에 해당하는지 확인한 뒤 연결하세요.'
  }
  const old = !tested && !activePin && (pin?.scope || proof?.scope)
  const changes =
    old && !old.all
      ? [...new Set([...Object.keys(old.hashes), ...Object.keys(scope.hashes)])].filter(
          (k) => old.hashes[k] !== scope.hashes[k],
        )
      : []
  return {
    id: f.id,
    scope: scope.key,
    state,
    weight: sizes.includes(f.size) ? f.size : 1,
    reason,
    implemented: ['implemented', 'verified'].includes(state),
    verified: state === 'verified',
    unknown: state === 'unknown',
    activePin: activePin && !p.offline,
    tested: tested && !p.offline,
    changes,
  }
}
export function reportFor(p) {
  const rows = [...new Map(p.features.map((f) => [f.id, f])).values()].map((f) => judgment(p, f))
  return summarize(rows)
}
