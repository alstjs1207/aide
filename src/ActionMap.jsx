import { ObservationHistory, SpecPanel } from './ObservationHistory'
import React, { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Code2,
  Fingerprint,
  MousePointer2,
  RotateCw,
  ScanLine,
  Waypoints,
  ListChecks,
  Minus,
} from 'lucide-react'
import { useDesk, IconBtn, pos, Spin } from './ui'
import { gestures } from './flowModel.mjs'
import { Citation } from './Interaction'
import { remembered, useObservation } from './useObservation'
import { Surface } from './Surface'
import './actionMap.css'

function Routes({ model, n, go }) {
  const neighbors = model.edges.filter((e) => e.kind === 'run' && (e.to === n.id || e.from === n.id))
  if (!neighbors.length) return null
  return (
    <div className="actionRoutes" aria-label="관련 실행 경로">
      <Waypoints size={15} />
      실행 경로
      {neighbors.map((e) => {
        const incoming = e.to === n.id
        const other = model.nodes.find((m) => m.id === (incoming ? e.from : e.to))
        return (
          <button
            key={e.from + e.to}
            title={e.actions.map((a) => a.label).join(' · ')}
            onClick={() => go(other.id)}
          >
            <span className="ell">{incoming ? other.title : n.title}</span>
            <ArrowRight size={13} />
            <b className="ell">{incoming ? n.title : other.title}</b>
          </button>
        )
      })}
    </div>
  )
}
function CodePaths({ refs }) {
  const [selected, select] = useState(0)
  const entry = refs[selected]
  return (
    <section className="actionCode">
      <h4>
        <Code2 size={16} />
        구현 근거 <small>{refs.length}곳</small>
      </h4>
      {refs.length ? (
        <>
          <div className="actionFiles">
            {refs.map((r, i) => (
              <button
                className="actionFile"
                key={r.file + ':' + r.line}
                aria-pressed={selected === i}
                title={r.file}
                onClick={() => select(i)}
              >
                <small data-live={r.live}>{r.role}</small>
                <span className="ell">
                  {r.file.split('/').at(-1)} · {r.line}행
                </span>
              </button>
            ))}
          </div>
          {entry && <Citation entry={entry} />}
        </>
      ) : (
        <p>현재 분석에서 연결할 수 있는 코드가 없어요.</p>
      )}
    </section>
  )
}
function Step({ icon: Icon, title, children }) {
  return (
    <section className="actionStep">
      <h4>
        <Icon size={15} />
        {title}
      </h4>
      {children}
    </section>
  )
}
function Change({ text }) {
  const parts = text.split(' → ')
  if (parts.length !== 2) return <p>{text}</p>
  return (
    <p className="actionChange">
      <span>{parts[0]}</span> → <strong>{parts[1]}</strong>
    </p>
  )
}
function Timing({ items, checks }) {
  const guard = checks?.find(
    (c) => c.holdCondition || /^\d+(?:\.\d+)?초 (?:초과|이상) 시 /.test(c.expected),
  )
  if (guard)
    items = [
      '코드 기준 ' + (guard.holdCondition || guard.expected.split(' 시 ')[0]),
      '경계 시점은 별도 확인 필요',
      ...(items || []),
    ]
  if (!items?.length) return <p>관찰된 시간 조건 없음</p>
  return (
    <div className="actionTimes">
      {items.map((t) => (
        <p key={t}>
          {t.split(/(\d+(?:\.\d+)?초)/).map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part))}
        </p>
      ))}
    </div>
  )
}
const batch = 4
export function ActionMap({ n, targets, model, go, back, restore }) {
  const { p, pick, selection, setMode, observations } = useDesk()
  const s = n.page
  const [chosen, choose] = useState(
    () =>
      restore?.index ??
      targets.find((t) => t.pic === selection?.pic && t.index === selection.index)?.index ??
      targets[0].index,
  )
  const [inputs, setInputs] = useState(() =>
    restore
      ? { [restore.index]: restore.gesture }
      : selection?.pic === s.pic.src && selection.gesture
        ? { [selection.index]: selection.gesture }
        : {},
  )
  const identity = useRef(null)
  const exact = targets.find((t) => t.index === chosen)
  const previous = identity.current
  const matches =
    previous && previous.pic !== s.pic.src
      ? targets.filter(
          (t) => t.key === previous.key && t.tag === previous.tag && t.label === previous.label,
        )
      : []
  const selectedTarget = matches.length === 1 ? matches[0] : exact || targets[0]
  useEffect(() => {
    identity.current = selectedTarget
    if (selectedTarget.index !== chosen) {
      if (matches.length === 1 && inputs[chosen]) setInputs({ [selectedTarget.index]: inputs[chosen] })
      choose(selectedTarget.index)
    }
  }, [selectedTarget, chosen])
  const target =
    restore?.point && restore.index === selectedTarget.index
      ? { ...selectedTarget, touchPoint: restore.point }
      : selectedTarget
  const gesture = (matches.length === 1 && inputs[chosen]) || inputs[target.index] || 'tap'
  const { data, repeat } = useObservation(s, target, gesture, 'map')
  const offset = Math.floor(targets.indexOf(selectedTarget) / batch) * batch
  const shown = targets.slice(offset, offset + batch)
  const [x, y, w, h] = s.pic.nodes[target.index].box.map(Math.round)
  const panel = useRef(null)
  useEffect(() => {
    const root = panel.current
    root.focus({ preventScroll: true })
    const wheel = (e) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      if (e.deltaY > 0) back()
    }
    root.addEventListener('wheel', wheel, { passive: false })
    return () => root.removeEventListener('wheel', wheel)
  }, [])
  const related = (t) => {
    if (
      (inputs[t.index] || 'tap') !== 'tap' ||
      targets.filter((other) => other.label === t.label).length !== 1
    )
      return
    const edges = model.edges.filter(
      (e) => e.from === n.id && e.kind === 'run' && e.actions.some((a) => a.label === t.label),
    )
    if (edges.length === 1) return edges[0]
  }
  const route = related(target)
  function showCanvas() {
    const { plan, rank, ...area } = target
    pick(s.id, plan?.id, true, {
      ...area,
      featureId: plan?.id,
      frameKind: 'current',
      gesture,
      ellipse: data?.ellipse,
    }).then(() => setMode('current'))
  }
  return (
    <div
      className="actionMap overflow"
      ref={panel}
      tabIndex={-1}
      role="region"
      aria-label={n.title + ' 동작 지도'}
      onKeyDown={(e) => {
        if (['Escape', '-', '0'].includes(e.key) && !e.target.closest('select,input')) {
          e.preventDefault()
          back()
        }
      }}
    >
      <div className="actionInner">
        <div className="actionHeading">
          <h3>
            <ScanLine size={17} />
            동작 요소 <em>{targets.length}</em>
          </h3>
          <select
            aria-label="동작 요소 선택"
            value={target.index}
            onChange={(e) => choose(Number(e.target.value))}
          >
            {targets.map((t, i) => (
              <option key={t.index} value={t.index}>
                {i + 1}. {t.label}
              </option>
            ))}
          </select>
          <div className="actionPages">
            <IconBtn
              icon={ChevronLeft}
              label="이전 동작 묶음"
              disabled={!offset}
              onClick={() => choose(targets[offset - batch].index)}
            />
            {1 + offset / batch} / {Math.ceil(targets.length / batch)}
            <IconBtn
              icon={ChevronRight}
              label="다음 동작 묶음"
              disabled={offset + batch >= targets.length}
              onClick={() => choose(targets[offset + batch].index)}
            />
          </div>
        </div>
        <div className="actionNetwork">
          <div className="actionScene">
            <div className="actionPicture" style={{ '--ratio': s.pic.w / s.pic.h }}>
              <Surface page={s} />
              {shown.map((t, i) => {
                const chosen = t === selectedTarget
                const observed = chosen ? data : remembered(observations, s, t, inputs[t.index] || 'tap')
                return (
                  <button
                    className="actionHot"
                    aria-label={'터치 영역 ' + t.label}
                    key={t.index}
                    title={t.label}
                    style={{
                      ...pos(t.box),
                      borderRadius: observed?.ellipse ? '50%' : undefined,
                      zIndex: Math.max(1, Math.round(1000 * (1 - t.box[2] * t.box[3]))),
                    }}
                    aria-pressed={chosen}
                    onClick={() => choose(t.index)}
                  >
                    <span>{offset + i + 1}</span>
                  </button>
                )
              })}
            </div>
            <div className="actionPosition">
              <b className="ell">{target.label}</b>
              <span>
                {data?.ellipse ? '타원 · ' : ''}
                {w} × {h} px
              </span>
            </div>
            <div className="actionLocation">
              <span>
                X {x}　Y {y}
              </span>
              <button onClick={showCanvas}>
                캔버스에서 선택
                <ArrowUpRight size={13} />
              </button>
            </div>
          </div>
          <div className="actionList">
            {shown.map((t, i) => {
              const selected = t === selectedTarget
              const input = inputs[t.index] || 'tap'
              const record = selected ? data : remembered(observations, s, t, input)
              const edge = related(t)
              const next = edge && model.nodes.find((v) => v.id === edge.to)?.title
              const result = !record?.stale && record?.changes?.[0]
              return (
                <button
                  key={t.index}
                  className="actionBranch"
                  aria-label={'동작 보기 ' + t.label}
                  aria-pressed={selected}
                  onClick={() => choose(t.index)}
                >
                  <span className="actionIn">
                    <i>{offset + i + 1}</i>
                    <span>
                      <b>{t.label}</b>
                      <small>{gestures[input]}</small>
                    </span>
                  </span>
                  <span className="actionArrow">
                    <ArrowRight size={15} />
                  </span>
                  <span className="actionOut" data-live={!!result || !!next}>
                    <small>
                      {result
                        ? '관찰 결과'
                        : next
                          ? '실행 경로'
                          : record?.observed
                            ? '입력 재현'
                            : selected && !record
                              ? '관찰 중'
                              : t.plan
                                ? '기획'
                                : '요소 정보'}
                    </small>
                    <b>
                      {result ||
                        next ||
                        (record?.observed
                          ? '표시 변화 없음'
                          : selected && !record
                            ? '입력 확인 중…'
                            : t.plan?.title || (record ? '재현 제한' : '선택해 확인'))}
                    </b>
                  </span>
                </button>
              )
            })}
          </div>
        </div>
        <div className="actionReport">
          <div className="actionControls">
            <div className="traceGestures" role="group" aria-label="입력 방식">
              {Object.entries(gestures).map(([key, title]) => (
                <button
                  key={key}
                  aria-pressed={gesture === key}
                  onClick={() => setInputs({ ...inputs, [target.index]: key })}
                >
                  {title}
                </button>
              ))}
            </div>
            {data?.observedAt && !data.saved && (
              <small>{new Date(data.observedAt).toLocaleTimeString('ko-KR')} 관찰</small>
            )}
            {data && (
              <button className="actRetry" onClick={repeat}>
                <RotateCw size={13} />
                다시 관찰
              </button>
            )}
          </div>
          <ObservationHistory data={data} />
          <SpecPanel
            data={
              data?.observed || data?.stale
                ? data
                : observations?.planned?.find(
                    (r) => r.screen === s.id && r.index === target.index && r.gesture === gesture,
                  )
            }
          />
          {target.plan && (
            <p className="actionPlan">
              <ListChecks size={15} />
              <b>기획</b>
              {target.plan.condition}
            </p>
          )}
          {!data ? (
            <div className="actionWait" role="status">
              <Spin />
              별도 화면에서 입력과 시간 경과를 확인하고 있어요.
            </div>
          ) : (
            <>
              {(data.error || data.message) && (
                <p className="actionPlan">{data.error || data.message}</p>
              )}
              {data.observed && (
                <div className="actionSteps" aria-live="polite">
                  <Step title="입력" icon={MousePointer2}>
                    <strong>
                      {gesture === 'hold'
                        ? '0.95초 누름'
                        : gesture === 'drag'
                          ? '오른쪽으로 드래그'
                          : '중앙 터치'}
                    </strong>
                    {data.events?.length > 0 && <small>{data.events.join(' → ')}</small>}
                    {data.hint && data.hint !== target.label && <p>{data.hint}</p>}
                  </Step>
                  <Step title="시간 조건" icon={Clock3}>
                    <Timing items={data.timing} checks={data.checks} />
                  </Step>
                  <Step title="상태 변화" icon={Fingerprint}>
                    {data.changes?.length ? (
                      data.changes.map((t) => <Change key={t} text={t} />)
                    ) : (
                      <p>관찰된 표시 변화 없음</p>
                    )}
                    {route && (
                      <button onClick={() => go(route.to)}>
                        이동한 화면 보기 <ArrowRight size={13} />
                      </button>
                    )}
                  </Step>
                </div>
              )}
              <CodePaths key={target.index + gesture + data.observedAt} refs={data.refs || []} />
            </>
          )}
        </div>
        <Routes model={model} n={n} go={go} />
        <div className="actionFoot">
          동작 관찰은 검증률에 반영되지 않아요.
          <button onClick={back}>
            <Minus size={15} />
            전체 화면으로 축소
          </button>
        </div>
      </div>
    </div>
  )
}
