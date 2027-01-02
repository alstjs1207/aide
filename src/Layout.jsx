import { Surface } from './Surface'
import React, { useState, useRef } from 'react'
import { unbuilt } from '../desktop/progress.mjs'
import { Sparkles, Grip, ArrowUpRight, Move } from 'lucide-react'
import { fitBox, navPosition } from '../desktop/layout.mjs'
import { heightOf } from '../desktop/targets.mjs'

import { useDesk, pos, steps } from './ui'

export function Sketch({ layout: q }) {
  const compact = q.kind === 'field' || q.kind === 'button'
  return (
    <span className={'sketch ' + q.kind}>
      <span className="sketchTitle">
        <Sparkles size={14} />
        <strong className="ell">{q.label}</strong>
        {q.kind === 'button' && <ArrowUpRight size={14} />}
      </span>
      {!compact && (
        <>
          {q.detail && <span className="sketchNote ell">{q.detail}</span>}
          {!!q.items?.length && (
            <span className="sketchRows">
              {q.items.map((t, i) => (
                <span className="ell" key={i}>
                  {t}
                </span>
              ))}
            </span>
          )}
        </>
      )}
    </span>
  )
}
// Editing stays in the preview until the proposal is accepted.
export function Position({ page, box, set, layout, others = [] }) {
  // The first view is enough to place something in it, and shows it larger.
  const [bottom] = useState(() => (box && box[1] + box[3] > 1 ? heightOf(page?.pic) : 1))
  const drag = useRef(null)
  const [geometry, measure] = useState(null)
  const slot = layout.anchor && navPosition(page?.pic, '', layout.label, layout.anchor)
  function move(e) {
    if (!drag.current) return
    const { x, y, b, width, height, scale } = drag.current
    const a = (e.clientX - x) / width,
      d = (e.clientY - y) / height
    set(
      fitBox(
        scale
          ? [b[0], b[1], Math.min(1 - b[0], b[2] + a), Math.min(bottom - b[1], b[3] + d)]
          : [b[0] + a, b[1] + d, b[2], b[3]],
        bottom,
      ),
    )
  }
  const w = page?.pic?.w || page?.w || 1280,
    h = (page?.pic?.h || page?.h || 760) * bottom
  return (
    <>
      <div
        className="positionPreview"
        style={{ aspectRatio: w + '/' + h, maxWidth: Math.min(620, (310 * w) / h) }}
      >
        {page?.pic ? (
          <Surface
            page={page}
            slots={slot && !slot.existing ? [slot] : []}
            onGeometry={measure}
            whole={bottom > 1}
          />
        ) : (
          <div className="emptyPreview">
            <i />
            <i />
            <i />
          </div>
        )}
        <div className="sheet" style={{ height: 100 / bottom + '%' }}>
          {!slot &&
            others
              .filter((q) => q.box && q.layout)
              .map((q) => (
                <span key={q.id} style={pos(q.box)} className="previewOther">
                  <Sketch layout={q.layout} />
                </span>
              ))}
          {slot ? (
            geometry?.boxes[0] && (
              <span className="hot blank planned navDraft" style={pos(geometry.boxes[0])}>
                <span>{layout.label}</span>
              </span>
            )
          ) : (
            <button
              type="button"
              className="positionHandle"
              aria-label="시안 위치 조정"
              aria-description="화살표로 이동하고 Shift와 화살표로 크기를 바꿉니다."
              style={pos(box)}
              onPointerDown={(e) => {
                const { width, height } = e.currentTarget.parentElement.getBoundingClientRect()
                drag.current = {
                  b: box,
                  x: e.clientX,
                  y: e.clientY,
                  width,
                  height,
                  scale: !!e.target.closest('.resizeGrip'),
                }
                e.currentTarget.setPointerCapture(e.pointerId)
              }}
              onPointerMove={move}
              onLostPointerCapture={() => (drag.current = null)}
              onKeyDown={(e) => {
                const delta = {
                  ArrowLeft: [-0.01, 0],
                  ArrowRight: [0.01, 0],
                  ArrowUp: [0, -0.01],
                  ArrowDown: [0, 0.01],
                }[e.key]
                if (!delta) return
                e.preventDefault()
                const next = [...box],
                  j = e.shiftKey ? 2 : 0
                next[j] += delta[0]
                next[j + 1] += delta[1]
                set(fitBox(next, bottom))
              }}
            >
              <Sketch layout={layout} />
              <span className="resizeGrip">
                <Grip size={13} />
              </span>
            </button>
          )}
        </div>
      </div>
      {slot ? (
        <div className="coords">
          {slot.left} · {layout.label} · {slot.right} {slot.existing ? '(이미 표시됨)' : '(자동 배치)'}
        </div>
      ) : (
        <div className="coords">
          <Move size={13} /> 드래그로 이동 · 오른쪽 아래로 크기 조정
          <small>{box.map((n) => Math.round(n * 100)).join(' · ')}%</small>
        </div>
      )}
    </>
  )
}
export function Proposal({ q, onOpen }) {
  const { p, run, busy } = useDesk(),
    [box, place] = useState(q.box)
  async function accept(open = false) {
    const result = await run('approve', { id: q.id, box: box || undefined })
    if (result && open) onOpen()
  }
  const page = p.screens.find((s) => (q.screen ? s.id === q.screen : s.url === q.route))
  const rest = p.proposals
    .filter((r) => r.route === q.route && r !== q)
    .concat(p.features.filter((f) => f.screen === page?.id && unbuilt(f)))
  return (
    <div className="proposal">
      <div className="proposalTitle">
        <b>{q.title}</b>
        <small>다음 작업 · {steps[q.status] || steps.check}</small>
      </div>
      <p>{q.condition}</p>
      <div className="estimateLine">
        <span className="ell">{page?.scene ? page.title : q.route}</span>
        <b>{q.suggestion ? '코드 후보 · 검토 필요' : '제안 · 집계 전'}</b>
      </div>
      {q.layout && box && <Position page={page} layout={q.layout} box={box} set={place} others={rest} />}
      <small>{q.reason}</small>
      <div className="footer">
        <button className="text" disabled={!!busy} onClick={() => run('reject', { id: q.id })}>
          제외
        </button>
        <button className="secondary" disabled={!!busy} onClick={() => accept()}>
          목표에 추가
        </button>
        {q.layout && (
          <button className="primary" disabled={!!busy} onClick={() => accept(true)}>
            추가하고 시안 열기
          </button>
        )}
      </div>
    </div>
  )
}
