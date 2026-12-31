import React, { useState, useRef, useLayoutEffect } from 'react'
import { pageLimits } from '../desktop/limits.mjs'
import { useDesk, Spin } from './ui'
import { canvasKey } from './canvasCache.mjs'

const bounded = (b) =>
  Array.isArray(b) &&
  b.length === 4 &&
  b.every((n) => Number.isFinite(n) && n >= 0) &&
  b[2] > 0 &&
  b[3] > 0 &&
  b[0] + b[2] <= 1.00001 &&
  b[1] + b[3] <= 1.00001
    ? b
    : null

// What the frame reports is data from the project, so its shape is checked before it is used.
const readable = (part) =>
  Array.isArray(part?.box) &&
  part.box.every(Number.isFinite) &&
  [part.tag, part.key, part.label].every((v) => typeof v === 'string' && v.length <= pageLimits.key)

// Only reuse an original interaction when its identity and pre-insertion bounds
// agree. A control that appeared after scrolling is selectable for chat only.
function collectionTargets(raw, pic) {
  if (!Array.isArray(raw)) return []
  return raw.slice(0, pageLimits.targets).flatMap((target) => {
    if (!readable(target)) return []
    const { tag, key, label, before } = target
    const box = bounded(target.box.map((v, i) => v / (i % 2 ? pic.h : pic.w)))
    if (!box) return []
    const index = Array.isArray(before)
      ? pic.nodes.findIndex(
          (n) =>
            n.tag === tag &&
            n.key === key &&
            n.label === label &&
            n.box.every((v, i) => v === before[i]),
        )
      : -1
    return [{ box, index, tag, key, label }]
  })
}

// Found again each time the scene is drawn, so older captures have them too.
function pieces(raw, pic) {
  if (!Array.isArray(raw)) return []
  return raw.slice(0, pageLimits.targets).flatMap((part) => {
    const { tag, key, label } = part || {}
    if (!readable(part) || !tag || !key || !label) return []
    const box = bounded(part.box.map((v, i) => v / (i % 2 ? pic.h : pic.w)))
    return box ? [{ box, tag, key, label }] : []
  })
}

function measure(geometry, page, slots, item) {
  return {
    item,
    parts: pieces(geometry?.parts, page.pic),
    collection: bounded(geometry?.collection),
    targets: collectionTargets(geometry?.targets, page.pic),
    boxes: slots.map((_, i) => bounded(geometry?.boxes?.[i])),
    moved: page.pic.nodes.map((n) => {
      const index = slots.findIndex((s) => s.nav === n.nav)
      return index < 0 ? null : bounded(geometry?.rows?.[index]?.[n.order])
    }),
  }
}

async function capture(params, signal) {
  const { url, error } = await window.aide.request('surface', params)
  if (!url) throw Error(error)
  let released = false
  const release = () => {
    if (released) return
    released = true
    window.aide.request('releaseSurface', { url })
  }
  signal.addEventListener('abort', release, { once: true })
  try {
    signal.throwIfAborted()
    return await window.aide.request('captureSurface', { project: params.project, url })
  } finally {
    signal.removeEventListener('abort', release)
    release()
  }
}

async function renderScene(p, page, placement, item, cache, signal) {
  const params = {
    project: p.id,
    screen: page.id,
    example: page.example,
    draft: page.draft,
    slots: JSON.parse(placement),
    collection: JSON.parse(item),
  }
  if (p.originDown) throw Error('서버에 연결할 수 없어요')
  // Retry the display only. Never repeat server actions or modify verification evidence.
  const retry = !p.origin && page.auto && page.steps?.length
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted()
    const shot = await capture(params, signal)
    signal.throwIfAborted()
    const geometry = measure(shot?.geometry, page, params.slots, item)
    if (!shot?.png || (params.collection && !geometry.collection)) {
      if (!attempt && retry) {
        await new Promise((resolve) => setTimeout(resolve, 180))
        continue
      }
      throw Error(
        shot?.png
          ? '목록 구조가 바뀌었어요. 화면을 갱신하고 위치를 다시 요청하세요.'
          : '장면을 재현할 수 없어요',
      )
    }
    // Reserve space for each scene when a large map is shown. The cache is
    // independent of thumbnail size so the same pixels work on the board.
    const { w, h } = page.pic
    const count = Math.min(cache.capacity, Math.max(1, p.screens.filter((s) => s.pic).length))
    const pixels = Math.min(1280000, cache.limit / (4 * count))
    const density = Math.min(window.devicePixelRatio, 2, Math.sqrt(pixels / (w * h)))
    const bitmap = await createImageBitmap(new Blob([shot.png], { type: 'image/png' }), {
      resizeWidth: Math.max(1, Math.floor(w * density)),
      resizeHeight: Math.max(1, Math.floor(h * density)),
      resizeQuality: 'high',
    })
    return { bitmap, geometry }
  }
}

// Element selection, notes and privileged operations stay outside the project frame.
export function Surface({ page, slots = [], collection, onGeometry, thumbnail = false }) {
  const { p, canvasCache: cache } = useDesk()
  const canvas = useRef(null)
  const { w, h } = page.pic
  const item = JSON.stringify(collection || null)
  const placement = JSON.stringify(
    slots.map(({ nav, before, after, width }) => ({ nav, before, after, width })),
  )
  const key = canvasKey(p, page, placement, item)
  const [error, fail] = useState('')
  const [ready, painted] = useState(() => cache.has(key))
  useLayoutEffect(() => {
    fail('')
    if (!cache.has(key)) {
      onGeometry?.(null)
      painted(false)
    }
    return cache.subscribe(
      key,
      (signal) => renderScene(p, page, placement, item, cache, signal),
      ({ bitmap, geometry }, restored) => {
        const el = canvas.current
        const scale = thumbnail ? Math.min(1, 720 / Math.max(bitmap.width, bitmap.height)) : 1
        el.dataset.restored = String(restored)
        el.width = Math.round(bitmap.width * scale)
        el.height = Math.round(bitmap.height * scale)
        el.getContext('2d').drawImage(bitmap, 0, 0, el.width, el.height)
        onGeometry?.(geometry)
        painted(true)
      },
      (error) => fail(error.message || '코드 실행을 확인하세요'),
    )
  }, [cache, key, thumbnail])
  return (
    <span
      className="codeSurface"
      style={{ aspectRatio: w + '/' + h, '--screen-ratio': w / h }}
      data-ready={ready && !error ? 'true' : 'false'}
    >
      <canvas className="canvasSnapshot" ref={canvas} aria-hidden="true" />
      {(!ready || error) && (
        <span className="frameStatus">
          {error || (
            <>
              <Spin />
              코드 실행 중
            </>
          )}
        </span>
      )}
    </span>
  )
}
