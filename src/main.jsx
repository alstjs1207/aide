import AideJelly from './AideJelly'
import { SidebarContent } from './Threads'
import { ReviewQueue } from './Review'
import { MismatchNav } from './Mismatch'
import AgentStatus from './AgentStatus'
import { Elapsed, rememberDuration } from './Work'
import React, { useState, useCallback, useRef, useEffect, useMemo, useLayoutEffect } from 'react'
import { openMismatches } from '../desktop/mismatch-rules.mjs'
import { previewWorkspace } from './previewWorkspace.mjs'
import { CanvasCache } from './canvasCache.mjs'
import { insert, single } from './attachments.mjs'
import { locateElement, noteSection } from '../desktop/place-targets.mjs'
import { elementsOf } from '../desktop/targets.mjs'
import { createRoot } from 'react-dom/client'
import {
  PanelLeft,
  PanelRight,
  LayoutGrid,
  Workflow,
  Network,
  Milestone,
  BookOpen,
  Search,
  Plus,
  ChevronsUpDown,
  ChevronDown,
  ChevronRight,
  PanelTop,
  Camera,
  RefreshCw,
  Target,
  CircleCheck,
  Sparkles,
  FolderPlus,
  FileCode2,
  Settings,
  CloudOff,
} from 'lucide-react'
import {
  Desk,
  State,
  useDesk,
  Mark,
  Jelly,
  IconBtn,
  Summary,
  Spin,
  forScreen,
  EvidenceLink,
  normalized,
  StopButton,
  Outcome,
  Name,
} from './ui'
import { Board } from './Board'
import { Graphs } from './Graphs'
import { Inspector } from './Inspector'
import { Modals } from './Modals'
import '@fontsource-variable/inter'
import { Pages } from './Pages'
import { providerNames } from '../desktop/provider-names.mjs'
import './app.css'
import './pages.css'
import './images.css'
import './progress.css'
import './discovery.css'
import { about } from './about.mjs'
import { keepFocus } from './focus.mjs'
import './evidence.css'
import './graphs.css'

const api = window.aide
const nav = [
  ['board', '캔버스', LayoutGrid],
  ['map', '기능 맵', Workflow],
  ['arch', '아키텍처', Network],
  ['tree', '마일스톤', Milestone],
  ['planning', '기획·정책', BookOpen],
  ['projects', '프로젝트 연결', FolderPlus],
  ['settings', '설정', Settings],
]
function Header() {
  const { view, setView, modalOpen, toggleLeft, toggleRight, auth, page, navigate, busy, roaming } =
    useDesk()
  const pageTab = {
    settings: 'settings',
    preview: 'settings',
    planning: 'planning',
    mismatches: 'planning',
  }
  const current = page ? pageTab[page] || 'projects' : view
  return (
    <header className="titlebar">
      <div className="brand">
        {!page && <IconBtn icon={PanelLeft} label="사이드바 전환" onClick={toggleLeft} />}
        <Mark />
        <b>Aide</b>
      </div>
      <nav data-aide-preview={api ? undefined : 'read-only'}>
        {nav.map(([key, title, Icon]) => (
          <button
            aria-pressed={current === key}
            className={current === key ? 'active' : ''}
            key={key}
            disabled={!!busy && !roaming}
            onClick={() => {
              if (['planning', 'projects', 'settings'].includes(key)) navigate(key)
              else {
                navigate(null)
                setView(key)
              }
            }}
          >
            <Icon size={15} />
            {title}
          </button>
        ))}
      </nav>
      <div className="actions" inert={auth.readOnly}>
        <button className="account" onClick={() => navigate('settings')} title="AI 연결 설정">
          <i className={auth.ready ? 'online' : ''} />
          {auth.readOnly ? '읽기 전용' : auth.name}
        </button>
        {!page && (
          <>
            <IconBtn icon={Search} label="화면과 조건 검색 (⌘K)" onClick={() => modalOpen('search')} />
            <IconBtn icon={PanelRight} label="오른쪽 패널 전환" onClick={toggleRight} />
          </>
        )}
      </div>
    </header>
  )
}
// First in the workspace: what a result is judged by, without passing the menus and lists before it.
function SkipLinks() {
  const { p, busy, total, navigate, modalOpen } = useDesk()
  const open = p.demo ? 0 : openMismatches(p).length
  return (
    <>
      {!!open && !busy && (
        <button className="skip" onClick={() => navigate('mismatches')}>
          기획과 코드 불일치 {open}건 보기
        </button>
      )}
      {!!total && !busy && (
        <button className="skip" onClick={() => modalOpen('ledger', { metric: 'implemented' })}>
          판단 근거 보기
        </button>
      )}
    </>
  )
}
// The keyboard would otherwise pass every remaining condition and every element on the canvas.
function SkipToChat() {
  const { focusMessage, toChat } = useDesk()
  return (
    <button
      className="skip"
      onClick={() => {
        toChat()
        focusMessage()
      }}
    >
      대화로 이동
    </button>
  )
}
function Group({ name, children, add, action }) {
  const [open, toggle] = useState(true)
  return (
    <section className="group">
      <div className="ghead">
        <button onClick={() => toggle(!open)}>
          {open ? <ChevronDown /> : <ChevronRight />}
          {name}
        </button>
        <IconBtn label={add} icon={Plus} onClick={action} />
      </div>
      {open && children}
    </section>
  )
}
function Sidebar() {
  const { p, f, s, modalOpen, pick, connect, refresh, busy, total, findFeatures, view, report, page } =
    useDesk()
  const list = useRef()
  // The chosen condition stays in sight, wherever it was chosen, or else the chosen screen.
  // scrollIntoView() would also move the place where the next Tab starts. What stands above the
  // list or in it can still grow after the choice, so the place is checked again when it does.
  useEffect(() => {
    const box = list.current
    if (!box) return
    const show = () => {
      const row = box.querySelector('.featureRow.chosen') || box.querySelector('.navrow.selected')
      if (!row) return
      const [a, b] = [row, box].map((el) => el.getBoundingClientRect())
      const room = Math.max(0, Math.min(12, (b.height - a.height) / 2))
      if (a.top < b.top + room) box.scrollTop -= b.top + room - a.top
      else if (a.bottom > b.bottom - room) box.scrollTop += a.bottom - b.bottom + room
    }
    show()
    const changed = new ResizeObserver(show)
    changed.observe(box)
    return () => changed.disconnect()
  }, [f?.id, s.id, view, page])
  return (
    <aside className="sidebar">
      <button className="project" onClick={connect}>
        <b className="logo">{p.name.slice(0, 1).toUpperCase()}</b>
        <strong className="ell">{p.name}</strong>
        {p.demo && <span className="demo">예제</span>}
        <ChevronsUpDown size={15} />
      </button>
      <SidebarContent key={p.id}>
        <div className="overflow" ref={list}>
          <div className="goalCard">
            <div className="goalHeading">
              <button className="goal" onClick={() => modalOpen('goals')}>
                <span className="kicker">
                  <Target size={14} />
                  이번 목표
                  <ChevronRight size={14} />
                </span>
                <strong>{p.goal || '이번 목표를 정해 보세요'}</strong>
              </button>
              <Jelly progress={report.verified.value} />
            </div>
            <Summary />
          </div>
          {!p.demo && <AgentStatus />}
          {p.automation?.checking && (
            <p className="autoChecking" role="status">
              <Spin /> 동작 확인 중
              {p.automation.checking.left.length > 0 &&
                ' · 남은 기능 ' + p.automation.checking.left.length + '개'}
            </p>
          )}
          {p.automation && !p.automation.checking && (
            <button
              className="autoSummary"
              title={p.codeOnly ? '코드 요소 다시 수집하기' : '저장된 조작으로 다시 검증하기'}
              disabled={!!busy || p.offline}
              onClick={() => refresh(false)}
            >
              <RefreshCw size={13} />
              {busy && p.automation ? '작업 중' : '변경 감지 중'} ·{' '}
              {p.codeOnly
                ? '코드 분석'
                : '자동 검사 ' + p.automation.passed + ' / ' + p.automation.tests}
            </button>
          )}
          {!p.demo && (
            <button
              className="reviewNav"
              title="AI가 찾은 기능을 완료 조건 목록에 추가해요"
              onClick={findFeatures}
              disabled={!!busy || p.offline}
            >
              <Sparkles size={15} />
              AI 기능 분석
            </button>
          )}
          <MismatchNav />
          <ReviewQueue />
          <Group name="화면 흐름" add="화면 추가" action={() => modalOpen('screen')}>
            {p.screens.map((x) => (
              <button
                key={x.id}
                title={x.title + ' · ' + x.url}
                aria-label={x.title}
                data-screen={x.url}
                className={'navrow ' + (view === 'board' && s.id === x.id ? 'selected' : '')}
                onClick={() => pick(x.id, x.chatDraft ? null : forScreen(p, x)[0]?.id, true)}
              >
                {x.scene && !x.auto ? <Camera size={16} /> : <PanelTop size={16} />}
                <Name>{x.title}</Name>
                {!x.pic && <CircleDashedIcon />}
              </button>
            ))}
          </Group>
          <Group name="완료 조건" add="완료 조건 추가" action={() => modalOpen('feature')}>
            {p.features.map((q) => (
              <React.Fragment key={q.id}>
                <div className={'navrow featureRow ' + (f === q ? 'chosen' : '')}>
                  <button
                    aria-label={q.title}
                    title={q.title + '\n' + q.condition}
                    onClick={() => pick(q.screen, q.id, true)}
                  >
                    <State id={q.id} mini />
                    <Name>{q.title}</Name>
                  </button>
                  <EvidenceLink item={q} />
                </div>
                {f === q && view === 'board' && <SkipToChat />}
              </React.Fragment>
            ))}
            {!!p.proposals.length && (
              <button className="navrow" onClick={() => modalOpen('goals')}>
                <Sparkles size={15} />
                이번 목표 · AI 제안 {p.proposals.length}개 검토
              </button>
            )}
            {!total && !p.proposals.length && (
              <>
                <p className="hint navEmpty">
                  완료 조건이 아직 없어요. ＋로 추가하거나 AI에 제안을 받으세요.
                </p>
                <button className="navrow" onClick={() => modalOpen('goals')}>
                  <Sparkles size={15} />
                  이번 목표 · AI로 조건 제안받기
                </button>
              </>
            )}
          </Group>
          <button className="scanLink" onClick={() => modalOpen('analysis')}>
            <FileCode2 size={15} />
            분석 결과<small>{Object.keys(p.scan.files).length}개 파일</small>
          </button>
        </div>
        <footer>
          <button className="navrow" onClick={() => refresh(true)} disabled={!!busy}>
            <RefreshCw size={15} />
            변경 사항 분석
          </button>
          <button className="navrow connect" onClick={connect}>
            <FolderPlus size={16} />
            프로젝트 연결
          </button>
        </footer>
      </SidebarContent>
    </aside>
  )
}
function CircleDashedIcon() {
  return <span className="emptyDot" title="현재 화면을 아직 불러오지 않음" />
}
const roamingOps = ['automate', 'discover']
function initialMode(p) {
  if (p.codeOnly) return 'current'
  if (!p.focus && p.screens.find((s) => s.id === p.selected)?.chatDraft) return 'goal'
  if (
    p.features.some(
      (f) => f.screen === p.selected && f.planSources && f.layout?.anchor && f.status === 'build',
    )
  )
    return 'goal'
  const explored = p.automation || p.screens.some((s) => s.scene && s.auto)
  return explored && p.screens.length > 1 ? 'flow' : 'goal'
}
// Each step reports many different messages, and a later one may not name its step.
// Exploration is the only step identified by its own wording. The marker never moves back.
const stageOf = (text) =>
  /^(?:AI가 프로젝트를|실행 탐색|소스와 화면|코드에서 입력)/.test(text) || !text ? 0 : 1
function AutoStage({ name, codeOnly, text, job, notice }) {
  const reached = useRef({ started: null, step: 0 })
  if (reached.current.started !== job.started) reached.current = { started: job.started, step: 0 }
  const step = (reached.current.step = Math.max(reached.current.step, stageOf(text)))
  return (
    <section className="autoStage overflow">
      {notice}
      <Sparkles size={28} />
      <h2>{name} 살펴보는 중</h2>
      <p>{text}</p>
      <ol>
        {[codeOnly ? '코드 읽기' : '화면 열어 보기', '기능 찾기'].map((title, i) => (
          <li key={title} data-at={i === step ? 'now' : i < step ? 'past' : 'next'}>
            <b>{i + 1}</b>
            {title}
          </li>
        ))}
      </ol>
      <Elapsed job={job} />
      <StopButton>분석 중지</StopButton>
      <small>
        끝나면 캔버스가 바로 열려요.{!codeOnly && ' 동작 확인은 그다음 뒤에서 이어져요.'}
        <br />
        원본 파일은 바꾸지 않아요. 다른 메뉴를 봐도 계속 진행돼요.
      </small>
    </section>
  )
}
function App() {
  const [data, update] = useState(() => (api ? {} : previewWorkspace())),
    [connections, setConnections] = useState({ provider: 'codex', accounts: {} }),
    [page, setPage] = useState(null),
    [view, setView] = useState('board')
  const [left, setLeft] = useState(true),
    [right, setRight] = useState(true),
    [tab, setTab] = useState('chat')
  const [modal, setModal] = useState(null),
    [job, setJob] = useState(null),
    [busy, setBusy] = useState(''),
    [stopping, setStopping] = useState(false),
    [tip, toast] = useState(''),
    [error, fail] = useState('')
  const [drafts, setDrafts] = useState({})
  // What was typed into the pages, which are taken down whenever another one opens.
  const [kept, keep] = useState({})
  const [halted, setHalted] = useState(false)
  // What ended with the error on screen, so that it can be offered once more.
  const [failedOp, setFailedOp] = useState('')
  const [selection, setSelection] = useState(null),
    [progress, report] = useState('')
  const [tool, setTool] = useState('pointer'),
    [mode, setMode] = useState('goal')
  const [studio, setStudio] = useState(null)
  // The place a link in an answer opened last. Each view takes the one meant for it once.
  const [spot, setSpot] = useState(null)
  // The page with the open proposal on it, drawn from its code.
  const [outcome, setOutcome] = useState(null)
  const active = connections.provider
  const auth = {
    ...connections.accounts[active],
    readOnly: !api,
    model: connections.models?.[active] || '',
    fast: connections.fast === true,
    provider: active,
    name: providerNames[active] || 'AI',
  }
  const blocker = useRef(false),
    roam = useRef(false),
    stopped = useRef(false),
    authRequest = useRef(0),
    current = useRef(),
    timer = useRef()
  const p = data.p,
    s = p?.screens.find((t) => t.id === p.selected),
    f = p?.features.find((q) => q.id === p.focus)
  // Views are unmounted on navigation. Their snapshots belong to the open project.
  const canvasCache = useMemo(
    () => new CanvasCache(),
    [p?.id, p?.origin, !!p?.originDown, !!p?.offline, data.renderRevision],
  )
  useLayoutEffect(() => () => canvasCache.clear(), [canvasCache])
  const proposed = data.fileChanges && data.diffKey
  useEffect(() => {
    if (!proposed) return setOutcome(null)
    let current = true
    const made = { key: proposed, screen: p.features.find((x) => x.id === data.proposedFor)?.screen }
    setOutcome(made)
    api
      .request('outcome', { project: p.id, feature: data.proposedFor, diffKey: proposed })
      .then(({ scene, error }) => {
        if (current) setOutcome({ ...made, scene, error })
      })
    return () => {
      current = false
    }
  }, [p?.id, data.proposedFor, proposed, data.renderRevision])
  function notify(message) {
    clearTimeout(timer.current)
    toast(message)
    timer.current = setTimeout(() => toast(''), 3700)
  }
  const run = useCallback(
    async (op, args = {}, msg = '') => {
      if (!api || blocker.current) return null
      blocker.current = true
      // Reading other views is safe while an AI analysis only waits for its answer.
      roam.current = roamingOps.includes(op)
      const began = Date.now()
      stopped.current = false
      setHalted(false)
      report('')
      fail('')
      if (msg) {
        setBusy(msg)
        setJob({
          op,
          mode: args.mode,
          text: args.text,
          area: args.area,
          region: args.region,
          started: Date.now(),
        })
      }
      try {
        const r = await api.request(op, { ...args, project: current.current })
        // The way to connect again appears with the error that asks for it, and goes with it.
        const { originDown } = r
        if (originDown !== undefined)
          update((prev) =>
            prev.p?.id === current.current ? { ...prev, p: { ...prev.p, originDown } } : prev,
          )
        if (r.error) throw Error(r.error)
        if (roam.current) rememberDuration(op, Date.now() - began)
        if (r.accounts) {
          authRequest.current++
          setConnections(r)
          if (active !== r.provider)
            update((prev) => ({
              ...prev,
              fileChanges: undefined,
              revisions: undefined,
              requested: undefined,
              diffKey: null,
            }))
        } else if (r.destination)
          setConnections((prev) => ({
            ...prev,
            destination: r.destination,
            ...(op === 'boot' ? { provider: r.provider } : {}),
          }))
        if (r.p) {
          if (['add', 'switch', 'reset'].includes(op)) setPage(null)
          if (r.p.recovered && current.current !== r.p.id) notify('이전 저장본에서 기록을 복원했어요.')
          if (
            current.current !== r.p.id ||
            ![
              'agents',
              'thread',
              'disconnect',
              'select',
              'saveScene',
              'scan',
              'source',
              'ai',
              'proof',
              'record',
              'undoPrototype',
              'imageCreate',
              'imageDiscard',
              'imageRetarget',
            ].includes(op)
          )
            setSelection(null)
          if (
            current.current !== r.p.id ||
            ['add', 'approve', 'link', 'screen', 'switch', 'connect', 'clone'].includes(op)
          ) {
            setStudio(null)
            setTab('chat')
            setSelection(null)
            setView('board')
            if (op === 'approve') setRight(true)
            setTool('pointer')
            setMode(initialMode(r.p))
          }
          current.current = r.p.id
          update(r)
          if (r.found && op !== 'discover')
            notify('AI가 찾아 둔 기능 ' + r.found + '개를 목록에 추가했어요.')
        }
        return r
      } catch (e) {
        // Ending a request on purpose reads as that, not as something that went wrong.
        setHalted(stopped.current && /중지|취소/.test(e.message))
        setFailedOp(op)
        fail(e.message)
        return null
      } finally {
        blocker.current = false
        setStopping(false)
        setJob(null)
        setBusy('')
        report('')
      }
    },
    [active],
  )
  const stop = () => {
    stopped.current = true
    setStopping(true)
    api.request('stop')
  }
  const refreshAuth = async () => {
    const seq = ++authRequest.current
    try {
      const status = await api.request('status')
      if (seq === authRequest.current && status.accounts) setConnections(status)
    } catch {
      if (seq === authRequest.current) fail('AI 연결을 확인하지 못했어요. 설정에서 다시 확인하세요.')
    }
  }
  const navigate = useCallback((next) => {
    if (blocker.current && !roam.current) return
    fail('')
    toast('')
    setModal(null)
    setPage(next)
  }, [])
  useEffect(() => {
    if (!api) return
    const off = api.onProgress(report)
    refreshAuth()
    run('boot', {}, '작업 공간 여는 중')
    const offNav = api.onNavigate((next) => {
      if (next !== 'saveScene' && !document.querySelector('dialog[open],.live')) navigate(next)
    })
    return () => {
      off()
      offNav()
    }
  }, [])
  const modalOpen = async (name, params = {}) => {
    if (['settings', 'preview'].includes(name)) return navigate(name)
    fail('')
    if (name === 'ledger' && !p.offline) {
      if (blocker.current) return
      // Compare against disk again before disclosing the score's supporting records.
      await run('scan', {}, '판단 근거 확인 중')
    }
    setModal({ name, ...params })
  }
  const close = () => {
    setModal(null)
    fail('')
  }
  useEffect(() => {
    if (!api) return
    const key = (e) => {
      if (modal || studio?.review || document.querySelector('dialog[open]')) return
      if (page) {
        if (e.key === 'Escape') navigate(null)
        return
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        modalOpen('search')
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'b') {
        e.preventDefault()
        setLeft((x) => !x)
      }
      if (e.key === 'Escape') {
        setSelection(null)
        if (tab === 'image' && !blocker.current) setTab('chat')
        setTool('pointer')
        fail('')
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [modal, page, navigate, tab, studio?.review])
  useEffect(() => {
    if (!p || p.demo || p.offline || modal || busy || page) return
    const watching = p.automation || !!data.observations?.entries.length
    const auto = async () => {
      if (document.hidden || blocker.current) return
      if (watching && !(await api.request('dirty')).pending) return
      const res = await run('scan', {}, watching ? '코드 변경 확인 및 재검증 중' : '')
      if (res?.changed) {
        setSelection(null)
        notify(
          p.automation
            ? '코드 화면과 진척률을 갱신했어요.'
            : '파일 ' + res.changed + '개 변경 · 확인 상태를 갱신했어요.',
        )
      }
    }
    const timer = setInterval(auto, watching ? 1100 : 60000)
    window.addEventListener('focus', auto)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', auto)
    }
  }, [p?.id, p?.offline, !!p?.automation, !!data.observations?.entries.length, !!modal, !!busy, page])
  useEffect(() => {
    if (!p?.agents || p.offline) return
    let stopped = false
    const timer = setInterval(async () => {
      if (blocker.current || document.hidden) return
      const r = await api.request('agentUpdates', { project: p.id, revision: p.agents.revision })
      if (!stopped && !blocker.current && r.p?.id === current.current)
        update((prev) => (prev.p === p ? { ...prev, ...r } : prev))
    }, 650)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [p])
  // The background check ends without a request of its own, so its end is told here.
  const checked = useRef(null)
  useEffect(() => {
    const now = p?.automation?.checking ? p.id : null
    if (checked.current && checked.current === p?.id && !now && p.automation)
      notify('동작 확인을 마쳤어요 · 통과 ' + data.report.done + '개 · 전체 ' + data.report.total + '개')
    checked.current = now
  }, [p])
  const refresh = async (capture) => {
    const r = await run('scan', { capture, manual: true }, '변경 사항 분석 중')
    if (r?.p?.originDown) return
    if (r) notify(r.changed ? '파일 ' + r.changed + '개의 변경 사항을 반영했어요.' : '최신 상태예요.')
  }
  const openImage = async (area = selection, item = null, seed = '', screen = s) => {
    if (blocker.current) return
    if (selection?.prototype) setSelection(null)
    const matches =
      item?.appliedAt &&
      elementsOf(screen.pic).findIndex((n) => n.imagePath?.endsWith(item.asset.split('/').at(-1)))
    const anchor = item
      ? item.appliedAt
        ? {
            screen: screen.id,
            pic: screen.pic?.src,
            index: matches >= 0 ? matches : null,
            onlyFile: !(matches >= 0),
          }
        : item.target.anchor
      : { screen: screen.id, pic: area?.pic || screen.pic?.src, index: area?.index, rect: area?.rect }
    const moving =
      tab === 'image' && area && !item && screen.images?.find((i) => i.id === studio?.id && !i.appliedAt)
    let response = moving
      ? await run('imageRetarget', { anchor, id: moving.id })
      : await run('imageTarget', { anchor })
    if (!response && item) {
      response = await run('imageTarget', { anchor: { screen: screen.id, onlyFile: true } })
      if (response) notify('처음 위치가 바뀌어 파일로만 저장할 수 있어요. 새 위치를 선택해 주세요.')
    }
    if (!response) return
    if (moving) {
      setTool('pointer')
      setStudio((prev) => ({ ...prev, target: response.image.target, preview: true }))
      return
    }
    setRight(true)
    setTab('image')
    setTool('pointer')
    setStudio({
      target: response.target,
      id: item?.id,
      draft: seed,
      preview: !response.target.anchor.onlyFile,
    })
  }
  const draftKey = (project) =>
    [project.id, project.activeThread, project.focus || project.selected].join('/')
  // Where the user last had the caret in the message, and in which text. The box itself forgets
  // this when the canvas is used, so it is kept here.
  const caretAt = useRef(null)
  // The caret goes where a picked element ended, so typing continues right behind it.
  const focusMessage = (caret) =>
    requestAnimationFrame(() => {
      const box = document.querySelector('.composer textarea')
      box?.focus()
      const at = typeof caret === 'function' ? caret() : undefined
      if (box && Number.isInteger(at)) box.setSelectionRange(at, at)
    })
  async function changeThread(action, id, title) {
    const r = await run('thread', { action, id, title })
    if (!r) return
    if (action === 'remove')
      setDrafts((prev) =>
        Object.fromEntries(
          Object.entries(prev).filter(([key]) => !key.startsWith(p.id + '/' + id + '/')),
        ),
      )
    if (action === 'switch' || p.activeThread !== r.p.activeThread) {
      setSelection(null)
      setRight(true)
      setView('board')
      setTab('chat')
      setMode(initialMode(r.p))
      setTool('pointer')
      focusMessage()
    }
    return r
  }
  async function inspectArea(area, destination) {
    if (blocker.current) return
    const feature = area.featureId || null
    if (tab === 'image' && !destination) return pick(s.id, feature, false, area)
    let project = p
    if ((destination || tab !== 'chat') && (p.focus || null) !== feature) {
      const r = await run('select', { screen: s.id, focus: feature })
      if (!r) return
      project = r.p
    }
    setSelection(area)
    if (!destination) return
    setRight(true)
    setTab(destination)
    if (destination === 'chat') {
      const from = draftKey(p),
        to = draftKey(project)
      const seen = caretAt.current
      let caret
      setDrafts((prev) => {
        const result = { ...prev }
        // Picking an element of another condition moves the conversation. The sentence comes along.
        const transfer = from !== to && prev[from]?.text && !prev[to]?.text
        const base = (transfer ? prev[from] : prev[to]) || {}
        if (transfer) delete result[from]
        if (single(area)) {
          result[to] = { ...base, text: base.text || '', attachment: area }
          return result
        }
        const { attachment, ...draft } = base
        const at = seen?.key === to && seen.text === (draft.text || '') ? seen.at : undefined
        const next = insert(draft, area, at)
        caret = next.caret
        caretAt.current = { key: to, text: next.draft.text, at: caret }
        result[to] = next.draft
        return result
      })
      focusMessage(() => caret)
    }
  }
  const pick = async (screen, focus, board = false, area = null) => {
    const r = await run('select', { screen, focus })
    if (!r) return
    setSelection(area)
    setRight(true)
    if (tab === 'image' && area && !area.prototype && screen === s.id) await openImage(area)
    else setTab(r.p.codeOnly && !area ? 'plan' : 'chat')
    if (board) {
      setView('board')
      if (mode === 'flow' || (!focus && r.p.screens.find((x) => x.id === screen)?.chatDraft))
        setMode('goal')
    }
    const t = r.p.screens.find((i) => i.id === screen)
    if (
      !r.p.codeOnly &&
      !t.pic &&
      !t.error &&
      !t.scene &&
      (r.p.origin ||
        (!r.p.demo &&
          t.kind === 'html' &&
          (r.p.scan.framework === 'HTML' || t.file === 'index.html' || r.p.scan.framework === 'Vite')))
    )
      await run('capture', {}, '화면 불러오는 중')
  }
  // Follow a link in an answer. The message being written moves along with the selection.
  async function goPlace(to) {
    if (blocker.current) return
    const { kind, id } = to
    const go = async (screen, focus, area) => {
      const from = draftKey(p)
      const next = draftKey({ ...p, selected: screen, focus })
      await pick(screen, focus, true, area)
      if (from !== next)
        setDrafts((prev) => {
          if (!prev[from]?.text || prev[next]?.text) return prev
          const { [from]: moved, ...rest } = prev
          return { ...rest, [next]: moved }
        })
      setSpot({ view: 'board' })
    }
    const page = p.screens.find((x) => x.id === id)
    const index = to.name && page ? locateElement(page, to) : -1
    const node = elementsOf(page?.pic)[index]
    const area = node && {
      label: node.label,
      key: node.key,
      box: normalized(node, page.pic),
      index,
      pic: page.pic.src,
      tag: node.tag,
      frameKind: 'current',
      located: Date.now(),
    }
    if (kind === 'condition') {
      const feature = p.features.find((x) => x.id === id)
      if (!feature) return
      await go(feature.screen, id)
      setMode('goal')
      setTab('plan')
    } else if (kind === 'screen' || kind === 'element') {
      if (!page) return
      await go(id, null, area)
      // With a proposal open on that page, the page it makes stays on the canvas.
      setMode(outcome && outcome.screen === id ? 'goal' : 'current')
      if (kind === 'element' && !area) notify('「' + to.name + '」 위치가 바뀌어 화면만 열었어요.')
    } else if (kind === 'map' || kind === 'goal') {
      navigate(null)
      setRight(true)
      if (area) setSelection(area)
      setSpot({ view: kind === 'map' ? 'map' : 'tree', id, index: area ? index : -1 })
      setView(kind === 'map' ? 'map' : 'tree')
    } else if (kind === 'file') modalOpen('source', { file: to.file })
    else {
      const note = kind === 'note' && p.screenPlans?.find((n) => n.id === id)
      if (kind === 'note' && !note) return
      setSpot({
        view: 'planning',
        section: note ? noteSection(note) : kind === 'spec' ? '기능 명세' : to.section,
        key: kind + ':' + (id || to.file),
      })
      navigate('planning')
    }
  }
  const connect = () => navigate('projects')
  const analyzeProject = () => run('discover', { provider: active }, 'AI가 기능을 분석하는 중')
  // The first analysis fills the canvas. A later one adds what it finds to the same list.
  const findFeatures = async () => {
    if (blocker.current) return
    if (!p.automation && !p.features.length) return startSetup()
    navigate(null)
    const r = await analyzeProject()
    if (!r) return
    if (r.scenes) {
      setView('board')
      setMode('flow')
    }
    const added = [r.found && '기능 ' + r.found + '개', r.scenes && '화면 ' + r.scenes + '개']
      .filter(Boolean)
      .join('와 ')
    notify(added ? '새 ' + added + '를 목록에 추가했어요.' : '새로 찾은 기능이 없어요.')
  }
  const startSetup = async (online = false) => {
    navigate(null)
    setView('board')
    const result = await run(
      'automate',
      { provider: active, online: online === true },
      'AI가 프로젝트를 살펴보는 중',
    )
    if (result?.p) {
      setMode(initialMode(result.p))
      if (result.p.codeOnly) {
        setRight(true)
        setTab('plan')
        return notify(
          '코드 분석 · 화면별 정책 ' + result.p.automation.policies.count + '건 · 실행 미확인',
        )
      }
      const count = openMismatches(result.p).length
      setRight(true)
      setTab('chat')
      notify(
        '기능 ' +
          result.report.total +
          '개를 찾았어요. 동작은 뒤에서 확인하고 있어요.' +
          (count ? ' · 기획과 코드 불일치 ' + count + '건' : ''),
      )
    }
  }
  const attach = async (remote, automatic, setup = 'auto', fresh = false, online = false) => {
    const codeOnly = automatic && setup === 'code'
    const automate = !!automatic
    const r = await run(
      remote ? 'clone' : 'connect',
      { ...remote, automate, fresh, codeOnly },
      remote ? 'Git 저장소 연결 중' : '프로젝트 연결 중',
    )
    if (!r?.p) return
    if (remote) keep(({ connect, ...rest }) => rest)
    if (r.reconnected) {
      navigate(null)
      if (r.others > 0)
        notify(
          '가장 최근 기록을 열었어요. 같은 폴더의 다른 기록 ' +
            r.others +
            '개는 프로젝트 연결의 ‘연결 해제한 프로젝트’에서 열 수 있어요.',
        )
      return
    }
    if (r.p.portable?.restored) {
      navigate(null)
      return notify('프로젝트 기록에서 기획과 시안을 복원했어요. 검증은 다시 진행하세요.')
    }
    if (!automatic || r.p.demo || r.p.offline) return navigate(r.p.goal ? null : 'projectGoal')
    if (r.p.automation || r.p.features.length) return navigate(null)
    return startSetup(!codeOnly && online)
  }
  const analyzeAgain = async () => {
    const r = await run(
      'connect',
      { again: true, automate: true, fresh: true },
      '프로젝트를 새로 분석하는 중',
    )
    if (r?.p) return r.p.automation || r.p.features.length ? navigate(null) : startSetup()
  }
  if (!p)
    return (
      <div className="splash">
        <AideJelly loading={!error} />
        <h2>Aide</h2>
        {error ? (
          <>
            <p>{error}</p>
            <button className="primary" onClick={() => run('boot', {}, '다시 여는 중')}>
              다시 열기
            </button>
          </>
        ) : (
          <p role="status">
            <Spin /> {progress || busy || '작업 공간 여는 중'}
          </p>
        )}
      </div>
    )
  const aiBusy = !error && busy.includes('AI')
  const settingUp = job?.op === 'automate' && view === 'board'
  const notice = !page && !modal && (error || tip || busy) && (
    <div
      className={error && !halted ? 'toast bad' : aiBusy ? 'toast aiProgress' : 'toast'}
      role="status"
    >
      {busy ? <Spin /> : error ? <Outcome /> : <CircleCheck size={16} />}
      {error || (stopping && '중지하는 중') || progress || busy || tip}
      {!error && aiBusy && !settingUp && <Elapsed job={job} />}
      {!error && job?.op === 'discover' && <StopButton className="">분석 중지</StopButton>}
      {error &&
        failedOp === 'automate' &&
        p.pendingSetup &&
        (auth.ready ? (
          <button onClick={() => startSetup()}>다시 시도</button>
        ) : (
          <button onClick={() => navigate('settings')}>AI 연결 설정</button>
        ))}
      {error && <button onClick={() => fail('')}>닫기</button>}
    </div>
  )
  const value = {
    ...data,
    canvasCache,
    updateObservations: (observations) =>
      update((prev) => (prev.p?.id === p.id ? { ...prev, observations } : prev)),
    p,
    f,
    s,
    auth,
    connections,
    page,
    stop,
    stopping,
    navigate,
    attach,
    analyzeAgain,
    findFeatures,
    analyzeProject,
    refreshAuth,
    studio,
    setStudio,
    openImage,
    tab,
    setTab,
    view,
    setView,
    left,
    right,
    toggleLeft: () => setLeft(!left),
    toggleRight: () => setRight(!right),
    modal,
    modalOpen,
    close,
    busy,
    roaming: !!job && roamingOps.includes(job.op),
    error,
    halted: halted && !!error,
    fail,
    run,
    pick,
    goPlace,
    spot,
    setSpot,
    changeThread,
    inspectArea,
    drafts,
    setDrafts,
    kept,
    keep,
    draftKey: draftKey(p),
    focusMessage,
    toChat: () => {
      setRight(true)
      setTab('chat')
    },
    caretAt,
    notify,
    refresh,
    connect,
    outcome: outcome?.key === proposed ? outcome : null,
    selection,
    setSelection,
    tool,
    setTool,
    mode,
    setMode,
    progress,
    job,
    total: data.report.total,
    done: data.report.done,
    rowsByID: new Map(data.report.rows.map((r) => [r.id, r])),
  }
  return (
    <Desk.Provider value={value}>
      <Header />
      {page && <Pages key={page} />}
      <div className="surface" hidden={!!page} inert={!api}>
        <SkipLinks />
        {left && <Sidebar />}
        <main className="workspace">
          <div className="content">
            {view === 'board' && job?.op !== 'automate' && <SkipToChat />}
            {p.offline && (
              <div className="warning">
                <CloudOff size={15} />
                연결한 폴더를 찾을 수 없어 저장한 기록을 보여 드려요. 폴더 위치를 확인하고 변경 사항을
                다시 분석하세요.
                <button onClick={connect}>프로젝트 연결</button>
              </div>
            )}
            {p.demo && view === 'board' && <p className="about">{about}</p>}
            {p.originDown && !p.offline && (
              <div className="warning" role="alert">
                <CloudOff size={15} />
                서버 주소({p.origin})에 연결할 수 없어요. 로컬 서버를 실행한 뒤 다시 연결하세요. 저장된
                화면과 결과는 바뀌지 않아요.
                <button disabled={!!busy} onClick={() => refresh(true)}>
                  다시 연결
                </button>
                <button disabled={!!busy} onClick={() => navigate('preview')}>
                  주소 변경
                </button>
              </div>
            )}
            {settingUp ? (
              <AutoStage
                name={p.name}
                codeOnly={p.codeOnly}
                text={progress || busy}
                job={job}
                notice={notice}
              />
            ) : view === 'board' ? (
              <Board />
            ) : (
              <Graphs key={p.id + view} />
            )}
          </div>
          {right && view === 'board' && <Inspector />}
        </main>
      </div>
      {!settingUp && notice}
      {modal && <Modals />}
    </Desk.Provider>
  )
}
if (api) keepFocus()
createRoot(document.getElementById('root')).render(<App />)
