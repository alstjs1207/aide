import React from 'react'
import { History, ChevronDown, CheckCheck, FileClock, CircleAlert } from 'lucide-react'
import { useDesk } from './ui'
import { gestures } from './flowModel.mjs'
import './observationHistory.css'

const time = (at) =>
  new Date(at).toLocaleString('ko-KR', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
const result = (r) => r.checks?.at(-1)?.actual || r.changes?.[0] || r.timing?.[0] || '표시 변화 없음'
function status(r, last) {
  if (r.stale) return '다시 관찰 필요'
  if (last?.results.some((v) => v.id === r.id) && r.files.length)
    return r.changed ? '결과 변경' : '다시 관찰함'
  return last && r.observedAt <= last.at ? '유지' : '저장됨'
}
export function ObservationShelf({ open }) {
  const { observations: book, busy, progress, p } = useDesk()
  if (!book) return null
  const { entries, last, warning, imported, external } = book
  const plans = book.planned || []
  const checks = [...entries, ...plans].flatMap((r) => r.checks || [])
  const observedOnly = entries.filter((r) => !r.stale && r.observed && !r.checks?.length).length
  const count = (status) => checks.filter((c) => c.status === status).length
  if (!entries.length && !warning && !imported && !plans.length) return null
  const working = busy && progress?.includes('동작 재검증')
  const pending = entries.filter((r) => r.stale).length
  return (
    <details className="obsShelf">
      <summary>
        <History size={15} />
        관찰 기록 <b>{entries.length + imported}</b>
        {!!checks.length && <span className="obsCount">코드 대조 · 일치 {count('match')}건</span>}
        {!!count('mismatch') && <em>불일치 {count('mismatch')}건</em>}
        {!!count('unverified') && <span>코드만 {count('unverified')}건</span>}
        {!!observedOnly && !!checks.length && <span>실행만 {observedOnly}건</span>}
        {working ? (
          <span>{progress}</span>
        ) : last ? (
          <>
            <span>최근 재검증 {last.results.length}개</span>
            <span>유지 {last.kept}개</span>
          </>
        ) : (
          <span>프로젝트에 저장</span>
        )}
        {!!pending && <em>확인 필요 {pending}개</em>}
        {(warning || !!imported) && <CircleAlert size={14} />}
        <ChevronDown size={15} />
      </summary>
      <div className="obsRows overflow">
        {warning && <p>{warning}</p>}
        {!!imported && (
          <p>
            다른 환경에서 가져오거나 외부에서 변경된 기록 {imported}개는 이 Mac에서 직접 관찰한 뒤 자동
            재검증해요.
          </p>
        )}
        {external.map((r) => (
          <div className="obsExternal" key={r.id}>
            <b>
              {r.title} · {r.label}
            </b>
            <span>{r.description}</span>
            <time>{r.at ? time(r.at) : ''}</time>
          </div>
        ))}
        {plans
          .filter((r) => !r.screen)
          .map((r) => (
            <div key={r.id} className="obsExternal">
              <b>{r.checks[0].expected}</b>
              <span>코드만 확인 · {r.id}</span>
            </div>
          ))}
        {[...entries, ...plans.filter((r) => r.screen)].map((r) => (
          <button
            key={r.id}
            disabled={!r.screen || r.index < 0}
            onClick={(e) => {
              open(r)
              e.currentTarget.closest('details').open = false
            }}
          >
            <span className="ell">
              <small>
                {r.title} · {gestures[r.gesture]}
              </small>
              <b className="ell">{r.label}</b>
            </span>
            <span className="ell">{describeResult(p, r)}</span>
            <time>{r.observedAt ? time(r.observedAt) : '실행 전'}</time>
            <em
              data-review={
                !!r.stale || verdict(r) === 'mismatch' || (r.saved && status(r, last) === '결과 변경')
              }
            >
              {r.checks?.length ? labels[verdict(r)] : status(r, last)}
            </em>
          </button>
        ))}
      </div>
    </details>
  )
}
export function ObservationHistory({ data }) {
  const { observations: book } = useDesk()
  if (!data?.saved) return book?.warning ? <p className="obsWarn">{book.warning}</p> : null
  return (
    <div className="obsDetail">
      <div>
        <CheckCheck size={14} />
        <b>{data.stale ? '이전 관찰' : data.files.length ? '자동 재검증' : '프로젝트 저장'}</b>
        <time>{time(data.observedAt)}</time>
        {data.changed && <em>직전 결과와 달라짐</em>}
      </div>
      {data.stale && <p className="obsWarn">{data.stale}</p>}
      {!!data.files.length && (
        <p className="obsSource">
          <FileClock size={13} />
          변경 근거　{data.files.join(' · ')}
        </p>
      )}
      {!!data.history.length && (
        <details>
          <summary>
            이전 관찰 {data.history.length}건　·　{result(data.history[0])}
          </summary>
          {data.history.map((h) => (
            <div key={h.at}>
              <time>{time(h.at)}</time>
              <span>{[...h.changes, ...h.timing].join(' · ') || '표시 변화 없음'}</span>
            </div>
          ))}
        </details>
      )}
    </div>
  )
}

const labels = { match: '일치', mismatch: '불일치', unverified: '코드만 확인' }
const verdict = (r) =>
  r.checks?.some((c) => c.status === 'mismatch')
    ? 'mismatch'
    : r.checks?.some((c) => c.status === 'unverified')
      ? 'unverified'
      : 'match'
function describeResult(p, r) {
  const check = r.checks?.at(-1)
  if (!check) return result(r)
  const expected = displayState(p, check, check.expected)
  if (check.expected === check.actual)
    return check.kind === '화면 전환' ? '이동 → ' + expected : expected
  return expected + ' · ' + displayState(p, check, result(r))
}
function displayState(p, check, value) {
  if (check.kind === '수치 변경') return value
  const match = /^(.*초 후 )?([\p{L}_][\p{L}\d_-]*)( · [\d.]+초)?$/u.exec(value)
  if (!match) return value
  const screens = p.screens.filter(
    (s) => s.pic?.state === match[2] && !s.pic.nodes?.some((n) => n.tag === 'dialog'),
  )
  const title = screens.length === 1 && screens[0].title
  if (!title || title === match[2]) return value
  return (match[1] || '') + title + ' (' + match[2] + ')' + (match[3] || '')
}
export function SpecPanel({ data }) {
  const { p } = useDesk()
  if (!data || data.stale) return null
  if (!data.checks?.length)
    return data.observed ? (
      <div className="specUnknown">실행만 확인 · 연결된 코드에서 비교할 명세를 찾지 못했어요.</div>
    ) : null
  return (
    <section className="specPanel" aria-label="코드와 실행 대조">
      <div>
        <b>코드 명세</b>
        <b>실행 결과</b>
        <b>판정</b>
      </div>
      {data.checks.map((c, i) => (
        <div key={i}>
          <span>
            {displayState(p, c, c.expected)}
            <small>
              {c.file}:{c.line}
            </small>
          </span>
          <span>{displayState(p, c, c.actual)}</span>
          <strong data-verdict={c.status}>{labels[c.status]}</strong>
        </div>
      ))}
    </section>
  )
}
export function ScreenChecks({ screen, inspect }) {
  const { observations: book, p } = useDesk()
  const rows = book?.entries
    .concat(book.planned || [])
    .filter((r) => r.screen === screen && r.checks?.length && !r.stale)
  if (!rows?.length) return null
  return (
    <section className="screenChecks">
      <div className="atlasLabel">
        코드 명세와 실행 <em>{rows.length}</em>
      </div>
      {rows.map((r) => (
        <button key={r.id} onClick={() => inspect(r)}>
          <span className="ell">
            <b className="ell">
              {r.label} · {gestures[r.gesture]}
            </b>
            <small className="ell">{displayState(p, r.checks.at(-1), r.checks.at(-1).expected)}</small>
          </span>
          <strong data-verdict={verdict(r)}>{labels[verdict(r)]}</strong>
        </button>
      ))}
    </section>
  )
}
