import { maxText } from './limits.mjs'
import { randomUUID } from 'node:crypto'
import { indexMessages, projectConversation } from './conversation.mjs'

function createThread() {
  return { id: randomUUID(), title: '새 대화', updatedAt: Date.now() }
}

// The active thread uses the original per-screen and per-feature message arrays.
// Inactive conversations live only in the private project profile.
export function syncThread(p) {
  const before = p.chatSequence
  indexMessages(p)
  let thread = p.threads?.find((t) => t.id === p.activeThread)
  if (!thread) {
    thread = createThread()
    ;(p.threads ??= []).push(thread)
    p.activeThread = thread.id
    for (const screen of p.screens) for (const image of screen.images || []) image.thread ??= thread.id
  } else if (before === p.chatSequence) return
  thread.updatedAt = Date.now()
  if (!thread.named) {
    const first = projectConversation(p).find(({ message }) => message.who === 'user')
    if (first) {
      thread.title = first.message.text.trim().replace(/\s+/g, ' ').slice(0, 44) || '새 대화'
      thread.named = true
    }
  }
}

export function editThread(p, { action, id, title }) {
  const active = p.threads.find((t) => t.id === p.activeThread)
  let target = p.threads.find((t) => t.id === id)
  if (action !== 'new' && !target) throw Error('대화를 찾을 수 없어요.')
  if (action === 'rename') {
    if (typeof title !== 'string' || !title.trim() || title.length > maxText.thread)
      throw Error('대화 이름을 ' + maxText.thread + '자 이내로 입력하세요.')
    target.title = title.trim()
    target.named = true
    return
  }
  if (action === 'pin') {
    target.pinned = !target.pinned
    return
  }
  if (action === 'remove') {
    p.threads = p.threads.filter((t) => t !== target)
    if (active !== target) return
    target = p.threads.toSorted((a, b) => b.updatedAt - a.updatedAt)[0]
  } else if (action === 'new') target = null
  else if (action !== 'switch') throw Error('지원하지 않는 대화 작업입니다.')
  if (active === target) return
  if (!target) {
    target = createThread()
    p.threads.unshift(target)
  }
  const saved = (active.saved = { selected: p.selected, focus: p.focus, messages: {}, drafts: {} })
  const next = target.saved
  for (const owner of [...p.screens, ...p.features, ...(p.archived || [])]) {
    if (owner.messages?.length) saved.messages[owner.id] = owner.messages
    owner.messages = next?.messages[owner.id] || []
    if (owner.chatDraft) saved.drafts[owner.id] = owner.chatDraft
    if (next?.drafts[owner.id]) owner.chatDraft = next.drafts[owner.id]
    else delete owner.chatDraft
  }
  if (p.screens.some((s) => s.id === next?.selected)) p.selected = next.selected
  const feature = p.features.find((f) => f.id === next?.focus)
  p.focus =
    feature && (feature.screen === p.selected || feature.links?.some((l) => l.screen === p.selected))
      ? feature.id
      : null
  p.activeThread = target.id
  delete target.saved
  delete p.reviewSession
}
