// What a person sees, measured on the running app: the contrast of every text, also of disabled
// controls, and of the focus indicator of whatever the keyboard is on.

// Runs in the page. Each row is a text whose contrast is under 4.5:1 (3:1 for large text).
const readFaint = () => {
  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  const seen = new Map()
  const rgba = (color) => {
    if (!seen.has(color)) {
      canvas.clearRect(0, 0, 1, 1)
      canvas.fillStyle = color
      canvas.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data
      seen.set(color, [r, g, b, a / 255])
    }
    return seen.get(color)
  }
  const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3]))
  const luma = (c) =>
    [0.2126, 0.7152, 0.0722].reduce((sum, k, i) => {
      const v = c[i] / 255
      return sum + k * (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    }, 0)
  const gray = ([r, g, b]) => Array(3).fill(0.2126 * r + 0.7152 * g + 0.0722 * b)
  const rows = new Map()
  let count = 0
  const check = (el, color, text) => {
    count++
    const line = []
    for (let x = el; x; x = x.parentElement) line.unshift(x)
    // A gradient has several colors behind the text. The worst of them counts.
    let backs = [[255, 255, 255]]
    let opacity = 1
    let plain = false
    for (const x of line) {
      const css = getComputedStyle(x)
      const group = Number(css.opacity)
      const before = backs
      backs = backs.map((back) => over(rgba(css.backgroundColor), back))
      const stops = css.backgroundImage.includes('gradient')
        ? css.backgroundImage.match(/(?:rgba?|color)\([^)]*\)/g) || []
        : []
      if (stops.length) backs = backs.flatMap((back) => [back, ...stops.map((c) => over(rgba(c), back))])
      // A faded group lets the color behind it through, for its background and its text alike.
      if (group < 1)
        backs = backs.map((back, i) => over([...back, group], before[Math.min(i, before.length - 1)]))
      opacity *= group
      if (css.filter.includes('grayscale')) plain = true
    }
    const ink = rgba(color)
    const css = getComputedStyle(el)
    const size = parseFloat(css.fontSize)
    const need = size >= 24 || (size >= 18.66 && Number(css.fontWeight) >= 700) ? 3 : 4.5
    const ratio = Math.min(
      ...backs.map((back) => {
        const text = over([...ink.slice(0, 3), ink[3] * opacity], back)
        const [a, b] = [text, back].map((c) => luma(plain ? gray(c) : c)).sort((x, y) => y - x)
        return (a + 0.05) / (b + 0.05)
      }),
    )
    if (ratio < need) {
      const off = el.closest(':disabled') ? 'disabled ' : ''
      const name = (el.className?.baseVal ?? el.className) || el.parentElement.className
      rows.set(off + text.slice(0, 40) + ' · ' + el.localName + '.' + name, ratio.toFixed(2))
    }
  }
  const visible = (el) =>
    el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
    // The project's own page is not the app's text.
    !el.closest('[aria-hidden=true], .codeSurface > :not(.frameStatus), .skip:not(:focus-visible)')
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (walk.nextNode()) {
    const el = walk.currentNode.parentElement
    const text = walk.currentNode.textContent.trim()
    if (!text || el.closest('script, style, option, textarea') || !visible(el)) continue
    const css = getComputedStyle(el)
    check(el, el.closest('svg') ? css.fill : css.webkitTextFillColor, text)
  }
  for (const el of document.querySelectorAll('input, select, textarea')) {
    if (!visible(el) || ['checkbox', 'radio'].includes(el.type)) continue
    const value = el.localName === 'select' ? el.selectedOptions[0]?.textContent : el.value
    const css = getComputedStyle(el, value ? undefined : '::placeholder')
    if (value || el.placeholder) check(el, css.webkitTextFillColor, value || el.placeholder)
  }
  return { count, rows: [...rows].map(([name, ratio]) => ratio + ' ' + name) }
}
// Every text on the screen that is hard to read. `count` proves that something was measured.
export async function faintTexts(page) {
  // Colors move for a moment after a change, and one change can start another. Measure where
  // they end: when two frames in a row have nothing left that finishes.
  await page.waitForFunction(async () => {
    const moving = () =>
      document
        .getAnimations()
        .some((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity)
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
    if (moving()) return false
    await frame()
    await frame()
    return !moving()
  })
  return page.evaluate(readFaint)
}

// Presses Tab through a screen. Every stop has to stand out from the same place without the
// focus: along half of its visible edge, by 3:1. Returns the stops and those that do not.
export async function focusStops({ app, page }, { limit = 80, hover = false, within, start } = {}) {
  const size = await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio])
  const stops = []
  const weak = []
  if (start) await start.focus()
  for (let i = 0; i < limit; i++) {
    await page.keyboard.press('Tab')
    const at = await page.evaluate((within) => {
      const el = document.activeElement
      if (!el || el === document.body) return null
      if (within && !el.closest(within)) return { out: true }
      const again = el.dataset.focusStop
      el.dataset.focusStop = '1'
      // Some fields show the focus on the frame around them.
      const box = (el.closest('.composeBox, .atlasSearch') || el).getBoundingClientRect()
      return {
        again,
        name:
          (
            el.getAttribute('aria-label') ||
            el.textContent.trim() ||
            el.placeholder ||
            el.localName
          ).slice(0, 40) +
          ' · ' +
          el.localName +
          '.' +
          el.className,
        field: el.matches('textarea, input'),
        box: [box.x, box.y, box.width, box.height],
      }
    }, within)
    if (!at || at.out || at.again) break
    stops.push(at.name)
    const [x, y, w, h] = at.box
    const left = Math.max(0, x - 5),
      top = Math.max(0, y - 5)
    const clip = {
      x: left,
      y: top,
      width: Math.min(size[0], x + w + 5) - left,
      height: Math.min(size[1], y + h + 5) - top,
    }
    if (clip.width <= 0 || clip.height <= 0) {
      weak.push('off screen ' + at.name)
      continue
    }
    if (hover) await page.mouse.move(left + clip.width / 2, top + clip.height / 2)
    const shot = () => page.screenshot({ clip, animations: 'disabled', caret: 'hide' })
    const on = await shot()
    await page.evaluate(() => {
      const mark = document.createElement('style')
      mark.id = 'nofocus'
      const self = ':focus-visible'.repeat(5)
      mark.textContent = `${self}{outline-color:transparent!important;box-shadow:none!important}
        :focus-within:is(.composeBox,.atlasSearch){border-color:#e8e5df!important;box-shadow:none!important}
        :root,*{transition:none!important}`
      document.head.append(mark)
    })
    const off = await shot()
    await page.evaluate(() => document.getElementById('nofocus').remove())
    const strong = await app.evaluate(
      ({ nativeImage }, pair) => {
        const [a, b] = pair.map((data) =>
          nativeImage.createFromBuffer(Buffer.from(data, 'base64')).toBitmap(),
        )
        const luma = (m, i) =>
          [0.0722, 0.7152, 0.2126].reduce((sum, k, j) => {
            const v = m[i + j] / 255
            return sum + k * (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
          }, 0)
        let n = 0
        for (let i = 0; i < a.length; i += 4) {
          if (a[i] === b[i] && a[i + 1] === b[i + 1] && a[i + 2] === b[i + 2]) continue
          const [p, q] = [luma(a, i), luma(b, i)]
          if ((Math.max(p, q) + 0.05) / (Math.min(p, q) + 0.05) >= 3) n++
        }
        return n
      },
      [on.toString('base64'), off.toString('base64')],
    )
    // One line of pixels along half of the edge that is on the screen.
    const need = (Math.min(w, clip.width) + Math.min(h, clip.height)) * size[2] * 0.8
    if (strong < need) weak.push(at.name + ' ' + strong + '/' + Math.round(need))
  }
  await page.evaluate(() =>
    document.querySelectorAll('[data-focus-stop]').forEach((el) => delete el.dataset.focusStop),
  )
  return { stops, weak }
}
