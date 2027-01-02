import { ReviewMarkers, FlowReviews } from './Review'
import React, { useLayoutEffect, useRef, useState } from 'react'
import { picksOf, same } from './attachments.mjs'
import {
  MessageCirclePlus,
  BookOpen,
  MousePointer2,
  Hand,
  ImagePlus,
  Scan,
  Sparkles,
  Play,
  Minus,
  Plus,
  Maximize,
  RefreshCw,
  PanelTop,
  SquareDashed,
  FileQuestion,
  ChevronDown,
  Link2,
  ArrowRight,
} from 'lucide-react'
import { useDesk, State, IconBtn, Name, pos, normalized, stamp, forScreen } from './ui'

import { summarize } from '../desktop/progress.mjs'
import { Prototype, canPreview, destinationSelection } from './Prototype'
import { Sketch } from './Layout'
import { WorkArea } from './Work'
import { Surface } from './Surface'
import { elementsOf, heightOf } from '../desktop/targets.mjs'
import { fitBox, visual, renderedBox, navPosition, changesInPlace } from '../desktop/layout.mjs'
// Nothing here runs by itself later, so it does not say that it waits.
const missing = (p, page) =>
  p.demo && page.kind !== 'html' ? '이 경로의 예제 화면이 없어요.' : '현재 화면을 불러오지 않았어요.'
function Empty({ page, active }) {
  const {
    p,
    modalOpen,
    run,
    pick,
    mode,
    codeElements = [],
    right,
    toggleRight,
    setSelection,
    setTab,
  } = useDesk()
  const items = forScreen(p, page)
  if (mode !== 'current' && items.some((q) => q.layout && q.box && visual(q)))
    return (
      <div className="wire boardSketch">
        <div className="wirebar">
          <PanelTop size={16} />
          <Name>{page.title + ' · AI 시안'}</Name>
        </div>
        <i />
        <i />
        <i />
      </div>
    )
  const can = p.origin || page.kind === 'html'
  return (
    <div className="wire">
      <div className="wirebar">
        <PanelTop size={19} />
        <Name>{page.title}</Name>
        <i />
      </div>
      <div className="wireBody">
        {mode !== 'current' && !!items.length && (
          <div className="wireGoals">
            {items.map((q) => (
              <button key={q.id} onClick={() => pick(page.id, q.id)}>
                <SquareDashed size={17} />
                {q.title}
                <ArrowRight size={15} />
              </button>
            ))}
          </div>
        )}
        <FileQuestion size={29} />
        <b>{page.url}</b>
        <span>{page.error || (p.codeOnly ? '코드 분석 · 화면 실행 미확인' : missing(p, page))}</span>
        {active && (
          <div className="wireActions">
            {!!codeElements.length && (
              <button
                className="secondary"
                onClick={() => {
                  setSelection(null)
                  setTab('plan')
                  if (!right) toggleRight()
                }}
              >
                코드 요소 {codeElements.length}개 보기
              </button>
            )}
            <button
              className="primary"
              onClick={() => (can ? run('capture', {}, '화면 불러오는 중') : modalOpen('preview'))}
            >
              {can ? '화면 불러오기' : p.demo ? '예제 미리보기 안내' : '미리보기 설정'}
            </button>
            {can && !p.demo && (
              <button className="text" onClick={() => modalOpen('preview')}>
                미리보기 설정
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
function ChatRegion({ draft, placement }) {
  const { run, busy, setSelection, f, pick, s, inspectArea } = useDesk()
  const pointer = useRef()
  const [temp, move] = useState()
  const collection = draft.layout.collection
  const bottom = heightOf(s.pic)
  const startBox = placement || draft.box
  const box = temp || startBox
  const save = async (next) => {
    await run('moveDraft', { id: draft.id, box: next })
    move(null)
  }
  return (
    <button
      className={'chatRegion' + (collection ? ' itemRegion' : '')}
      disabled={!!busy}
      style={pos(box)}
      aria-label={draft.title + ' 제안 영역'}
      title="끌어서 이동 · 오른쪽 아래에서 크기 조절"
      onPointerDown={(e) => {
        e.stopPropagation()
        e.currentTarget.setPointerCapture(e.pointerId)
        pointer.current = {
          x: e.clientX,
          y: e.clientY,
          rect: e.currentTarget.parentElement.getBoundingClientRect(),
          size: e.target.tagName === 'I',
        }
      }}
      onPointerMove={(e) => {
        const start = pointer.current
        if (!start) return
        const dx = (e.clientX - start.x) / start.rect.width,
          dy = (e.clientY - start.y) / start.rect.height
        const [x, y, w, h] = startBox
        move(
          fitBox(
            start.size
              ? [x, y, Math.min(1 - x, w + dx), Math.min(bottom - y, h + dy)]
              : [x + dx, y + dy, w, h],
            bottom,
          ),
        )
      }}
      onPointerUp={(e) => {
        e.stopPropagation()
        pointer.current = null
        if (temp) return save(temp)
        if (!draft.prototype)
          return inspectArea({
            label: draft.title,
            key: '제안 영역',
            box,
            pic: s.pic?.src,
            draftId: draft.id,
            frameKind: 'goal',
          })
        const area = destinationSelection(draft)
        if (f) pick(s.id, null, false, area)
        else setSelection(area)
      }}
      onPointerCancel={() => {
        pointer.current = null
        move(null)
      }}
      onKeyDown={(e) => {
        const delta = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[
          e.key
        ]
        if (!delta) return
        e.preventDefault()
        const [x, y, w, h] = box
        save(fitBox([x + delta[0] * 0.01, y + delta[1] * 0.01, w, h], bottom))
      }}
    >
      {collection ? (
        <>
          <strong>영역 제안 · {collection.position}번째</strong>
          <Plus size={23} />
        </>
      ) : (
        <strong style={box[1] < 0.075 ? { top: 'calc(100% + 6px)' } : { bottom: 'calc(100% + 6px)' }}>
          영역 제안
        </strong>
      )}
      <span className="ell">{draft.layout.label}</span>
      <i />
    </button>
  )
}
// Everything that can be picked lies in one stack, the smallest on top. The outline of a condition
// that covers a whole panel must not cover the buttons inside it.
const extent = ([, , w, h]) => Math.round(w * h * 1e5)
const stacked = (layers) => [...layers].sort((a, b) => extent(b.box) - extent(a.box) || a.rank - b.rank)
const within = ([x, y, w, h], [a, b, c, d]) => {
  const cx = x + w / 2,
    cy = y + h / 2
  return cx >= a && cx <= a + c && cy >= b && cy <= b + d
}
function AreaMenu({ left, top, w, h, W, H }) {
  const { selection, inspectArea, busy, drafts, draftKey } = useDesk()
  const added = picksOf(drafts[draftKey]).some((m) => same(m.area, selection))
  const [x, y, width, height] = selection.box
  const start = left + w * x,
    end = start + w * width
  const above = top + h * y,
    below = above + h * height
  if (end < 0 || start > W || below < 0 || above > H) return null
  const center = (Math.max(0, start) + Math.min(W, end)) / 2
  const size = Math.min(226, W - 12)
  const offset = Math.max(6, Math.min(W - size - 6, center - size / 2))
  const flip = above < 58 && below + 58 <= H
  const vertical = flip ? below + 12 : Math.max(6, above - 50)
  return (
    <div
      role="toolbar"
      aria-label={selection.label + ' 요소 메뉴'}
      className={'areaMenu' + (flip ? ' flip' : '')}
      style={{
        left: offset - left,
        top: vertical - top,
        width: size,
        '--tip': Math.max(14, Math.min(size - 14, center - offset)) + 'px',
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button disabled={!!busy} onClick={() => inspectArea(selection, 'chat')}>
        <MessageCirclePlus size={16} />
        {added ? '대화에 추가됨' : '대화에 추가'}
      </button>
      <button disabled={!!busy} onClick={() => inspectArea(selection, 'plan')}>
        <BookOpen size={16} />
        기획 보기
      </button>
    </div>
  )
}
function Frame({ page, active, w, h, left, top, kind, useCompare, W, H, show }) {
  const {
    p,
    f,
    example,
    tool,
    setTool,
    pick,
    inspectArea,
    modalOpen,
    selection,
    tab,
    studio,
    setStudio,
    openImage,
    busy,
    drafts,
    draftKey,
    outcome,
    made,
  } = useDesk()
  // With a proposal open the goal is the page its code makes, not an area drawn over the old one.
  const pending =
    active && kind === 'goal' && tab !== 'image' && outcome?.screen === page.id ? outcome : null
  const scene = pending?.scene
  if (scene) page = { ...page, pic: scene.pic, steps: scene.steps, draft: pending.key, outdated: false }
  else if (active && example?.id === page.id && tab !== 'image') page = example
  const proposed =
    active &&
    tab === 'image' &&
    studio?.preview &&
    page.images?.find((i) => i.id === studio.id && !i.appliedAt)
  const previewBox = proposed?.target?.box
  const [geometry, setGeometry] = useState(null)
  const tall = (page.pic && geometry?.bottom) || heightOf(page.pic)
  const elements = elementsOf(page.pic)
  const pic = page.pic,
    holder = useRef(),
    [draw, setDraw] = useState(null)
  const feats = forScreen(p, page)
  const current = active ? feats.find((q) => q.id === f?.id) : feats[0]
  const i = p.screens.findIndex((item) => item.id === page.id)
  const goal = kind === 'goal'
  const preview =
    active &&
    !scene &&
    goal &&
    tab !== 'image' &&
    selection?.prototype &&
    selection.prototype === current?.id &&
    canPreview(current, page)
  const named =
    String(i + 1).padStart(2, '0') + ' · ' + page.title + (preview ? ' → ' + current.layout.label : '')
  const selectedLayout = selection?.collectionId && feats.find((q) => q.id === selection.collectionId)
  const keepDraft = selection?.collectionId && selection.collectionId === page.chatDraft?.id
  const draft =
    active && goal && !scene && (!f || keepDraft) && !selectedLayout && tab !== 'image'
      ? page.chatDraft
      : null
  const item =
    active &&
    !scene &&
    goal &&
    pic &&
    tab !== 'image' &&
    (selectedLayout || draft || (current && visual(current) ? current : null))
  const collection = item?.layout?.collection
  const measured = collection && geometry?.item === JSON.stringify(collection) && geometry.collection
  const placed = measured && (collection.manual ? item.box : measured)
  const spot = placed && JSON.stringify(placed)
  useLayoutEffect(() => {
    if (spot) show(JSON.parse(spot))
  }, [spot])
  const slots =
    goal && pic && !collection && !scene
      ? feats.flatMap((q) => {
          if (!visual(q) || !q.layout?.anchor || renderedBox(q, pic)) return []
          const slot = navPosition(pic, '', q.layout.label, q.layout.anchor)
          return slot ? [{ ...slot, id: q.id }] : []
        })
      : []
  const movedBox = (q) => {
    if (!geometry || !q.box) return q.box
    const index = pic.nodes.findIndex((n) =>
      normalized(n, pic).every((x, i) => Math.abs(x - q.box[i]) < 0.00001),
    )
    return geometry.moved[index] || q.box
  }
  function click(node, e, feature, target) {
    const index = target ? (target.index ?? -1) : elements.indexOf(node)
    const original = elements[index]
    let box = target?.box || geometry?.moved[index] || normalized(node, pic)
    let sourceBox = original && normalized(original, pic)
    let label = node.label
    let match, touchPoint
    if (node.canvas && tab !== 'image' && e.detail) {
      const [x, y] = point(e)
      const sourceX = sourceBox[0] + ((x - box[0]) * sourceBox[2]) / box[2]
      const sourceY = sourceBox[1] + ((y - box[1]) * sourceBox[3]) / box[3]
      touchPoint = [sourceX * pic.w, sourceY * pic.h]
      const { width, height, rect } = node.canvas
      const pixel = (v, max) => Math.max(0, Math.min(max - 1, Math.floor(v * max)))
      const cx = pixel((touchPoint[0] - rect.x) / rect.width, width)
      const cy = pixel((touchPoint[1] - rect.y) / rect.height, height)
      label = '(' + cx + ', ' + cy + ') · ' + label
      const around = ([left, top, width, height], x, y) => {
        const w = Math.min(32 / pic.w, width),
          h = Math.min(32 / pic.h, height)
        return [
          Math.max(left, Math.min(left + width - w, x - w / 2)),
          Math.max(top, Math.min(top + height - h, y - h / 2)),
          w,
          h,
        ]
      }
      box = around(box, x, y)
      sourceBox = around(sourceBox, sourceX, sourceY)
      const inside = feats.filter((q) => {
        if (!q.box || q.layout?.collection) return false
        const [left, top, width, height] = q.box
        return sourceX >= left && sourceX <= left + width && sourceY >= top && sourceY <= top + height
      })
      // An ambiguous point stays a question. Never pick an arbitrary edit target.
      if (inside.length === 1) match = inside[0]
    } else if (original) {
      // A place saved by an earlier version ends with the first view.
      const kept = [sourceBox, normalized({ box: original.box }, pic)]
      match = feats.find(
        (q) =>
          !q.layout?.collection &&
          q.box &&
          kept.some((place) => q.box.every((x, i) => Math.abs(x - place[i]) < 0.025)),
      )
    }
    const area = {
      label,
      key: node.key,
      box,
      index: original ? index : undefined,
      ...(target && collection && { collectionId: item.id, sourceBox }),
      touchPoint,
      pic: pic.src,
      tag: node.tag,
    }
    // With Shift or the command key held the element goes straight to the message, next to the
    // ones picked before it.
    const add = (e.shiftKey || e.metaKey || e.ctrlKey) && !(target && collection) && tab !== 'image'
    inspectArea(
      { ...area, featureId: scene ? f.id : feature?.id || match?.id, frameKind: kind },
      add ? 'chat' : undefined,
    )
  }
  function point(e) {
    const r = holder.current.getBoundingClientRect()
    return [
      Math.max(0, Math.min(1, (e.clientX - r.x) / r.width)),
      Math.max(0, Math.min(tall, (e.clientY - r.y) / r.height)),
    ]
  }
  function drag(e) {
    const [x, y] = point(e),
      [a, b] = draw
    return [Math.min(a, x), Math.min(b, y), Math.abs(a - x), Math.abs(b - y)]
  }
  const [rect, setRect] = useState()
  const choose = () => pick(page.id, current?.id)
  const selected =
    active &&
    selection?.box &&
    selection.pic === pic?.src &&
    tab !== 'image' &&
    (!selection.draftId || selection.draftId === draft?.id) &&
    (!selection.collectionId || selection.collectionId === item?.id) &&
    (!useCompare || !selection.frameKind || selection.frameKind === kind)
  const targets = collection ? (placed ? geometry.targets : []) : elements
  const pickable =
    pic && active && (!preview || current.prototype.kind !== 'modal') && tool === 'pointer' && targets
  // Behind an open dialog nothing can be seen or pressed.
  const dialog = !collection && pic?.nodes?.find((n) => n.tag === 'dialog')
  const behind = (node) =>
    dialog &&
    !node.inDialog &&
    node !== dialog &&
    extent(node.box) < extent(dialog.box) &&
    within(node.box, dialog.box)
  const areas = pickable
    ? targets.flatMap((target, n) => {
        const node = collection ? elements[target.index] || target : target
        if (behind(node)) return []
        const box = collection ? target.box : geometry?.moved[n] || normalized(node, pic)
        return { rank: 0, box, node, target: collection ? target : null, key: 'n' + n }
      })
    : []
  const parts =
    pickable && tab !== 'image'
      ? (geometry?.parts || []).map((part, n) => ({
          // An element the analysis knows wins over a wrapper of the same size.
          rank: -1,
          box: part.box,
          node: part,
          target: part,
          key: 'p' + n,
        }))
      : []
  const conditions =
    goal && !scene
      ? feats.flatMap((q) => {
          if (!q.box || (preview && !q.layout?.anchor)) return []
          if (collection ? q.id !== item.id || !placed : q.layout?.collection) return []
          const blank = !pic || (visual(q) && !changesInPlace(q) && !renderedBox(q, pic))
          const slot = blank && q.layout?.anchor
          const box = collection
            ? placed
            : slot
              ? geometry?.boxes[slots.findIndex((s) => s.id === q.id)]
              : movedBox(q)
          return box ? { rank: 1, box, q, blank, slot, key: q.id } : []
        })
      : []
  // Where the change shows: in the page a proposal makes, or in the one it was applied to.
  const changedAt = scene
    ? scene.boxes
    : made &&
        active &&
        made.screen === page.id &&
        !page.outdated &&
        tab !== 'image' &&
        !!page.made === !!made.pressed
      ? made.boxes
      : []
  const pressed = scene?.pressed || (page.made && made?.pressed) || []
  const opened = pressed.length
    ? ' · ‘' +
      pressed.join(' → ') +
      (pressed.some((label) => label.endsWith(' 입력')) ? '’ 조작한 상태' : '’ 누른 상태')
    : ''
  const status = scene
    ? {
        text: '변경안 적용 화면' + (scene.boxes.length ? opened : ' · 달라진 요소를 찾지 못함'),
        title:
          '아직 저장하지 않은 변경안의 코드를 실행한 화면이에요.' +
          (scene.boxes.length
            ? ''
            : ' 다른 조작을 해야 보이거나 색처럼 요소로 구분되지 않는 변경일 수 있어요.'),
      }
    : pending?.error
      ? { text: '변경안 화면을 그리지 못함', title: pending.error }
      : pending
        ? { text: '변경안 화면 그리는 중' }
        : null
  const layers = [
    ...stacked([...areas, ...parts, ...conditions.filter((v) => !v.blank)]),
    ...conditions.filter((v) => v.blank),
  ]
  // Every element named in the message stays outlined while its name stands in the sentence.
  const marks =
    active && tab !== 'image'
      ? picksOf(drafts[draftKey]).filter(
          ({ area: a }) =>
            a.pic === pic?.src &&
            a !== selection &&
            (!useCompare || !a.frameKind || a.frameKind === kind),
        )
      : []
  return (
    <div
      className={'frame ' + (active ? 'focused' : 'ghost')}
      style={{ left, top, width: w, height: h * tall }}
    >
      <div className="flabel">
        <button onClick={choose} aria-label={named} title={named}>
          <PanelTop size={13} />
          <Name>{named}</Name>
        </button>
        {status ? (
          <small className="outcomeState" role="status" title={status.title}>
            {status.text}
          </small>
        ) : page.made ? (
          <small>{'구현한 화면' + opened}</small>
        ) : kind === 'current' ? (
          <small>{page.example ? '검증한 장면' : '현재 화면'}</small>
        ) : active && useCompare ? (
          <small>목표 시안</small>
        ) : current ? (
          <State id={current.id} />
        ) : (
          <small>{draft ? '목표 시안' : pic ? '현재 화면' : '목표 시안'}</small>
        )}
      </div>
      <div
        className={'picture ' + (!pic ? 'nopicture' : '')}
        title={pic ? (scene ? '변경안 실행 · ' : '코드 실행 · ') + stamp(pic.at) : undefined}
      >
        {pic ? (
          <Surface page={page} slots={slots} collection={collection} onGeometry={setGeometry} whole />
        ) : (
          <Empty page={page} active={active} />
        )}
        {/* Places are kept in heights of the first view, so they are laid out on a sheet of that size. */}
        <div className="sheet" ref={holder} style={{ height: 100 / tall + '%' }}>
          {layers.map(({ node, target, key, q, blank, slot, box }) => {
            if (!q)
              return (
                <button
                  key={key}
                  className={
                    'area' + (node.tag === 'img' ? ' imageArea' : node.canvas ? ' canvasPoint' : '')
                  }
                  aria-label={'영역 선택 ' + node.label}
                  title={node.label}
                  style={pos(box)}
                  onClick={(e) => click(node, e, null, target)}
                />
              )
            return (
              <button
                key={q.id}
                title={q.title}
                className={
                  'hot ' +
                  (slot ? 'navDraft ' : '') +
                  (blank ? (q.layout ? 'blank planned ' : 'blank ') : '') +
                  (q.id === f?.id && (!selection || preview) ? 'on' : '')
                }
                aria-label={q.title + ' 선택'}
                style={pos(box)}
                onClick={(e) => {
                  const node =
                    !blank &&
                    elements.find((n) =>
                      normalized(n, pic).every((v, i) => Math.abs(v - q.box[i]) < 0.001),
                    )
                  if (node) return click(node, e, q)
                  if (!canPreview(q, page))
                    return inspectArea({
                      label: q.title,
                      key: '완료 조건',
                      box,
                      pic: pic?.src,
                      featureId: q.id,
                      frameKind: kind,
                    })
                  pick(
                    page.id,
                    q.id,
                    false,
                    blank && canPreview(q, page) ? destinationSelection(q) : null,
                  )
                }}
              >
                {slot ? (
                  <span>{q.layout.label}</span>
                ) : (
                  blank && q.layout && <Sketch layout={q.layout} />
                )}
                {blank && !q.layout && (
                  <>
                    <Plus size={16} />
                    <Name>{p.demo && q === p.features[1] ? '다시 시도하기' : q.title}</Name>
                  </>
                )}
              </button>
            )
          })}
          {active &&
            !scene &&
            pic &&
            !collection &&
            !preview &&
            !draft &&
            tab !== 'image' &&
            tool === 'pointer' && <ReviewMarkers page={page} />}
          {draft &&
            (!collection || placed) &&
            (draft.prototype && selection?.prototype === draft.id ? (
              <Prototype
                page={page}
                feature={placed ? { ...draft, box: placed } : draft}
                key={draft.id}
              />
            ) : (
              <ChatRegion draft={draft} placement={placed} key={draft.id} />
            ))}
          {preview && (
            <Prototype
              page={page}
              feature={placed ? { ...current, box: placed } : current}
              key={current.id}
            />
          )}
          {!selected &&
            changedAt.map((box, n) => (
              <div className="highlight outcomeMark" style={pos(box)} key={n} />
            ))}
          {selected && (
            <div
              key={selection.located}
              className={'highlight touchOutline' + (selection.located ? ' located' : '')}
              style={{ ...pos(selection.box), borderRadius: selection.ellipse ? '50%' : undefined }}
            />
          )}
          {marks.map(({ area: a }, n) => (
            <div className="highlight picked" style={pos(a.box)} key={n + ':' + a.box} />
          ))}
          {tab === 'image' && active && pic && studio?.target.box && (
            <div className="highlight artOutline" style={pos(studio.target.box)} />
          )}
          {previewBox &&
            pic &&
            ['place', 'replace'].includes(proposed.target.mode) &&
            proposed.target.anchor.pic === pic.src && (
              <button
                className="canvasArt"
                aria-label="시안 이미지 선택"
                style={pos(previewBox)}
                disabled={!!busy}
                onClick={() => setStudio((prev) => ({ ...prev, review: true }))}
              >
                <img draggable="false" src={proposed.src} alt="이미지 시안" />
                <span>적용 전</span>
              </button>
            )}
          {active && <WorkArea feature={current} goal={goal} compare={useCompare} />}
        </div>
        {pic?.cut && <span className="pageCut">이 아래는 실행에서 볼 수 있어요</span>}
        {!active && <button aria-label={page.title + ' 화면 열기'} className="cover" onClick={choose} />}
        {active && (tool === 'box' || tool === 'imageBox') && (
          <div
            className="draw"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              setDraw(point(e))
            }}
            onPointerMove={(e) => {
              if (draw) setRect(drag(e))
            }}
            onPointerUp={(e) => {
              if (!draw) return
              const box = drag(e)
              setDraw(null)
              setRect(null)
              if (box[2] * w > 12 && box[3] * h > 12) {
                setTool('pointer')
                if (tool === 'imageBox') openImage({ rect: box, pic: pic?.src })
                else modalOpen('feature', { box })
              }
            }}
            onPointerCancel={() => {
              setDraw(null)
              setRect(null)
            }}
          >
            {rect && <div className="highlight drawn" style={pos(rect)} />}
          </div>
        )}
      </div>
      {selected && tool === 'pointer' && <AreaMenu {...{ left, top, w, h, W, H }} />}
      {!selected &&
        active &&
        goal &&
        !scene &&
        !preview &&
        current?.box &&
        current.status === 'plan' &&
        pic && (
          <div className="suggestion" style={{ top: current.box[1] * h - 20 }}>
            목표 시안
          </div>
        )}
    </div>
  )
}
function FlowOverview() {
  const { p, s, pick, setMode, rowsByID, modalOpen } = useDesk()
  return (
    <div className="canvas overview">
      <div className="flowHeading">
        <b>화면 흐름</b>
        <span>
          {p.screens.filter((x) => x.pic).length} / {p.screens.length} 코드 화면
        </span>
      </div>
      <div className={'flowGrid' + (p.screens.length > 4 ? ' multiRow' : '')}>
        {p.screens.map((page, i) => {
          const items = forScreen(p, page)
          const progress = summarize(items.map((f) => rowsByID.get(f.id)))
          return (
            <div className="flowItem" key={page.id}>
              <button
                className="flowShot"
                aria-label={page.title + ' 화면 열기'}
                aria-current={s.id === page.id}
                onClick={async () => {
                  await pick(page.id, items[0]?.id)
                  setMode('current')
                }}
              >
                <span className="flowTitle">
                  <b>{String(i + 1).padStart(2, '0')}</b>
                  <Name>{page.title}</Name>
                </span>
                {page.pic ? (
                  <Surface page={page} thumbnail />
                ) : (
                  <span className="flowMissing">
                    <FileQuestion size={20} />
                    {missing(p, page)}
                  </span>
                )}
                <span className="flowInfo">
                  {page.outdated
                    ? '갱신 필요'
                    : page.auto
                      ? '코드 재생'
                      : page.scene
                        ? '저장한 장면'
                        : page.url}
                  {items.length > 0 && <span>조건 {items.length}개</span>}
                </span>
              </button>
              {items
                .filter((q) => canPreview(q, page))
                .map((q) => (
                  <button
                    key={q.id}
                    className="flowDraft"
                    aria-label={q.layout.label + ' 화면 시안 열기'}
                    onClick={() => pick(page.id, q.id, true, destinationSelection(q))}
                  >
                    <ArrowRight size={14} />
                    <b className="ell">{q.layout.label}</b>
                    <small>개발 예정</small>
                  </button>
                ))}
              <FlowReviews page={page} />
              {progress.total > 0 && (
                <button
                  className="flowScore"
                  aria-label={page.title + ' 판단 근거'}
                  onClick={() => modalOpen('ledger', { metric: 'verified', screen: page.id })}
                >
                  <span>
                    검증 {progress.done} / {progress.total}
                  </span>
                  <span className="flowTrack">
                    <i style={{ width: progress.verified.value + '%' }} />
                  </span>
                  <b>{progress.verified.value}%</b>
                  <ArrowRight size={13} />
                </button>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
export function Board() {
  const {
    p,
    s,
    tool,
    setTool,
    mode,
    setMode,
    modalOpen,
    run,
    openImage,
    tab,
    busy,
    selection,
    setSelection,
    spot,
    setSpot,
    f,
    made,
  } = useDesk()
  const showFlow = p.screens.length > 1 || p.features.some((q) => canPreview(q, s))
  const ref = useRef(),
    drag = useRef(null)
  const [dim, resize] = useState([0, 0]),
    [scale, zoom] = useState(1),
    [pan, shift] = useState([0, 0])
  const [W, H] = dim,
    [x, y] = pan,
    compare = mode === 'compare'
  useLayoutEffect(() => {
    if (!ref.current) return
    const obs = new ResizeObserver(([entry]) =>
      resize([entry.contentRect.width, entry.contentRect.height]),
    )
    obs.observe(ref.current)
    return () => obs.disconnect()
  }, [mode === 'flow'])
  function reset() {
    zoom(1)
    shift([0, 0])
  }
  useLayoutEffect(reset, [s.id, mode])
  // A link in an answer shows the whole screen again, however it was zoomed or moved.
  useLayoutEffect(() => {
    if (spot?.view !== 'board') return
    reset()
    setSpot(null)
  }, [spot])
  const measure = (page) => [page.pic?.w || page.w, page.pic?.h || page.h]
  const [w, h] = measure(s)
  const fit = Math.max(
    0.07,
    Math.min((H - 137) / h, (W - (compare ? 68 : 72)) / w / (compare ? 2 : 1), 1.18),
  )
  const z = scale * fit
  // A place further down that a link, a condition or a change leads to is brought into view.
  const goal = selection
    ? selection.located && selection.box
    : made?.screen === s.id && made.boxes?.length
      ? made.boxes[0]
      : f?.screen === s.id && f.box
  const further = goal && goal[1] + goal[3] > 1 && goal[1] + goal[3] <= heightOf(s.pic) + 0.001
  const lead = further ? JSON.stringify([s.id, mode, selection?.located, f?.id, goal]) : ''
  function show(goal) {
    if (!H || goal[1] + goal[3] <= 1) return
    const size = h * fit
    const start = (H - size) / 2 - 14 + goal[1] * size
    const end = start + goal[3] * size
    if (end > H - 90) shift([0, Math.max(H - 90 - end - 40, 90 - start)])
  }
  useLayoutEffect(() => {
    if (lead && mode !== 'flow') show(goal)
  }, [lead, H > 0])
  const inc = (v) => zoom((a) => Math.max(0.28, Math.min(3, a * v)))
  function wheel(e) {
    if (e.ctrlKey || e.metaKey) inc(Math.exp(-e.deltaY * 0.008))
    else shift(([a, b]) => [a - e.deltaX, b - e.deltaY])
  }
  // The keyboard reaches what a zoomed or moved canvas shows only in part or not at all.
  function reveal({ target }) {
    const el = ref.current
    if (!target.closest('.frame') || !target.matches(':focus-visible')) return
    el.scrollTo(0, 0)
    const [a, b] = [target.getBoundingClientRect(), el.getBoundingClientRect()]
    const move = (from, to, start, end) =>
      to < start + 24 ? start + 24 - to : from > end - 24 ? end - 24 - from : 0
    const dx = move(a.left, a.right, b.left, b.right),
      dy = move(a.top, a.bottom, b.top, b.bottom)
    if (dx || dy) shift(([x, y]) => [x + dx, y + dy])
  }
  const idx = p.screens.indexOf(s)
  let frames = []
  const gap = 48
  if (compare)
    frames = ['current', 'goal'].map((kind, i) => ({
      page: s,
      kind,
      left: (i - 1) * w * z + (i ? 15 : -15),
      w: w * z,
      h: h * z,
    }))
  else {
    let left = (-w * z) / 2
    const near = Math.max(idx - 4, 0)
    for (let n = idx - 1; n >= near; n--) {
      const [pw, ph] = measure(p.screens[n])
      left -= pw * Math.min(z, (h * z) / ph) + gap
    }
    for (let n = near; n < Math.min(idx + 5, p.screens.length); n++) {
      const page = p.screens[n],
        [pw, ph] = measure(page),
        k = Math.min(z, (h * z) / ph)
      if (left + x < W / 2 + 50 && left + x + pw * k > -W / 2 - 50)
        frames.push({ page, kind: mode, left, w: pw * k, h: ph * k })
      left += pw * k + gap
    }
  }
  return (
    <div className="board">
      <div className="boardhead">
        <div className="crumb">
          <PanelTop size={15} />
          <button
            title={s.title}
            aria-label={s.title + ' · 화면 선택'}
            onClick={() => modalOpen('screenList')}
          >
            <Name>{s.title}</Name>
            <ChevronDown size={13} />
          </button>
        </div>
        <div className="segment">
          {[
            ['current', '현재 화면'],
            ['goal', '목표 시안'],
            ['compare', '나란히'],
            ...(showFlow ? [['flow', '흐름']] : []),
          ].map(([key, text]) => (
            <button
              key={key}
              aria-pressed={mode === key}
              onClick={() => {
                if (
                  (selection?.frameKind && key !== selection.frameKind && key !== 'compare') ||
                  (selection?.collectionId && ['current', 'flow'].includes(key)) ||
                  (selection?.prototype &&
                    (['current', 'flow'].includes(key) ||
                      (key === 'goal' &&
                        p.features.find((f) => f.id === selection.prototype)?.prototype?.kind !==
                          'page')))
                )
                  setSelection(null)
                setMode(key)
              }}
            >
              {text}
            </button>
          ))}
        </div>
        <div className="headActions">
          {!p.demo && (
            <IconBtn icon={Link2} label="미리보기 설정" onClick={() => modalOpen('preview')} />
          )}
          <IconBtn
            icon={RefreshCw}
            label={s.scene ? '실행해서 장면 갱신' : '현재 화면 새로고침'}
            onClick={() =>
              s.scene && (p.origin || s.kind === 'html')
                ? modalOpen('live')
                : s.kind === 'html' || p.origin
                  ? run('capture', {}, '화면 불러오는 중')
                  : modalOpen('preview')
            }
          />
          <button
            className="play"
            onClick={() => modalOpen(!p.origin && s.kind !== 'html' ? 'preview' : 'live')}
          >
            <Play size={13} fill="currentColor" />
            실행
          </button>
        </div>
      </div>
      {mode === 'flow' ? (
        <FlowOverview />
      ) : (
        <div
          className={'canvas ' + tool}
          ref={ref}
          onWheel={wheel}
          onFocus={reveal}
          onPointerDown={(e) => {
            if (e.target !== e.currentTarget && tool !== 'hand' && e.button !== 1) return
            if (e.target === e.currentTarget && tool === 'pointer' && e.button === 0) setSelection(null)
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = [e.clientX - x, e.clientY - y]
          }}
          onPointerMove={(e) => {
            if (drag.current) shift([e.clientX - drag.current[0], e.clientY - drag.current[1]])
          }}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
        >
          {W > 0 &&
            frames.map(({ page, kind, left, w, h }) => (
              <Frame
                useCompare={compare}
                key={page.id + kind}
                {...{ page, kind, w, h, W, H, show }}
                left={W / 2 + x + left}
                top={(H - h) / 2 - 14 + y}
                active={page === s}
              />
            ))}
          {s.outdated && !s.error && s.pic && (
            <button
              className="errbar"
              onClick={() =>
                s.scene
                  ? modalOpen(!p.origin && s.kind !== 'html' ? 'preview' : 'live')
                  : run('capture', {}, '화면 갱신 중')
              }
            >
              {s.scene ? '장면 변경됨 · 실행해서 갱신' : '코드 변경됨 · 다시 실행'}
            </button>
          )}
          {s.error && s.pic && (
            <button className="errbar" onClick={() => modalOpen('preview')}>
              실행 실패 · 미리보기 설정 확인
            </button>
          )}
          {tool === 'imageBox' && (
            <div className="drawhelp">이미지를 넣을 위치를 드래그하세요 · Esc 취소</div>
          )}
          {tool === 'box' && <span className="drawhelp">드래그해서 계획할 영역을 그리세요</span>}
          <div className="tools" onPointerDown={(e) => e.stopPropagation()}>
            <IconBtn
              icon={MousePointer2}
              label="영역 선택"
              active={tool === 'pointer'}
              onClick={() => setTool('pointer')}
            />
            <IconBtn
              icon={Hand}
              label="캔버스 이동"
              active={tool === 'hand'}
              onClick={() => setTool('hand')}
            />
            <IconBtn
              icon={Scan}
              label="빈 영역 그리기"
              active={tool === 'box'}
              onClick={() => {
                if (mode === 'current') setMode('goal')
                if (selection?.prototype) setSelection(null)
                setTool('box')
              }}
            />
            <IconBtn
              icon={ImagePlus}
              label="이미지 만들기"
              active={tab === 'image'}
              disabled={!!busy}
              onClick={() => openImage(selection?.prototype ? null : selection)}
            />
            <IconBtn
              icon={Sparkles}
              label="이번 목표 · AI 시안 만들기"
              disabled={!!busy}
              onClick={() => modalOpen('goals')}
            />
            <i />
            <IconBtn icon={Minus} label="축소" onClick={() => inc(1 / 1.15)} />
            <button className="percent" onClick={reset} title="화면에 맞추기">
              {Math.round(z * 100)}%
            </button>
            <IconBtn icon={Plus} label="확대" onClick={() => inc(1.15)} />
            <i />
            <IconBtn icon={Maximize} label="화면에 맞추기" onClick={reset} />
          </div>
        </div>
      )}
    </div>
  )
}
