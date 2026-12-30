import React, { useState, useEffect } from 'react'
import { lastLine, maxText } from '../desktop/limits.mjs'
import {
  ArrowUpRight,
  ChevronRight,
  Check,
  Code2,
  FileCode2,
  RotateCw,
  ShieldCheck,
  Scale,
  ScanLine,
} from 'lucide-react'
import {
  useDesk,
  Nothing,
  verdicts,
  verdictIcons,
  stamp,
  demoBase,
  pos,
  forScreen,
  displayProvider,
} from './ui'
import { sourceEligible } from '../desktop/condition-rules.mjs'
import { metrics, sizes, summarize } from '../desktop/progress.mjs'

const explanation = {
  implemented:
    '구현율에는 ‘구현 확인’과 ‘검증 통과’를 모두 포함해요. ‘구현 확인’은 관련 코드나 화면 요소를 확인했지만 동작 검증을 통과하지 않은 상태예요.',
  verified: '현재 버전에서 직접 확인하거나 실행 검사에 통과한 조건입니다. 구현율에도 포함됩니다.',
  unknown: '근거가 없거나 이전 근거가 유효하지 않은 조건입니다. 미구현과 검증 실패는 따로 구분합니다.',
}
function Badge({ state }) {
  const Icon = verdictIcons[state]
  return (
    <span className={'verdict ' + state}>
      <Icon size={13} />
      {verdicts[state]}
    </span>
  )
}
export function EvidenceSummary() {
  const { f, rowsByID, modalOpen } = useDesk()
  const row = rowsByID.get(f.id)
  return (
    <button
      className="evidenceSummary"
      onClick={() =>
        modalOpen('ledger', {
          id: f.id,
          metric: row.verified ? 'verified' : row.unknown ? 'unknown' : 'implemented',
        })
      }
    >
      <span>
        <Badge state={row.state} />
        <small>규모 {row.weight}점</small>
      </span>
      <span>
        판단 근거 보기{f.suggestion && !row.activePin && !row.verified && ' · 코드 후보 있음'}{' '}
        <ChevronRight size={14} />
      </span>
    </button>
  )
}

export function useLines({ file, start, end, digest }) {
  const { p } = useDesk()
  const [data, set] = useState(null)
  useEffect(() => {
    let ready = true
    set(null)
    if (!file || !start || !end || p.offline) return
    const timer = setTimeout(() => {
      window.aide
        .request('sourceRange', { project: p.id, file, start, end, digest })
        .then((r) => {
          if (ready) set(r.error ? { error: r.error } : r.range)
        })
        .catch(() => {
          if (ready) set({ error: '코드를 열 수 없어요.' })
        })
    }, 75)
    return () => {
      ready = false
      clearTimeout(timer)
    }
  }, [file, start, end, digest, p.id, p.offline, p.scan.at])
  if (data?.error) return data
  return data?.file === file &&
    data?.start === start &&
    data?.end === end &&
    (!digest || digest === data.digest)
    ? data
    : null
}
export function Excerpt({ range, highlight }) {
  if (range?.error) return <p className="ledgerWarn">{range.error}</p>
  if (!range) return <small>확인할 코드 범위를 선택하세요.</small>
  return (
    <div className="excerpt">
      <small>
        <FileCode2 size={13} />
        {range.file} · {range.start}
        {range.start !== range.end ? '–' + range.end : ''}행
      </small>
      <pre>
        {range.quote.split('\n').map((line, i) => (
          <span key={i} data-highlight={highlight === i + range.start || undefined}>
            <i>{i + range.start}</i>
            {line + '\n'}
          </span>
        ))}
      </pre>
      <small>
        파일 버전 {range.digest.slice(0, 10)} · 총 {range.total}줄
      </small>
    </div>
  )
}
function AttachedCode({ record }) {
  const range = useLines(record)
  return <Excerpt range={range} />
}
function EvidenceEditor({ item, row, mode, cancel }) {
  const { run, busy, p } = useDesk()
  const code = mode === 'code',
    candidate = item.suggestion
  const sources = [...new Set([...item.files, ...Object.keys(p.scan.files)])].filter((k) =>
    sourceEligible(p.scan, k),
  )
  const suggested = candidate && p.scan.files[candidate.file]?.hash === candidate.digest
  // Nothing is chosen for the user without a suggestion. The first line of the first file is no
  // evidence for any condition.
  const linked = sources.filter((k) => item.files.includes(k))
  const others = sources.filter((k) => !item.files.includes(k))
  const [file, choose] = useState(suggested ? candidate.file : '')
  const [start, from] = useState(suggested ? candidate.start : 0),
    [end, to] = useState(suggested ? candidate.end : 0)
  const [note, type] = useState('')
  const range = useLines({ file: code ? file : null, start, end })
  const valid = note.trim() && (!code || (range?.valid && range.digest === p.scan.files[file]?.hash))
  async function submit() {
    if (!valid) return
    const result = await run(
      'evidence',
      {
        id: item.id,
        version: item.version,
        scope: row.scope,
        kind: mode,
        file,
        start,
        end,
        digest: range?.digest,
        note,
      },
      '근거 확인 중',
    )
    if (result) cancel()
  }
  return (
    <div className="evidenceEditor">
      <b>{code ? '구현 코드 연결' : '미구현으로 기록'}</b>
      {code ? (
        <>
          {suggested && (
            <p>
              {displayProvider(candidate.method)} 추천 · {candidate.note || '실제 적용한 코드입니다.'}{' '}
              조건과 일치하는지 직접 검토하세요.
            </p>
          )}
          {sources.length ? (
            <>
              {!suggested && (
                <p>추천할 코드 위치가 없어요. 이 조건을 구현한 파일과 행을 직접 선택하세요.</p>
              )}
              <label>
                구현 파일
                <select
                  value={file}
                  onChange={(e) => {
                    choose(e.target.value)
                    from(0)
                    to(0)
                  }}
                >
                  <option value="" disabled>
                    파일을 선택하세요
                  </option>
                  {[
                    ['이 조건에 연결한 파일', linked],
                    ['프로젝트의 다른 파일', others],
                  ].map(
                    ([name, files]) =>
                      files.length > 0 && (
                        <optgroup key={name} label={name}>
                          {files.map((k) => (
                            <option key={k}>{k}</option>
                          ))}
                        </optgroup>
                      ),
                  )}
                </select>
              </label>
              <div className="rowPick">
                <label>
                  시작 행
                  <input
                    type="number"
                    min={1}
                    disabled={!file}
                    value={start || ''}
                    onChange={(e) => {
                      const n = Number(e.target.value)
                      from(n)
                      if (end < n || end > lastLine(n)) to(n)
                    }}
                  />
                </label>
                <label>
                  끝 행
                  <input
                    type="number"
                    min={start || 1}
                    max={lastLine(start)}
                    disabled={!start}
                    value={end || ''}
                    onChange={(e) => to(Number(e.target.value))}
                  />
                </label>
              </div>
              {file && start > 0 ? (
                <Excerpt range={range} />
              ) : (
                <small>
                  {file ? '시작 행을 입력하면 코드가 여기에 보여요.' : '먼저 구현 파일을 선택하세요.'}
                </small>
              )}
              {range?.valid === false && (
                <p className="ledgerWarn">주석과 빈 줄은 근거로 쓸 수 없습니다.</p>
              )}
            </>
          ) : (
            <p>분석된 구현 코드가 없습니다. 프로젝트에 소스를 추가하고 다시 분석하세요.</p>
          )}
        </>
      ) : (
        <p>직접 확인한 누락 사항을 기록합니다. 기존 구현과 통과 기록은 집계에서 빠집니다.</p>
      )}
      <label>
        판단 이유
        <textarea
          value={note}
          rows={2}
          maxLength={maxText.note}
          onChange={(e) => type(e.target.value)}
          placeholder={
            code
              ? '이 코드가 완료 조건을 어떻게 구현하나요?'
              : '어느 화면이나 코드에서 무엇을 확인했나요?'
          }
        />
      </label>
      <div className="ledgerActions">
        <button onClick={cancel} className="text">
          취소
        </button>
        <button className="primary" disabled={!valid || !!busy} onClick={submit}>
          <Check size={14} />
          {code ? '검토한 코드 연결' : '미구현 기록 저장'}
        </button>
      </div>
    </div>
  )
}
function Detail({ item, row, metric }) {
  const { p, run, pick, close, setTab, busy, modalOpen } = useDesk()
  const [edit, set] = useState('')
  const [size, scale] = useState(row.weight)
  const pin = item.implementation,
    proof = item.proof
  const demo = demoBase(p, item)
  const tracked = row.tested ? proof.scope : pin?.scope || proof?.scope
  async function adjust() {
    if (await run('size', { id: item.id, version: item.version, size }, '작업 규모 저장 중')) set('')
  }
  async function open() {
    if (busy) return
    await pick(item.screen, item.id, true)
    setTab('proof')
    close()
  }
  return (
    <section className="ledgerDetail" aria-label="선택한 조건의 판단 근거">
      <div className="ledgerHead">
        <Badge state={row.state} />
        <button className="text" onClick={open} disabled={!!busy}>
          조건 보기
          <ArrowUpRight size={14} />
        </button>
      </div>
      <h3>{item.title}</h3>
      <p>{item.condition}</p>
      <div className="weightBar">
        <span>
          {metrics[metric]} {row[metric] ? row.weight + '점 반영' : '미포함'}
        </span>
        <button
          disabled={!!busy || p.offline}
          aria-expanded={edit === 'size'}
          onClick={() => {
            scale(row.weight)
            set(edit === 'size' ? '' : 'size')
          }}
        >
          <Scale size={14} />
          작업 규모 {row.weight}점
        </button>
      </div>
      {edit === 'size' && (
        <div className="sizePicker">
          <p>
            기본은 1점입니다. 난이도와 작업량이 큰 조건에는 더 높은 점수를 주세요. 세 지표에 같은 비중을
            사용합니다.
          </p>
          <div>
            {sizes.map((n) => (
              <button key={n} aria-pressed={size === n} onClick={() => scale(n)}>
                {n}점
              </button>
            ))}
          </div>
          <div className="ledgerActions">
            <button className="text" onClick={() => set('')}>
              취소
            </button>
            <button className="primary" disabled={size === row.weight || !!busy} onClick={adjust}>
              규모 저장
            </button>
          </div>
        </div>
      )}
      {['code', 'missing'].includes(edit) ? (
        <EvidenceEditor item={item} row={row} mode={edit} cancel={() => set('')} />
      ) : (
        <>
          <div className="ledgerReason">
            <b>판단 이유</b>
            <p>{row.reason}</p>
            {item.pendingReason && !row.tested && <small>{item.pendingReason}</small>}
            {!!row.changes.length && (
              <p className="ledgerWarn">달라진 파일 · {row.changes.join(', ')}</p>
            )}
            {row.state === 'implemented' && (
              <small>구현한 근거만 있습니다. 동작은 아직 검증하지 않았습니다.</small>
            )}
          </div>
          {proof && (
            <div className="ledgerRecord">
              <strong>
                <ShieldCheck size={15} />
                {row.tested ? '마지막 확인' : '이전 확인 · 집계 제외'}
              </strong>
              <small>
                {displayProvider(proof.method)} · {proof.pass ? '통과' : '실패'} · v{proof.version} ·{' '}
                {stamp(proof.at)}
              </small>
              {!row.verified && <p>{proof.note}</p>}
              {item.check && <p>확인 방법 · {item.check}</p>}
            </div>
          )}
          {pin && (
            <div className="ledgerRecord">
              <strong>
                <ScanLine size={15} />
                {displayProvider(pin.method)}
                {!row.activePin ? ' · 이전 기록' : ''}
              </strong>
              <small>
                v{pin.version} · {stamp(pin.at)}
              </small>
              {pin.note !== row.reason && <p>{pin.note}</p>}
              {pin.file && row.activePin ? (
                <>
                  <AttachedCode record={pin} />
                  {pin.related?.map((r) => (
                    <AttachedCode key={r.file + ':' + r.start} record={r} />
                  ))}
                </>
              ) : (
                pin.file && (
                  <small>
                    {pin.file} · {pin.start}–{pin.end}행 · {pin.digest.slice(0, 10)}
                  </small>
                )
              )}
              {pin.tag && (
                <p>
                  실행 요소 · &lt;{pin.tag}&gt; {pin.label}
                </p>
              )}
              {pin.src?.startsWith('sf-shot:') && pin.box && (
                <figure className="proofShot">
                  <img src={pin.src} alt="기록 당시 실행 화면" />
                  <i style={pos(pin.box)} />
                </figure>
              )}
            </div>
          )}
          {!!item.suggestion && !row.activePin && !row.verified && (
            <div className="ledgerRecord">
              <strong>코드 후보 · 집계 전</strong>
              <small>
                {displayProvider(item.suggestion.method)} · {item.suggestion.file}{' '}
                {item.suggestion.start}행
              </small>
            </div>
          )}
          {!demo && !p.offline && (
            <div className="ledgerActions">
              <button className="secondary" disabled={!!busy} onClick={() => set('code')}>
                <Code2 size={14} />
                코드 근거 연결
              </button>
              <button className="text" disabled={!!busy} onClick={() => set('missing')}>
                미구현 기록
              </button>
              {pin && (
                <button
                  className="text"
                  disabled={!!busy}
                  onClick={() =>
                    run('evidence', {
                      id: item.id,
                      version: item.version,
                      scope: row.scope,
                      kind: 'clear',
                    })
                  }
                >
                  근거 해제
                </button>
              )}
            </div>
          )}
          <details className="tracked">
            <summary>연결 파일 및 버전 · {item.files.length}개</summary>
            {tracked?.all && <p>연결한 소스가 없어 전체 분석 파일을 기준으로 변경을 감지합니다.</p>}
            {[...new Set([...item.files, ...Object.keys(tracked?.hashes || {})])].map((k) => {
              const current = p.scan.files[k],
                digest = tracked?.hashes?.[k]
              return (
                <button
                  className="fileline"
                  key={k}
                  disabled={!current || current.type === 'asset' || p.offline}
                  onClick={() => modalOpen('source', { file: k })}
                >
                  <FileCode2 size={13} />
                  {k}
                  <small>
                    {digest && digest !== current?.hash ? digest.slice(0, 8) + ' → ' : ''}
                    {current?.hash.slice(0, 8) || '파일 없음'}
                  </small>
                </button>
              )
            })}
          </details>
        </>
      )}
    </section>
  )
}
export function EvidenceLedger() {
  const { report: project, p, modal, busy, run, modalOpen } = useDesk()
  const screen = p.screens.find((s) => s.id === modal.screen)
  const ids = modal.goalItems
    ? new Set(modal.goalItems)
    : screen && new Set(forScreen(p, screen).map((f) => f.id))
  const report = ids ? summarize(project.rows.filter((row) => ids.has(row.id))) : project
  const [metric, tab] = useState(modal.metric || 'implemented')
  const [selected, select] = useState(modal.id)
  const [filter, narrow] = useState(null)
  const value = report[metric]
  const active = report.rows.some((r) => r.state === filter) ? filter : null
  const rows = report.rows
    .filter((r) => !active || r.state === active)
    .sort((a, b) => Number(b[metric]) - Number(a[metric]))
  const row = rows.find((r) => r.id === selected) || rows[0]
  const items = new Map(p.features.map((f) => [f.id, f]))
  if (!row)
    return (
      <Nothing label="완료 조건 추가" act={() => modalOpen('feature')}>
        판단할 완료 조건이 아직 없어요. 조건을 추가하면 구현과 검증 결과를 여기서 볼 수 있어요.
      </Nothing>
    )
  return (
    <div className="ledger">
      <div className="ledgerTabs">
        {Object.entries(metrics).map(([k, name]) => {
          const result = report[k]
          return (
            <button
              key={k}
              className={k}
              aria-pressed={metric === k}
              onClick={() => {
                narrow(null)
                tab(k)
                select(null)
              }}
            >
              <span>
                {name}
                <strong>{result.value}%</strong>
              </span>
              <span className="sfTrack">
                <i style={{ transform: 'scaleX(' + result.value / 100 + ')' }} />
              </span>
              <small>
                {result.sum} / {report.weight}점 · 조건 {result.count}개
              </small>
            </button>
          )
        })}
      </div>
      <div className="ledgerFormula">
        <b>
          {value.sum}점 ÷ {report.weight}점 × 100{' '}
          {value.sum * 100 === value.value * report.weight ? '=' : '≈'} {value.value}%
        </b>
        <span>
          {screen
            ? screen.title + ' · 연결된 조건'
            : modal.goalTitle
              ? modal.goalTitle + ' · 기준 조건'
              : '채택한 조건'}{' '}
          {report.total}개 · 규모 반영
        </span>
      </div>
      <p className="definition">{explanation[metric]}</p>
      {p.automation && (
        <div className="verdictFilters" aria-label="판정별 보기">
          {Object.keys(verdicts).map((state) => {
            const count = report.rows.filter((r) => r.state === state).length
            return (
              <button
                key={state}
                className={state}
                disabled={!count}
                aria-pressed={active === state}
                onClick={() => {
                  narrow(active === state ? null : state)
                  select(null)
                }}
              >
                {verdicts[state]} {count}
              </button>
            )
          })}
          {active && <button onClick={() => narrow(null)}>전체 보기</button>}
        </div>
      )}
      <div className="ledgerGrid">
        <div className="ledgerList" aria-label="판단 대상 조건">
          {rows.map((r) => (
            <button
              className="ledgerItem"
              key={r.id}
              aria-pressed={r.id === row.id}
              onClick={() => select(r.id)}
            >
              <span>
                <b>{items.get(r.id).title}</b>
                <ChevronRight size={14} />
              </span>
              <span>
                <Badge state={r.state} />
                <small>{r[metric] ? '+' + r.weight + '점' : '미포함'}</small>
              </span>
            </button>
          ))}
        </div>
        <Detail
          key={row.id + '-' + items.get(row.id).version}
          item={items.get(row.id)}
          row={row}
          metric={metric}
        />
      </div>
      <div className="ledgerFoot">
        <span>
          최근 분석 {stamp(p.scan.at)}
          {p.scan.truncated || p.scan.skipped ? ' · 일부 파일 제외' : ''} · 검증률은 구현율에 포함됩니다.
        </span>
        <button
          className="text"
          onClick={() => run('scan', { manual: true }, '근거 갱신 중')}
          disabled={!!busy}
        >
          <RotateCw size={13} />
          변경 사항 분석
        </button>
      </div>
    </div>
  )
}
