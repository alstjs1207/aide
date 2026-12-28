import React, { useState } from 'react'
import {
  Hand,
  ChevronRight,
  ChevronDown,
  ArrowUpRight,
  ShieldCheck,
  CircleAlert,
  CircleCheck,
  Play,
} from 'lucide-react'
import { useDesk, pos } from './ui'
import { anchorFor, reviewKind, needsReview, purposes, sessionFor } from '../desktop/review.mjs'
import './review.css'

function useChoose() {
  const { pick, setMode, setTab } = useDesk()
  return async (f) => {
    await pick(f.screen, f.id, true)
    setTab('proof')
    setMode('current')
  }
}
export function ReviewQueue() {
  const { p, busy, pick, setMode, setTab } = useDesk()
  const count = p.features.filter(needsReview).length
  if (!count || p.demo) return null
  return (
    <button
      className="reviewNav reviewQueue"
      disabled={!!busy}
      onClick={async () => {
        const page = p.screens.find((x) => !x.chatDraft) || p.screens[0]
        await pick(page.id, null, true)
        setTab('proof')
        setMode(p.screens.length > 1 ? 'flow' : 'current')
        requestAnimationFrame(() => {
          document.querySelector('.verification .reviewList')?.scrollIntoView({ block: 'start' })
        })
      }}
    >
      <Hand size={15} /> 사용자 확인 필요 <b>{count}</b>
    </button>
  )
}
export function ReviewList() {
  const { p, busy } = useDesk()
  const choose = useChoose()
  const rows = p.features.filter(needsReview)
  if (!rows.length || p.demo) return null
  return (
    <section className="reviewList">
      <header>
        <Hand size={15} /> 사용자 확인 필요 <b>{rows.length}</b>
      </header>
      {rows.map((f) => (
        <button key={f.id} disabled={!!busy} onClick={() => choose(f)}>
          <span>
            <b>{f.title}</b>
            <small>{f.status === 'failed' ? '실패 · 다시 확인' : purposes[reviewKind(f)][0]}</small>
          </span>
          <ChevronRight size={15} />
        </button>
      ))}
      <footer>항목을 선택하거나 대화로 확인을 요청하세요.</footer>
    </section>
  )
}

export function ReviewDetail({ start }) {
  const { p, f, busy, modalOpen, run } = useDesk()
  const kind = reviewKind(f)
  if (!kind || p.demo) return null
  const session = sessionFor(p, f),
    [label, help] = purposes[kind]
  const done = f.status === 'verified'
  const failed = f.status === 'failed'
  const placed = anchorFor(
    p.screens.find((s) => s.id === f.screen),
    kind,
    f.reviewTarget,
    f.title,
  )
  const Icon = done ? CircleCheck : failed ? CircleAlert : Hand
  const tested = p.features.filter(
    (x) => x.screen === f.screen && x.status === 'verified' && x.supplement?.kind === 'download',
  )
  return (
    <section className="reviewDetail" data-state={f.status}>
      <header>
        <Icon size={15} />
        {session
          ? '사용자 확인 중'
          : done
            ? '직접 확인 통과'
            : failed
              ? '직접 확인 실패'
              : '사용자 확인 필요'}
        <small>{label}</small>
      </header>
      {f.plan && (
        <div>
          <strong>{f.implementation?.expired ? '이전 분석' : '분석 내용'}</strong>
          <p>{f.plan}</p>
        </div>
      )}
      {(kind === 'share' || kind === 'device') &&
        tested.map((q) => (
          <div key={q.id} className="checkedFact">
            <ShieldCheck size={14} />
            {q.title} · 통과
          </div>
        ))}
      {!done || session ? (
        <div>
          <strong>직접 확인할 내용</strong>
          {!placed && <p>이 장면에는 해당 버튼이 보이지 않아 화면에 표시했습니다.</p>}
          <p>{f.check || help}</p>
        </div>
      ) : (
        <p>{f.proof?.note}</p>
      )}
      {session ? (
        <>
          <div className="reviewActions">
            {session.url ? (
              <button
                className="secondary"
                disabled={!!busy}
                title={session.url}
                onClick={() => run('reviewBrowser', { feature: f.id })}
              >
                <ArrowUpRight size={15} />
                <span className="ell">{new URL(session.url).hostname} 열기</span>
              </button>
            ) : (
              <button className="secondary" onClick={() => modalOpen('live')}>
                <Play size={14} /> 로컬 화면 실행
              </button>
            )}
            <small>
              {session.url
                ? '프로젝트에 선언된 주소입니다. 실제 서비스에서 확인하세요.'
                : '외부 연동은 실제 서비스 또는 테스트 환경에서 확인하세요.'}
            </small>
          </div>
          <footer>
            모두 확인한 뒤 <b>“통과”</b> 또는 <b>“실패”</b>라고 답하세요. 중단하려면 “취소”를 입력하세요.
            비밀번호와 인증 코드는 입력하지 마세요.
          </footer>
        </>
      ) : (
        <button className="reviewStart" disabled={!!busy || p.offline} onClick={start}>
          <Hand size={14} />
          {done || failed ? '다시 확인하기' : '대화로 확인 시작'}
          <ChevronRight size={15} />
        </button>
      )}
    </section>
  )
}
export function FlowReviews({ page }) {
  const { p } = useDesk()
  const choose = useChoose()
  if (p.demo) return null
  return p.features
    .filter((f) => f.screen === page.id && needsReview(f))
    .map((f) => (
      <button
        key={f.id}
        className="flowReview"
        title={f.title + ' · 사용자 확인 필요'}
        onClick={() => choose(f)}
      >
        <Hand size={13} />
        <span className="ell">{f.title}</span>
        <ChevronRight size={12} />
      </button>
    ))
}
export function ReviewMarkers({ page }) {
  const { p, f: focus } = useDesk()
  const choose = useChoose()
  const [opened, open] = useState(null)
  if (p.demo || page.example) return null
  const items = p.features.filter(
    (f) => f.screen === page.id && reviewKind(f) && (needsReview(f) || f.id === focus?.id),
  )
  const active = items.find((f) => f.id === focus?.id)
  const seen = new Set()
  const rows = (active ? [active] : items).map((f) => {
    const anchor = anchorFor(page, reviewKind(f), f.reviewTarget, f.title)
    const key = anchor?.box.join(',')
    const placed = anchor && !seen.has(key)
    seen.add(key)
    return { f, anchor, placed }
  })
  // Items without a place on the screen used to stack over its lower third, hiding the
  // buttons there. Several of them fold into one count that opens the list on request.
  const loose = rows.filter((row) => !row.placed)
  const folds = loose.length > 1
  const unfolded = folds && opened === page.id
  return (
    <>
      {rows.map(({ f, anchor, placed }) => {
        if (!placed && folds && !unfolded) return null
        const badge =
          f.status === 'verified' ? '확인 완료' : f.status === 'failed' ? '확인 실패' : '사용자 확인'
        const index = loose.findIndex((row) => row.f === f) + (folds ? 1 : 0)
        return (
          <button
            className={placed ? 'reviewMark' : 'reviewFlag'}
            key={f.id}
            data-state={f.status}
            data-down={placed && anchor.box[1] < 0.08}
            data-right={placed && anchor.box[0] > 0.6}
            aria-label={f.title + ' · ' + badge}
            title={f.title + ' · ' + badge}
            style={placed ? pos(anchor.box) : { bottom: 10 + index * 30 }}
            onClick={() => choose(f)}
          >
            <span>
              <Hand size={12} />
              {placed ? badge : f.title + ' · ' + badge}
            </span>
          </button>
        )
      })}
      {folds && (
        <button
          className="reviewFlag reviewFold"
          aria-expanded={unfolded}
          title={unfolded ? '목록 접기' : '위치를 정하지 못한 확인 항목 보기'}
          style={{ bottom: 10 }}
          onClick={() => open(unfolded ? null : page.id)}
        >
          <span>
            <Hand size={12} />
            사용자 확인 {loose.length}
            {unfolded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </span>
        </button>
      )}
    </>
  )
}
