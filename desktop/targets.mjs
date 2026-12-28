// Serialized into both the isolated inspector and the goal preview. Keep element
// references local to the frame. The original and rearranged views share hit testing.
export function viewportBox(el) {
  const r = el.getBoundingClientRect()
  const x = Math.max(0, r.x),
    y = Math.max(0, r.y)
  return [x, y, Math.min(innerWidth, r.right) - x, Math.min(innerHeight, r.bottom) - y].map(Math.round)
}

export function visibleTargets(bounds) {
  return [
    ...document.querySelectorAll(
      'button,a[href],input:not([type=password]),textarea,select,[role=button],[role=tab],[role=menuitem],[role=img],[role=progressbar],[role=status],li,label,h1,h2,h3,dialog[open],img,canvas,video,strong[id],output,header,nav,section,form,article,p,[data-feature],#retry-slot',
    ),
  ]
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
    .slice(0, 160)
    .map((el) => ({
      box: bounds(el),
      el,
      label: (
        el.getAttribute('aria-label') ||
        el.alt ||
        el.innerText ||
        el.placeholder ||
        el.id ||
        el.localName
      )
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, 65),
      tag: el.localName,
      key: (el.id ? '#' + el.id : el.localName).slice(0, 100),
    }))
    .sort((a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3])
}
