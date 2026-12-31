import React from 'react'
import { sourcesCurrent } from '../desktop/condition-rules.mjs'
import { useDesk } from './ui'

export function PolicySource({ note }) {
  const { p, modalOpen } = useDesk()
  if (!note.sources) return null
  const stale = p.offline || !sourcesCurrent(p, note.sources)
  const refs = new Map(
    note.sources.map((r) => [r.file + ' ' + r.start + (r.start === r.end ? '' : '–' + r.end) + '행', r]),
  )
  const lines = [...refs.keys()]
  return (
    <div className="policySource" data-stale={stale}>
      {stale ? '이전 코드 기준 · 확인 필요' : '코드 분석 · 실행 미확인'}
      {p.codeOnly && !stale ? (
        lines.map((line) => {
          const ref = refs.get(line)
          return (
            <button
              key={line}
              className="text"
              onClick={() => modalOpen('source', { file: ref.file, line: ref.start })}
            >
              {line}
            </button>
          )
        })
      ) : lines.length > 1 ? (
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
