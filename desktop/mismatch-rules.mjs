export const isOpen = (m) => m.state === 'open'
export const openMismatches = (p) => (p.mismatches || []).filter(isOpen)

// Read by both the screen and the saved decision, so a button is never offered for a choice
// that would be refused.
export function choiceBlocked(m, choice) {
  if (!isOpen(m)) return '이미 처리한 불일치예요.'
  if (choice === 'dismiss') return null
  if (!['plan', 'code'].includes(choice)) return '기획과 코드 중 맞는 쪽을 선택하세요.'
  if (m.stale === 'doc' || (m.stale && choice === 'code'))
    return '비교한 기획이나 코드가 바뀌었어요. 다시 분석한 뒤 선택하세요.'
  return null
}
