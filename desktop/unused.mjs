import { patterns } from './limits.mjs'
import { readText } from './analyze.mjs'

// A component that nothing loads is in the source and not in the product. A condition written
// from it can never be checked. Only a component file is judged, and only when every way of
// loading it is known: a wrong guess would hide a real function.
const component = /\.[jt]sx$/i
const special =
  /(?:^|\/)(?:(?:index|main|app|root|page|route|layout|template|loading|error|not-found|global-error|default|middleware|preload|renderer|popup|options|background|content)|entry[\w.-]*|_[\w.-]+|\+[\w.-]+|[\w.-]+\.(?:config|stories|story))\.[jt]sx$/i
const byFolder =
  /(?:^|\/)(?:pages|routes|screens|views|islands|stories|demos?|examples?|emails?|templates|pdfs?|functions)\//i
const loader =
  /import\.meta\.glob|require\.context|\bexpo-router\b|unplugin-(?:auto-import|vue-components)/
// Any path written in the code: './cart', '~/shop/cart.tsx', "src/cart.jsx --out".
const mentioned = /((?:[\w.$@~()[\]-]*\/)+[\w.$-]+?)(?:\.[cm]?[jt]sx?)?(?=['"`\s?#])/g
// A list of a project's files, such as an index made by a tool, loads none of them.
const describes = (file) =>
  /\.json$/i.test(file) && !/(?:^|\/)(?:package|manifest|app|angular|project)\.json$/i.test(file)
const stem = (file) => file.slice(file.lastIndexOf('/') + 1).replace(component, '')

const byScan = new WeakMap()
export function unusedFiles(p) {
  if (!byScan.has(p.scan)) byScan.set(p.scan, find(p))
  return byScan.get(p.scan)
}
function find(p) {
  const none = new Set()
  const { files, edges = [], truncated } = p.scan
  // With a part of the project unread, a missing import proves nothing.
  if (truncated) return none
  const screens = new Set(p.screens.map((s) => s.file))
  const open = new Set(
    Object.keys(files).filter(
      (f) =>
        component.test(f) &&
        files[f].type !== 'test' &&
        !screens.has(f) &&
        !special.test(f) &&
        !byFolder.test(f),
    ),
  )
  if (!open.size) return none
  const total = open.size
  const imports = new Map()
  for (const [from, to] of edges) imports.set(from, [...(imports.get(from) || []), to])
  const names = new Map()
  for (const f of open) names.set(stem(f), [...(names.get(stem(f)) || []), f])
  const queue = Object.keys(files).filter(
    (f) => !open.has(f) && !['test', 'asset', 'doc'].includes(files[f].type),
  )
  const use = (f) => open.delete(f) && queue.push(f)
  for (const file of queue) {
    for (const to of imports.get(file) || []) use(to)
    let text
    try {
      text = readText(p.root, file)
    } catch {
      if (patterns.script.test(file)) return none
      continue
    }
    if ((patterns.script.test(file) || /\.json$/i.test(file)) && loader.test(text)) return none
    if (describes(file)) continue
    for (const [, written] of text.matchAll(mentioned)) {
      const name = written.slice(written.lastIndexOf('/') + 1)
      const tail = '/' + written.replace(/^(?:\.{0,2}\/|[@~]\/)+/, '')
      for (const f of names.get(name) || []) if (('/' + f.replace(component, '')).endsWith(tail)) use(f)
    }
  }
  // Most of the components unused means that they are loaded in a way this does not know.
  return open.size > total * 0.4 ? none : open
}
