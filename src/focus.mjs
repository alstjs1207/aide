// The browser drops the focus when the focused control disappears or is disabled, and the next
// Tab then starts at the top of the window. For keyboard use, the focus goes on from the place
// where it was: the opener of a closed dialog, or the next control after a removed one.
const stops =
  'a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"]), iframe'
const usable = (el) =>
  el.isConnected &&
  !el.matches(':disabled') &&
  !el.closest('[inert]') &&
  el.checkVisibility({ visibilityProperty: true })

export function keepFocus(doc = document) {
  const view = doc.defaultView
  let keyboard = false
  let last = null // The control in use, with every control around it in reading order.
  let outside = null // The same for the page behind an open dialog.
  let planned = false
  let waited = 0

  const lost = () => !doc.activeElement || doc.activeElement === doc.body
  const nextTo = ({ el, order, at }) =>
    [el, ...order.slice(at + 1), ...order.slice(0, at).reverse()].find(usable)

  function check() {
    planned = false
    if (!keyboard || !last || !lost()) return (waited = 0)
    // While a short request runs, its own button is disabled and may come back.
    if (last.el.isConnected && !usable(last.el) && waited++ < 20)
      return (planned = !!view.setTimeout(check, 75))
    waited = 0
    const inDialog = last.dialog && !(last.dialog.isConnected && last.dialog.open)
    const target = nextTo((inDialog && outside) || last)
    if (target) target.focus()
  }
  const plan = () => {
    if (planned || !keyboard || !last || !lost()) return
    planned = true
    view.requestAnimationFrame(check)
  }

  doc.addEventListener('keydown', () => (keyboard = true), true)
  doc.addEventListener('pointerdown', () => (keyboard = false), true)
  doc.addEventListener('focusin', ({ target }) => {
    const dialog = target.closest('dialog')
    const order = [...(dialog || doc).querySelectorAll(stops)]
    last = { el: target, order, at: order.indexOf(target), dialog }
    if (!dialog) outside = last
  })
  // Leaving a control that is still there was meant, for example closing a search field. A
  // removed control also says goodbye while it is still in place, so look a moment later.
  doc.addEventListener('focusout', ({ target, relatedTarget }) => {
    if (relatedTarget || !doc.hasFocus()) return
    view.setTimeout(() => {
      if (last?.el === target && lost() && usable(target)) last = null
    })
  })
  new view.MutationObserver(plan).observe(doc.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['disabled', 'hidden', 'open', 'inert'],
  })
}
