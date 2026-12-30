import { pageLimits } from './limits.mjs'
// Serialized into both the isolated inspector and the goal preview. Keep element
// references local to the frame. The original and rearranged views share hit testing.
export function viewportBox(el) {
  const r = el.getBoundingClientRect()
  const x = Math.max(0, r.x),
    y = Math.max(0, r.y)
  return [x, y, Math.min(innerWidth, r.right) - x, Math.min(innerHeight, r.bottom) - y].map(Math.round)
}

export function visibleTargets(bounds) {
  const listed =
    'button,a[href],input:not([type=password]),textarea,select,[role=button],[role=tab],[role=menuitem],[role=img],[role=progressbar],[role=status],li,label,h1,h2,h3,dialog[open],img,canvas,video,strong[id],output,header,nav,section,form,article,p,[data-feature],#retry-slot'
  const short = (text) => text.trim().replace(/\s+/g, ' ').slice(0, pageLimits.label)
  // An accessible name can say something else than the text people see. Keep that text beside
  // the name. A region that holds other targets is only named by it, not described.
  const seen = (el, label) => {
    if (!el.hasAttribute('aria-label') || el.querySelector(listed)) return {}
    const text = short(el.innerText || '')
    const words = (v) =>
      v
        .toLowerCase()
        .replace(/(\d),(?=\d{3})/g, '$1')
        .match(/\d+|\p{L}+/gu) || []
    const named = words(label)
    const said = (word) =>
      /\d/.test(word) ? named.includes(word) : named.some((other) => other.includes(word))
    return words(text).every(said) ? {} : { text }
  }
  const rows = new Map()
  const found = [...document.querySelectorAll(listed)]
    .filter((el) => {
      // The parent control owns a decorative icon, including drawn thumbnails.
      if (el.localName === 'canvas' && el.closest('button,a,[role=button]')) return false
      const [x, y, w, h] = bounds(el)
      return (
        w > 8 &&
        h > 8 &&
        y + h > 0 &&
        y < innerHeight &&
        x + w > 0 &&
        x < innerWidth &&
        el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })
      )
    })
    .slice(0, pageLimits.targets)
    .map((el) => {
      const label = short(
        el.getAttribute('aria-label') ||
          el.alt ||
          el.innerText ||
          el.placeholder ||
          el.id ||
          el.localName,
      )
      const key = (el.id ? '#' + el.id : el.localName).slice(0, pageLimits.key)
      const row = rows.get(key) || 0
      rows.set(key, row + 1)
      return { box: bounds(el), el, label, ...seen(el, label), tag: el.localName, key, row }
    })
  // The list is drawn from large to small, so the place among elements with the same key is
  // written down here, while they are still in the order of the page.
  for (const n of found) if (rows.get(n.key) === 1) delete n.row
  return found.sort((a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3])
}

// Text and small panels the list above leaves out, such as a caption in a span. They can be picked
// for a conversation only. The analysis and the checks keep reading visibleTargets.
export function visibleParts(bounds) {
  const listed =
    'button,a[href],input,textarea,select,[role=button],[role=tab],[role=menuitem],[role=img],[role=progressbar],[role=status],li,label,h1,h2,h3,img,video,strong[id],output,p'
  const owner =
    'button,a,select,label,textarea,[role=button],[role=tab],[role=menuitem],[contenteditable]'
  const text = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim())
  const modal = document.querySelector('dialog:modal,[role=dialog][aria-modal=true]')
  const found = []
  for (const el of document.body.querySelectorAll('*')) {
    if (found.length >= pageLimits.targets) break
    if (el.matches(listed) || el.matches('script,style,template,noscript,option,br')) continue
    if (el.parentElement.closest(owner + ',svg')) continue
    if (modal?.checkVisibility() && !modal.contains(el)) continue
    const panel = el.matches('aside,footer,figure,svg,[role=group],[role=region]')
    // A styled word belongs to its sentence.
    const word =
      el.parentElement !== document.body &&
      text(el.parentElement) &&
      getComputedStyle(el).display.startsWith('inline')
    if (!panel && (!text(el) || word)) continue
    const box = bounds(el)
    if (box[2] <= 8 || box[3] <= 8) continue
    if (!el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) continue
    const label = (el.getAttribute('aria-label') || el.innerText || el.id || el.localName)
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, pageLimits.label)
    if (!label) continue
    found.push({
      box,
      label,
      tag: el.localName,
      key: (el.id ? '#' + el.id : el.localName).slice(0, pageLimits.key),
    })
  }
  return found
}
