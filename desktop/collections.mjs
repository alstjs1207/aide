// Serialized into the isolated inspector and into the disposable goal preview.
// Inspection returns structural hints only. No user-entered content, links or HTML.
export function scanCollections(slot) {
  const groups = []
  const visible = (el) =>
    el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }) &&
    !el.closest('[hidden],[aria-hidden=true],[inert]') &&
    el.getClientRects().length
  const hints = (el) =>
    [...el.classList]
      .filter(
        (c) =>
          /^[a-z][a-z_-]{1,39}$/i.test(c) &&
          /card|grid|list|tile|gallery|feed|item|product|track|story|post|result|collection/i.test(c),
      )
      .slice(0, 3)
  const itemRole = (el) =>
    [
      el.localName,
      el.matches('button,a,[role=button]') || !!el.querySelector('button,a,[role=button]')
        ? 'action'
        : '',
      el.querySelector('img,picture,canvas,video') ? 'media' : '',
      el.querySelector('h2,h3,h4,strong,[role=heading]') ? 'heading' : '',
    ]
      .filter(Boolean)
      .join(' ')
  const parents = document.querySelectorAll(
    'main,section,ul,ol,div,article,[role=list],[role=grid],[role=feed]',
  )
  for (const parent of Array.from(parents).slice(0, 1600)) {
    if (groups.length >= 12) break
    if (
      parent.childElementCount < 2 ||
      parent.childElementCount > 500 ||
      parent.closest(
        'nav,header,footer,form,aside,[role=navigation],[role=banner],[role=toolbar],[role=tablist],[contenteditable]',
      ) ||
      !visible(parent)
    )
      continue
    const style = getComputedStyle(parent)
    const grid = style.display.includes('grid')
    const flex = style.display.includes('flex')
    if (flex && style.flexDirection === 'row' && style.flexWrap === 'nowrap') continue
    const children = [...parent.children].filter(
      (el) => visible(el) && !['fixed', 'absolute'].includes(getComputedStyle(el).position),
    )
    // A heading or footer can belong to the same container as the repeated children.
    while (children[0]?.matches('h1,h2,h3,h4,h5,h6,header,[role=heading]')) children.shift()
    while (children.at(-1)?.matches('footer,nav,[role=navigation]')) children.pop()
    if (children.length < 2) continue
    const first = children[0],
      last = children.at(-1)
    const common = hints(first).filter((c) => children.every((el) => el.classList.contains(c)))
    const role = itemRole(first)
    const semantic = first.matches('article,li,[role=listitem],[role=gridcell]') || common.length
    if (!semantic && !((grid || flex) && /media|heading/.test(role))) continue
    if (!semantic && parent.closest('article,li') && !grid) continue
    if (
      !children.every(
        (el) => el.localName === first.localName && (common.length || itemRole(el) === role),
      )
    )
      continue
    const boxes = children.map((el) => el.getBoundingClientRect())
    const { width, height } = boxes[0]
    if (
      width < 64 ||
      height < 32 ||
      width > innerWidth ||
      height > innerHeight * 0.9 ||
      boxes.some(
        (b) =>
          Math.abs(b.width - width) > Math.max(3, width * 0.08) ||
          Math.abs(b.height - height) > Math.max(5, height * 0.22),
      )
    )
      continue
    const columns = boxes.filter((b) => Math.abs(b.top - boxes[0].top) < 4).length
    if (columns > 1 && !grid && !flex) continue
    if (
      !boxes.every(
        (b, i) =>
          i === 0 ||
          (i % columns === 0
            ? b.top >= boxes[i - 1].bottom - 1
            : Math.abs(b.top - boxes[i - 1].top) < 4 &&
              Math.abs(b.left - boxes[i - 1].left) >= width - 1),
      )
    )
      continue
    const count = children.length
    const index = groups.length + 1
    const structure = {
      container: parent.localName,
      classes: hints(parent),
      role,
      common,
      columns,
      count,
    }
    // Require the same container, item structure and count when replaying.
    let fingerprint = 0
    for (const c of JSON.stringify(structure))
      fingerprint = (Math.imul(fingerprint, 31) + c.charCodeAt(0)) >>> 0
    const rowGap =
      boxes.length > columns ? boxes[columns].top - boxes[0].bottom : parseFloat(style.rowGap) || 0
    const nextColumn = count % columns
    const x = boxes[nextColumn].left
    const y = nextColumn ? boxes.at(-1).top : boxes.at(-1).bottom + rowGap
    groups.push({ ...structure, index, fingerprint, width, height, x, y })
    if (slot?.index !== index) continue
    if (slot.fingerprint !== fingerprint || slot.count !== count || slot.position > count + 1)
      return null
    // Use native grid/flex placement so a full row pushes subsequent content down.
    // Only an empty, inert placeholder is added to the goal iframe.
    const node = document.createElement('div')
    node.setAttribute('aria-hidden', 'true')
    const css = getComputedStyle(last)
    Object.assign(node.style, {
      display: 'block',
      position: 'static',
      visibility: 'hidden',
      boxSizing: 'border-box',
      width: width + 'px',
      height: height + 'px',
      flex: 'none',
      margin: css.margin,
      padding: '0',
      border: '0',
      pointerEvents: 'none',
    })
    const before = children[slot.position - 1] || last.nextSibling
    parent.insertBefore(node, before)
    node.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
    const r = node.getBoundingClientRect()
    if (r.bottom > innerHeight - 40 || r.top < 18)
      node.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
    const b = node.getBoundingClientRect()
    if (
      !b.width ||
      !b.height ||
      b.left < 0 ||
      b.top < 0 ||
      b.right > innerWidth + 0.01 ||
      b.bottom > innerHeight + 0.01
    )
      return null
    if (
      children.some((el) => {
        const r = el.getBoundingClientRect()
        return (
          r.left < b.right - 1 && r.right > b.left + 1 && r.top < b.bottom - 1 && r.bottom > b.top + 1
        )
      })
    )
      return null
    return [b.left / innerWidth, b.top / innerHeight, b.width / innerWidth, b.height / innerHeight]
  }
  return slot ? null : groups
}

export function validSlot(v) {
  return (
    !!v &&
    Number.isSafeInteger(v.index) &&
    v.index >= 1 &&
    v.index <= 12 &&
    Number.isSafeInteger(v.count) &&
    v.count >= 2 &&
    v.count <= 500 &&
    Number.isSafeInteger(v.position) &&
    v.position >= 1 &&
    v.position <= v.count + 1 &&
    Number.isSafeInteger(v.fingerprint) &&
    v.fingerprint >= 0 &&
    v.fingerprint <= 0xffffffff
  )
}
export function collectionsFor(p) {
  const current = p.screens.find((s) => s.id === p.selected)
  const base = p.screens.find((s) => s.id === current?.auto?.base)
  const pages = [...new Set([current, base, p.screens[0]])]
  return pages
    .filter((s) => s?.pic && !s.error && !s.outdated)
    .flatMap((page) => (page.pic.shell?.collections || []).map((group) => ({ page, group })))
}
