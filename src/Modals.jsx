import React, { useState, useEffect, useRef } from 'react'
import { maxText } from '../desktop/limits.mjs'
import { createTwoFilesPatch } from 'diff'
import {
  X,
  ChevronRight,
  FileCode2,
  Plus,
  PanelTop,
  Sparkles,
  Play,
  ScanLine,
  Camera,
} from 'lucide-react'
import {
  useDesk,
  State,
  Dialog,
  IconBtn,
  Spin,
  StopButton,
  stamp,
  steps,
  displayProvider,
  displayHistory,
  Nothing,
  Reconnect,
  Limit,
  Outcome,
} from './ui'

import { EvidenceLedger } from './Evidence'
import { Proposal } from './Layout'
import { phases } from '../desktop/progress.mjs'
function Feature() {
  const { p, s, f, modal: m, run, close, setSelection } = useDesk()
  const start = m.edit ? f : null,
    page = p.screens.find((x) => x.id === m.screen) || s
  const [v, set] = useState(
    start || {
      title: m.title || '',
      condition: '',
      files: page.file && p.scan.files[page.file] ? [page.file] : [],
      screen: page.id,
      box: m.box || null,
      plan: '',
      check: '',
      status: 'plan',
    },
  )
  const [search, find] = useState(''),
    [link, linkTo] = useState('')
  const planMax = Math.max(maxText.plan, start?.plan?.length || 0)
  const bind = (k) => ({ value: v[k] || '', onChange: (e) => set({ ...v, [k]: e.target.value }) })
  const matches = [...new Set([...v.files, ...Object.keys(p.scan.files)])].filter((k) =>
    k.toLowerCase().includes(search.trim().toLowerCase()),
  )
  const selected = new Set(v.files)
  const all = matches.every((k) => selected.has(k))
  function toggleMatches() {
    for (const file of matches) {
      if (all) selected.delete(file)
      else if (p.scan.files[file]) selected.add(file)
    }
    set({ ...v, files: [...selected] })
  }
  function toggle(k) {
    set({ ...v, files: v.files.includes(k) ? v.files.filter((x) => x !== k) : [...v.files, k] })
  }
  async function submit(e) {
    e.preventDefault()
    if (link) {
      if (await run('link', { id: link, box: m.box })) close()
      return
    }
    if (
      await run(m.edit ? 'update' : 'add', {
        ...v,
        box: v.screen === (start?.screen || page.id) ? v.box : null,
      })
    ) {
      setSelection(null)
      close()
    }
  }
  return (
    <form onSubmit={submit}>
      {m.box && !!p.features.length && (
        <label>
          영역 연결
          <select value={link} onChange={(e) => linkTo(e.target.value)}>
            <option value="">새 조건 만들기</option>
            {p.features.map((q) => (
              <option key={q.id} value={q.id}>
                {q.title} · 기존 조건 연결
              </option>
            ))}
          </select>
        </label>
      )}
      {link ? (
        <p>
          이 영역에서도 선택한 조건의 기획과 검증 이력을 볼 수 있어요. 같은 화면의 기존 위치는 새 위치로
          바뀝니다.
        </p>
      ) : (
        <>
          <label>
            기능 이름
            <input {...bind('title')} maxLength={maxText.title} required placeholder="결제 재시도" />
            <Limit value={v.title} max={maxText.title} />
          </label>
          <label>
            어떤 동작을 할 수 있어야 하나요?
            <input
              {...bind('condition')}
              maxLength={maxText.condition}
              placeholder="결제 실패 후 같은 주문으로 다시 시도할 수 있다"
            />
            <Limit value={v.condition} max={maxText.condition} />
          </label>
          <div className="pair">
            <label>
              연결 화면
              <select
                value={v.unplaced ? '' : v.screen}
                onChange={(e) =>
                  set({
                    ...v,
                    screen: e.target.value || start.screen,
                    unplaced: !e.target.value || undefined,
                  })
                }
              >
                {start?.unplaced && <option value="">화면 미지정</option>}
                {p.screens.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              다음 작업
              <select
                value={Object.hasOwn(steps, v.status) ? v.status : 'check'}
                onChange={bind('status').onChange}
              >
                {Object.entries(steps).map(([key, title]) => (
                  <option key={key} value={key}>
                    {title}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="issueList" role="group" aria-label="함께 남은 작업">
            <small>함께 남은 작업</small>
            {phases
              .filter((k) => v.status !== k)
              .map((k) => (
                <button
                  type="button"
                  key={k}
                  aria-pressed={!!v.issues?.includes(k)}
                  onClick={() =>
                    set({
                      ...v,
                      issues: v.issues?.includes(k)
                        ? v.issues.filter((i) => i !== k)
                        : [...(v.issues || []), k],
                    })
                  }
                >
                  {v.issues?.includes(k) ? '✓ ' : '+ '}
                  {steps[k]}
                </button>
              ))}
          </div>
          <label>
            기획과 이유
            <textarea
              {...bind('plan')}
              rows={2}
              maxLength={planMax}
              placeholder="결정한 내용이나 열린 질문"
            />
            <Limit value={v.plan} max={planMax} />
          </label>
          <label>
            확인 방법
            <input {...bind('check')} maxLength={maxText.check} placeholder="확인할 동작과 예상 결과" />
            <Limit value={v.check} max={maxText.check} />
          </label>
          {v.box && (
            <button className="text" type="button" onClick={() => set({ ...v, box: null })}>
              선택 영역 연결 해제
            </button>
          )}
          <label>
            연결한 파일 {v.files.length}개
            <input
              type="search"
              placeholder="파일을 검색해 연결하세요"
              value={search}
              onChange={(e) => find(e.target.value)}
            />
          </label>
          {!!search.trim() && matches.length > 0 && (
            <button type="button" className="text fileBatch" onClick={toggleMatches}>
              검색 결과 {matches.length}개 {all ? '연결 해제' : '모두 연결'}
            </button>
          )}
          {!!search.trim() && !matches.length && (
            <small className="hint fileLimit" role="status">
              ‘{search.trim()}’ 검색 결과 없음 · 연결한 파일은 그대로예요.
            </small>
          )}
          {matches.length > 100 && (
            <small className="hint fileLimit">검색 결과 {matches.length}개 중 100개 표시</small>
          )}
          <div className="filecheck overflow">
            {matches.slice(0, 100).map((k) => (
              <label key={k}>
                <input type="checkbox" checked={v.files.includes(k)} onChange={() => toggle(k)} />
                {k}
              </label>
            ))}
          </div>
        </>
      )}
      <div className="footer">
        <button className="primary" disabled={!link && !v.title.trim()}>
          {link ? '기존 조건 연결' : m.edit ? '수정 저장' : '완료 조건 추가'}
        </button>
      </div>
    </form>
  )
}

export function Goals({ onDone }) {
  const { p, run, busy, auth, modalOpen, close: closeModal } = useDesk()
  const close = onDone || closeModal
  const [name, change] = useState(p.goal)
  const store = async () => name.trim() === p.goal || (await run('goal', { name }))
  async function propose() {
    if (!(await store())) return
    if (!auth.ready) {
      modalOpen('settings')
      return
    }
    await run('ai', { mode: 'plan', text: name, provider: auth.provider }, 'AI가 목표를 분석하는 중')
  }
  return (
    <>
      <label>
        이번에 완성할 사용자 경험
        <textarea
          rows={2}
          maxLength={maxText.goal}
          value={name}
          onChange={(e) => change(e.target.value)}
          placeholder="예) 방문자가 일정을 골라 예약을 완료할 수 있다."
        />
      </label>
      <div className="footer">
        <button className="secondary" disabled={!name.trim() || !!busy} onClick={propose}>
          <Sparkles size={15} />
          AI로 조건 제안받기
        </button>
        <button
          className="primary"
          disabled={!name.trim() || !!busy}
          onClick={async () => {
            if (await store()) close()
          }}
        >
          목표 저장
        </button>
      </div>
      <p className="hint">
        AI가 기획 문서와 코드를 읽고 누락된 화면 요소의 위치와 진척을 제안합니다. 채택한 조건만 진척에
        반영해요.
      </p>
      {p.advice && (
        <p>
          <b>{displayProvider(p.advisor) || 'AI'} </b>
          {p.advice}
        </p>
      )}
      {p.proposals.map((q) => (
        <Proposal key={q.id} q={q} onOpen={close} />
      ))}
      <h4>포함한 조건 · {p.features.length}</h4>
      {!p.features.length && (
        <p className="hint">완료 조건이 아직 없어요. AI에 제안을 받거나 아래에서 직접 추가하세요.</p>
      )}
      {p.features.map((q) => (
        <button
          className="listitem"
          key={q.id}
          onClick={async () => {
            if (await run('select', { screen: q.screen, focus: q.id })) close()
          }}
        >
          <State mini id={q.id} />
          <span>{q.condition}</span>
          <ChevronRight size={14} />
        </button>
      ))}
      <button
        className="text"
        onClick={async () => {
          if (!name.trim() || (await store())) modalOpen('feature')
        }}
      >
        <Plus size={14} />
        완료 조건 추가
      </button>
      {!!p.archived?.length && <h4>제외한 조건</h4>}
      {p.archived?.map((q) => (
        <button className="listitem" key={q.id} onClick={() => run('restore', { id: q.id })}>
          <span>{q.title}</span>복원
        </button>
      ))}
    </>
  )
}
function Proof() {
  const { f, run, close, setTab, rowsByID } = useDesk()
  const [pass, toggle] = useState(true),
    [note, input] = useState('')
  return (
    <>
      <b>{f.condition}</b>
      <p>{f.check || '실행 화면에서 동작을 확인한 뒤 결과를 기록해 주세요.'}</p>
      <div className="segment">
        <button aria-pressed={pass} onClick={() => toggle(true)}>
          통과
        </button>
        <button aria-pressed={!pass} onClick={() => toggle(false)}>
          실패
        </button>
      </div>
      <label>
        확인한 결과
        <textarea
          rows={4}
          value={note}
          onChange={(e) => input(e.target.value)}
          placeholder="테스트 환경, 확인한 입력과 결과"
        />
      </label>
      <div className="footer">
        <button
          className="primary"
          disabled={!note.trim()}
          onClick={async () => {
            if (
              await run(
                'proof',
                { pass, note, id: f.id, version: f.version, scope: rowsByID.get(f.id).scope },
                '확인 기록 중',
              )
            ) {
              close()
              setTab('proof')
            }
          }}
        >
          확인 결과 저장
        </button>
      </div>
    </>
  )
}
function Screen() {
  const { run, close } = useDesk()
  const [title, name] = useState(''),
    [url, path] = useState('/')
  // A longer name would be cut at the end, where names like these differ.
  const max = maxText.pageTitle
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        if (title.trim().length <= max && (await run('screen', { title: title.trim(), url }))) close()
      }}
    >
      <label>
        화면 이름
        <input value={title} required onChange={(e) => name(e.target.value)} placeholder="결제 결과" />
        <Limit value={title.trim()} max={max} />
      </label>
      <label>
        화면 경로
        <input
          value={url}
          required
          onChange={(e) => path(e.target.value)}
          placeholder="/checkout 또는 /#/checkout"
        />
      </label>
      <p className="hint">같은 경로가 있으면 이름을 수정해요. 아직 없는 화면도 추가할 수 있습니다.</p>
      <div className="footer">
        <button className="primary" disabled={title.trim().length > max}>
          화면 저장
        </button>
      </div>
    </form>
  )
}
export function PreviewSettings() {
  const { p, s, run, navigate, fail, busy } = useDesk()
  const close = () => navigate(null)
  // A scene kept with its steps can be made again at another size.
  const fixed = !!s.scene && !(Array.isArray(s.steps) && s.kind === 'html' && !p.origin)
  const [address, write] = useState(p.origin),
    [width, size] = useState(s.w)
  if (p.demo)
    return (
      <>
        <p>예제에서는 자체 화면을 사용해요. 다른 웹앱을 보려면 프로젝트를 연결하세요.</p>
        <div className="footer">
          <button className="primary" disabled={!!busy} onClick={() => navigate('projects')}>
            프로젝트 연결
          </button>
        </div>
      </>
    )
  return (
    <>
      <p>
        실행 중인 로컬 웹앱을 연결하세요. 현재 경로는 <b>{s.url}</b>입니다. 정적 HTML은 주소를 비워 두면
        폴더에서 열어요.
      </p>
      {p.scan.dev && (
        <p className="hint">
          프로젝트 실행 스크립트 <code>{p.scan.dev}</code>
        </p>
      )}
      <label>
        서버 주소
        <input
          placeholder="http://localhost:5173"
          value={address}
          onChange={(e) => write(e.target.value)}
        />
      </label>
      <label>
        {fixed ? '저장한 장면은 실행에서 직접 갱신하세요.' : '화면 크기'}
        <select disabled={fixed} value={width} onChange={(e) => size(Number(e.target.value))}>
          {[...new Set([s.w, 390, 768, 1280])].map((w) => (
            <option key={w} value={w}>
              {w} px
            </option>
          ))}
        </select>
      </label>
      <p className="hint">
        다른 주소로 변경하면 해당 주소에서 화면을 다시 실행합니다. 같은 서버의 리소스만 표시해요.
      </p>
      <div className="footer">
        <button
          className="primary"
          onClick={async () => {
            if (p.origin !== address && !(await run('origin', { origin: address }, '주소 연결 중')))
              return
            if (!address && s.kind !== 'html') {
              if (!p.origin && !s.scene)
                return fail('서버 주소를 입력하세요. 예를 들어 http://localhost:5173 이에요.')
              close()
              return
            }
            if (fixed) {
              close()
              return
            }
            if (await run('capture', { width }, '화면 가져오는 중')) close()
          }}
        >
          {fixed ? '미리보기 설정 저장' : '연결하고 화면 확인'}
        </button>
      </div>
    </>
  )
}
const reviewed = { duplicate: '중복 제외', mismatch: '불일치로 정리', unsupported: '코드 근거 없음' }
// What the automatic setup actually read, including what it had to leave out.
function SourceCoverage() {
  const { p } = useDesk()
  const source = p.automation?.source
  if (!source) return null
  const { parts } = source
  const share = source.share >= 1 ? 100 : Math.min(99, Math.floor(source.share * 100))
  return (
    <section className="sourceCoverage">
      <h4>AI 분석에서 읽은 소스</h4>
      <p>
        소스 {source.files}개 파일의 {share}%
        {parts && ' · 프로젝트가 커서 ' + parts.count + '개 묶음으로 나눠 분석'}
      </p>
      {parts?.failed.length > 0 && (
        <p className="warn">
          응답을 받지 못한 묶음이 있어요. {parts.failed.join(' / ')} · AI 기능 분석으로 보완하세요.
        </p>
      )}
      {parts && !parts.reviewed && <p className="warn">합친 결과의 중복 검토를 마치지 못했어요.</p>}
      {parts?.changes.length > 0 && (
        <details>
          <summary>검토에서 정리한 항목 {parts.changes.length}개</summary>
          {parts.changes.map((c, i) => (
            <p key={i}>
              <small>{reviewed[c.verdict]}</small> {c.title} · {c.note}
            </p>
          ))}
        </details>
      )}
    </section>
  )
}
function Analytics() {
  const { p, modalOpen, refresh } = useDesk(),
    scan = p.scan
  const files = Object.keys(scan.files)
  const has = (type) => files.some((k) => scan.files[k].type === type)
  const missing = [
    !scan.commits.length && ['커밋', 'Git 저장소에 커밋하면 최근 커밋이 보여요.'],
    !has('doc') && ['기획 문서', '폴더에 README나 docs 문서를 추가하면 기획과 대조해요.'],
    !has('test') && ['테스트', '테스트 파일을 추가하면 분석 대상에 들어가요.'],
  ].filter(Boolean)
  return (
    <>
      <b>
        {scan.framework} · {files.length}개 파일 · {scan.screens.length}개 화면 경로
      </b>
      <p>분석 시점 {stamp(scan.at)}</p>
      {(scan.truncated || scan.skipped > 0) && (
        <p className="warn">
          일부 파일만 확인했어요. {scan.skipped}개 건너뜀 {scan.truncated && '· 분석 범위 상한 도달'}
        </p>
      )}
      {missing.length > 0 && (
        <>
          <details className="hint">
            <summary>{missing.map(([name]) => name).join('·')} 없음 · 자료 추가 방법</summary>
            {missing.map(([name, how]) => (
              <p key={name}>{how}</p>
            ))}
            <p>추가한 뒤 아래의 변경 사항 분석을 누르세요.</p>
          </details>
        </>
      )}
      <details className="hint">
        <summary>자동 확인 시점</summary>
        <p>
          파일 경로, 화면 이름과 직접 참조를 분석합니다. 내 프로젝트는 앱을 다시 활성화하거나 작업 중
          1분마다 새로 확인해요.
        </p>
      </details>
      <SourceCoverage />
      {!!scan.checklists?.length && (
        <section className="projectLists">
          <h4>문서에 기록된 작업표</h4>
          <p className="hint">체크 표시만 집계합니다. 구현율과 검증률에는 반영하지 않아요.</p>
          {scan.checklists.map(({ file, done, total, pending }) => (
            <details key={file}>
              <summary>
                <b>
                  {done} / {total}
                </b>{' '}
                {file}
              </summary>
              {pending.map(({ line, text }) => (
                <p key={line}>
                  <small>{line}행</small> {text}
                </p>
              ))}
              <button
                className="text"
                aria-label={file + ' 작업표 원문 보기'}
                onClick={() => modalOpen('source', { file })}
              >
                작업표 원문 보기
              </button>
            </details>
          ))}
        </section>
      )}
      {scan.commits.length > 0 && <h4>최근 커밋</h4>}
      {scan.commits.map((c) => (
        <p key={c}>{c}</p>
      ))}
      {(has('doc') || has('test')) && <h4>기획 문서와 테스트</h4>}
      {files
        .filter((k) => ['doc', 'test'].includes(scan.files[k].type))
        .slice(0, 25)
        .map((k) => (
          <button key={k} className="fileline" onClick={() => modalOpen('source', { file: k })}>
            <FileCode2 size={14} />
            {k}
          </button>
        ))}
      {scan.todo.length > 0 && <h4>코드의 미완료 메모</h4>}
      {scan.todo.map((m, i) => (
        <button
          className="fileline"
          key={i}
          title={m.file}
          aria-label={m.file + ' · ' + m.text}
          onClick={() => modalOpen('source', { file: m.file })}
        >
          {m.text}
        </button>
      ))}
      <h4>최근 작업</h4>
      {p.activity.slice(0, 8).map((v, i) => (
        <p key={i}>
          {v.name && v.name + ' · '}
          {displayHistory(v.label)} <small>{stamp(v.at)}</small>
        </p>
      ))}
      <div className="footer">
        <button className="secondary" onClick={() => refresh(false)}>
          변경 사항 분석
        </button>
      </div>
    </>
  )
}
function Find() {
  const { p, modal, pick, close, modalOpen } = useDesk(),
    [value, search] = useState('')
  const items = [
    ...p.screens.map((s) => ({ title: s.title, detail: s.url, screen: s.id })),
    ...(modal.name === 'screenList'
      ? []
      : p.features.map((f) => ({
          title: f.title,
          detail: f.condition,
          check: f.check,
          screen: f.screen,
          focus: f.id,
        }))),
  ]
  const query = value.trim().toLowerCase()
  const holds = (text) => !!text?.toLowerCase().includes(query)
  const results = items.filter((m) => holds(m.title + ' ' + m.detail) || holds(m.check))
  const jump = (t) => {
    close()
    pick(t.screen, t.focus, true)
  }
  return (
    <>
      <input
        type="search"
        aria-label="이름 검색"
        placeholder={
          modal.name === 'screenList'
            ? '이름이나 경로를 입력하세요'
            : '이름, 경로, 조건이나 확인 방법을 입력하세요'
        }
        value={value}
        onChange={(e) => search(e.target.value)}
        onKeyDown={(e) => {
          if (!e.nativeEvent.isComposing && e.key === 'Enter' && results[0]) jump(results[0])
        }}
      />
      {results.map((m, i) => (
        <button className="listitem" key={i} onClick={() => jump(m)}>
          {m.focus ? <ScanLine size={16} /> : <PanelTop size={16} />}
          <span>
            {m.title}
            <small>{m.detail}</small>
            {query && !holds(m.title + ' ' + m.detail) && <small>확인 방법 · {m.check}</small>}
          </span>
        </button>
      ))}
      {!results.length && (
        <Nothing label="검색어 지우기" act={() => search('')}>
          ‘{value.trim()}’ 검색 결과가 없어요. 다른 이름이나 경로로 찾아보세요.
        </Nothing>
      )}
      <button className="text" onClick={() => modalOpen('screen')}>
        <Plus size={15} />
        화면 추가
      </button>
    </>
  )
}
function Live() {
  const { p, s, run, close, error, busy } = useDesk(),
    rect = useRef()
  const bounds = () => {
    const { x, y, width, height } = rect.current.getBoundingClientRect()
    return { x, y, width, height }
  }
  const stop = () => {
    window.aide.request('close')
    close()
  }
  const [ready, show] = useState(false),
    [title, name] = useState(''),
    [saved, setSaved] = useState(''),
    [width, setWidth] = useState(0)
  const saveScene = async () => {
    const result = await run('saveScene', { title }, '장면 저장 중')
    if (result?.savedScene) {
      setSaved(result.savedScene.title + ' 저장됨')
      name('')
    }
  }
  useEffect(
    () =>
      window.aide.onNavigate((action) => {
        if (action === 'saveScene' && ready && !busy) saveScene()
      }),
    [ready, busy, title],
  )
  const mounted = useRef(false)
  const start = async () => {
    const r = await run('live', { bounds: bounds() }, '불러오는 중')
    if (mounted.current && r) show(true)
  }
  useEffect(() => {
    mounted.current = true
    start()
    const ro = new ResizeObserver(() => {
      if (rect.current) window.aide.request('resize', { bounds: bounds() })
    })
    ro.observe(rect.current)
    const key = (e) => {
      if (e.key === 'Escape') stop()
    }
    window.addEventListener('keydown', key)
    return () => {
      mounted.current = false
      ro.disconnect()
      window.removeEventListener('keydown', key)
      window.aide.request('close')
    }
  }, [])
  return (
    <div className="live">
      <header>
        <Play size={15} />
        실행{' '}
        <span className="ell" role="status">
          {(ready && error) ||
            saved ||
            (s.scene ? '시작 화면에서 ' + s.title + ' 장면으로 이동하세요' : s.title)}
        </span>
        {ready && (
          <>
            <select
              aria-label="실행 화면 폭"
              value={width}
              onChange={(e) => setWidth(Number(e.target.value))}
            >
              <option value={0}>기본 폭</option>
              {[390, 768, 1280].map((w) => (
                <option key={w} value={w}>
                  {w} px
                </option>
              ))}
            </select>
            <input
              aria-label="장면 이름"
              maxLength={maxText.pageTitle}
              placeholder="장면 이름 (선택)"
              value={title}
              onChange={(e) => {
                name(e.target.value)
                setSaved('')
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && !busy) saveScene()
              }}
            />
            <button
              className="secondary"
              disabled={!!busy}
              onClick={saveScene}
              title="실행을 유지하고 새 장면으로 저장"
              aria-label="장면 추가"
            >
              <Plus size={15} /> 장면 추가 <kbd>⇧⌘S</kbd>
            </button>
            <button
              className="primary"
              disabled={!!busy}
              onClick={async () => {
                if (await run('keep', { replace: !!s.scene }, '화면 가져오는 중')) close()
              }}
            >
              <Camera size={15} />
              {s.scene ? '이 장면 갱신' : '이 화면 가져오기'}
            </button>
          </>
        )}
        <IconBtn label="실행 종료" icon={X} onClick={stop} />
      </header>
      <div
        className="liveArea"
        ref={rect}
        style={{
          width: width || s.pic?.w || s.w,
          height: width ? (width === 390 ? 794 : 800) : s.pic?.h || s.h,
        }}
      >
        {error ? (
          <div>
            <p>{error}</p>
            {p.originDown && (
              <button className="primary" disabled={!!busy} onClick={start}>
                다시 연결
              </button>
            )}
            <button className="secondary" onClick={stop}>
              닫기
            </button>
          </div>
        ) : (
          <Spin />
        )}
      </div>
    </div>
  )
}
function Source() {
  const { run, modal } = useDesk(),
    [{ text: txt, highlight }, update] = useState({ text: '' })
  useEffect(() => {
    run('source', { file: modal.file, line: modal.line }).then((r) => {
      if (r) update(r)
    })
  }, [modal.file, modal.line])
  return (
    <>
      <pre tabIndex={0} aria-label={modal.file + ' 내용'}>
        {highlight
          ? txt.split('\n').map((row, i) => (
              <React.Fragment key={i}>
                {i > 0 && '\n'}
                {i + 1 === highlight ? <mark>{row}</mark> : row}
              </React.Fragment>
            ))
          : txt}
      </pre>
    </>
  )
}
export function RevisionList({ revisions }) {
  return (
    <section className="revisions" aria-label="함께 바뀌는 완료 조건">
      <h4>적용하면 달라지는 완료 조건 {revisions.length}개</h4>
      {revisions.map((r) => (
        <div key={r.id}>
          <b>{r.title}</b>
          <p className="removed">- {r.before.condition}</p>
          <p className="added">+ {r.after.condition}</p>
        </div>
      ))}
    </section>
  )
}
const requestedBy = {
  screen: '적용한 뒤 화면에서 확인해요.',
  unit: '적용한 뒤 단위 테스트로 확인해요.',
  picture: '적용한 뒤 결과 그림을 보여 드려요. 보고 통과나 실패를 골라 주세요.',
  hand: '자동으로 확인할 방법이 없어 확인 필요로 남겨요.',
}
export function RequestedList({ requested }) {
  return (
    <section className="revisions" aria-label="요청한 내용과 확인 방법">
      <h4>요청한 내용 {requested.length}개</h4>
      {requested.map((r, i) => (
        <div key={i}>
          <b>{r.title}</b>
          {r.condition && (
            <p className={r.kind === 'new' ? 'added' : ''}>
              {r.kind === 'new' ? '+ 새 조건 · ' : '완료 조건 · '}
              {r.condition}
            </p>
          )}
          <small>{r.kind === 'none' ? '확인할 조건을 만들지 못했어요.' : requestedBy[r.by]}</small>
          {r.picture && (
            <details>
              <summary>그림을 그리는 코드</summary>
              <pre>{r.picture}</pre>
            </details>
          )}
        </div>
      ))}
      {!requested.length && <p>요청한 내용을 확인할 조건이 없어요. 적용하면 기존 조건만 검사해요.</p>}
    </section>
  )
}
function Diff() {
  const { run, close, f, forecast, fileChanges, diffKey, revisions, requested } = useDesk()
  const [revise, setRevise] = useState(true)
  if (!fileChanges)
    return <p>변경안이 없어요. 대화에서 구현할 내용을 요청하면 여기에서 검토할 수 있어요.</p>
  const added = requested?.some((r) => r.kind === 'new')
  return (
    <>
      <p>적용하면 프로젝트의 아래 파일이 바뀝니다. 원본이 달라지면 적용을 중단해요.</p>
      {forecast && f && (
        <div className="forecast">
          <strong>적용 전 · AI 예상 작업 진척</strong>
          <p>{forecast.reason}</p>
          <small>
            제안은 집계에 포함되지 않아요. 적용 후 새로 나타난 요소나 검토한 코드, 동작 기록을 근거로
            집계합니다.
          </small>
        </div>
      )}
      {requested && <RequestedList requested={requested} />}
      {revisions?.length > 0 && <RevisionList revisions={revisions} />}
      {(revisions?.length > 0 || added) && (
        <>
          <label className="reviseChoice">
            <input type="checkbox" checked={revise} onChange={(e) => setRevise(e.target.checked)} />
            코드와 함께 완료 조건도 {added ? '추가하고 바꾸기' : '바꾸기'}
          </label>
        </>
      )}
      {fileChanges.map((c) => (
        <div key={c.file}>
          <h4>{c.file}</h4>
          <pre>
            {createTwoFilesPatch(c.file, c.file, c.before ?? '', c.after)
              .split('\n')
              .map((l, i) => (
                <div
                  className={l.startsWith('+') ? 'added' : l.startsWith('-') ? 'removed' : ''}
                  key={i}
                >
                  {l}
                </div>
              ))}
          </pre>
        </div>
      ))}
      <div className="footer">
        <button
          className="text"
          onClick={async () => {
            if (await run('discard')) close()
          }}
        >
          변경안 폐기
        </button>
        <button className="secondary" onClick={close}>
          나중에
        </button>
        <button
          className="primary"
          onClick={async () => {
            if (await run('apply', { diffKey, keepConditions: !revise }, '코드 적용 중')) close()
          }}
        >
          변경안 적용
        </button>
      </div>
    </>
  )
}
function Revert() {
  const { run, close, applied, notify } = useDesk()
  if (!applied) return <p>되돌릴 적용 내역이 없어요. 변경안을 적용한 뒤에 되돌릴 수 있어요.</p>
  return (
    <>
      <p>
        <b>{applied.title}</b>에 적용한 변경을 취소하고 아래 파일을 적용 전 내용으로 되돌립니다. 적용한
        뒤 파일이 다시 바뀌었으면 되돌리지 않아요.
      </p>
      <ul className="revertFiles">
        {applied.files.map((file) => (
          <li key={file}>{file}</li>
        ))}
      </ul>
      <div className="footer">
        <button className="secondary" onClick={close}>
          취소
        </button>
        <button
          className="primary"
          onClick={async () => {
            if (await run('revert', { id: applied.id }, '코드 되돌리는 중')) {
              close()
              notify('적용하기 전 코드로 되돌렸어요.')
            }
          }}
        >
          적용 전으로 되돌리기
        </button>
      </div>
    </>
  )
}
function Version() {
  const {
    modal: { h },
  } = useDesk()
  return (
    <div className="pair">
      {[h.before, h.after].map((url, i) => (
        <div key={i}>
          <h4>변경 {i ? '후' : '전'}</h4>
          <img className="versionImg" src={url} alt={i ? '변경 후' : '변경 전'} />
        </div>
      ))}
    </div>
  )
}
function Disconnect() {
  const {
    p,
    list,
    modal: { project },
    run,
    close,
    busy,
  } = useDesk()
  const next = list.find((item) => item.id !== project.id)
  return (
    <>
      <h3>{project.name}</h3>
      <small>{project.root}</small>
      <p>
        최근 프로젝트 목록에서 제거합니다. 원본 폴더와 작업 기록은 그대로 남아요. ‘연결 해제한
        프로젝트’에서 열거나 같은 폴더를 다시 연결하면 기록을 이어서 볼 수 있어요.
      </p>
      {p.id === project.id && (
        <p>연결을 해제하면 {next ? '‘' + next.name + '’ 프로젝트' : '기본 예제'}가 열려요.</p>
      )}
      <div className="footer">
        <button className="secondary" disabled={!!busy} onClick={close}>
          취소
        </button>
        <button
          className="primary"
          disabled={!!busy}
          onClick={async () => {
            if (await run('disconnect', { id: project.id }, '연결 해제 중')) close()
          }}
        >
          연결 해제
        </button>
      </div>
    </>
  )
}
function Confirm() {
  const { run, close } = useDesk()
  return (
    <>
      <p>완료 조건과 이력을 보관하고 이번 목표에서 제외합니다. 이번 목표에서 복원할 수 있어요.</p>
      <div className="footer">
        <button className="secondary" onClick={close}>
          취소
        </button>
        <button
          className="primary"
          onClick={async () => {
            if (await run('remove', {}, '저장 중')) close()
          }}
        >
          이번 목표에서 제외
        </button>
      </div>
    </>
  )
}
export function Modals() {
  const { modal, close, error, halted, busy, progress } = useDesk()
  if (modal.name === 'diff' && busy === '코드 적용 중') return null
  if (modal.name === 'live') return <Live />
  const [title, Comp, wide] = {
    ledger: ['판단 근거', EvidenceLedger, true],
    feature: [modal.edit ? '기획·연결 수정' : '완료 조건 추가', Feature],
    goals: ['이번 목표', Goals],
    proof: ['직접 확인 기록', Proof],
    screen: ['화면 추가', Screen],
    analysis: ['분석 결과', Analytics],
    search: ['화면과 조건 검색', Find],
    screenList: ['화면 선택', Find],
    source: [modal.file, Source, true],
    diff: ['변경안 검토', Diff, true],
    revert: ['적용한 코드 되돌리기', Revert],
    version: ['변경 전후 비교', Version, true],
    archive: ['이번 목표에서 제외', Confirm],
    disconnect: ['프로젝트 연결 해제', Disconnect],
  }[modal.name]
  return (
    <Dialog key={modal.name} title={title} close={close} wide={wide}>
      <div className="modalContent overflow">
        <Comp />
      </div>
      {(error || busy) && (
        <div className={'feedback ' + (error && !halted ? 'bad' : '')} role="status">
          {error ? <Outcome /> : <Spin />}
          {error || progress || busy}
          {error && <Reconnect />}
          {busy.includes('AI') && <StopButton className="" />}
        </div>
      )}
    </Dialog>
  )
}
