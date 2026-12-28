import React, { createContext, useContext, useEffect, useRef } from 'react'
import {
  Circle,
  CircleCheck,
  CircleDashed,
  CircleAlert,
  CircleDot,
  Lightbulb,
  RotateCw,
  X,
  LoaderCircle,
} from 'lucide-react'
import { metrics } from '../desktop/progress.mjs'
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
export const states = {
  plan: ['기획 필요', 'planning', Lightbulb],
  design: ['디자인 필요', 'planning', CircleDashed],
  build: ['화면 미구현', 'planning', CircleDashed],
  backend: ['서버 미구현', 'orange', CircleDashed],
  connect: ['연동 필요', 'orange', CircleDashed],
  unknown: ['확인 불가', 'gray', Circle],
  check: ['검증 필요', 'orange', CircleDot],
  failed: ['검증 실패', 'red', CircleAlert],
  verified: ['확인됨', 'green', CircleCheck],
  stale: ['재확인 필요', 'orange', RotateCw],
}
export const forScreen = (p, page) =>
  p.features.flatMap((f) => {
    if (!f.unplaced && f.screen === page.id) return [f]
    const link = f.links?.find((x) => x.screen === page.id)
    return link ? [{ ...f, box: link.box }] : []
  })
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
export const demoBase = (p, f) => p.demo && p.features.slice(0, 3).includes(f)
export function State({ status, mini = false }) {
  const [title, color, Icon] = states[status] || states.unknown
  return (
    <span title={title} className={'state ' + color + (mini ? ' mini' : '')}>
      <Icon size={mini ? 16 : 13} />
      {!mini && title}
    </span>
  )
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
  useEffect(() => {
    const el = ref.current
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={wide ? 'wide' : ''}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="modalBody">
        <header>
          <h2>{title}</h2>
          <IconBtn label="닫기" icon={X} onClick={close} />
        </header>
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
  const caption = metric === 'unknown' ? '근거 부족' : metrics[metric]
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
export const verdicts = {
  verified: '검증 통과',
  implemented: '구현 근거',
  missing: '미구현',
  unknown: '확인 필요',
  failed: '검증 실패',
}
export function EvidenceLink({ item, compact = false }) {
  const { modalOpen, rowsByID } = useDesk()
  const row = rowsByID.get(item.id)
  const name = verdicts[row.state]
  return (
    <button
      type="button"
      className={'sideScore ' + row.state}
      aria-label={item.title + ' 판단 근거'}
      title={name + ' · 판단 근거 보기'}
      onClick={() =>
        modalOpen('ledger', {
          id: item.id,
          metric: row.unknown ? 'unknown' : row.verified ? 'verified' : 'implemented',
        })
      }
    >
      {compact
        ? {
            verified: '통과',
            implemented: '구현',
            unknown: '확인 필요',
            failed: '실패',
            missing: '미구현',
          }[row.state]
        : name}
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
        onClick={() => modalOpen(total ? 'ledger' : 'goals', { metric: 'verified' })}
      >
        <span>
          {done} / {total} 확인
        </span>
        <span>{total ? '검증 ' + (total - done) + '개 남음' : '조건 추가'}</span>
      </button>
    </div>
  )
}
