const params = new URLSearchParams(location.search)
const orderId = params.get('order') || 'MW-0248'
const amount = Number(params.get('amount') || 129000)
document.querySelector('#order').textContent = orderId
document.querySelector('#amount').textContent = amount.toLocaleString('ko-KR') + '원'
