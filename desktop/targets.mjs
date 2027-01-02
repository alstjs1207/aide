import { pageLimits } from './limits.mjs'
// Serialized into both the isolated inspector and the goal preview. Keep element
// references local to the frame. The original and rearranged views share hit testing.
export function viewportBox(el, bottom = innerHeight) {
  const r = el.getBoundingClientRect()
  const x = Math.max(0, r.x),
    y = Math.max(0, r.y)
  return [x, y, Math.min(innerWidth, r.right) - x, Math.min(bottom, r.bottom) - y].map(Math.round)
}
// How far the page reaches below the top of what it shows now. A dialog in front or a page that
// does not scroll ends with the view.
export function pageBottom() {
  const style = (el) => (el ? getComputedStyle(el).overflowY : 'visible')
  const own = style(document.documentElement)
  // The page takes over what its body says.
  const fixed = ['hidden', 'clip'].includes(own === 'visible' ? style(document.body) : own)
  const dialog = [...document.querySelectorAll('dialog:modal,[role=dialog][aria-modal=true]')]
  if (fixed || dialog.some((el) => el.checkVisibility({ checkVisibilityCSS: true }))) return innerHeight
  return Math.max(innerHeight, Math.floor(document.documentElement.scrollHeight - scrollY))
}
// Elements of the first view keep their own list, which the analysis and the checks read. The ones
// further down are only for the canvas and for what the user picks there, and are not listed to the
// AI. An index counts through both.
export const elementsOf = (pic) => (pic?.below ? [...pic.nodes, ...pic.below] : pic?.nodes || [])
// The place of an element on the whole page. `box` ends where the first view does.
export const placeOf = (node, pic) => (node.whole || node.box).map((v, i) => v / (i % 2 ? pic.h : pic.w))
export const heightOf = (pic) => (pic?.full > pic?.h ? pic.full / pic.h : 1)
// One element that fits. A second one further down does not make the one in the first view unclear.
export function onlyOne(pic, fits) {
  const top = (pic?.nodes || []).filter(fits)
  const found = top.length ? top : (pic?.below || []).filter(fits)
  return found.length === 1 ? found[0] : undefined
}

export function visibleTargets(bounds, bottom = innerHeight, most = pageLimits.targets, extra = []) {
  const listed =
    'button,a[href],input:not([type=password]),textarea,select,[role=button],[role=tab],[role=menuitem],[role=img],[role=progressbar],[role=status],li,label,legend,h1,h2,h3,dialog[open],img,canvas,video,strong[id],output,header,nav,section,form,article,p,[data-feature],#retry-slot'
  // Words the code gave a name of their own are what a check looks for, whatever tag holds them.
  const named = ':is(span,small,b,em,i,time,td,dt,dd,div)[id]:not(:is(button,a,label,svg) *)'
  const flat = (text) => text.trim().replace(/\s+/g, ' ')
  const short = (text) => flat(text).slice(0, pageLimits.label)
  // A fingerprint of a text longer than a label: its words, then the whole of it.
  const print = (text) => {
    let h = 5381
    for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0
    return h.toString(36)
  }
  const whole = (text) => {
    if (flat(text).length <= pageLimits.label) return {}
    const kept = flat(text).replace(new RegExp(pageLimits.moment, 'g'), '@')
    return { more: print(kept.replace(/\d+/g, '#')) + '.' + print(kept) }
  }
  const controls =
    'button,a[href],input,textarea,select,[role=button],[role=tab],[role=menuitem],[role=img],img,canvas,video'
  // An accessible name can say something else than the text people see. Keep that text beside
  // the name. A region that holds other targets is only named by it, not described.
  const seen = (el, label) => {
    if (!el.hasAttribute('aria-label')) return {}
    const status = el.matches('[role=status]')
    if (!status && el.matches('nav,section,form,article,header,dialog')) return {}
    const inside = [...el.querySelectorAll(controls)]
    if (inside.length && !status) return {}
    // The button that closes a message is not a part of the message.
    const text = short(
      inside.reduce((all, x) => (x.innerText ? all.replace(x.innerText, ' ') : all), el.innerText || ''),
    )
    const words = (v) =>
      v
        .toLowerCase()
        .replace(/(\d),(?=\d{3})/g, '$1')
        .match(/\d+|\p{L}+/gu) || []
    const named = words(label)
    // "불가능" holds the letters of "가능" and says the opposite, so words are compared whole.
    const ending =
      /^(?:을|를|이|가|은|는|의|에|로|으로|도|만|와|과|하기|기|됨|버튼|입니다|이에요|예요|s|es)$/
    const alike = (a, b) => a === b || (a.startsWith(b) && ending.test(a.slice(b.length)))
    const said = (word) =>
      /\d/.test(word)
        ? named.includes(word)
        : named.some((other) => alike(word, other) || alike(other, word))
    const denies = (list) =>
      list.some((word) => /^(?:안|못|않.*|없.*|아니.*|아님|not|no|never|without|cannot)$/.test(word))
    // A badge that shows only the 3 of "3 unread" says nothing else.
    const bare = !/\p{L}/u.test(text)
    return words(text).every(said) && (bare || denies(named) === denies(words(text))) ? {} : { text }
  }
  const rows = new Map()
  // A literal check can name a wrapper or a control beyond the general inspection limit.
  // Require some of that specific element to actually be inside every clipping ancestor.
  const reachable = (el) => {
    const rect = el.getBoundingClientRect()
    let left = Math.max(0, rect.left),
      top = Math.max(0, rect.top),
      right = Math.min(innerWidth, rect.right),
      bottomEdge = Math.min(innerHeight, rect.bottom)
    for (let at = el.parentElement; at && at !== document.documentElement; at = at.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(at)
      const edge = at.getBoundingClientRect()
      const x = edge.left + at.clientLeft,
        y = edge.top + at.clientTop
      if (overflowX !== 'visible') {
        left = Math.max(left, x)
        right = Math.min(right, x + at.clientWidth)
      }
      if (overflowY !== 'visible') {
        top = Math.max(top, y)
        bottomEdge = Math.min(bottomEdge, y + at.clientHeight)
      }
    }
    return right > left && bottomEdge > top
  }
  const found = [...new Set([...extra, ...document.querySelectorAll(listed + ',' + named)])]
    .filter((el) => {
      if (extra.includes(el) && !reachable(el)) return false
      if (
        !extra.includes(el) &&
        !el.matches(listed) &&
        ![...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim())
      )
        return false
      // The parent control owns a decorative icon, including drawn thumbnails.
      if (el.localName === 'canvas' && el.closest('button,a,[role=button]')) return false
      const [x, y, w, h] = bounds(el)
      // A count of 1 is narrower than one of 2.
      const least = el.id && el.innerText?.trim() ? 2 : 8
      return (
        w > least &&
        h > 8 &&
        y + h > 0 &&
        y < bottom &&
        x + w > 0 &&
        x < innerWidth &&
        el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })
      )
    })
    .slice(0, most)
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
      const long = whole(el.getAttribute('aria-label') || el.alt || el.innerText || '')
      return { box: bounds(el), el, label, ...long, ...seen(el, label), tag: el.localName, key, row }
    })
  // The list is drawn from large to small, so the place among elements with the same key is
  // written down here, while they are still in the order of the page.
  for (const n of found) if (rows.get(n.key) === 1) delete n.row
  return found.sort((a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3])
}

// Text and small panels the list above leaves out, such as a caption in a span. They can be picked
// for a conversation only. The analysis and the checks keep reading visibleTargets.
export function visibleParts(bounds, most = pageLimits.targets) {
  const listed =
    'button,a[href],input,textarea,select,[role=button],[role=tab],[role=menuitem],[role=img],[role=progressbar],[role=status],li,label,h1,h2,h3,img,video,strong[id],output,p'
  const owner =
    'button,a,select,label,textarea,[role=button],[role=tab],[role=menuitem],[contenteditable]'
  const text = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim())
  const modal = document.querySelector('dialog:modal,[role=dialog][aria-modal=true]')
  const found = []
  for (const el of document.body.querySelectorAll('*')) {
    if (found.length >= most) break
    if (el.matches(listed) || el.matches('script,style,template,noscript,option,br')) continue
    if (el.parentElement.closest(owner + ',svg')) continue
    if (modal?.checkVisibility() && !modal.contains(el)) continue
    const panel = el.matches('aside,footer,figure,svg,[role=group],[role=region]')
    const mark = el.hasAttribute('data-anchor') || (!!el.id && el.closest('[data-anchor]'))
    // A styled word belongs to its sentence.
    const word =
      el.parentElement !== document.body &&
      text(el.parentElement) &&
      getComputedStyle(el).display.startsWith('inline')
    if (!mark && !panel && (!text(el) || word)) continue
    const box = bounds(el)
    if (mark ? box[2] <= 0 || box[3] <= 0 : box[2] <= 8 || box[3] <= 8) continue
    if (!el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) continue
    const label = (
      el.getAttribute('aria-label') ||
      el.innerText ||
      el.id ||
      el.getAttribute('data-anchor') ||
      el.localName
    )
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
