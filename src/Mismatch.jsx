import React from 'react'
import { ArrowRight, BookOpen, Check, Code2, GitCompareArrows, RotateCw } from 'lucide-react'
import { useDesk, stamp } from './ui'
import { useLines, Excerpt } from './Evidence'
import './mismatch.css'

export const pendingMismatches = (p) => (p.mismatches || []).filter((m) => m.state === 'open')
export const decided = {
  plan: '기획 기준',
  code: '코드 기준',
  dismissed: '불일치 아님',
}
const lines = ({ file, start, end }) => file + ' ' + start + (start === end ? '' : '–' + end) + '행'

export function MismatchNav() {
  const { p, busy, navigate } = useDesk()
  const count = pendingMismatches(p).length
  if (!count || p.demo) return null
  return (
    <button
      className="reviewNav mismatchNav"
      title="기획과 코드 중 맞는 쪽을 선택하세요"
      disabled={!!busy}
      onClick={() => navigate('mismatches')}
    >
      <GitCompareArrows size={15} /> 기획과 코드 불일치 <b>{count}</b>
    </button>
  )
}
export function MismatchNotice() {
  const { p, busy, navigate } = useDesk()
  const count = pendingMismatches(p).length
  if (!count) return null
  return (
    <div className="mismatchNotice" role="status">
      <GitCompareArrows size={17} />
      <span>기획과 다르게 동작하는 코드 {count}건은 완료 조건에 넣지 않았어요.</span>
      <button className="secondary" disabled={!!busy} onClick={() => navigate('mismatches')}>
        불일치 확인
      </button>
    </div>
  )
}
function Source({ source }) {
  return <Excerpt range={useLines(source)} />
}
function Card({ m }) {
  const { p, busy, run, notify } = useDesk()
  const screen = p.screens.find((s) => s.id === m.screen)
  const linked = p.features.find((f) => f.id === m.existing)
  const locked = !!busy || p.offline
  const choose = async (choice, message) => {
    if (await run('resolveMismatch', { id: m.id, choice }, '기준을 저장하는 중')) notify(message)
  }
  return (
    <article className="mismatchCard" aria-label={m.title}>
      <header>
        <h2>{m.title}</h2>
        {screen && <small>{screen.title}</small>}
      </header>
      {m.stale && (
        <p className="mismatchStale" role="alert">
          {m.stale === 'doc'
            ? '비교한 기획 문장이 바뀌었어요. 다시 분석해 주세요.'
            : '비교한 코드가 바뀌었어요. 이미 해결됐을 수 있으니 다시 분석해 주세요.'}
        </p>
      )}
      <div className="mismatchSides">
        <section aria-label="기획">
          <h3>
            <BookOpen size={15} /> 기획
          </h3>
          <blockquote>{m.planned}</blockquote>
          <small>
            {m.doc.file} {m.doc.line}행
          </small>
        </section>
        <section aria-label="현재 코드">
          <h3>
            <Code2 size={15} /> 현재 코드
          </h3>
          <p>{m.actual}</p>
          {m.stale ? (
            <small>{m.sources.map(lines).join(' · ')}</small>
          ) : (
            <details>
              <summary>근거 코드 · {m.sources.map(lines).join(' · ')}</summary>
              {m.sources.map((s) => (
                <Source key={s.file + s.start} source={s} />
              ))}
            </details>
          )}
        </section>
      </div>
      <div className="mismatchChoice">
        <div>
          <button
            className="primary"
            disabled={locked || m.stale === 'doc'}
            onClick={() => choose('plan', '기획 기준으로 완료 조건을 저장했어요.')}
          >
            <Check size={15} /> 기획이 맞아요
          </button>
          <p>
            {linked
              ? '‘' + linked.title + '’ 조건을 이렇게 고칩니다'
              : '미구현 완료 조건으로 추가합니다'}
            <span>{m.condition}</span>
          </p>
        </div>
        <div>
          <button
            className="secondary"
            disabled={locked || !!m.stale}
            onClick={() => choose('code', '현재 코드 기준으로 완료 조건을 저장했어요.')}
          >
            <Check size={15} /> 코드가 맞아요
          </button>
          <p>
            현재 동작을 완료 조건으로 저장합니다
            <span>{m.doc.file}는 바뀌지 않으니 직접 고쳐 주세요.</span>
          </p>
        </div>
        <button
          className="quiet"
          disabled={locked}
          onClick={() => choose('dismiss', '불일치 목록에서 제외했어요.')}
        >
          불일치가 아니에요
        </button>
      </div>
    </article>
  )
}
export function Mismatches() {
  const { p, busy, run, pick, notify, navigate, analyzeProject } = useDesk()
  const open = pendingMismatches(p)
  const done = (p.mismatches || [])
    .filter((m) => m.state !== 'open')
    .sort((a, b) => b.decidedAt - a.decidedAt)
  const locked = !!busy || p.offline
  const analyze = async () => {
    const result = await analyzeProject(true)
    if (result)
      notify(
        pendingMismatches(result.p).length
          ? '기획과 코드를 다시 비교했어요.'
          : '기획과 다른 코드를 찾지 못했어요.',
      )
  }
  return (
    <>
      <div className="mismatchIntro">
        <p>
          {open.length
            ? '맞는 쪽을 선택하면 완료 조건으로 저장합니다. 선택하기 전에는 진척률에 반영하지 않아요.'
            : '선택을 기다리는 불일치가 없어요.'}
        </p>
        <button className="secondary" disabled={locked} onClick={analyze}>
          <RotateCw size={14} /> 다시 분석
        </button>
      </div>
      {open.map((m) => (
        <Card key={m.id} m={m} />
      ))}
      {!!done.length && (
        <section className="mismatchDone" aria-label="결정한 항목">
          <h2>결정한 항목 {done.length}</h2>
          <ul>
            {done.map((m) => {
              const f = p.features.find((x) => x.id === m.feature)
              return (
                <li key={m.id}>
                  <b>{decided[m.state]}</b>
                  <span>
                    {m.title}
                    <small>
                      {m.planned} · {m.doc.file} {m.doc.line}행
                      {!!m.decidedAt && ' · ' + stamp(m.decidedAt)}
                    </small>
                  </span>
                  {f && (
                    <button
                      className="quiet"
                      disabled={!!busy}
                      onClick={() => {
                        navigate(null)
                        pick(f.screen, f.id, true)
                      }}
                    >
                      조건 보기 <ArrowRight size={14} />
                    </button>
                  )}
                  <button
                    className="quiet"
                    disabled={locked}
                    onClick={async () => {
                      if (
                        await run(
                          'resolveMismatch',
                          { id: m.id, choice: 'reopen' },
                          '결정을 되돌리는 중',
                        )
                      )
                        notify('다시 선택할 수 있어요.')
                    }}
                  >
                    결정 취소
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </>
  )
}
