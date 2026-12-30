import { builtInExample } from './condition-rules.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { analyze, projectFrom, feature, proof, id, record } from './analyze.mjs'
import { pin, sourceRange } from './evidence.mjs'
import { prepare, applyChanges } from './agent.mjs'

const screen = (p, file) => p.screens.find((s) => s.file === file + '.html')

export async function demoProject(data, example, preview) {
  const root = path.join(data, 'examples', id())
  fs.cpSync(example, root, { recursive: true })
  const p = projectFrom(root, await analyze(root))
  p.name = 'Morrow Store'
  p.demo = true
  p.goal = '결제 흐름 완성'
  p.screens = ['index', 'failed', 'success'].map((name) => ({ ...screen(p, name), w: 360, h: 650 }))
  const [order, fail, success] = p.screens
  const first = feature({
    title: '결제 요청',
    condition: '주문 금액을 확인하고 결제를 요청할 수 있다.',
    screen: order.id,
    files: ['index.html', 'failed.html', 'order.js'],
    plan: '결제 금액과 요청 금액이 일치해야 해요.',
    check: '결제하기를 누르고 주문 번호와 전송 금액을 확인하세요.',
    status: 'check',
    box: [0.0667, 0.823, 0.8666, 0.08],
  })
  const retry = feature({
    title: '결제 재시도',
    condition: '결제 실패 후 같은 주문으로 다시 결제할 수 있다.',
    screen: fail.id,
    files: ['index.html', 'failed.html', 'retry.js', 'order.js', 'success.html'],
    check: '결제 실패 화면에서 재시도한 뒤 같은 주문 번호와 금액을 확인하세요.',
    status: 'plan',
    box: [0.0667, 0.823, 0.8666, 0.08],
  })
  const dedup = feature({
    title: '중복 주문 방지',
    condition: '같은 결제 알림이 두 번 와도 주문은 한 번만 처리된다.',
    screen: success.id,
    files: ['success.html', 'receipt.js', 'order.js'],
    check: '동일한 주문의 알림을 두 번 전달한 뒤 처리된 주문 수를 확인하세요.',
    status: 'check',
    plan: '예제 주문 처리기에서 같은 세션의 중복 알림을 한 번만 처리해요.',
  })
  p.features = [first, retry, dedup]
  for (const f of p.features) record(p, f, '이번 목표에 추가됨')
  p.selected = fail.id
  p.focus = retry.id
  for (const s of p.screens) await preview.capture(p, s)
  for (const f of [first, retry]) {
    const pic = p.screens.find((s) => s.id === f.screen).pic
    const el = pic.nodes.find((n) => n.key === (f === first ? '#pay' : '#retry-slot'))
    if (el) f.box = el.box.map((x, i) => x / (i % 2 ? pic.h : pic.w))
  }
  const receipt = sourceRange(p, { file: 'receipt.js', start: 4, end: 9 })
  if (receipt.valid && receipt.quote.includes('paid.has(id)') && receipt.quote.includes('paid.add(id)'))
    pin(p, dedup, {
      kind: 'code',
      method: '예제 코드',
      file: receipt.file,
      start: receipt.start,
      end: receipt.end,
      digest: receipt.digest,
      version: dedup.version,
      note: '주문 ID가 이미 처리된 경우 결제 알림을 무시하도록 구현되어 있어요.',
    })
  if (
    fail.pic?.nodes.some((n) => n.key === '#retry-slot') &&
    !fail.pic.nodes.some((n) => n.key === '#retry')
  )
    pin(p, retry, {
      kind: 'missing',
      method: '예제 실행 화면',
      screen: fail.id,
      src: fail.pic.src,
      box: retry.box,
      version: retry.version,
      note: '실패 화면의 #retry-slot에 재시도 버튼이 없어요.',
    })
  await demoCheck(p, first, preview)
  return p
}
export function decide(p, f, kind) {
  if (!p.demo || p.features[1] !== f || !['here', 'back'].includes(kind) || f.status !== 'plan')
    throw Error('재시도 방식을 다시 확인하세요.')
  f.decision = kind
  f.status = 'build'
  f.plan =
    kind === 'here'
      ? '입력한 정보를 다시 쓰지 않도록 실패 화면에서 같은 주문으로 즉시 재시도합니다.'
      : '결제 수단을 다시 선택할 수 있도록 주문 확인 화면으로 돌아가 같은 주문을 다시 요청합니다.'
  if (kind === 'back') f.files.push('checkout.js')
  if (f.implementation?.kind === 'missing' && !f.implementation.expired)
    pin(p, f, { ...f.implementation, version: f.version + 1 })
  record(p, f, '재시도 방식 결정', { note: f.plan })
  f.messages.push(
    {
      who: 'user',
      text: kind === 'here' ? '이 화면에서 바로 재시도할게.' : '주문 확인으로 돌아가게 해줘.',
    },
    {
      who: 'guide',
      text: '결정한 내용을 기획에 저장했어요. 예제 코드를 적용하면 실제 화면에 버튼이 생겨요.',
    },
  )
}
export function installRetry(p, f) {
  if (!p.demo || p.features[1] !== f || !f.decision || f.status !== 'build')
    throw Error('먼저 재시도 방식을 정해 주세요.')
  const back = f.decision === 'back'
  const edits = [
    {
      file: 'retry.js',
      find: '// 재시도 동작을 결정한 뒤 #retry-slot에 버튼을 연결합니다.',
      replace: [
        'const retry = document.createElement("a");',
        'retry.className = "primary";',
        'retry.id = "retry";',
        'retry.textContent = "' + (back ? '주문 확인 후 다시 결제' : '다시 시도하기') + '";',
        'retry.href = "' +
          (back ? 'index' : 'success') +
          '.html?" + new URLSearchParams({order: orderId, amount, retry: 1});',
        'document.querySelector("#retry-slot").append(retry);',
        ...(back ? ['document.querySelector(".subtle").remove();'] : []),
      ].join('\n'),
    },
  ]
  if (back) {
    edits.push({
      file: 'index.html',
      find: '</body>',
      replace: '<script src="checkout.js"></script></body>',
    })
    edits.push({
      file: 'checkout.js',
      find: '',
      replace:
        'const params = new URLSearchParams(location.search);\nif(params.has("retry")) document.querySelector("#pay").href = "success.html?" + params;',
    })
  }
  const changes = prepare(p.root, edits)
  applyChanges(p.root, changes)
  return changes
}
async function follow(wc, selector) {
  const next = new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 3500)
    wc.once('did-finish-load', () => {
      clearTimeout(timer)
      resolve(true)
    })
  })
  const found = await wc.executeJavaScript('!!document.querySelector("' + selector + '")')
  if (!found) return false
  await wc.executeJavaScript('document.querySelector("' + selector + '").click()').catch(() => {})
  return next
}
export async function demoCheck(p, f, preview) {
  if (!builtInExample(p, f)) throw Error('예제 전용 검사입니다.')
  const i = p.features.indexOf(f)
  if (i === 1 && ['plan', 'build'].includes(f.status))
    throw Error('대화에서 재시도 방식을 선택하고 버튼을 먼저 구현하세요.')
  const pass = await preview.hidden(p, p.screens[i === 2 ? 2 : 0], async (wc) => {
    if (i === 2)
      return wc.executeJavaScript(
        'receivePayment("sample-test") && !receivePayment("sample-test") && receipts.filter(k=>k==="sample-test").length===1',
      )
    if (!(await follow(wc, '#pay'))) return false
    const expected =
      'location.search.includes("order=MW-0248") && location.search.includes("amount=129000") && document.querySelector("#order")?.textContent==="MW-0248" && document.querySelector("#amount")?.textContent==="129,000원"'
    if (!(await wc.executeJavaScript('location.pathname==="/failed.html" && ' + expected))) return false
    if (i === 0) return true
    if (!(await follow(wc, '#retry'))) return false
    if (f.decision === 'back' && !(await follow(wc, '#pay'))) return false
    return wc.executeJavaScript('location.pathname==="/success.html" && ' + expected)
  })
  if (i === 1 && pass && f.decision === 'back') {
    const order = p.features[0]
    if (!order.files.includes('checkout.js')) order.files.push('checkout.js')
    proof(p, order, true, '재시도 흐름에서 최초 주문 번호와 금액 전달 재확인', '예제 실행 검사')
  }
  proof(
    p,
    f,
    !!pass,
    pass
      ? [
          '결제 요청에서 주문 MW-0248과 129,000원 전달 확인',
          '실패 후 재시도하여 MW-0248과 129,000원 유지 확인',
          '같은 세션에서 알림 2건 수신 후 주문 1건 처리 확인',
        ][i]
      : '예상한 결과가 나오지 않았어요. ' + f.check,
    '예제 실행 검사',
  )
}
