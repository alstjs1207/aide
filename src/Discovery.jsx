import React, { useState } from 'react'
import { maxText } from '../desktop/limits.mjs'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Code2,
  FileSearch,
  RotateCw,
  Sparkles,
  TriangleAlert,
  X,
} from 'lucide-react'
import { settled } from '../desktop/condition-rules.mjs'
import { useDesk, Spin, StopButton, stamp, displayProvider } from './ui'
import { useLines, Excerpt } from './Evidence'
import { MismatchNotice } from './Mismatch'
import { Elapsed } from './Work'
import './discovery.css'

function ReviewItem({ q, draft, change, active }) {
  const { p, rowsByID } = useDesk()
  const range = useLines(q.candidate || {})
  const old = p.features.find((f) => f.id === draft.match)
  const status = old && rowsByID.get(old.id)
  const locked = !!old && settled(status)
  const missing = !!old && !q.candidate
  const field = (name) => ({
    value: draft[name],
    onChange: (e) =>
      change({ [name]: e.target.value, code: false, digest: null, ...(old ? { accept: false } : {}) }),
  })
  const disabled = locked || missing
  const codeReady = range?.valid && q.candidate && range.digest === q.candidate.digest && !locked
  return (
    <section className="discoveryDetail" aria-label="제안 상세">
      <div className="discoveryLine">
        <span className="reviewIndex">
          제안 {String(active + 1).padStart(2, '0')}
          {q.analysisRound === 2 && ' · 추가 검토'}
        </span>
        <button
          type="button"
          className="quiet"
          aria-pressed={draft.skip}
          onClick={() => change({ skip: !draft.skip, accept: false, code: false, digest: null })}
        >
          {draft.skip ? <RotateCw size={14} /> : <X size={14} />}
          {draft.skip ? '제외 취소' : '제안 제외'}
        </button>
      </div>
      {p.features.length > 0 && (
        <label className="reviewField">
          연결할 조건
          <select
            disabled={draft.skip}
            value={draft.match}
            onChange={(e) => change({ match: e.target.value, accept: false, code: false, digest: null })}
          >
            <option value="">새 완료 조건</option>
            {p.features.map((f) => (
              <option key={f.id} value={f.id}>
                {f.title}
              </option>
            ))}
          </select>
        </label>
      )}
      {draft.skip ? (
        <div className="reviewMuted">확정하면 이 제안만 제외됩니다. 기존 조건은 바뀌지 않아요.</div>
      ) : (
        <>
          {old ? (
            <div className="existingCondition">
              <b>{old.title}</b>
              <p>{old.condition}</p>
              <small>
                {locked
                  ? '이미 판정이 있어 그대로 유지합니다.'
                  : missing
                    ? '기존 조건에 추가할 코드가 없어요.'
                    : '기존 기획과 이력에 검토한 코드만 연결합니다.'}
              </small>
              <details>
                <summary>AI가 제안한 조건과 확인 방법</summary>
                <p>
                  {q.title} · {q.condition}
                </p>
                <p>{q.check}</p>
              </details>
            </div>
          ) : (
            <>
              <div className="reviewPair">
                <label className="reviewField">
                  기능 이름
                  <input maxLength={maxText.title} {...field('title')} />
                </label>
                <label className="reviewField">
                  연결 화면
                  <select {...field('screen')}>
                    {p.screens.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title} · {s.url}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="reviewField">
                완료 조건
                <textarea
                  aria-label="완료 조건"
                  rows={2}
                  maxLength={maxText.condition}
                  {...field('condition')}
                />
              </label>
              <label className="reviewField">
                확인 방법
                <textarea
                  aria-label="확인 방법"
                  rows={2}
                  maxLength={maxText.check}
                  {...field('check')}
                />
              </label>
            </>
          )}
          <section className="reviewSource">
            <b>
              <Code2 size={16} /> {q.candidate ? '구현 코드 후보' : '코드 근거 미확인'}
            </b>
            <p>{q.reason || '원문과 연결되지 않았어요. 조건을 추가한 뒤 직접 확인하세요.'}</p>
            {q.candidate && <Excerpt range={range} />}
            {!disabled && q.candidate && (
              <label className="reviewCheck">
                <input
                  type="checkbox"
                  checked={!!(draft.code && codeReady)}
                  disabled={!codeReady}
                  onChange={(e) =>
                    change({
                      code: e.target.checked,
                      digest: e.target.checked ? range.digest : null,
                      accept: e.target.checked || (!old && draft.accept),
                    })
                  }
                />
                <span>이 코드를 검토했고 구현 근거로 연결합니다</span>
              </label>
            )}
            {range?.error && <small role="alert">다시 분석한 뒤 원문을 확인하세요.</small>}
          </section>
          {!old && (
            <label className="reviewCheck adopt">
              <input
                type="checkbox"
                checked={draft.accept}
                onChange={(e) =>
                  change({ accept: e.target.checked, code: e.target.checked && draft.code })
                }
              />
              <span>이 기능을 완료 조건에 추가</span>
            </label>
          )}
        </>
      )}
    </section>
  )
}

function Review({ batch }) {
  const { p, run, busy, navigate, notify, setView, discoveryStale, fail } = useDesk()
  const [goal, setGoal] = useState(p.goal || batch.goal || p.name + ' 주요 기능 확인')
  const [drafts, set] = useState(() =>
    batch.items.map(({ id, title, condition, check, route, match }) => ({
      id,
      title,
      condition,
      check,
      route,
      screen: p.screens.find((s) => s.url === route)?.id,
      match,
      accept: false,
      skip: false,
      code: false,
    })),
  )
  const [active, select] = useState(0)
  const q = batch.items[active]
  const rows = drafts.filter((row) => row.accept || row.skip)
  const accepted = rows.filter((r) => r.accept)
  const codes = accepted.filter((r) => r.code)
  const valid =
    rows.length > 0 &&
    (!accepted.length || goal.trim()) &&
    accepted.every((r) => (r.match ? r.code : r.title.trim() && r.condition.trim() && r.check.trim()))
  const change = (patch) => {
    fail('')
    set((all) => all.map((v, i) => (i === active ? { ...v, ...patch } : v)))
  }
  async function save() {
    const next = await run(
      'resolveDiscovery',
      { batch: batch.id, rows, goal },
      '확정 전 파일을 다시 대조하고 있어요',
    )
    if (next) {
      navigate(null)
      if (next.confirmed) setView('tree')
      const left = next.p.discovery.items.length
      notify(
        next.confirmed +
          '개 확정 · ' +
          codes.length +
          '개 코드 연결' +
          (left ? ' · ' + left + '개 검토 대기' : ''),
      )
    } else document.querySelector('.configPage.discovery')?.scrollTo(0, 0)
  }
  return (
    <>
      <div className="reviewSummary">
        <span>
          <Sparkles size={16} /> {displayProvider(batch.name)} · {stamp(batch.at)} 분석
        </span>
        <span>
          코드 파일 {batch.used} / {batch.available}개 발췌 · {batch.items.length}개 제안
          {batch.passes === 2 && ' · AI 요청 2회'}
        </span>
      </div>
      {batch.summary && <p className="reviewText">{batch.summary}</p>}
      {p.goal ? (
        <p className="reviewGoal">
          <b>기존 목표 유지</b> {p.goal}
        </p>
      ) : (
        <label className="reviewField topGoal">
          이번 목표
          <input value={goal} maxLength={maxText.goal} onChange={(e) => setGoal(e.target.value)} />
        </label>
      )}
      <div className="reviewLayout">
        <aside className="reviewList" aria-label="제안한 기능">
          <h2>
            기능 목록 <small>{batch.items.length}</small>
          </h2>
          {batch.items.map((item, i) => {
            const r = drafts[i]
            return (
              <button key={item.id} aria-pressed={i === active} onClick={() => select(i)}>
                {r.skip ? (
                  <X size={16} />
                ) : r.accept ? (
                  <CheckCircle2 className="accepted" size={16} />
                ) : (
                  <span className="stepNumber">{i + 1}</span>
                )}
                <span>
                  <b>{r.title || '기능 이름 입력'}</b>
                  <small>
                    {r.skip
                      ? '제외 예정'
                      : r.code
                        ? '코드 연결 예정'
                        : r.accept
                          ? '조건만 추가'
                          : r.match
                            ? '기존 조건과 비교'
                            : item.candidate
                              ? '코드 후보 있음'
                              : '근거 미확인'}
                  </small>
                </span>
              </button>
            )
          })}
        </aside>
        <ReviewItem key={q.id} {...{ q, active, change, draft: drafts[active] }} />
      </div>
      <div className="reviewFoot">
        <div aria-live="polite">
          <strong>
            선택 {accepted.length}개 · 코드 연결 {codes.length}개 · 제외 {rows.length - accepted.length}
            개
          </strong>
          <small>선택하지 않은 제안은 남겨 둡니다. 동작 검증은 별도입니다.</small>
        </div>
        <button className="quiet" onClick={() => navigate(null)}>
          나중에 검토
        </button>
        <button className="primary" disabled={!valid || !!busy || discoveryStale} onClick={save}>
          <Check size={16} />
          {!accepted.length && rows.length ? '제외 확정' : '선택 확정'}
        </button>
      </div>
    </>
  )
}

export function Discovery() {
  const { p, auth, busy, progress, job, error, navigate, analyzeProject, discoveryStale } = useDesk()
  const batch = p.discovery
  const working = job?.op === 'discover'
  const refresh = () => analyzeProject(true)
  const pending = batch?.items.length > 0
  const Message = working ? Spin : FileSearch
  return (
    <>
      <header className="pageHeading reviewHeader">
        <div className="discoveryLine">
          <button className="backLink" disabled={!!busy && !working} onClick={() => navigate(null)}>
            <ArrowLeft size={15} />
            작업 공간으로
          </button>
          <button className="quiet" disabled={!!busy} onClick={() => navigate('projectGoal')}>
            이번 목표 직접 정하기 <ArrowRight size={14} />
          </button>
        </div>
        <div className="discoveryLine">
          <h1>AI 기능 분석</h1>
          {!working && (
            <button className="secondary" disabled={!!busy || p.offline} onClick={refresh}>
              <RotateCw size={14} />
              AI로 다시 분석
            </button>
          )}
        </div>
        <p>
          <b>{p.name}</b> · {Object.keys(p.scan.files).length}개 파일 · 확인한 조건과 코드만 진척에
          반영합니다.
        </p>
      </header>
      {!working && (error || discoveryStale) && (
        <div className="reviewAlert" role="alert">
          <TriangleAlert size={17} />
          <span>{error || '소스나 조건이 변경됐어요. 다시 분석해 최신 근거를 확인하세요.'}</span>
          {!auth.ready && (
            <button className="secondary" onClick={() => navigate('settings')}>
              AI 연결 설정
            </button>
          )}
        </div>
      )}
      {!working && <MismatchNotice />}
      {working || !pending ? (
        <section className="reviewEmpty" role="status">
          <span className="reviewEmblem">
            <Message size={26} />
          </span>
          <h2>
            {working
              ? progress || busy
              : error
                ? '분석을 마치지 못했어요'
                : batch?.count
                  ? '검토할 제안을 모두 처리했어요'
                  : '아직 제안할 기능이 없어요'}
          </h2>
          <p>
            {working
              ? '기능 목록, 완료 조건, 구현 코드 후보를 준비합니다.'
              : error
                ? '프로젝트는 연결된 상태예요. 다시 분석하거나 목표를 직접 입력할 수 있어요.'
                : batch?.count
                  ? '기존 조건과 검증 이력은 작업 공간에서 확인하세요.'
                  : batch?.summary || '코드를 더 연결하거나 목표를 직접 입력하세요.'}
          </p>
          {working && <Elapsed job={job} />}
          {working ? (
            <StopButton className="secondary">분석 중지</StopButton>
          ) : (
            <button
              className="primary"
              disabled={!!busy}
              onClick={() => navigate(p.goal ? null : 'projectGoal')}
            >
              {p.goal ? '작업 공간으로' : '이번 목표 정하기'}
              <ArrowRight size={14} />
            </button>
          )}
        </section>
      ) : null}
      {pending && (
        <div hidden={working}>
          <Review key={batch.id} batch={batch} />
        </div>
      )}
      {!working && busy && (
        <div role="status" className="feedback pageFeedback">
          <Spin />
          {busy}
        </div>
      )}
    </>
  )
}
