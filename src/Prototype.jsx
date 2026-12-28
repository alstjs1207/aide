import React, { useState } from 'react'
import {
  ArrowLeft,
  CircleDashed,
  X,
  SquarePen,
  Check,
  Layers3,
  ListChecks,
  BookOpen,
  History,
  PanelsTopLeft,
  FileText,
} from 'lucide-react'
import { useDesk } from './ui'
import { renderedBox, visual } from '../desktop/layout.mjs'
import './prototype.css'

export const canPreview = (f, page) =>
  !!(
    f?.prototype &&
    f.layout &&
    f.screen === page.id &&
    !f.unplaced &&
    visual(f) &&
    !renderedBox(f, page.pic)
  )
export const destinationSelection = (f) => ({
  prototype: f.id,
  section: 0,
  label: f.layout.label,
  key: '화면 시안',
})
const icons = [Layers3, ListChecks, BookOpen, History, PanelsTopLeft, FileText]

function DesignForm({ items, select }) {
  const [complete, submit] = useState(false)
  return complete ? (
    <div className="protoReceipt">
      <Check />
      입력 결과 미리보기 · 저장되지 않았어요
      <button onClick={() => submit(false)}>다시 입력</button>
    </div>
  ) : (
    <form
      className="protoForm"
      onSubmit={(e) => {
        e.preventDefault()
        submit(true)
      }}
    >
      {items.map((item, i) => (
        <label key={i}>
          {item.name}
          <input autoComplete="off" placeholder={item.detail} onFocus={() => select(i)} />
        </label>
      ))}
      <button type="submit">결과 미리보기</button>
    </form>
  )
}

// Render only a bounded, text-only design in the editor. No project code,
// submitted values or generated markup ever cross into the other renderer.
export function Prototype({ feature: f, page }) {
  const { selection, setSelection, setTab, right, toggleRight, busy } = useDesk()
  const { kind, summary, sections } = f.prototype
  const index = sections[selection.section] ? selection.section : 0
  const section = sections[index]
  function select(at, row) {
    if (busy) return
    const target = sections[at]
    const item = target.items[row]
    setSelection({
      ...destinationSelection(f),
      section: at,
      row,
      label: [target.title, item?.name].filter(Boolean).join(' · '),
      key: item ? '시안 항목' : '시안 탭',
    })
    if (!right) toggleRight()
    setTab('chat')
  }
  const close = () => setSelection(null)
  const shell = page.pic?.shell
  const top = shell?.top ?? (f.layout.anchor ? f.box[1] + f.box[3] : 0)
  const style = { '--proto-accent': shell?.accent || 'var(--brand-strong)' }
  if (kind === 'page') style.top = top * 100 + '%'
  if (kind === 'section' && f.box) {
    const [x, y, w, h] = f.box
    const width = Math.max(w, 0.56),
      height = Math.max(h, 0.52)
    Object.assign(style, {
      left: Math.max(0, Math.min(x, 1 - width)) * 100 + '%',
      top: Math.max(0, Math.min(y, 1 - height)) * 100 + '%',
      width: width * 100 + '%',
      height: height * 100 + '%',
    })
  }
  return (
    <div
      className={'protoLayer proto-' + kind}
      style={style}
      onWheel={(e) => {
        if (!e.metaKey && !e.ctrlKey) e.stopPropagation()
      }}
      onPointerDown={(e) => e.stopPropagation()}
      title=""
    >
      <section
        className="prototype"
        aria-label={f.layout.label + ' 화면 시안'}
        data-provider={f.prototype.provider || 'local'}
      >
        <div className="protoInner">
          <div className="protoTop">
            <button onClick={close}>
              <ArrowLeft />
              이전 화면
            </button>
            <span>
              <CircleDashed />
              개발 예정
            </span>
            {kind !== 'page' && (
              <button aria-label="시안 닫기" onClick={close}>
                <X />
              </button>
            )}
          </div>
          <h1>{f.layout.label}</h1>
          {summary && <p className="protoSummary">{summary}</p>}
          <div className="protoTabs" aria-label="시안 메뉴">
            {sections.map(({ title }, i) => {
              const Icon = icons[i % icons.length]
              return (
                <button key={i} aria-pressed={index === i} onClick={() => select(i)}>
                  <Icon />
                  {title}
                </button>
              )
            })}
          </div>
          <div className="protoContent" key={index + '-' + f.version}>
            {section.description && <p>{section.description}</p>}
            {section.format === 'form' ? (
              <DesignForm items={section.items} select={(i) => select(index, i)} />
            ) : (
              <div className={'protoRows ' + section.format}>
                {section.items.map((item, i) => (
                  <button
                    key={i}
                    className="protoItem"
                    aria-label={item.name + ' 시안 영역 선택'}
                    aria-pressed={selection.row === i}
                    onClick={() => select(index, i)}
                  >
                    <span className="protoIndex">{String(i + 1).padStart(2, '0')}</span>
                    <strong>{item.name}</strong>
                    {item.tag && <span className="protoTag">{item.tag}</span>}
                    <span className="protoDetail">{item.detail}</span>
                    <SquarePen className="protoEdit" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
