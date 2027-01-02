// What the user settled for the whole project: names, limits, things to leave alone. A request
// goes to the AI with the last few messages only, so these are kept apart from the conversation.
// They stay in the private project record and are never written to the shared one.
import { id } from './analyze.mjs'
import { canonical } from './planned.mjs'
import { secret } from './discovery.mjs'
import { projectConversation } from './conversation.mjs'

const most = 60
export const agreementsFor = (p) => (p.agreements || []).map(({ text }, i) => ({ number: i + 1, text }))
export function keepAgreements(p, list = []) {
  const known = p.agreements || []
  const gone = new Set()
  const added = []
  for (const { text, replaces } of list.slice(0, 20)) {
    const said = String(text || '')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 300)
    if (secret.test(said)) continue
    for (const n of replaces) if (known[n - 1]) gone.add(known[n - 1])
    const same = [...known.filter((x) => !gone.has(x)), ...added]
    if (said && !same.some((x) => canonical(x.text) === canonical(said)))
      added.push({ id: id(), text: said, at: Date.now() })
  }
  if (!added.length && !gone.size) return { added, removed: [] }
  p.agreements = [...known.filter((x) => !gone.has(x)), ...added].slice(-most)
  return {
    added,
    removed: [...gone].filter((x) => !added.some((a) => canonical(a.text) === canonical(x.text))),
  }
}
// Earlier requests of this conversation that the recent messages no longer hold.
export const earlierRequests = (p, recent) =>
  projectConversation(p)
    .map(({ message }) => message)
    .filter((m) => m.who === 'user' && !recent.includes(m))
    .slice(-15)
    .map((m) => m.text.slice(0, 700))
