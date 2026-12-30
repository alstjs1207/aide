import React from 'react'
import { maxText } from '../desktop/limits.mjs'
import { ArrowRight, BookOpen, Check, Code2, GitCompareArrows, Plus, RotateCw } from 'lucide-react'
import { choiceBlocked, isOpen, openMismatches } from '../desktop/mismatch-rules.mjs'
import { useDesk, useKept, stamp, Limit } from './ui'
import { useLines, Excerpt } from './Evidence'
import './mismatch.css'

export const decided = {
  plan: '기획 기준',
  code: '코드 기준',
  dismissed: '불일치 아님',
}
const lines = ({ file, start, end }) => file + ' ' + start + (start === end ? '' : '–' + end) + '행'

export function MismatchNav() {
  const { p, busy, navigate } = useDesk()
  const count = openMismatches(p).length
  // No difference is a result too. It opens what was compared.
  if ((!count && !p.comparison) || p.demo) return null
  return (
    <button
      className={count ? 'reviewNav mismatchNav' : 'compareNav'}
      title={count ? '기획과 코드 중 맞는 쪽을 선택하세요' : '비교한 기획 문장과 결과를 확인하세요'}
      disabled={!!busy}
      onClick={() => navigate('mismatches')}
    >
      <GitCompareArrows size={15} /> 기획과 코드 불일치 <b>{count}</b>
    </button>
  )
}
export function MismatchNotice() {
  const { p, busy, navigate } = useDesk()
  const count = openMismatches(p).length
  if (!count) return null
  return (
    <div className="mismatchNotice" role="status">
      <GitCompareArrows size={17} />
      <span>기획과 다르게 동작하는 코드 {count}건은 완료 조건에 넣지 않았어요.</span>
      <button className="secondary" disabled={!!busy} onClick={() => navigate('mismatches')}>
        기획과 코드 불일치 확인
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
          {m.also?.length > 0 && (
            <details>
              <summary>같은 이유로 다른 기획 문장 {m.also.length}개</summary>
              <ul>
                {m.also.map((x) => (
                  <li key={x.key}>
                    {x.planned}{' '}
                    <small>
                      {x.file} {x.line}행
                    </small>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
        <section aria-label="현재 코드">
          <h3>
            <Code2 size={15} /> 현재 코드
          </h3>
          <p>{m.actual}</p>
          {!m.sources.length ? (
            <small>직접 추가한 항목이에요. 연결한 근거 코드가 없어요.</small>
          ) : m.stale ? (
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
            disabled={locked || !!choiceBlocked(m, 'plan')}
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
            disabled={locked || !!choiceBlocked(m, 'code')}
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
const results = [
  ['differs', '기획과 다름'],
  ['missing', '구현을 찾지 못함'],
  ['unclear', '코드만으로 확인하지 못함'],
  ['match', '기획과 같음'],
  ['skip', '동작을 말하지 않는 문장'],
]
const formKey = (p, x) => 'mismatch/' + p.id + '/' + (x?.key || '')
function AddForm({ start, close }) {
  const { p, busy, run, notify } = useDesk()
  // Each sentence has its own form, and none is lost while something else is looked at.
  const [form, setForm, clear] = useKept(formKey(p, start), {
    quote: start?.text || '',
    actual: start?.note || '',
    condition: '',
  })
  const field = (key) => ({
    value: form[key],
    disabled: !!busy,
    onChange: (e) => setForm({ [key]: e.target.value }),
  })
  const leave = () => {
    clear()
    close()
  }
  return (
    <form
      className="mismatchAdd"
      aria-label="불일치 직접 추가"
      onSubmit={async (e) => {
        e.preventDefault()
        if (await run('addMismatch', form, '불일치를 추가하는 중')) {
          notify('불일치를 추가했어요. 맞는 쪽을 선택하세요.')
          leave()
        }
      }}
    >
      <label>
        기획 문장
        <textarea
          required
          autoFocus={!start}
          maxLength={maxText.planned}
          rows={2}
          placeholder="기획 문서에 적힌 문장을 그대로 붙여 넣으세요"
          {...field('quote')}
        />
        <Limit value={form.quote} max={maxText.planned} />
      </label>
      <label>
        현재 동작
        <textarea
          required
          autoFocus={!!start}
          maxLength={maxText.actual}
          rows={2}
          placeholder="예) 카드에 단계 대신 점수만 보인다"
          {...field('actual')}
        />
        <Limit value={form.actual} max={maxText.actual} />
      </label>
      <label>
        기획대로 완성된 모습 (선택)
        <textarea
          maxLength={maxText.condition}
          rows={2}
          placeholder="비워 두면 기획 문장을 완료 조건으로 써요"
          {...field('condition')}
        />
        <Limit value={form.condition} max={maxText.condition} />
      </label>
      <div>
        <button className="primary" disabled={!!busy || !form.quote.trim() || !form.actual.trim()}>
          불일치 추가
        </button>
        <button type="button" className="quiet" disabled={!!busy} onClick={leave}>
          취소
        </button>
      </div>
    </form>
  )
}
// What was compared, sentence by sentence. Nothing left out looks like a match.
function Comparison({ add }) {
  const { p, busy } = useDesk()
  const c = p.comparison
  if (!c) return null
  const left = c.total - c.items.length
  const listed = new Set(
    (p.mismatches || []).flatMap((m) => [m.key, ...(m.also || []).map((x) => x.key)]),
  )
  return (
    <section className="comparison" aria-label="비교한 범위">
      <h2>비교한 범위</h2>
      {c.error ? (
        <p role="alert">기획 문장을 코드와 대조하지 못했어요. {c.error}</p>
      ) : !c.total ? (
        <p>
          비교할 기획 문장을 찾지 못했어요. README나 docs, specs, openspec 폴더의 기획 문서에 요구사항을
          적은 뒤 다시 분석하세요.
        </p>
      ) : (
        <p>
          문서 {c.documents.length}개의 기획 문장 {c.total}개 중 {c.items.length}개를 코드와 비교했어요 ·{' '}
          {stamp(c.at)}
          {left > 0 && <b> {left}개는 비교하지 못했어요.</b>}
          {c.outdated && <b> 그 뒤 문서나 코드가 바뀌었어요. 다시 분석해 주세요.</b>}
        </p>
      )}
      {results.map(([key, title]) => {
        const rows = c.items.filter((x) => x.verdict === key)
        if (!rows.length) return null
        return (
          <details key={key}>
            <summary>
              {title} <b>{rows.length}</b>
            </summary>
            <ul>
              {rows.map((x) => (
                <li key={x.key}>
                  <span>
                    {x.text}
                    <small>
                      {x.file} {x.line}행{x.note && ' · ' + x.note}
                    </small>
                  </span>
                  {key !== 'skip' && !listed.has(x.key) && (
                    <button
                      className="quiet"
                      disabled={!!busy || p.offline}
                      aria-label={'불일치로 추가 · ' + x.text.slice(0, 60)}
                      onClick={() => add(x)}
                    >
                      불일치로 추가
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </details>
        )
      })}
    </section>
  )
}
export function Mismatches() {
  const { p, busy, run, pick, notify, navigate, analyzeProject, focusMessage } = useDesk()
  const open = openMismatches(p)
  const done = (p.mismatches || []).filter((m) => !isOpen(m)).sort((a, b) => b.decidedAt - a.decidedAt)
  const locked = !!busy || p.offline
  const [{ open: adding }, setOpen, shut] = useKept('mismatch/' + p.id, { open: null })
  const setAdding = (next) => (next ? setOpen({ open: next }) : shut())
  const analyze = async () => {
    const result = await analyzeProject(true)
    if (result)
      notify(
        openMismatches(result.p).length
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
            : !p.comparison
              ? '기획과 코드를 아직 비교하지 않았어요. AI로 다시 분석하거나 알고 있는 불일치를 직접 추가하세요.'
              : '선택을 기다리는 불일치가 없어요. 비교한 범위를 확인하고, 빠진 것이 있으면 직접 추가하세요.'}
        </p>
        <button className="secondary" disabled={locked} onClick={() => setAdding({})}>
          <Plus size={14} /> 직접 추가
        </button>
        <button className="secondary" disabled={locked} onClick={analyze}>
          <RotateCw size={14} /> AI로 다시 분석
        </button>
      </div>
      {adding && (
        <AddForm
          key={adding.key || 'new'}
          start={adding.key ? adding : null}
          close={() => setAdding(null)}
        />
      )}
      {open.map((m) => (
        <Card key={m.id} m={m} />
      ))}
      <Comparison
        add={(x) => {
          setAdding(x)
          document.querySelector('.configPage')?.scrollTo(0, 0)
        }}
      />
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
                      onClick={async () => {
                        navigate(null)
                        await pick(f.screen, f.id, true)
                        focusMessage()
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
