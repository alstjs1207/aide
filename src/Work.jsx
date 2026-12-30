import React, { useState, useEffect } from 'react'
import { ScanLine, Sparkles, Check } from 'lucide-react'
import { useDesk, Spin, pos } from './ui'

const spell = (seconds) =>
  (seconds >= 60 ? Math.floor(seconds / 60) + '분 ' : '') + (seconds % 60) + '초'
export function rememberDuration(op, ms) {
  localStorage.setItem('duration.' + op, String(Math.round(ms / 1000)))
}
// The previous run on this Mac is the only honest estimate available.
export function Elapsed({ job }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [])
  if (!job) return null
  const last = Number(localStorage.getItem('duration.' + job.op))
  return (
    <time className="elapsed" aria-hidden="true">
      {spell(Math.max(0, Math.floor((Date.now() - job.started) / 1000)))}
      {last > 0 && ' · 지난번 ' + spell(last)}
    </time>
  )
}
export function checkingWork(job, progress) {
  return (
    job.op === 'demoCheck' ||
    (job.mode === 'chat' && /실행 검사|재실행 및 검증|단위 테스트 실행/.test(progress))
  )
}
export function WorkStatus({ compact = false }) {
  const { job, busy, progress } = useDesk(),
    [elapsed, tick] = useState(0)
  useEffect(() => {
    if (!job) return
    const t = setInterval(() => tick(Math.floor((Date.now() - job.started) / 1000)), 1000)
    return () => clearInterval(t)
  }, [job])
  if (!job) return null
  const image = job.op === 'imageCreate' || job.op === 'imageApply'
  const apply = job.op === 'apply' || job.op === 'demoEdit' || job.op === 'imageApply'
  const checking = checkingWork(job, progress)
  const labels = checking
    ? ['실행', '동작 확인', '결과']
    : apply
      ? ['검토 완료', '파일 저장', '화면 갱신']
      : image
        ? ['요청', '이미지 작업', '결과 확인']
        : ['요청', '분석', job.mode === 'edit' ? '변경안 검토' : '답변']
  const index = checking
    ? 1
    : apply
      ? progress.includes('화면')
        ? 2
        : 1
      : progress
        ? progress.includes('결과')
          ? 2
          : 1
        : 0
  return (
    <div role="status" className={'working ' + (compact ? 'compact' : '')}>
      <div className="workTitle">
        <Spin />
        <span>{progress || busy}</span>
        <time aria-hidden="true">{elapsed}초</time>
      </div>
      <div className="stepLine">
        {labels.map((t, i) => (
          <span key={t} className={i === index ? 'now' : i < index ? 'past' : ''}>
            {i < index ? <Check size={11} /> : <i />}
            {t}
          </span>
        ))}
      </div>
    </div>
  )
}
export function WorkArea({ feature, goal, compare }) {
  const { job, studio, progress, busy } = useDesk()
  if (
    !job ||
    (compare && !goal) ||
    !['ai', 'imageCreate', 'imageApply', 'apply', 'demoEdit', 'demoCheck'].includes(job.op)
  )
    return null
  const image = job.op.startsWith('image')
  let area = image ? studio?.target?.box : job.mode === 'plan' ? null : job.area || feature?.box
  if (image && area && job.region) {
    const [x, y, w, h] = area,
      [a, b, c, d] = job.region
    area = [x + a * w, y + b * h, c * w, d * h]
  }
  const writing = image || ['apply', 'demoEdit'].includes(job.op) || job.mode === 'edit'
  const label = progress || busy,
    Icon = writing ? Sparkles : ScanLine
  return (
    <div
      aria-hidden="true"
      className={'workArea ' + (area ? 'bounded' : 'pageWork') + (writing ? ' writing' : '')}
      style={area ? pos(area) : {}}
    >
      <i className="sweep" />
      {writing && area && (
        <span className="skeleton">
          <i />
          <i />
          <i />
        </span>
      )}
      <span className="workTag">
        <Icon size={14} />
        <span className="ell">{label}</span>
      </span>
    </div>
  )
}
