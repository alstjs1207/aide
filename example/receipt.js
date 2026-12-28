// 예제 주문 처리기. 한 세션에서 동일한 주문의 결제 알림이 다시 오면 무시합니다.
const paid = new Set()
const receipts = []
function receivePayment(id) {
  if (paid.has(id)) return false
  paid.add(id)
  receipts.push(id)
  return true
}
receivePayment(orderId)
