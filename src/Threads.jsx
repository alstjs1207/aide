import React, { useState, useEffect, useRef } from 'react'
import { maxText } from '../desktop/limits.mjs'
import {
  FolderKanban,
  History,
  Ellipsis,
  MessageCircle,
  Pin,
  Pencil,
  Trash2,
  Check,
  X,
} from 'lucide-react'
import { Limit, Name, useDesk } from './ui'
import './threads.css'

function day(date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000
}

function Thread({ thread, now }) {
  const { p, changeThread, busy } = useDesk()
  const [edit, setEdit] = useState('')
  const [name, setName] = useState('')
  const ref = useRef()
  const { id, pinned, updatedAt } = thread
  const { title } = thread
  const date = new Date(updatedAt)
  const minutes = Math.floor((now - date) / 60000)
  const time =
    day(now) === day(date) && minutes < 60
      ? minutes < 1
        ? '방금'
        : minutes + '분 전'
      : date.toLocaleString(
          'ko-KR',
          day(now) - day(date) < 2
            ? { hour: 'numeric', minute: '2-digit' }
            : { month: 'short', day: 'numeric' },
        )
  useEffect(() => {
    if (!edit) return
    function close(e) {
      if (!ref.current.contains(e.target)) setEdit('')
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [edit])
  async function act(action) {
    if (await changeThread(action, id, name)) setEdit('')
  }
  return (
    <div
      className="threadItem"
      ref={ref}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          setEdit('')
        }
      }}
    >
      <div className="threadRow" data-active={id === p.activeThread}>
        <button
          disabled={!!busy}
          aria-current={id === p.activeThread}
          title={title}
          aria-label={title}
          onClick={() => act('switch')}
        >
          {pinned ? <Pin size={14} /> : <MessageCircle size={14} />}
          <Name>{title}</Name>
          <small>{time}</small>
        </button>
        <button
          disabled={!!busy}
          aria-label={title + ' 대화 메뉴'}
          aria-expanded={!!edit}
          onClick={() => setEdit(edit ? '' : 'menu')}
        >
          <Ellipsis size={16} />
        </button>
      </div>
      {edit === 'menu' && (
        <div className="threadTools">
          <button
            onClick={() => {
              setName(title)
              setEdit('rename')
            }}
          >
            <Pencil size={13} />
            이름 변경
          </button>
          <button onClick={() => act('pin')}>
            <Pin size={13} />
            {pinned ? '고정 해제' : '고정'}
          </button>
          <button className="danger" onClick={() => setEdit('remove')}>
            <Trash2 size={13} />
            삭제
          </button>
        </div>
      )}
      {edit === 'rename' && (
        <form
          className="threadTools"
          onSubmit={(e) => {
            e.preventDefault()
            act('rename')
          }}
        >
          <input
            autoFocus
            aria-label="대화 이름"
            value={name}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setName(e.target.value)}
            maxLength={maxText.thread}
          />
          <Limit value={name} max={maxText.thread} />
          <button disabled={!name.trim() || !!busy} aria-label="이름 저장">
            <Check size={15} />
          </button>
          <button type="button" aria-label="취소" onClick={() => setEdit('')}>
            <X size={15} />
          </button>
        </form>
      )}
      {edit === 'remove' && (
        <div className="threadTools">
          <span>‘{title}’ 대화를 삭제할까요? 저장한 기획과 적용한 코드는 그대로 남아요.</span>
          <button onClick={() => setEdit('')}>취소</button>
          <button className="danger" disabled={!!busy} onClick={() => act('remove')}>
            대화 삭제
          </button>
        </div>
      )}
    </div>
  )
}

function ThreadList() {
  const { p } = useDesk()
  const [now, tick] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => tick(new Date()), 30000)
    return () => clearInterval(timer)
  }, [])
  const list = useRef()
  useEffect(() => {
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [p.activeThread])
  const groups = new Map()
  for (const thread of p.threads.toSorted(
    (a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt - a.updatedAt,
  )) {
    const days = day(now) - day(new Date(thread.updatedAt))
    const group = thread.pinned
      ? '고정됨'
      : days <= 0
        ? '오늘'
        : days === 1
          ? '어제'
          : days < 7
            ? '지난 7일'
            : days < 30
              ? '지난 30일'
              : '이전'
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group).push(thread)
  }
  return (
    <div className="threadList overflow" ref={list}>
      {[...groups].map(([label, items]) => (
        <section key={label}>
          <h4>{label}</h4>
          {items.map((t) => (
            <Thread key={t.id} thread={t} now={now} />
          ))}
        </section>
      ))}
    </div>
  )
}

export function SidebarContent({ children }) {
  const [history, show] = useState(false)
  return (
    <>
      <div className="sidebarSwitch">
        <button aria-pressed={!history} onClick={() => show(false)}>
          <FolderKanban size={15} />
          프로젝트
        </button>
        <button aria-pressed={history} onClick={() => show(true)}>
          <History size={15} />
          대화 기록
        </button>
      </div>
      {history ? <ThreadList /> : children}
    </>
  )
}
