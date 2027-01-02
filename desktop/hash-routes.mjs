// Screens a static page switches between with the part of its address after '#'. They share one
// file, so the address alone tells them apart.
// Free of file access, since the screen uses the address rules as well.

const name = '[\\p{L}\\p{N}_-]+(?:/[\\p{L}\\p{N}_-]+)*'
const literal = new RegExp('["\'`]#/(' + name + ')/?(?=["\'`?])', 'gu')
const written = /(?<![\p{L}\p{N}/.])#\//gu
export const readsHash = (text) => /\blocation\s*\.\s*hash\b|\bhashchange\b/.test(text)
export const hashesIn = (text) => [...new Set([...text.matchAll(literal)].map((m) => m[1]))]
export const hashOf = (url) => (/#\/.+$/.exec(url || '') || [''])[0]
export const withoutHash = (url) => url.replace(/#.*$/, '')
// An address a screen can have: a path, with the route after '#' when the page has one.
export const screenAddress = new RegExp('^/(?!/)[^\\\\?#]{0,349}(?:#/' + name + ')?$', 'u')

// The one screen a message names by its address, or nothing when it names several or none. A
// Korean ending can follow the address at once: '#/orders의' is about '#/orders'.
export function screenNamed(p, text) {
  const pages = p.screens.filter((s) => !s.scene && s.kind === 'html')
  if (!pages.some((s) => hashOf(s.url))) return
  const routes = [...new Set(pages.map((s) => hashOf(s.url) || '#/'))].sort(
    (a, b) => b.length - a.length,
  )
  const named = new Set()
  for (const { index } of text.matchAll(written)) {
    const rest = text.slice(index)
    named.add(routes.find((r) => rest.startsWith(r) && !/^[\w/-]/.test(rest.slice(r.length))))
  }
  if (named.size !== 1) return
  const [route] = named
  const found = pages.filter((s) => (hashOf(s.url) || '#/') === route)
  return found.length === 1 ? found[0] : undefined
}
