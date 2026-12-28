// Registration copies up to 30 messages into the new condition for its AI context.
// In older profiles the JSON copies lack an identity. Match only that known prefix.
function matchRegistration(p, feature) {
  const messages = feature.messages
  const end = messages.findIndex(
    (m) => m.who === 'guide' && /^완료 조건 \d+개를 등록했어요\.$/.test(m.text),
  )
  if (end < 1 || end > 30) return
  const source = p.screens.find((s) => s.id === feature.screen)?.messages
  if (!source) return
  const copied = messages.slice(0, end)
  const start = source.findIndex((_, i) =>
    copied.every((m, j) => {
      const original = source[i + j]
      return (
        original &&
        m.who === original.who &&
        m.text === original.text &&
        m.selection === original.selection
      )
    }),
  )
  if (start >= 0) copied.forEach((m, i) => (m.order = source[start + i].order))
}

// Keep the original per-target arrays. Copies made during a turn share the same
// message objects until the next save, so they receive the same project order.
export function indexMessages(p) {
  let order = p.chatSequence ?? 0
  for (const owner of [...p.screens, ...p.features, ...(p.archived || [])]) {
    if (!owner.messages?.length) continue
    if (p.chatSequence == null && owner.chatGroup) matchRegistration(p, owner)
    for (const message of owner.messages) message.order ??= ++order
  }
  if (order) p.chatSequence = order
}

export function projectConversation(p) {
  const entries = new Map()
  for (const owner of [...p.screens, ...p.features]) {
    for (const message of owner.messages || []) {
      if (!entries.has(message.order)) entries.set(message.order, { owner, message })
    }
  }
  return [...entries.values()].sort((a, b) => a.message.order - b.message.order)
}
