import { summarize } from '../desktop/progress.mjs'

// The web renderer has no desktop bridge. Only the outer Aide may open a
// project. Use a local design example so previewing Aide cannot recurse.
export function previewWorkspace() {
  const screens = [
    ['index.html', '주문 확인', '주문 내역', ['무드 헤드폰 H1', '129,000원']],
    ['failed.html', '결제 실패', '결제에 실패했어요', ['주문 번호 MW-0248', '다른 결제 수단 선택']],
    ['success.html', '주문 완료', '주문이 완료됐어요', ['주문 내역 보기']],
  ]
  const features = screens.map(([file, title, label, items]) => ({
    id: 'plan-' + file,
    screen: file,
    title,
    condition: label,
    files: [file],
    status: 'design',
    messages: [],
    box: [0.07, 0.19, 0.86, 0.33],
    layout: { kind: 'card', label, items },
  }))
  const p = {
    id: 'preview',
    name: 'Morrow Store',
    demo: true,
    goal: '결제 흐름 완성',
    selected: screens[0][0],
    focus: features[0].id,
    screens: screens.map(([file, title]) => ({
      id: file,
      file,
      title,
      url: '/' + file,
      w: 360,
      h: 650,
    })),
    scan: {
      files: Object.fromEntries(screens.map(([file]) => [file, { type: 'code' }])),
      edges: [
        ['index.html', 'failed.html'],
        ['index.html', 'success.html'],
      ],
    },
    features,
    proposals: [],
    activity: [],
    threads: [{ id: 'example', title: '새 대화' }],
    activeThread: 'example',
  }
  const report = summarize(
    features.map(({ id }) => ({ id, weight: 1, state: 'unknown', unknown: true })),
  )
  return { p, report, list: [], observations: { entries: [] } }
}
