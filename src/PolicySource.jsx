import React from 'react'
import { useDesk } from './ui'

export function PolicySource({ note }) {
  const { p } = useDesk()
  if (!note.sources) return null
  const stale =
    !note.sources.length ||
    p.offline ||
    note.sources.some((r) => p.scan.files[r.file]?.hash !== r.digest)
  const lines = [
    ...new Set(
      note.sources.map((r) => r.file + ' ' + r.start + (r.start === r.end ? '' : '–' + r.end) + '행'),
    ),
  ]
  return (
    <div className="policySource" data-stale={stale}>
      {stale ? '이전 코드 기준 · 재확인 필요' : '코드 분석 · 실행 미확인'}
      {lines.length > 1 ? (
        <details>
          <summary>
            {lines[0]} 외 {lines.length - 1}곳
          </summary>
          {lines.slice(1).map((line) => (
            <div key={line}>{line}</div>
          ))}
        </details>
      ) : (
        <div>{lines[0]}</div>
      )}
    </div>
  )
}
