import { maxText } from './limits.mjs'
import { id } from './analyze.mjs'
import { hashOf, screenAddress, withoutHash } from './hash-routes.mjs'

// The pages a page links to, as its own navigation names them.
export function addHashScreens(p) {
  for (const base of [...p.screens]) {
    if (base.scene || base.kind !== 'html' || base.error) continue
    for (const { hash, label } of base.pic?.shell?.hashes || []) {
      const url = withoutHash(base.url) + hash
      const known = p.screens.find((s) => !s.scene && s.url === url)
      const title = String(label || '').slice(0, maxText.pageTitle)
      if (known) {
        if (title && known.title === hash.slice(2)) known.title = title
        continue
      }
      add(p, base, url, title || hash.slice(2))
    }
  }
}
function add(p, { file, w, h }, url, title) {
  if (!screenAddress.test(url) || p.screens.filter((s) => hashOf(s.url)).length >= 40) return
  p.screens.push({ id: id(), file, url, title, kind: 'html', w, h })
}
// A request can name a new address the code compares only by its name: 'preview' for '#/preview'.
// It becomes a screen once the saved code holds that name.
export function addAskedScreens(p, text, changes) {
  const base = p.screens.find((s) => !s.scene && s.kind === 'html' && hashOf(s.url))
  if (!base) return
  for (const [, name] of text.matchAll(/(?<![\w/.])#\/([\w-]+(?:\/[\w-]+)*)/g)) {
    const url = withoutHash(base.url) + '#/' + name
    if (p.screens.some((s) => !s.scene && s.url === url)) continue
    const quoted = ["'", '"', '`'].map((q) => q + name + q)
    if (
      changes.some(
        (c) => /\.[cm]?[jt]sx?$|\.html$/.test(c.file) && quoted.some((v) => c.after.includes(v)),
      )
    )
      add(p, base, url, name)
  }
}
