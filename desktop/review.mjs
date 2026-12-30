import { patterns } from './limits.mjs'
// Shared by the local chat router and the canvas. No model-produced text can
// attest a result. Only a user reply to the currently open check is eligible.
// '공유 카드' names a thing the app draws. Only sharing itself leaves the app.
export const sharing =
  '공유(?!(?:할|용)?\\s?(?:카드|이미지|그림|사진|문구|텍스트|메시지|파일|PNG|화면|미리보기)(?!\\s?(?:보내|전송)))'
export const purposes = {
  auth: [
    '계정 인증',
    '실제 계정으로 로그인 후 계정 정보를 확인하세요.',
    /로그인|본인 인증|회원가입|sign[ -]?in|log[ -]?in|OAuth/i,
  ],
  share: [
    '기기 공유',
    '공유창에서 전달된 내용과 수신 결과를 확인하세요.',
    RegExp(sharing + '|share', 'i'),
  ],
  payment: ['결제 환경', '테스트 결제 환경에서 승인 결과를 확인하세요.', /결제|checkout|payment/i],
  write: [
    '서버 등록',
    '테스트 환경에서 제출한 기록이 다시 조회되는지 확인하세요.',
    /등록|제출|서버.*저장|업로드|전송|submit|upload/i,
  ],
  read: [
    '서버 응답',
    '서비스에 연결해 실제 응답과 표시 내용을 대조하세요.',
    /랭킹|순위|서버|API|조회|leaderboard/i,
  ],
  device: [
    '실제 기기',
    '지원되는 기기에서 실제 동작을 확인하세요.',
    /푸시 알림|카메라|기기 권한|위치 권한|마이크|구독하기|이미지 저장|사진 저장|파일 저장/i,
  ],
}
export function purpose(title, condition, refs = []) {
  const explicit = refs.find((k) => k.startsWith('H:'))?.slice(2)
  if (Object.hasOwn(purposes, explicit)) return explicit
  const what = title + ' ' + condition
  if (
    /실패 안내|오류 안내|오류 표시|연결 실패|오류 화면|버튼 표시|(?:화면|창|모달|목록|메뉴|랭킹) 열기|미리보기|이미지 (생성|준비)|PNG 생성/.test(
      title,
    )
  )
    return
  for (const key of ['payment', 'share', 'auth', 'write', 'read', 'device']) {
    if (!purposes[key][2].test(title)) continue
    if (key === 'write' && !/서버|계정|랭킹|순위|원격|업로드|전송|제출|등록 요청|API/.test(what))
      continue
    if (key === 'read' && !/랭킹|순위|서버|원격|API|leaderboard/i.test(what)) continue
    return key
  }
}
export function reviewKind(f) {
  if (!f || f.autoTest || f.supplement || ['plan', 'design', 'build', 'backend'].includes(f.status))
    return
  return f.reviewKind || purpose(f.title, f.condition)
}
export const needsReview = (f) => !!reviewKind(f) && f.status !== 'verified'
export function anchorFor(page, kind, key, title = '') {
  if (!page?.pic?.nodes || !kind || page.outdated || page.error) return
  const dialog = page.pic.nodes.some((n) => n.tag === 'dialog')
  const personal = kind === 'read' && patterns.personal.test(title)
  const nodes = page.pic.nodes.filter(
    (n) =>
      (!dialog || n.inDialog) &&
      (['a', 'button'].includes(n.tag) || n.role === 'button') &&
      (personal ? patterns.personal.test(n.label) : purposes[kind][2].test(n.label)) &&
      n.box?.[2] > 0 &&
      n.box[3] > 0,
  )
  const exact = nodes.filter((n) => n.key === key)
  const node = exact.length === 1 ? exact[0] : nodes.length === 1 ? nodes[0] : null
  if (!node) return
  return { key: node.key, box: node.box.map((v, i) => v / (i % 2 ? page.pic.h : page.pic.w)) }
}
export const sessionFor = (p, f) =>
  f && p.focus === f.id && p.reviewSession?.id === f.id ? p.reviewSession : null
// Adding a condition is not a check of one that exists, even when a check is asked for next.
// '랭킹 등록 검증해 줘' still names an existing condition.
const registers = (text) =>
  /(?:조건|항목|목표)\s*(?:으로|로|에)\s*(?:새로\s*)?(?:등록|저장|넣|올려|올리|만들)/.test(text) ||
  /(?:새|신규)\s*(?:완료\s*)?조건/.test(text) ||
  /(?:등록|저장)(?:하고|하고서|한\s*(?:뒤|후|다음)|해\s*(?:두고|놓고|서|주고))(?:에)?[\s,]*(?:나서\s*)?(?:바로\s*|이어서\s*|직접\s*)?(?:확인|검증|테스트|체크|실행)/.test(
    text,
  )
export function reviewIntent(p, f, value) {
  if (p.demo) return
  const text = value.trim()
  const current = sessionFor(p, f)
  const simple = text.replace(/[\s.!。~,]/g, '')
  if (current) {
    if (/^(취소|그만|중단|나중에|보류|검증취소|확인취소|나중에할게|확인중단)$/.test(simple))
      return { action: 'cancel' }
    if (/[?？]/.test(text) || /비밀번호|인증번호|인증코드|token|@|\d{5}/i.test(simple))
      return { action: 'clarify' }
    if (
      /^(?:응|네|예|넵)?(?:직접)?(?:잘됐어(?:요)?|통과(?:로기록해줘|했어(?:요)?)?|성공(?:했어(?:요)?)?|정상(?:이야|이에요|적으로)?(?:작동|동작|처리)?(?:됐어|됐어요|됩니다|해요|해|했어|확인|완료|임)?)$/.test(
        simple,
      )
    )
      return { action: 'pass' }
    if (
      /^(?:아니|아니요)?(?:실패(?:했어(?:요)?)?|안(?:돼|돼요|됨|됐어|됐어요)|동작하지않아|오류발생|실패로기록해줘)$/.test(
        simple,
      )
    )
      return { action: 'fail' }
    const named =
      /등록/.test(simple) && reviewKind(f) !== 'write' ? undefined : purposes[reviewKind(f)]?.[2]
    if (
      named?.test(simple) &&
      /^(?:로그인|공유|결제|랭킹조회|랭킹등록|기록등록)(?:이|가)?(?:안돼|안됐어|실패했어|실패)(?:요)?$/.test(
        simple,
      )
    )
      return { action: 'fail' }
    if (
      named?.test(simple) &&
      !/(아직|미확인|못|않|실패|안되|안돼|안됐|아니|지만|부분|일부|다른|오류)/.test(simple) &&
      /^(?:응|네)?(?:직접)?(?:로그인|공유|결제|랭킹조회|랭킹등록|기록등록)(?:이|을|를|도)?(?:정상적으로)?(?:성공|완료|됐어|잘됐어|정상)(?:했어|했어요|이야|이에요|요)?$/.test(
        simple,
      )
    )
      return { action: 'pass' }
  }
  if (
    /(?:확인|검증|테스트|체크|실행)(?:해|해줘|해줘요|하자|해보자|해주세요|시작|할게|할래|진행해줘)?$/.test(
      simple,
    ) &&
    !/[?？]|모두|전부|미검증|나머지|구현|수정|추가|취소|하지마|기획/.test(text) &&
    !registers(text)
  ) {
    const available = p.features.filter((x) => reviewKind(x))
    const named = available.filter((x) =>
      simple.includes(x.title.replace(/\s/g, '').replace(/하기$/, '')),
    )
    const hits = named.length
      ? named
      : available.filter(
          (x) => purposes[reviewKind(x)][2].test(simple) || purposes[reviewKind(x)][2].test(text),
        )
    let choices = hits
    if (hits.length > 1) {
      const byAction = /등록|제출|업로드/.test(simple)
        ? 'write'
        : /조회|순위|랭킹/.test(simple)
          ? 'read'
          : null
      const matched = hits.filter((x) => reviewKind(x) === byAction)
      if (matched.length) choices = matched
      const keywords =
        simple.match(/내순위|내기록|내정보|랭킹|순위|전체|개인|점수|기록|이미지|공유|저장/g) || []
      const specific = choices.filter((x) =>
        keywords.some((word) => x.title.replace(/\s/g, '').includes(word)),
      )
      if (specific.length) choices = specific
    }
    const target =
      reviewKind(f) && /^이(기능|조건)/.test(simple)
        ? f
        : choices.length === 1
          ? choices[0]
          : !choices.length &&
              reviewKind(f) &&
              /^(이기능|이조건|직접|다시|기능)?(확인|검증|테스트)/.test(simple)
            ? f
            : null
    if (target) return { action: 'begin', target }
    if (choices.length > 1) return { action: 'choose', choices }
  }
  if (current) return { action: 'clarify' }
}
