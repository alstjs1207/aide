import React, { useState, useMemo, useEffect, useLayoutEffect, useRef } from 'react'
import { Minus, Plus, Scan, RotateCcw, LocateFixed } from 'lucide-react'
import { IconBtn, useDesk } from './ui'
import { arrange } from './graphModel.mjs'

const clamp = (n, a, b) => Math.min(b, Math.max(a, n))
const flip = (r) => ({ x: r.y, y: r.x, w: r.h, h: r.w })
const centre = (r) => [r.x + r.w / 2, r.y + r.h / 2]
const swap = (point) => [point[1], point[0]]
function bend(points) {
  let path = 'M' + points[0]
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i]
    const next = points[i + 1],
      prev = points[i - 1]
    const len = (q) => Math.hypot(q[0] - p[0], q[1] - p[1])
    const radius = Math.min(16, len(prev) / 2, len(next) / 2)
    if (radius === 0) continue
    const point = (q) => p.map((v, k) => v + ((q[k] - v) * radius) / len(q))
    path += ' L' + point(prev) + ' Q' + p + ' ' + point(next)
  }
  return path + ' L' + points.at(-1)
}
// Short links curve between ports. Longer connections run through a free lane
// between ranks so a dependency isn't obscured by an intervening card.
function pathFor(a, b, all, vertical, both, ports) {
  if (vertical) {
    a = flip(a)
    b = flip(b)
  }
  const xy = (p) => (vertical ? swap(p) : p)
  const [cx, cy] = centre(a),
    [dx, dy] = centre(b)
  const y1 = cy + ports.start,
    y2 = dy + ports.end
  const sign = Math.sign(dx - cx) || 1
  const x1 = cx + sign * (a.w / 2 + (both ? 5 : 0)),
    x2 = dx - sign * (b.w / 2 + (vertical ? 0 : 5))
  if ((x2 - x1) * sign < 14) {
    const dir = y1 <= y2 ? 1 : -1
    const start = [cx, y1 + dir * (a.h / 2 + 3)],
      end = [dx, y2 - dir * (b.h / 2 + 6)]
    if (Math.abs(y2 - y1) > a.h * 1.9 && Math.abs(dx - cx) < a.w / 2) {
      const x = Math.max(a.x + a.w, b.x + b.w) + 22
      return bend(
        [
          [a.x + a.w, y1],
          [x, y1],
          [x, y2],
          [b.x + b.w + 5, y2],
        ].map(xy),
      )
    }
    const mid = (start[1] + end[1]) / 2
    return 'M' + xy(start) + ' C' + xy([cx, mid]) + ' ' + xy([dx, mid]) + ' ' + xy(end)
  }
  const mx = (x1 + x2) / 2
  if (Math.abs(x2 - x1) < a.w * 0.9)
    return 'M' + xy([x1, y1]) + ' C' + xy([mx, y1]) + ' ' + xy([mx, y2]) + ' ' + xy([x2, y2])
  const between = all.filter((r) => r.x + r.w > Math.min(x1, x2) + 4 && r.x < Math.max(x1, x2) - 4)
  const lanes = new Set([y1, y2, (y1 + y2) / 2, ...between.flatMap((r) => [r.y - 18, r.y + r.h + 18])])
  const cost = (lane) =>
    Math.abs(lane - y1) * 0.9 + Math.abs(lane - y2) + Math.abs(lane - (y1 + y2) / 2) * 0.02
  const lane =
    [...lanes]
      .filter((y) => !between.some((r) => y > r.y - 10 && y < r.y + r.h + 10))
      .sort((a, b) => cost(a) - cost(b))[0] ?? y1
  const l = x1 + sign * ports.left,
    r = x2 - sign * ports.right
  return bend(
    [
      [x1, y1],
      [l, y1],
      [l, lane],
      [r, lane],
      [r, y2],
      [x2, y2],
    ].map(xy),
  )
}
const edgeId = (a, b) => JSON.stringify([a, b])
function connectors(edges, rects, vertical) {
  const all = Array.from(rects.values(), (r) => (vertical ? flip(r) : r))
  const byKey = new Map(edges.map((e) => [edgeId(e.from, e.to), e]))
  const ports = new Map()
  // Spread parallel imports over distinct attachment points on each side.
  if (!vertical) {
    const sides = new Map()
    for (const e of edges) {
      if (!e.refs || !rects.has(e.from) || !rects.has(e.to)) continue
      for (const [from, to] of [
        [e.from, e.to],
        [e.to, e.from],
      ]) {
        const a = rects.get(from),
          b = rects.get(to)
        const key = from + (b.x > a.x ? '→' : '←')
        if (!sides.has(key)) sides.set(key, new Map())
        sides.get(key).set(edgeId(from, to), b.y)
      }
    }
    for (const side of sides.values()) {
      const slots = [...side].sort((a, b) => a[1] - b[1])
      slots.forEach(([k], i) =>
        ports.set(k, {
          dy: (i - (side.size - 1) / 2) * Math.min(20, 48 / side.size),
          x: 18 + 11 * (i % 3),
        }),
      )
    }
  }
  const result = []
  for (const [id, e] of byKey) {
    if (!rects.has(e.from) || !rects.has(e.to)) continue
    const reverse = edgeId(e.to, e.from),
      back = byKey.get(reverse)
    if (back) byKey.delete(reverse)
    const p = ports.get(id),
      q = ports.get(reverse)
    const ends = { start: p?.dy || 0, end: q?.dy || 0, left: p?.x || 24, right: q?.x || 23 }
    result.push({
      id,
      e,
      back,
      d: pathFor(rects.get(e.from), rects.get(e.to), all, vertical, !!back, ends),
    })
  }
  return result
}
const loadLayout = (key, previousKey) => {
  try {
    return new Map(
      JSON.parse(localStorage.getItem(key) ?? localStorage.getItem(previousKey) ?? '[]').filter(
        ([id, p]) =>
          typeof id === 'string' &&
          Number.isFinite(p.x) &&
          Number.isFinite(p.y) &&
          Math.max(Math.abs(p.x), Math.abs(p.y)) <= 50000,
      ),
    )
  } catch {
    return new Map()
  }
}
function fitting(rects, width, height) {
  let xmin = Infinity,
    xmax = -Infinity,
    ymin = Infinity,
    ymax = -Infinity
  for (const r of rects.values()) {
    xmin = Math.min(r.x, xmin)
    xmax = Math.max(r.x + r.w, xmax)
    ymin = Math.min(r.y, ymin)
    ymax = Math.max(r.y + r.h, ymax)
  }
  if (!rects.size) return { z: 1, x: 0, y: 0 }
  const z = clamp(Math.min((width - 58) / (xmax - xmin), (height - 62) / (ymax - ymin)), 0.01, 1.16)
  return { z, x: (width - (xmin + xmax) * z) / 2, y: (height - (ymin + ymax) * z) / 2 }
}

export function GraphCanvas({
  model,
  config,
  storage,
  active,
  onPick,
  render,
  focus,
  legend,
  label,
  onExpand,
}) {
  const { p, notify } = useDesk()
  const layout = '/graphs/1/' + p.id + '/' + storage
  const key = 'aide' + layout
  const root = useRef(),
    drag = useRef(),
    suppress = useRef(false),
    settle = useRef(false)
  const [offsets, move] = useState(() => loadLayout(key, 'sideflow' + layout))
  const [size, resize] = useState({ w: 0, h: 0 })
  const [camera, pan] = useState(null)
  const [hot, hover] = useState('')
  const base = useMemo(() => arrange(model, config), [model, config])
  const rects = useMemo(
    () => new Map([...base].map(([k, r]) => [k, { ...r, ...offsets.get(k) }])),
    [base, offsets],
  )
  const lines = useMemo(() => connectors(model.edges, rects, config.vertical), [model, rects, config])
  const fitted = useMemo(() => fitting(rects, size.w, size.h), [rects, size])
  const view = camera || fitted
  const current = useRef()
  current.current = { view, size, rects, offsets, base, active, onExpand }
  const selected = hot || active
  const network = new Set([
    selected,
    ...model.edges.flatMap((e) => (e.from === selected ? [e.to] : e.to === selected ? [e.from] : [])),
  ])
  const zoom = (factor, x = size.w / 2, y = size.h / 2, atPointer = false) => {
    const { view: v } = current.current
    const z = clamp(v.z * factor, Math.min(0.16, fitted.z), 2.6)
    if (z >= 1.5 && factor > 1 && current.current.onExpand) {
      const { rects, active, onExpand } = current.current
      const under = [...rects].find(
        ([, r]) =>
          x >= v.x + r.x * v.z &&
          x <= v.x + (r.x + r.w) * v.z &&
          y >= v.y + r.y * v.z &&
          y <= v.y + (r.y + r.h) * v.z,
      )
      if (onExpand(atPointer ? under?.[0] || active : active)) return
    }
    if (!atPointer && factor > 1 && onExpand && rects.has(active)) {
      const [cx, cy] = centre(rects.get(active))
      x = v.x + cx * v.z
      y = v.y + cy * v.z
    }
    pan({ z, x: x - ((x - v.x) * z) / v.z, y: y - ((y - v.y) * z) / v.z })
  }
  function reveal(id, close = false) {
    const { view: v, rects, size } = current.current
    const rect = rects.get(id)
    if (!rect) return
    const [x, y] = centre(rect)
    const z = close
      ? Math.max(v.z, Math.min(1.04, (size.w - 36) / rect.w, (size.h - 36) / rect.h))
      : v.z < 0.55
        ? 0.88
        : v.z
    if (
      !close &&
      v.z > 0.55 &&
      v.x + rect.x * z >= 0 &&
      v.y + rect.y * z >= 0 &&
      v.x + (rect.x + rect.w) * z <= size.w &&
      v.y + (rect.y + rect.h) * z <= size.h
    )
      return
    pan({ z, x: size.w / 2 - x * z, y: size.h / 2 - y * z })
  }
  function save(next) {
    move(next)
    try {
      localStorage.setItem(key, JSON.stringify([...next].filter(([id]) => base.has(id))))
    } catch {
      notify('배치를 이 Mac에 저장하지 못했어요.')
    }
  }
  useLayoutEffect(() => {
    const el = root.current
    const obs = new ResizeObserver(([e]) => {
      const { width: w, height: h } = e.contentRect
      if (!w || !h) return
      resize({ w, h })
      pan(null)
      settle.current = true
    })
    obs.observe(el)
    return () => obs.disconnect()
  }, [])
  useEffect(() => {
    const el = root.current
    const wheel = (e) => {
      e.preventDefault()
      const box = el.getBoundingClientRect()
      if (e.ctrlKey || e.metaKey || e.deltaMode || (e.deltaX === 0 && Math.abs(e.deltaY) >= 45))
        zoom(
          Math.exp(clamp(-e.deltaY * (e.ctrlKey ? 0.015 : 0.003), -0.35, 0.35)),
          e.clientX - box.left,
          e.clientY - box.top,
          true,
        )
      else {
        const v = current.current.view
        pan({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY })
      }
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [fitted.z])
  // A graph too large to read when fitted whole opens on the selected card and its
  // neighbours instead. The fit button still shows all of it.
  useLayoutEffect(() => {
    if (!settle.current || !size.w) return
    settle.current = false
    const rect = rects.get(active)
    if (fitted.z >= 0.5 || !rect) return
    const [x, y] = centre(rect)
    pan({ z: 0.72, x: size.w / 2 - x * 0.72, y: size.h / 2 - y * 0.72 })
  }, [size])
  useEffect(() => {
    if (focus?.id) reveal(focus.id, true)
  }, [focus])
  function start(e) {
    if (e.button !== 0 || !e.isPrimary) return
    suppress.current = false
    const id = e.target.closest('[data-node]')?.dataset.node
    drag.current = { id, start: rects.get(id), view, x: e.clientX, y: e.clientY, pointer: e.pointerId }
  }
  function update(e) {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId || !e.buttons) return
    const x = e.clientX - d.x,
      y = e.clientY - d.y
    if (!d.moved && Math.hypot(x, y) < 4) return
    d.moved = true
    if (!root.current.hasPointerCapture(e.pointerId)) root.current.setPointerCapture(e.pointerId)
    suppress.current = true
    if (!d.id) return pan({ ...d.view, x: d.view.x + x, y: d.view.y + y })
    pan(d.view)
    d.next = new Map(offsets).set(d.id, {
      x: Math.round(d.start.x + x / d.view.z),
      y: Math.round(d.start.y + y / d.view.z),
    })
    move(d.next)
  }
  function finish() {
    if (drag.current?.next) save(drag.current.next)
    drag.current = null
  }
  function keys(e) {
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (dir) {
      const id = e.target.closest('[data-node]')?.dataset.node
      if (id && e.shiftKey) {
        const r = rects.get(id)
        pan(view)
        save(new Map(offsets).set(id, { x: r.x + dir[0] * 12, y: r.y + dir[1] * 12 }))
      } else pan({ ...view, x: view.x - dir[0] * 55, y: view.y - dir[1] * 55 })
    } else if (e.key === 'Enter' && onExpand && e.target.closest('[data-node]')) {
      if (!onExpand(e.target.closest('[data-node]').dataset.node)) return
    } else if (e.key === '0') pan(null)
    else if (['+', '='].includes(e.key)) zoom(1.2)
    else if (e.key === '-') zoom(1 / 1.2)
    else return
    e.preventDefault()
  }
  return (
    <div className="atlasFloor">
      <div
        className="atlasWindow"
        ref={root}
        tabIndex={0}
        role="region"
        aria-label={label + ' · 방향키로 이동, 더하기와 빼기로 확대 축소, 0으로 전체 보기'}
        onPointerDown={start}
        onPointerMove={update}
        onPointerCancel={finish}
        onPointerUp={finish}
        onPointerLeave={() => {
          hover('')
          if (!drag.current?.moved) drag.current = null
        }}
        onKeyDown={keys}
        onDoubleClick={(e) => {
          if (!e.target.closest('[data-node]')) pan(null)
        }}
      >
        <div
          className="atlasSheet"
          style={{ transform: 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.z + ')' }}
        >
          <svg className="atlasLinks" aria-hidden="true" width="1" height="1">
            <defs>
              {['normal', 'hot', 'faint', 'waiting', 'ok'].map((k) => (
                <marker
                  key={k}
                  id={'atlas-' + k}
                  markerWidth="8"
                  markerHeight="8"
                  refX="4"
                  refY="4"
                  markerUnits="userSpaceOnUse"
                  orient="auto-start-reverse"
                >
                  <path d="M0 0 L8 4 L0 8 L2 4 Z" fill={'var(--link-' + k + ')'} />
                </marker>
              ))}
            </defs>
            {lines.map(({ id, e, back, d }) => {
              const near = selected === e.from || selected === e.to
              const branch = e.kind === 'branch' || e.kind === 'waiting'
              const mode =
                hot && !near
                  ? 'faint'
                  : near
                    ? 'hot'
                    : e.kind === 'waiting'
                      ? 'waiting'
                      : branch && e.label
                        ? 'ok'
                        : 'normal'
              const arrow = branch || e.kind === 'shared' ? undefined : 'url(#atlas-' + mode + ')'
              return (
                <path
                  key={id}
                  d={d}
                  className="atlasEdge"
                  data-kind={e.kind || 'reference'}
                  data-near={near}
                  stroke={'var(--link-' + mode + ')'}
                  strokeWidth={near ? 2.6 : branch ? 2 : 1.8}
                  markerEnd={arrow}
                  markerStart={back ? arrow : undefined}
                />
              )
            })}
          </svg>
          {model.nodes.map((n) => {
            const r = rects.get(n.id)
            return (
              <button
                key={n.id}
                data-node={n.id}
                data-quiet={!!hot && !network.has(n.id)}
                className="atlasNode"
                style={{ left: r.x, top: r.y, width: r.w, height: r.h }}
                aria-pressed={active === n.id}
                aria-label={n.title}
                title={n.title + ' · 드래그로 이동' + (onExpand ? ' · 두 번 눌러 동작 보기' : '')}
                onPointerEnter={() => {
                  if (!drag.current) hover(n.id)
                }}
                onPointerLeave={() => hover('')}
                onFocus={(e) => {
                  if (e.target.matches(':focus-visible')) reveal(n.id)
                }}
                onClick={(e) => {
                  if (suppress.current && e.detail) return
                  onPick(n.id)
                }}
                onDoubleClick={() => {
                  if (!onExpand?.(n.id)) reveal(n.id, true)
                }}
              >
                {render(n)}
              </button>
            )
          })}
        </div>
      </div>
      <div className="atlasFooter">
        <div className="atlasLegend">{legend}</div>
        <div className="atlasTools">
          <IconBtn icon={Minus} label="그래프 축소" onClick={() => zoom(1 / 1.22)} />
          <button className="atlasZoom" onClick={() => pan(null)} title="그래프 전체 보기">
            {Math.round(view.z * 100)}%
          </button>
          <IconBtn icon={Plus} label="그래프 확대" onClick={() => zoom(1.22)} />
          <i />
          <IconBtn icon={Scan} label="그래프에 맞추기" onClick={() => pan(null)} />
          <IconBtn
            icon={LocateFixed}
            label="선택 노드로 이동"
            disabled={!active}
            onClick={() => reveal(active, true)}
          />
          <IconBtn
            icon={RotateCcw}
            label="자동 배치 복원"
            disabled={!offsets.size}
            onClick={() => {
              save(new Map())
              pan(null)
            }}
          />
        </div>
      </div>
    </div>
  )
}
