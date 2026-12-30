import { pageLimits, inPage } from './limits.mjs'
export function canTouch(node) {
  return (
    ['button', 'label', 'canvas', 'input'].includes(node.tag) || ['button', 'tab'].includes(node.role)
  )
}

// Serialized into the analysis browser and the code canvas. Only data, never model-generated JS,
// crosses this boundary. A missing target stops the recipe instead of pressing a different button.
export async function playSteps(steps, options = {}, observe) {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const visible = (el) => {
    const r = el.getBoundingClientRect()
    return (
      el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }) &&
      r.width > 4 &&
      r.height > 4 &&
      r.top < innerHeight &&
      r.left < innerWidth &&
      r.bottom > 0 &&
      r.right > 0
    )
  }
  // element.click() also works on a button nobody can press. A person needs a point of it that
  // is not covered and that takes the pointer.
  const pressable = (el) => {
    const r = el.getBoundingClientRect()
    const x = [Math.max(0, r.left), Math.min(innerWidth, r.right)]
    const y = [Math.max(0, r.top), Math.min(innerHeight, r.bottom)]
    const spots = [0.5, 0.25, 0.75, 0.08, 0.92]
    return spots.some((v) =>
      spots.some((h) => {
        const hit = document.elementFromPoint(x[0] + (x[1] - x[0]) * h, y[0] + (y[1] - y[0]) * v)
        return !!hit && (el.contains(hit) || hit.closest('label')?.control === el)
      }),
    )
  }
  const label = (el) =>
    (el.getAttribute('aria-label') || el.innerText || el.id || el.localName)
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, pageLimits.label)
  const control = (el) => ({ type: 'click', key: el.id ? '#' + el.id : el.localName, label: label(el) })
  function allowed(el) {
    const text = label(el) + ' ' + el.id + ' ' + el.title
    // A private copy without a network can only change its own memory, so product actions such as
    // booking, saving or cancelling are safe there. Steps that leave the app are still skipped.
    if (!/^https?:$/.test(location.protocol))
      return (
        !el.matches(':disabled') &&
        !el.closest('a,[inert],[contenteditable],[aria-disabled=true]') &&
        (!el.closest('form') || el.type === 'button') &&
        !/로그인|로그아웃|가입|계정|인증|결제|구독|공유|초대|광고|이메일|다운로드|업로드|탈퇴|sign.?(?:in|up|out)|log.?(?:in|out)|account|auth|payment|checkout|\bpay\b|subscribe|share|invite|download|upload|\bads?\b/i.test(
          text,
        )
      )
    return (
      !el.matches(':disabled') &&
      !el.closest('a,form,[inert],[contenteditable],[aria-disabled=true]') &&
      !/로그인|가입|계정|인증|결제|구매|주문|삭제|제출|전송|저장|공유|등록|구독|동의|공개|게시|예약|광고|이메일|다운로드|초기화|탈퇴|취소|sign.?in|logout|login|account|auth|payment|purchase|checkout|delete|submit|send|publish|save|share|download|remove|reset|register|subscribe|confirm|upload|invite|buy|order|ads?\b/i.test(
        text,
      )
    )
  }
  // Also consider the next row below the fold. Never activate an offscreen
  // element until it has scrolled into view and passed the normal visibility check.
  const buttons = () =>
    [...document.querySelectorAll('button,[role=button]')].filter((el) => {
      if (visible(el)) return true
      if (!el.id || !el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) return false
      const r = el.getBoundingClientRect()
      return (
        r.width > 4 &&
        r.height > 4 &&
        r.left < innerWidth &&
        r.right > 0 &&
        r.top >= innerHeight &&
        r.top < innerHeight * 2 &&
        r.top + scrollY < document.documentElement.scrollHeight
      )
    })
  const state = () =>
    (document.body?.dataset.state || document.documentElement.dataset.state || '').slice(
      0,
      pageLimits.state,
    )
  if (options.record) {
    globalThis.aideSteps = []
    document.addEventListener(
      'click',
      (e) => {
        const el = e.target.closest('button,[role=button]')
        if (el && allowed(el) && globalThis.aideSteps.length < 16) globalThis.aideSteps.push(control(el))
      },
      true,
    )
    return
  }
  // Some pages attach their handlers only after decoding images. Wait for
  // visible busy indicators in both the independent probe and the canvas.
  const settle = async () => {
    const loading = () =>
      [
        ...document.querySelectorAll(
          '#loading,[aria-busy=true],[role=status],[id$="-status"],[id$="-loading"]',
        ),
      ].some(
        (el) =>
          el.getClientRects().length &&
          el.checkVisibility({ checkVisibilityCSS: true }) &&
          (el.matches('#loading,[aria-busy=true]') ||
            /^(?:loading\b|불러오는 중|로딩 중|.{0,40}준비하고 있어요|.{0,40}불러오고 있어요)/i.test(
              el.textContent.trim(),
            )),
      )
    for (let i = 0; i < 30 && loading(); i++) await wait(100)
  }
  if (options.wait) await wait(180)
  await settle()
  for (const step of steps) {
    if (step.type === 'click') {
      let el
      for (let retry = 0; retry < 9; retry++) {
        const targets = buttons().filter((el) => {
          const c = control(el)
          return c.key === step.key && c.label === step.label && allowed(el)
        })
        if (targets.length === 1) {
          el = targets[0]
          break
        }
        await wait(85)
      }
      if (!el) throw Error(step.label + ' 버튼을 찾지 못했어요.')
      if (!visible(el)) {
        el.scrollIntoView({ block: 'center', behavior: 'instant' })
        await wait(80)
        if (!visible(el) || !allowed(el) || control(el).label !== step.label)
          throw Error(step.label + ' 버튼이 보이지 않아요.')
      }
      // A curtain that is still fading out is not in the way for long.
      for (let retry = 0; retry < 9 && !pressable(el); retry++) await wait(85)
      if (!pressable(el))
        throw Error(step.label + ' 버튼이 가려져 있거나 입력을 받지 않아 누를 수 없어요.')
      el.click()
      await wait(290)
      await settle()
    } else if (['tap', 'hold', 'long'].includes(step.type)) {
      const start = state(),
        duration = step.type === 'tap' ? 60 : 950
      const send = (name) =>
        document.body.dispatchEvent(
          new KeyboardEvent(name, { key: ' ', code: 'Space', bubbles: true, cancelable: true }),
        )
      for (let i = 0; i < (step.type === 'tap' ? 2 : step.type === 'long' ? 1 : 10); i++) {
        send('keydown')
        await wait(duration)
        send('keyup')
        await wait(220)
        if (start !== state()) break
      }
      await wait(130)
    } else throw Error('지원하지 않는 조작이에요.')
  }
  if (options.requireContent) {
    const painted = () => {
      if (
        [
          ...document.querySelectorAll('img,canvas,svg,video,button,input,select,textarea,[role=img]'),
        ].some(visible)
      )
        return true
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      while (walker.nextNode()) {
        const node = walker.currentNode
        if (!node.data.trim() || !visible(node.parentElement)) continue
        const range = document.createRange()
        range.selectNodeContents(node)
        if (
          [...range.getClientRects()].some(
            (r) =>
              r.width &&
              r.height &&
              r.left < innerWidth &&
              r.top < innerHeight &&
              r.right > 0 &&
              r.bottom > 0,
          )
        )
          return true
      }
      return false
    }
    for (let i = 0; i < 12 && !painted(); i++) await wait(100)
    if (!painted()) throw Error('실행 화면에 표시된 내용이 없어요.')
  }
  if (observe) {
    const { key, label: expected, box } = options.touch
    const candidates = document.querySelectorAll(
      'button,[role=button],[role=tab],canvas,label,input[type=checkbox],input[type=radio]',
    )
    const matches = [...candidates].filter(
      (el) => visible(el) && control(el).key === key && label(el) === expected,
    )
    if (matches.length !== 1 || !allowed(matches[0])) return null
    const el = matches[0]
    if (
      el.localName === 'label' &&
      (!el.control?.matches('input[type=radio],input[type=checkbox]') || !allowed(el.control))
    )
      return null
    if (
      el.form ||
      el.control?.form ||
      el.closest('a,form') ||
      el.matches('[role=button]:is(input,textarea)')
    )
      return null
    const r = el.getBoundingClientRect()
    const x = Math.max(0, r.left),
      y = Math.max(0, r.top)
    const actual = [x, y, Math.min(innerWidth, r.right) - x, Math.min(innerHeight, r.bottom) - y]
    if (!actual.every((v, i) => Math.abs(v - box[i]) <= 2)) return null
    return observe(el, el.localName === 'canvas' ? options.touch.point : null)
  }
  if (options.controls)
    return buttons()
      .filter(allowed)
      .slice(0, 30)
      .map((el) => ({
        ...control(el),
        group: el.id || el.classList[0] || label(el),
        // Below the fold nothing can be said before scrolling there.
        ...(visible(el) && !pressable(el) && { blocked: true }),
      }))
  if (options.expected) {
    // A throttled frame, transition or lazy module can arrive after the input has been handled.
    // Only the code canvas waits here. The independent proof still checks what the runner observed.
    const until = performance.now() + 3800
    while (state() !== options.expected && performance.now() < until) await wait(85)
    if (state() !== options.expected) throw Error('예상 장면에 도달하지 못했어요.')
  }
  return state()
}
// The message is all that crosses the boundary of the page.
export const isBlocked = (error) => /누를 수 없어요\.?/.test(error?.message || '')
export function recipeCode(steps, options = {}) {
  return inPage(playSteps) + '(' + JSON.stringify(steps) + ',' + JSON.stringify(options) + ')'
}
