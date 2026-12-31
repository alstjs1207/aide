import React, { createContext, useContext, useEffect, useRef, useState } from 'react'
import {
  Circle,
  CircleCheck,
  CircleDashed,
  CircleAlert,
  CircleDot,
  CircleStop,
  TriangleAlert,
  X,
  LoaderCircle,
} from 'lucide-react'
import { labels, metrics, phases } from '../desktop/progress.mjs'
import { providerNames } from '../desktop/provider-names.mjs'
import jellyEmpty from '../assets/aide-progress-0.webp'
import jellyLow from '../assets/aide-progress-30.webp'
import jellyHigh from '../assets/aide-progress-70.webp'
import jellyFull from '../assets/aide-progress-100.webp'
export const Desk = createContext(null)
export const useDesk = () => useContext(Desk)
export const displayProvider = (label) => (label === 'Codex' ? providerNames.codex : label)
export const displayHistory = (label) =>
  typeof label === 'string'
    ? label.replace(/^Codex(?= 변경안 적용$| · 완료 조건 자동 설정$)/, providerNames.codex)
    : label
// The work a condition still needs, in the words of its plan estimate. It is not its state.
export const steps = {
  ...Object.fromEntries(phases.map((key, i) => [key, labels[i]])),
  unknown: '구현 여부 확인',
  check: labels[5],
}
// One result has one icon and one color, taken from the class of its name, wherever it is shown.
export const verdictIcons = {
  verified: CircleCheck,
  implemented: CircleDot,
  missing: CircleDashed,
  unknown: Circle,
  failed: CircleAlert,
}
export const forScreen = (p, page) =>
  p.features.flatMap((f) => {
    if (!f.unplaced && f.screen === page.id) return [f]
    const link = f.links?.find((x) => x.screen === page.id)
    return link ? [{ ...f, box: link.box }] : []
  })
// On no screen at all. Its `screen` only says where it was put for want of a better one.
export const unplaced = (f) => !!f.unplaced && !f.links?.length
export const stamp = (t) =>
  new Intl.DateTimeFormat('ko-KR', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(t))
export const pos = ([x, y, w, h]) => ({
  left: x * 100 + '%',
  top: y * 100 + '%',
  width: w * 100 + '%',
  height: h * 100 + '%',
})
export const normalized = (node, pic) => node.box.map((v, i) => v / (i % 2 ? pic.h : pic.w))
export { builtInExample as demoBase } from '../desktop/condition-rules.mjs'
// The request is taken at once, even when the work behind it needs a moment to end.
export function StopButton({ children = '중지', icon: Icon, className = 'text', label }) {
  const { stop, stopping } = useDesk()
  const name = stopping ? '중지하는 중' : label || children
  return (
    <button
      type="button"
      className={className}
      disabled={stopping}
      onClick={stop}
      {...(Icon ? { 'aria-label': name, title: name } : {})}
    >
      {stopping ? <Spin /> : Icon && <Icon size={16} />}
      {!Icon && name}
    </button>
  )
}
// The first check of a new project still has to reach this feature.
export const isChecking = (p, id, state) =>
  ['unknown', 'implemented'].includes(state) && !!p.automation?.checking?.left.includes(id)
// The state of a condition, by the same name in every list, tab and dialog.
export function State({ id, mini = false }) {
  const { p, rowsByID } = useDesk()
  const state = rowsByID.get(id)?.state || 'unknown'
  if (isChecking(p, id, state))
    return (
      <span title="동작을 확인하고 있어요" className={'state checking' + (mini ? ' mini' : '')}>
        <Spin />
        {!mini && '확인 중'}
      </span>
    )
  const title = verdicts[state]
  const Icon = verdictIcons[state]
  return (
    <span title={title} className={'state ' + state + (mini ? ' mini' : '')}>
      <Icon size={mini ? 16 : 13} />
      {!mini && title}
    </span>
  )
}
export function Step({ step }) {
  return <span className="state planning">{steps[step]}</span>
}
// Long names often differ only at the end, so what is cut is the middle.
export function Name({ children }) {
  const text = [...String(children ?? '')]
  if (text.length <= 14) return <span className="ell">{children}</span>
  return (
    <span className="name" aria-label={text.join('')}>
      <span>{text.slice(0, -6).join('')}</span>
      <span>{text.slice(-6).join('')}</span>
    </span>
  )
}
// Said while there is still something to change, not after the end of the text is gone.
export function Limit({ value = '', max }) {
  const left = max - value.length
  if (left > Math.max(5, max * 0.15)) return null
  return (
    <small className={'limit' + (left < 0 ? ' over' : '')} role="status">
      {left < 0
        ? '최대 ' + max + '자예요. ' + -left + '자를 줄여 주세요.'
        : left
          ? value.length + ' / ' + max + '자'
          : max + '자까지 저장할 수 있어요. 더 입력해도 들어가지 않아요.'}
    </small>
  )
}
// Text typed into a page is still there after another page was looked at.
export function useKept(key, start) {
  const { kept, keep } = useDesk()
  const set = (next) => keep((prev) => ({ ...prev, [key]: { ...start, ...prev[key], ...next } }))
  const clear = () => keep(({ [key]: _, ...rest }) => rest)
  return [{ ...start, ...kept?.[key] }, set, clear]
}
// Two records of one name are told apart by where their folders end.
export const folderEnd = (root = '') => {
  const parts = root.split('/').filter(Boolean)
  return (parts.length > 2 ? '…/' : '/') + parts.slice(-2).join('/')
}
export function Mark({ size = 24 }) {
  return (
    <img
      src={import.meta.env.BASE_URL + 'aide-icon.png'}
      width={size}
      height={size}
      className="mark"
      alt=""
      draggable="false"
    />
  )
}
export function Jelly({ progress }) {
  const src =
    progress >= 100 ? jellyFull : progress >= 70 ? jellyHigh : progress >= 30 ? jellyLow : jellyEmpty
  return <img src={src} className="jelly" alt="" width="44" height="44" draggable="false" />
}
export function IconBtn({ icon: Icon, label, active = false, size = 16, className = '', ...props }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={'icon ' + (active ? 'active ' : '') + className}
      {...props}
    >
      <Icon size={size} />
    </button>
  )
}
export function Dialog({ title, children, wide = false, close }) {
  const ref = useRef(null)
  const edited = useRef(false)
  const { busy, error } = useDesk()
  const working = useRef(false)
  useEffect(() => {
    // A finished request has saved what was typed. A failed one has not.
    if (working.current && !busy && !error) edited.current = false
    working.current = !!busy
  }, [busy, error])
  const [leaving, leave] = useState(false)
  useEffect(() => {
    const el = ref.current
    el.showModal()
    // showModal() picks the close button. Start where the user is going to type.
    el.querySelector(
      '.modalBody > :not(header) :is(input:not([type=checkbox], [type=radio]), textarea):not(:disabled)',
    )?.focus()
    return () => el.close()
  }, [])
  const dismiss = () => (edited.current ? leave(true) : close())
  return (
    <dialog
      ref={ref}
      className={wide ? 'wide' : ''}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        dismiss()
      }}
      onInput={(e) => {
        // Narrowing a list writes nothing that could be lost.
        if (e.target.type !== 'search' && !e.target.closest('[data-filter]')) edited.current = true
      }}
      onMouseDown={(e) => {
        if (e.target === ref.current) dismiss()
      }}
    >
      <div className="modalBody">
        <header>
          <h2>{title}</h2>
          <IconBtn label="닫기" icon={X} onClick={dismiss} />
        </header>
        {leaving && (
          <div className="leaveNotice" role="alert">
            <span>작성한 내용을 저장하지 않았어요. 버리고 닫을까요?</span>
            <button className="secondary" autoFocus onClick={() => leave(false)}>
              계속 작성
            </button>
            <button className="text" onClick={close}>
              버리고 닫기
            </button>
          </div>
        )}
        {children}
      </div>
    </dialog>
  )
}
export function Spin() {
  return <LoaderCircle className="spinning" size={16} />
}
export function Meter({ metric }) {
  const { report, modalOpen } = useDesk()
  const { value } = report[metric]
  const caption = metrics[metric]
  return (
    <button
      className={'sfMeter ' + metric}
      aria-label={caption + ' ' + value + '% 판단 근거'}
      title={caption + ' 판단 근거 보기'}
      onClick={() => modalOpen('ledger', { metric })}
    >
      <span>
        <span>{caption}</span>
        <b>{value}%</b>
      </span>
      <span
        className="sfTrack"
        role="meter"
        aria-label={caption}
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <i style={{ transform: 'scaleX(' + value / 100 + ')' }} />
      </span>
    </button>
  )
}
// One result has one name on every screen. What it means is explained next to it, not in the name.
export const verdicts = {
  verified: '검증 통과',
  implemented: '구현 확인',
  missing: '미구현',
  unknown: '확인 필요',
  failed: '검증 실패',
}
// Conditions only a person can check. '확인 필요' above means that evidence is missing.
export const direct = {
  wait: '직접 확인 대기',
  doing: '직접 확인 중',
  pass: verdicts.verified,
  fail: verdicts.failed,
}
// A request the user ended themself is not a failure, so it does not look like one.
export function Outcome({ children }) {
  const { halted } = useDesk()
  return (
    <>
      {halted ? <CircleStop size={16} /> : <TriangleAlert size={16} />}
      {children}
    </>
  )
}
// Beside an error of a stopped server, wherever that error is shown.
export function Reconnect() {
  const { p, busy, refresh } = useDesk()
  if (!p?.originDown || p.offline) return null
  return (
    <button type="button" className="text" disabled={!!busy} onClick={() => refresh(true)}>
      다시 연결
    </button>
  )
}
// Nothing to show: what is missing, and the next step right there.
export function Nothing({ children, label, act, disabled }) {
  return (
    <div className="nothing" role="status">
      <p>{children}</p>
      <button type="button" className="secondary" disabled={disabled} onClick={act}>
        {label}
      </button>
    </div>
  )
}
// `wide` also shows what the button opens, where the state alone stands beside another button.
export function EvidenceLink({ item, wide = false }) {
  const { modalOpen, rowsByID } = useDesk()
  const row = rowsByID.get(item.id)
  const name = verdicts[row.state]
  return (
    <button
      type="button"
      className={'sideScore ' + row.state}
      aria-label={name + ' · ' + item.title + ' 판단 근거 보기'}
      title={name + ' · 판단 근거 보기'}
      onClick={() =>
        modalOpen('ledger', {
          id: item.id,
          metric: row.unknown ? 'unknown' : row.verified ? 'verified' : 'implemented',
        })
      }
    >
      {name}
      {wide && ' · 근거 보기'}
    </button>
  )
}
export function Summary() {
  const {
    report: { total, done },
    modalOpen,
  } = useDesk()
  return (
    <div className="summary">
      {!!total && Object.keys(metrics).map((metric) => <Meter key={metric} metric={metric} />)}
      <button
        className="smallrow"
        title={total ? '검증률 판단 근거 보기' : undefined}
        onClick={() => modalOpen(total ? 'ledger' : 'feature', total ? { metric: 'verified' } : {})}
      >
        <span>
          {done} / {total} 통과
        </span>
        <span>{total ? '검증 ' + (total - done) + '개 남음' : '완료 조건 추가'}</span>
      </button>
    </div>
  )
}
