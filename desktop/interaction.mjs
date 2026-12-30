import { pageLimits, patterns } from './limits.mjs'
import { hash, isTest, readText } from './analyze.mjs'
import { sourceEligible } from './condition-rules.mjs'

// Runs only inside a disposable, network-blocked local preview. Collect call sites,
// not arguments, storage keys/values or application objects. Page reports are untrusted.
export function traceInput() {
  const calls = []
  const pending = new Map()
  function record(kind, ms) {
    const active = window.event?.type
    if (
      ![
        'pointerdown',
        'pointermove',
        'pointerup',
        'change',
        'input',
        'click',
        'touchstart',
        'touchend',
        'touchmove',
      ].includes(active) ||
      calls.length >= 64
    )
      return
    const stack = String(new Error().stack)
      .split('\n')
      .slice(2, 11)
      .map((line) => line.slice(-512))
    const call = { kind, event: active, stack, ms: typeof ms === 'number' ? ms : undefined }
    calls.push(call)
    return call
  }
  function hook(obj, key, kind) {
    const old = obj[key]
    if (typeof old !== 'function') return
    obj[key] = function (...args) {
      const call = record(kind, kind === 'timer' ? args[1] : undefined)
      const result = Reflect.apply(old, this, args)
      if (kind === 'timer' && call) {
        call.start = performance.now()
        pending.set(result, call)
      }
      if (kind === 'clear' && pending.has(args[0])) {
        const timer = pending.get(args[0])
        timer.cancelled = performance.now() - timer.start < timer.ms
      }
      return result
    }
  }
  hook(window, 'setTimeout', 'timer')
  hook(window, 'clearTimeout', 'clear')
  hook(Storage.prototype, 'setItem', 'storage')
  hook(HTMLDialogElement.prototype, 'showModal', 'dialog')
  hook(Element.prototype, 'setAttribute', 'attribute')
  hook(Element.prototype, 'animate', 'animation')
  for (const key of ['add', 'remove', 'toggle']) hook(DOMTokenList.prototype, key, 'class')
  const descriptor = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent')
  Object.defineProperty(Node.prototype, 'textContent', {
    ...descriptor,
    set(value) {
      record('text')
      descriptor.set.call(this, value)
    },
  })
  window.__aideInputCalls = () => JSON.stringify(calls.filter((c) => !c.cancelled && c.kind !== 'clear'))
}

// Executed in an isolated world after playSteps verifies eligibility and identity.
// Commands and selectors are fixed; the renderer only supplies a saved node index.
export function observeTouch(el, point) {
  const state = () =>
    (document.body?.dataset.state || document.documentElement.dataset.state || '').slice(
      0,
      pageLimits.state,
    )
  const initial = state(),
    timeline = []
  const track = () => {
    if (start == null || timeline.length >= 12) return
    const value = state()
    if (value && value !== (timeline.at(-1)?.state || initial))
      timeline.push({ state: value, ms: Math.round(performance.now() - start) })
  }
  const observer = new MutationObserver(track)
  for (const root of [document.body, document.documentElement])
    observer.observe(root, { attributes: true, attributeFilter: ['data-state'] })
  const r = el.getBoundingClientRect()
  const x = point?.[0] ?? r.left + r.width / 2,
    y = point?.[1] ?? r.top + r.height / 2
  if (!el.contains(document.elementFromPoint(x, y))) throw Error('가려진 요소입니다.')
  const label = (n) =>
    (n.getAttribute('aria-label') || n.innerText || n.title || n.id || n.localName)
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, pageLimits.value)
  const visible = (n) =>
    n.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }) && !!n.getClientRects().length
  const outputs = () =>
    new Map(
      [
        ...document.querySelectorAll(
          'output,[role=status],[aria-live],h1,h2,h3,[id]:is(span,strong,p),[role=img][aria-label][id],[role=meter][id],[role=progressbar][id]',
        ),
      ]
        .slice(0, 100)
        .filter(visible)
        .map((n) => [
          n,
          (n.getAttribute('aria-label') || n.innerText || '').trim().slice(0, pageLimits.value),
        ]),
    )
  const numbers = () => {
    const values = {}
    for (const [element, text] of outputs()) {
      if (!element.id || !text) continue
      const match = text.match(/^([^\d]*?)(-?\d[\d,]*(?:\.\d+)?)([^\d]*)$/)
      if (!match) continue
      const key = '#' + element.id
      values[key] =
        key in values
          ? null
          : { name: match[1].trim(), text, number: Number(match[2].replaceAll(',', '')) }
    }
    return values
  }
  const baseline = numbers()
  const controls = [...document.querySelectorAll('button,[role=button]')].filter(visible).slice(0, 100)
  const dialogs = () =>
    [...document.querySelectorAll('dialog[open],[role=dialog],:popover-open')].filter(
      (n) => n.getClientRects().length,
    )
  const control = el.control || el
  const checked = control.checked
  const before = outputs(),
    opened = dialogs(),
    title = label(el),
    pressed = el.getAttribute('aria-pressed')
  const readState = () =>
    [
      el.getAttribute('aria-description'),
      el.getAttribute('aria-valuetext') || el.getAttribute('aria-valuenow'),
      el.getAttribute('aria-expanded') === 'true'
        ? '펼침'
        : el.getAttribute('aria-expanded') === 'false'
          ? '접힘'
          : null,
    ].map((value) => value?.trim().slice(0, 130))
  const states = readState()
  const rounded = getComputedStyle(el).borderTopLeftRadius
  const oldAnimations = new Set(document.getAnimations())
  let start
  el.addEventListener(
    'pointerdown',
    () => {
      start = performance.now()
    },
    { capture: true, once: true },
  )
  window.__aideEffects = () => {
    if (start === undefined) throw Error('선택한 요소에 터치가 도달하지 않았어요.')
    const animations = []
    for (const animation of document.getAnimations()) {
      if (oldAnimations.has(animation)) continue
      const effect = animation.effect
      const ms = effect?.getTiming().duration
      if (!Number.isFinite(ms) || ms <= 0) continue
      const frames = effect.getKeyframes()
      const opacity = animation.transitionProperty === 'opacity' && frames.map((f) => Number(f.opacity))
      const overlay =
        effect.pseudoElement &&
        effect.target?.getBoundingClientRect().width >= innerWidth * 0.6 &&
        effect.target &&
        getComputedStyle(effect.target, effect.pseudoElement).backgroundColor === 'rgb(0, 0, 0)'
      const selectors = []
      if (overlay)
        for (const sheet of document.styleSheets) {
          try {
            for (const rule of sheet.cssRules) {
              const key = rule.selectorText
              if (
                key?.endsWith(effect.pseudoElement) &&
                effect.target.matches(key.slice(0, -effect.pseudoElement.length)) &&
                (rule.style.opacity || rule.style.transition)
              ) {
                selectors.push({
                  file: decodeURIComponent(new URL(sheet.href || location.href).pathname.slice(1)),
                  selector: key,
                })
              }
              if (selectors.length >= 3) break
            }
          } catch {}
        }
      animations.push({ ms, opacity, overlay: !!overlay, selectors })
      if (animations.length >= 24) break
    }
    return animations
  }
  let previous = controls.filter(visible)
  window.__aideObserve = () => {
    track()
    const changes = []
    for (const d of dialogs()) if (!opened.includes(d)) changes.push('‘' + label(d) + '’ 창 열림')
    if (checked !== control.checked) changes.push(checked ? '선택 해제' : '선택됨')
    const next = el.getAttribute('aria-pressed')
    if (pressed !== null && next !== pressed && next !== null)
      changes.push(
        '선택 상태 ' +
          (pressed === 'true' ? '켜짐' : '꺼짐') +
          ' → ' +
          (next === 'true' ? '켜짐' : '꺼짐'),
      )
    if (el.isConnected && label(el) !== title) changes.push(title + ' → ' + label(el))
    if (el.isConnected)
      readState().forEach((value, i) => {
        const old = states[i]
        if (!value || value === old) return
        // Skip a shared instruction sentence, retaining the part with the changed value.
        const prefix = old?.slice(0, old.lastIndexOf('. ') + 1).trim()
        const skip =
          prefix &&
          value.startsWith(prefix) &&
          value.length > prefix.length &&
          old.length > prefix.length
            ? prefix.length
            : 0
        changes.push(old ? old.slice(skip).trim() + ' → ' + value.slice(skip).trim() : value)
      })
    for (const [n, text] of outputs()) {
      if (text === before.get(n) || !text) continue
      changes.push(before.get(n) ? before.get(n) + ' → ' + text : text)
    }
    const hidden = previous.filter((n) => n.isConnected && !visible(n)).length
    previous = controls.filter(visible)
    return {
      changes: [...new Set(changes)].slice(0, 6),
      trace: {
        initial,
        states: timeline,
        before: baseline,
        after: numbers(),
        elapsed: Math.round(performance.now() - start),
      },
      hidden,
      elapsed: Math.round(performance.now() - start),
    }
  }
  return {
    x,
    y,
    width: Math.min(r.width, 2 * (r.right - x)),
    hint: (el.getAttribute('aria-description') || el.title || '').trim().slice(0, 130),
    ellipse: rounded === '50%' || parseFloat(rounded) >= Math.max(r.width, r.height) / 2,
  }
}

const kinds = {
  timer: '타이머',
  storage: '로컬 저장',
  dialog: '창 열기',
  class: '스타일 변경',
  text: '표시 변경',
  animation: '애니메이션',
  attribute: '속성 변경',
}
export function traceData(raw, host) {
  const result = []
  if (typeof raw !== 'string' || raw.length > 400000) return result
  let calls
  try {
    calls = JSON.parse(raw)
  } catch {
    return result
  }
  if (!Array.isArray(calls)) return result
  for (const c of calls.slice(0, 64)) {
    if (
      !c ||
      typeof c.kind !== 'string' ||
      !Object.hasOwn(kinds, c.kind) ||
      ![
        'pointerdown',
        'pointermove',
        'pointerup',
        'change',
        'input',
        'click',
        'touchstart',
        'touchend',
        'touchmove',
      ].includes(c.event) ||
      !Array.isArray(c.stack)
    )
      continue
    const frames = []
    for (const line of c.stack.slice(0, 9)) {
      if (typeof line !== 'string') continue
      const match = /sf-local:\/\/([\w-]+)\/([^?#\s]+?)(?:[?#][^\s]*)?:(\d+):\d+\)?$/.exec(line)
      if (!match || match[1] !== host) continue
      try {
        frames.push({ file: decodeURIComponent(match[2]), line: Number(match[3]) })
      } catch {}
    }
    if (!frames.length) continue
    result.push({
      kind: c.kind,
      event: c.event,
      frames,
      ms: Number.isFinite(c.ms) && c.ms > 0 && c.ms <= 86400000 ? c.ms : null,
    })
  }
  return result
}

const seconds = (ms) => Number((ms / 1000).toFixed(3)) + '초'
export function summarizeTouch({ calls, animations, ellipse, first, later }) {
  const changes = [...first.changes],
    timing = []
  if (calls.some((c) => c.kind === 'storage')) changes.push('브라우저 저장소에 기록')
  const dim = animations.find((a) => a.overlay && a.opacity?.length)
  if (dim) {
    changes.unshift(
      '검은 오버레이 불투명도 ' +
        Math.round(dim.opacity[0] * 100) +
        '% → ' +
        Math.round(dim.opacity.at(-1) * 100) +
        '%',
    )
    timing.push('화면 밝기 전환 ' + seconds(dim.ms))
  } else if (animations.length) {
    const ms = [...new Set(animations.map((a) => a.ms))].sort((a, b) => a - b)
    timing.push('애니메이션 ' + seconds(ms[0]) + (ms.length > 1 ? ' ~ ' + seconds(ms.at(-1)) : ''))
  }
  const timers = [...new Set(calls.filter((c) => c.kind === 'timer' && c.ms).map((c) => c.ms))].sort(
    (a, b) => a - b,
  )
  if (timers.length)
    timing.push(
      '타이머 예약 ' +
        timers.slice(0, 4).map(seconds).join(' · ') +
        (timers.some((ms) => ms > pageLimits.timer) ? ' (만료 미관찰)' : ''),
    )
  if (later) {
    if (later.hidden)
      timing.push(
        '약 ' +
          seconds(Math.round(later.elapsed / 100) * 100) +
          ' 시점에 버튼 ' +
          later.hidden +
          '개 숨겨짐',
      )
    for (const text of later.changes) if (!changes.includes(text)) changes.push(text)
  }
  return { timing, changes, ellipse, events: [...new Set(calls.map((c) => c.event))] }
}

// Read only project sources already in the scan. Traces supply locations, never source text.
export function interactionSources(p, screen, node, calls = [], animations = []) {
  const files = new Map(),
    refs = []
  let budget = 6000000
  function load(file) {
    if (files.has(file)) return files.get(file)
    if (!sourceEligible(p.scan, file) || isTest(file) || files.size >= 140 || budget <= 0) return
    files.set(file, null)
    try {
      const text = readText(p.root, file)
      budget -= text.length
      if (hash(text) !== p.scan.files[file].hash) return
      const lines = text.split(/\r?\n/)
      files.set(file, lines)
      return lines
    } catch {
      return
    }
  }
  function add(file, line, role, live = false) {
    if (refs.length >= 8 || refs.some((r) => r.file === file && r.line === line)) return
    const lines = load(file)
    if (!lines?.[line - 1] || lines[line - 1].length > 3500) return
    const start = live ? Math.max(1, line - 2) : line
    const end = live ? Math.min(line + 1, lines.length) : line
    const compact = lines.slice(start - 1, end).join('\n').length > 4500
    refs.push({
      file,
      line,
      start: compact ? line : start,
      end: compact ? line : end,
      digest: p.scan.files[file].hash,
      role,
      live,
    })
  }
  const priority = ['dialog', 'storage', 'timer', 'text', 'class', 'attribute', 'animation']
  const sorted = [...calls].sort((a, b) => priority.indexOf(a.kind) - priority.indexOf(b.kind))
  for (const { file, selector } of animations.flatMap((a) => a.selectors || [])) {
    const lines = load(file)
    const index = lines?.findIndex((line) => line.includes(selector))
    if (index >= 0 && refs.length < 2) add(file, index + 1, '전환 스타일', true)
  }
  for (const c of sorted) {
    const frame = c.frames[0]
    const role = c.kind === 'timer' && c.ms ? seconds(c.ms) + ' 예약' : kinds[c.kind]
    if (refs.length < 4 && !refs.some((r) => r.role === role)) add(frame.file, frame.line, role, true)
  }
  for (const c of sorted) {
    const handler = c.frames.at(-1)
    if (refs.length < 6 && !refs.some((r) => r.role === '입력 처리' && r.file === handler.file))
      add(handler.file, handler.line, '입력 처리', true)
  }
  const id = node.key.startsWith('#') ? node.key.slice(1) : ''
  const label = node.label !== node.tag && node.label.length >= 2 ? node.label : ''
  if (id || label) {
    const keys = Object.keys(p.scan.files).filter((file) => patterns.source.test(file))
    for (const file of new Set([screen.file, ...keys])) {
      if (refs.length >= 8 || refs.filter((r) => !r.live).length >= 3) break
      const lines = load(file)
      if (!lines) continue
      const index = lines.findIndex(
        (line) =>
          (id &&
            ['"', "'", '`'].some((q) => line.includes(q + id + q) || line.includes(q + '#' + id + q))) ||
          (label && line.includes(label)),
      )
      if (index >= 0) add(file, index + 1, '요소 후보')
    }
  }
  return refs
}
