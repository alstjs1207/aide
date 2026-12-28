import { ObservationHistory } from './ObservationHistory'
import React, { useEffect, useState } from 'react'
import { ChevronDown, Clock3, Code2, MousePointer2, ScanLine, ArrowRightLeft } from 'lucide-react'
import { useDesk, forScreen } from './ui'
import { useLines, Excerpt } from './Evidence'
import { canTouch } from '../desktop/runtime.mjs'
import './interaction.css'

import { gestures, planFor } from './flowModel.mjs'
import { useObservation } from './useObservation'
export function Citation({ entry }) {
  const range = useLines(entry)
  return <Excerpt range={range} highlight={entry.line} />
}
function Field({ icon: Icon, title, children }) {
  return (
    <div className="traceField">
      <h4>
        <Icon size={14} />
        {title}
      </h4>
      {children}
    </div>
  )
}
export function Interaction() {
  const { p, s, selection, setSelection } = useDesk()
  const { index, pic, box, label } = selection
  const [open, toggle] = useState(true)
  const [expanded, expand] = useState(null)
  const [more, showMore] = useState(false)
  const [gesture, choose] = useState(selection.gesture || 'tap')
  const { data, repeat } = useObservation(s, selection, gesture, 'canvas')
  function change(value) {
    expand(null)
    choose(value)
    setSelection((prev) => (prev ? { ...prev, gesture: value } : prev))
    if (gesture === value) repeat()
  }
  const node = s.pic.nodes[index]
  const plan = node && planFor(forScreen(p, s), { ...selection, box: selection.sourceBox || box })
  const [x, y, w, h] = box.map((v, i) => Math.round(v * (i % 2 ? s.pic.h : s.pic.w)))
  useEffect(() => {
    if (data)
      setSelection((prev) =>
        prev?.pic === pic && prev.index === index && prev.ellipse !== data.ellipse
          ? { ...prev, ellipse: data.ellipse }
          : prev,
      )
  }, [data, pic, index])
  const changes = data?.changes || []
  const events = data?.events || []
  const refs = data?.refs || []
  const feedback = data?.message || data?.error
  return (
    <section className="touchReport" aria-label="선택 요소 상세">
      <button className="traceHead" aria-expanded={open} onClick={() => toggle(!open)}>
        <ScanLine size={17} />
        <b className="ell">{label}</b>
        <span data-ok={!!data?.observed}>
          {!node
            ? '목표 시안'
            : !data
              ? '관찰 중'
              : data.stale
                ? '재확인 필요'
                : data.observed
                  ? '입력 재현'
                  : '요소 정보'}
        </span>
        <ChevronDown size={14} />
      </button>
      {open && (
        <>
          <div className="traceBox">
            <b>터치 영역</b> {data?.ellipse ? '타원 · ' : ''}
            {w} × {h} px{' '}
            <small>
              X {x}　Y {y}
            </small>
          </div>
          <ObservationHistory data={data} />
          {node ? (
            <Field icon={MousePointer2} title="동작 명세">
              {canTouch(node) && (
                <div className="traceGestures" role="group" aria-label="입력 방식">
                  {Object.entries(gestures).map(([key, title]) => (
                    <button
                      key={key}
                      aria-pressed={gesture === key}
                      onClick={() => {
                        if (key !== gesture) change(key)
                      }}
                    >
                      {title}
                    </button>
                  ))}
                </div>
              )}
              {data?.observed && (
                <p className="gestureNote">
                  {gesture === 'hold'
                    ? '0.95초 누름'
                    : gesture === 'drag'
                      ? '중앙에서 오른쪽으로 이동'
                      : selection.touchPoint
                        ? '선택 지점 터치'
                        : '중앙 터치'}
                  {events.length > 0 && ' · ' + events.join(' → ')}
                </p>
              )}
              {data?.hint && data.hint !== label && <p>{data.hint}</p>}
              {plan && (
                <p className="tracePlan">
                  <b>기획</b> {plan.condition}
                </p>
              )}
              {!data && <p role="status">격리된 화면에서 입력과 시간 경과를 확인하고 있어요.</p>}
              {feedback && <p>{feedback}</p>}
            </Field>
          ) : (
            <p className="traceFoot">
              목록을 이동한 뒤 보이는 요소예요. 선택한 위치를 대화에 사용할 수 있어요.
            </p>
          )}
          {data && (
            <>
              <Field icon={Clock3} title="시간 조건">
                {data.timing?.length ? (
                  data.timing.map((t) => <p key={t}>{t}</p>)
                ) : (
                  <p className="traceEmpty">확인된 시간 조건이 없어요.</p>
                )}
              </Field>
              <Field icon={ArrowRightLeft} title="상태 변화">
                {changes.length ? (
                  changes.map((t) => <p key={t}>{t}</p>)
                ) : (
                  <p className="traceEmpty">관찰된 표시 변화가 없어요.</p>
                )}
              </Field>
              <Field icon={Code2} title="구현 근거">
                {!refs.length && <p className="traceEmpty">연결할 수 있는 소스가 없어요.</p>}
                {refs.slice(0, more ? refs.length : 4).map((r, i) => (
                  <React.Fragment key={r.file + r.line}>
                    <button
                      className="traceRef"
                      aria-expanded={expanded === i}
                      onClick={() => expand(expanded === i ? null : i)}
                      title={r.file}
                    >
                      <small data-live={r.live}>{r.role}</small>
                      <span className="ell">
                        {r.file.split('/').at(-1)} · {r.line}행
                      </span>
                      <ChevronDown size={13} />
                    </button>
                    {expanded === i && <Citation entry={r} />}
                  </React.Fragment>
                ))}
                {refs.length > 4 && (
                  <button className="moreTrace" onClick={() => showMore(!more)}>
                    {more ? '접기' : '근거 ' + (refs.length - 4) + '개 더 보기'}
                  </button>
                )}
              </Field>
              <div className="traceFoot">
                <span>검증률에 반영되지 않아요.</span>
                <button onClick={() => change(gesture)}>다시 관찰</button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  )
}
