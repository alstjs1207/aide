import { proof, scopeOf } from './analyze.mjs'
import { reviewKind, sessionFor } from './review.mjs'
import { publicOrigin } from './public-check.mjs'

export async function reviewChat(service, p, f, intent, text, signal) {
  const { action, target } = intent
  const feature = target || f
  const tell = (text) => feature.messages.push({ who: 'guide', text })
  const session = sessionFor(p, f)
  if (action === 'choose') {
    delete p.reviewSession
    const owner = f || p.screens.find((s) => s.id === p.selected)
    owner.messages ||= []
    owner.messages.push({
      who: 'guide',
      text:
        '확인할 기능을 하나 골라 이름과 함께 다시 요청하세요. ' +
        intent.choices.map((x) => x.title).join(' · '),
      links: intent.choices.map(({ id }) => ({ kind: 'condition', id })),
    })
    return
  }
  if (action === 'begin') {
    await service.refresh(false, signal)
    if (signal?.aborted || !reviewKind(feature)) throw Error('확인할 조건을 다시 선택하세요.')
    p.selected = feature.screen
    p.focus = feature.id
    p.reviewSession = {
      id: feature.id,
      version: feature.version,
      scope: scopeOf(p, feature).key,
      started: Date.now(),
      url: publicOrigin(p) || undefined,
    }
    tell(
      feature.title +
        ' 확인을 시작합니다. 검증 탭에서 확인할 내용을 보고 실제 환경에서 테스트한 뒤, 대화에 “통과” 또는 “실패”라고 답해 주세요.',
    )
    return
  }
  if (!session) throw Error('먼저 확인할 기능을 선택하세요.')
  if (action === 'clarify') {
    tell(
      '결과를 저장하지 않았어요. 모든 조건을 확인했다면 “통과”, 문제가 있다면 “실패”, 다른 작업은 “취소” 후 진행하세요. 계정 정보는 입력하지 마세요.',
    )
    return
  }
  if (action === 'cancel') {
    delete p.reviewSession
    tell('직접 확인을 중단했어요. 이전 검증 상태를 유지합니다.')
    return
  }
  await service.refresh(false, signal)
  if (
    signal?.aborted ||
    f.version !== session.version ||
    scopeOf(p, f).key !== session.scope ||
    !reviewKind(f) ||
    f.files.some((k) => !p.scan.files[k])
  ) {
    delete p.reviewSession
    tell('확인 중 조건이나 연결 파일이 변경되어 저장하지 않았어요. 현재 버전에서 다시 확인하세요.')
    return
  }
  const pass = action === 'pass'
  if (!pass && action !== 'fail') throw Error('확인 결과를 다시 알려 주세요.')
  const note = (pass ? '사용자 확인 통과 · ' : '사용자 확인 실패 · ') + f.condition
  proof(p, f, pass, note, '사용자 직접 확인 · 대화')
  delete p.reviewSession
  f.messages.push({ who: 'user', text: text.trim().slice(0, 100) })
  tell((pass ? '통과' : '실패') + '로 기록했습니다. 기능 맵과 마일스톤에 반영했어요.')
}
