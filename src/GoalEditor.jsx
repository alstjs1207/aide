import React, { useState } from 'react'
import { maxText } from '../desktop/limits.mjs'
import { Dialog, Limit, useDesk } from './ui'
export function GoalEditor({ target, close, saved }) {
  const { p, run, error, fail } = useDesk()
  const [title, setTitle] = useState(target.title || '')
  const [ids, set] = useState(() => new Set(target.items?.map((q) => q.id)))
  const [before, prior] = useState(
    target.orphan ? '' : target.edit?.before === undefined ? 'auto' : target.edit.before || '',
  )
  const [sending, send] = useState(false)
  async function save(reset = false) {
    send(true)
    const result = await run('milestone', {
      id: target.id,
      title,
      items: [...ids],
      before: before === 'auto' ? undefined : before,
      reset,
    })
    if (result) saved(reset ? '' : result.p.roadmap.at(-1)?.id)
    else send(false)
  }
  return (
    <Dialog
      title={target.id ? '목표 편집' : '새 목표'}
      close={() => {
        if (!sending) {
          fail('')
          close()
        }
      }}
    >
      <form
        className="overflow modalContent goalForm"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <label>
          목표 이름
          <input
            value={title}
            required
            maxLength={maxText.milestone}
            placeholder="예) 첫 게임 완주"
            autoFocus
            onChange={(e) => setTitle(e.target.value)}
          />
          <Limit value={title} max={maxText.milestone} />
        </label>
        <label>
          선행 조건
          <select aria-label="선행 조건" value={before} onChange={(e) => prior(e.target.value)}>
            <option value="auto">확인된 실행 경로에서 찾기</option>
            <option value="">없음 · 이번 목표에 연결</option>
            {p.features
              .filter((q) => !ids.has(q.id))
              .map((q) => (
                <option key={q.id} value={q.id}>
                  {q.title}
                </option>
              ))}
          </select>
        </label>
        <div className="atlasLabel">
          포함할 완료 조건 <em>{ids.size}개</em>
        </div>
        <div className="filecheck overflow">
          {p.features.map((q) => {
            const owned = target.id === q.screen && target.items?.some((item) => item.id === q.id)
            return (
              <label key={q.id}>
                <input
                  type="checkbox"
                  disabled={owned}
                  checked={ids.has(q.id)}
                  onChange={(e) => {
                    const next = new Set(ids)
                    if (e.target.checked) {
                      next.add(q.id)
                      if (before === q.id) prior('')
                    } else next.delete(q.id)
                    set(next)
                  }}
                />
                {q.title}
              </label>
            )
          })}
        </div>
        <p className="hint">
          선택한 조건을 이 목표로 옮깁니다. 수치는 한 번만 집계하며, 기준 화면에 속한 조건은 다른
          목표에서 가져올 수 있어요.
        </p>
        {error && (
          <p className="bad" role="alert">
            {error}
          </p>
        )}
        <div className="footer">
          {target.edit && (
            <button className="text" type="button" disabled={sending} onClick={() => save(true)}>
              {target.custom ? '목표 해제 · 화면별로 복원' : '자동 설정 복원'}
            </button>
          )}
          <button
            className="secondary"
            type="button"
            disabled={sending}
            onClick={() => {
              fail('')
              close()
            }}
          >
            취소
          </button>
          <button className="primary" disabled={sending || !ids.size || !title.trim()}>
            목표 저장
          </button>
        </div>
      </form>
    </Dialog>
  )
}
