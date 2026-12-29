import React, { useState, useRef } from 'react'
import { Sparkles, SlidersHorizontal, Check, RotateCcw } from 'lucide-react'
import {
  labels,
  standard,
  weightsOf,
  valuesOf,
  percent,
  points,
  validWeights,
  applicableWeights,
} from '../desktop/progress.mjs'
import { useDesk, demoBase, Spin } from './ui'
import { Position } from './Layout'

export function StageProgress() {
  const { p, f, run, busy, auth, progress, modalOpen, notify } = useDesk()
  const panel = useRef(null)
  const [edit, setEdit] = useState(false),
    [est, changeEst] = useState(null)
  const [weights, weight] = useState(() => weightsOf(f)),
    [values, value] = useState(() => valuesOf(f))
  const [layout, setLayout] = useState(null)
  const locked = demoBase(p, f),
    verified = f.status === 'verified'
  const sum = weights.reduce((n, v) => n + Number(v), 0)
  const valid = validWeights(weights) && values.every((v) => Number.isInteger(v) && v >= 0 && v <= 100)
  const replace = (list, fn, i, v) => fn(list.map((n, j) => (i === j ? (v === '' ? '' : Number(v)) : n)))
  const message = est?.reason || f.effort?.reason

  const candidate = points(weights, values, verified && !layout)
  const [explain, setExplain] = useState(null)
  const page = p.screens.find((q) => q.id === f.screen)
  function reset() {
    setEdit(false)
    weight(weightsOf(f))
    value(valuesOf(f))
    changeEst(null)
    setLayout(null)
  }
  async function estimate() {
    if (!auth.ready) return modalOpen('settings')
    const result = await run(
      'ai',
      { mode: 'assess', text: f.condition, provider: auth.provider },
      'AI 진척 분석 중',
    )
    if (result?.assessment) {
      const q = result.assessment
      setEdit(true)
      changeEst(q)
      value(verified ? valuesOf(f) : q.values)
      weight(applicableWeights(weightsOf(f), q.excluded))
      setLayout(
        !verified && q.layout && q.box && q.values[2] < 100
          ? { layout: q.layout, box: f.box || q.box }
          : null,
      )
    }
  }
  async function save() {
    const reason = est?.values.every((n, i) => n === values[i]) ? est.reason : '직접 조정'
    const host = panel.current?.closest('.pad')
    const r = await run(
      'effort',
      {
        id: f.id,
        version: f.version,
        weights,
        values,
        reason,
        assessed: !!est,
        citation: est?.citation,
        ...layout,
      },
      '단계별 진척 저장 중',
    )
    if (r) {
      setEdit(false)
      host?.scrollTo({ top: 0 })
      notify('단계별 진척을 저장했어요.')
    }
  }
  return (
    <section ref={panel} className="phasePanel" aria-label="단계별 진척">
      <div className="phaseHead">
        <strong>계획 추정</strong>
        <small>집계 제외</small>
        {!edit && (
          <button className="text" disabled={!!busy} onClick={() => setEdit(true)}>
            <SlidersHorizontal size={13} />
            배점 조정
          </button>
        )}
      </div>
      <div className="phaseRow labels">
        <span>작업</span>
        <span>추정 (%)</span>
        <span>배점</span>
      </div>
      {labels.map((name, i) => {
        const n = i === 5 ? (verified && !layout ? 100 : 0) : values[i]
        return (
          <div className="phaseRow" key={name}>
            <span>{name}</span>
            {edit && i < 5 && !locked && !verified ? (
              <input
                aria-label={name + ' 진척'}
                type="number"
                min={0}
                max={100}
                value={n}
                onChange={(e) => replace(values, value, i, e.target.value)}
              />
            ) : (
              <button
                type="button"
                className="stageValue"
                aria-label={name + ' 추정 근거'}
                aria-expanded={explain === i}
                onClick={() => setExplain(explain === i ? null : i)}
              >
                <span className="sfTrack">
                  <i style={{ transform: 'scaleX(' + n / 100 + ')' }} />
                </span>
                <span>{weights[i] === 0 ? '제외' : i === 5 && n === 0 ? '미확인' : n + '%'}</span>
              </button>
            )}
            {edit ? (
              <input
                aria-label={name + ' 배점'}
                type="number"
                min={0}
                max={100}
                value={weights[i]}
                onChange={(e) => replace(weights, weight, i, e.target.value)}
              />
            ) : (
              <button
                className="weightHint"
                aria-label={name + ' 배점 근거'}
                onClick={() => setExplain(explain === i ? null : i)}
              >
                {weights[i]}%
              </button>
            )}
          </div>
        )
      })}
      {explain !== null && !edit && (
        <p className="phaseReason">
          <b>{labels[explain]} · 계획 참고용</b>
          <br />
          {weights[explain] === 0
            ? '배점이 0이어서 계획 계산에서 제외돼요.'
            : explain === 5
              ? verified
                ? f.proof?.note
                : '통과한 동작 기록이 없어요.'
              : message || '작업 상태를 바탕으로 표시한 참고값입니다.'}
          <br />
          배점 {weights[explain]}점 · 구현률에는 반영되지 않아요.
        </p>
      )}
      {edit && (
        <div className="balance">
          <button className="text" onClick={() => weight(standard)}>
            <RotateCcw size={12} />
            기본 배점
          </button>
          <b className={sum !== 100 ? 'over' : ''}>합계 {sum} / 100</b>
        </div>
      )}
      <small>
        {edit ? '배점 합계를 100으로 맞추세요. 제외할 단계는 0으로 둡니다. ' : ''}계획값은 구현률과
        검증률에 포함되지 않아요.
      </small>
      {edit && valid && (
        <details className="planTotal">
          <summary>계획 추정 {percent(candidate)}% · 계산 보기</summary>
          {labels.map((name, i) => (
            <div key={name}>
              {name} ·{' '}
              {weights[i] === 0
                ? '제외'
                : weights[i] + '점 × ' + (i === 5 ? (verified && !layout ? 100 : 0) : values[i]) + '%'}
            </div>
          ))}
          <small>계획을 비교하기 위한 값입니다. 구현률에는 포함하지 않습니다.</small>
        </details>
      )}
      {edit && verified && layout && (
        <p className="phaseWarn">시안 위치를 바꾸면 다시 검증해야 합니다.</p>
      )}
      {message && (
        <p className="phaseReason">
          {est ? 'AI 추정 · 저장 전' : '계획 참고 메모'}
          <br />
          {message}
          {est?.citation && (
            <>
              <br />
              코드 후보 · {est.citation.file} {est.citation.start}행. 저장 후 판단 근거에서 검토하세요.
            </>
          )}
        </p>
      )}
      {layout && (
        <>
          <Position
            page={page}
            layout={layout.layout}
            box={layout.box}
            set={(box) => setLayout({ ...layout, box })}
          />
          <button className="text" onClick={() => setLayout(null)}>
            위치 변경 제외
          </button>
        </>
      )}
      {edit &&
        !locked &&
        !layout &&
        f.layout &&
        f.box &&
        ['plan', 'design', 'build'].includes(f.status) && (
          <button className="text" onClick={() => setLayout({ layout: f.layout, box: f.box })}>
            시안 위치 변경
          </button>
        )}
      {!locked && (
        <button className="estimateButton" disabled={!!busy} onClick={estimate}>
          {busy.includes('진척 분석') ? (
            <>
              <Spin />
              {progress || busy}
            </>
          ) : (
            <>
              <Sparkles size={14} />
              AI로 진척 분석
            </>
          )}
        </button>
      )}
      {busy.includes('진척 분석') && (
        <button className="text" onClick={() => window.aide.request('stop')}>
          분석 중지
        </button>
      )}
      {edit && (
        <div className="phaseActions">
          <button className="text" onClick={reset} disabled={!!busy}>
            취소
          </button>
          <button className="primary" disabled={!valid || !!busy} onClick={save}>
            <Check size={14} />
            진척 저장
          </button>
        </div>
      )}
    </section>
  )
}
