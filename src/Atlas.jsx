import { needsReview } from '../desktop/review.mjs'
import { ObservationShelf, ScreenChecks } from './ObservationHistory'
import React, { useState, useEffect, useMemo, useRef } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  ArrowDownLeft,
  ArrowRightLeft,
  Check,
  ChevronRight,
  CircleCheck,
  PanelTop,
  FileCode2,
  Folder,
  CodeXml,
  Braces,
  Server,
  FlaskConical,
  Image as Picture,
  FileText,
  Wrench,
  Network,
  Search,
  Plus,
  Flag,
  Target,
  Pencil,
  Link2,
  ListChecks,
  Waypoints,
  Play,
  ShieldCheck,
  X,
  CornerDownRight,
  GitBranch,
} from 'lucide-react'
import { useDesk, IconBtn, EvidenceLink, Name, Nothing, State, direct, forScreen, unplaced } from './ui'
import { Surface } from './Surface'
import { ActionMap } from './ActionMap'
import { flowTargets, sharedControls } from './flowModel.mjs'
import { GraphCanvas } from './GraphCanvas'
import { FileBrowser } from './FileBrowser'
import { GoalEditor } from './GoalEditor'
import { screenGraph, goalGraph, moduleGraph, around, codeTypes, rootId, leaf } from './graphModel.mjs'

const sizes = {
  map: { w: 254, h: 112, dx: 94, dy: 26, wrap: 7 },
  arch: { w: 205, h: 134, dx: 76, dy: 36 },
  file: { w: 210, h: 68, dx: 98, dy: 21 },
  tree: { w: 214, h: 100, dx: 24, dy: 43, vertical: true, wrap: 5 },
}
const icons = {
  entry: PanelTop,
  code: Braces,
  server: Server,
  tool: Wrench,
  asset: Picture,
  test: FlaskConical,
  doc: FileText,
}
const pct = (s) => (s?.verified.value == null ? '—' : s.verified.value + '%')
const shade = (s) => (s.done === s.total && s.total ? 'done' : s.done ? 'partial' : 'todo')
const no = (n) => String(n).padStart(2, '0')
const cleanLabel = (s) => s?.replace(/^[▶↻■]\s*/, '')
function Ring({ summary: s }) {
  const value = s.verified.value || 0
  return (
    <span className="atlasRing">
      <svg viewBox="0 0 44 44" aria-hidden="true">
        <circle cx="22" cy="22" r="19" stroke="currentColor" opacity=".14" />
        <circle
          cx="22"
          cy="22"
          r="19"
          pathLength="100"
          stroke="currentColor"
          opacity={value ? 1 : 0}
          strokeDasharray={value + ' 100'}
          transform="rotate(-90 22 22)"
        />
      </svg>
      <b>{pct(s)}</b>
    </span>
  )
}
function ScreenCard({ n, live, count }) {
  const { page, summary: s } = n
  return (
    <span className="screenCard" data-phase={shade(s)}>
      <span className="sceneHeading">
        <span>{no(n.no)}</span>
        <strong>
          <Name>{n.title}</Name>
        </strong>
        {s.done > 0 && s.total === s.done && <CircleCheck size={16} />}
      </span>
      <span className="sceneArt" data-portrait={!!page.pic && page.pic.h > page.pic.w}>
        {live && page.pic && !page.outdated && !page.error ? (
          <span className="artSize" style={{ '--ar': page.pic.w / page.pic.h }}>
            <Surface page={page} thumbnail />
          </span>
        ) : (
          <span className="artEmpty">
            <PanelTop />
            <span>
              {page.error
                ? '재생 확인 필요'
                : page.outdated
                  ? '변경됨'
                  : page.pic
                    ? '선택해서 보기'
                    : '화면 준비 전'}
            </span>
          </span>
        )}
      </span>
      <span className="sceneActions">
        {count > 0 && <Waypoints size={13} />}
        {count ? '동작 요소 ' + count + '개' : '화면 정보'}
      </span>
      <span className="sceneScore">
        <span>{s.total ? s.done + ' / ' + s.total + ' 검증' : '조건 없음'}</span>
        <b>{pct(s)}</b>
      </span>
      <span className="sceneTrack">
        <i style={{ width: (s.verified.value || 0) + '%' }} />
      </span>
    </span>
  )
}
function ModuleCard({ n }) {
  const Icon = icons[n.kind] || FileCode2
  return (
    <span className={'moduleCard kind-' + n.kind} data-file={!!n.file}>
      <span className="moduleLine">
        <i>
          <Icon size={17} />
        </i>
        <strong className="ell">{n.title}</strong>
      </span>
      {n.file ? (
        <span className="moduleFoot">
          <span className="ell">{n.id.includes('/') ? n.id.slice(0, -n.title.length) : '루트'}</span>
          <span>
            참조 {n.outCount} · 유입 {n.inCount}
          </span>
        </span>
      ) : (
        <>
          <span className="moduleFiles">
            {(n.title.endsWith('/') ? n.files : n.files.slice(1)).slice(0, 2).map((file) => (
              <span className="ell" key={file}>
                <CornerDownRight size={11} />
                {leaf(file)}
              </span>
            ))}
            {n.files.length === 1 && !n.title.endsWith('/') && <span>단일 파일</span>}
          </span>
          <span className="moduleFoot">
            <span>
              {codeTypes[n.kind]} · 파일 {n.files.length}
            </span>
            <span>
              <ArrowDownLeft size={13} />
              {n.inCount}
              <ArrowUpRight size={13} />
              {n.outCount}
            </span>
          </span>
        </>
      )}
    </span>
  )
}
function GoalCard({ n }) {
  const s = n.summary,
    complete = s.total && s.done === s.total
  const Icon = n.root ? Target : complete ? CircleCheck : Flag
  return (
    <span className="growthCard" data-project={!!n.root} data-phase={shade(s)}>
      <span className="growthTop">
        <Icon size={16} />
        <strong className="ell">{n.root ? '이번 목표' : n.title}</strong>
      </span>
      <span className="growthBody">
        <Ring summary={s} />
        <span>
          <b>
            {s.done} / {s.total} 통과
          </b>
          <small>
            {n.root
              ? '전체 완료 조건'
              : complete
                ? '목표 달성'
                : n.ready === false
                  ? '선행 조건 확인'
                  : s.done
                    ? '진행 중'
                    : '통과 전'}
          </small>
        </span>
      </span>
    </span>
  )
}
function SearchBox({ placeholder, items, onPick }) {
  const [q, set] = useState(''),
    [open, show] = useState(false)
  const result = items.filter((x) => x.label.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 40)
  const field = useRef()
  const choose = (id) => {
    set('')
    show(false)
    field.current.blur()
    onPick(id)
  }
  return (
    <div
      className="atlasSearch"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) show(false)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          show(false)
          field.current.blur()
        }
      }}
    >
      <Search size={14} />
      <input
        ref={field}
        placeholder={placeholder}
        aria-label={placeholder}
        value={q}
        onFocus={() => show(true)}
        onChange={(e) => {
          set(e.target.value)
          show(true)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && result.length) {
            e.preventDefault()
            choose(result[0].id)
          }
        }}
      />
      {open && (
        <div className="atlasHits overflow">
          {result.length ? (
            result.map((x) => (
              <button key={x.id} onClick={() => choose(x.id)}>
                <span>{x.label}</span>
                <ChevronRight size={13} />
              </button>
            ))
          ) : (
            <Nothing
              label="검색어 지우기"
              act={() => {
                set('')
                field.current.focus()
              }}
            >
              ‘{q.trim()}’ 검색 결과가 없어요. 다른 이름으로 찾아보세요.
            </Nothing>
          )}
        </div>
      )}
    </div>
  )
}
function Score({ n, screen }) {
  const { modalOpen } = useDesk()
  const s = n.summary
  const scoped = screen
    ? { screen: n.id }
    : n.root
      ? {}
      : { goalItems: n.items.map((f) => f.id), goalTitle: n.title }
  return (
    <button
      className="focusScore"
      data-phase={shade(s)}
      disabled={!s.total}
      title="검증률 판단 근거 보기"
      onClick={() => modalOpen('ledger', { ...scoped, metric: 'verified' })}
    >
      <span>
        <ShieldCheck size={16} />
        검증률 <b>{pct(s)}</b>
        <ChevronRight size={14} />
      </span>
      <span className="sceneTrack">
        <i style={{ width: (s.verified.value || 0) + '%' }} />
      </span>
      <small>
        {s.total
          ? s.done + '개 통과 · ' + (s.total - s.done) + '개 남음'
          : '아직 연결한 조건이 없어요. 완료 조건 추가를 눌러 시작하세요.'}
      </small>
    </button>
  )
}
function Tasks({ n, screen }) {
  const { modalOpen, pick } = useDesk()
  return (
    <>
      <div className="atlasLabel">
        <ListChecks size={15} />
        {screen ? '연결된' : '목표별'} 완료 조건 <em>{n.items.length}</em>
        {screen && (
          <IconBtn
            label="이 화면에 완료 조건 추가"
            icon={Plus}
            onClick={() => modalOpen('feature', { screen: n.id })}
          />
        )}
      </div>
      {n.items.map((q) => (
        <div className="atlasTask" key={q.id}>
          <button title={q.condition} onClick={() => pick(screen ? n.id : q.screen, q.id, true)}>
            <State mini id={q.id} />
            <span>
              {q.title}
              {needsReview(q) && q.status !== 'failed' && (
                <small style={{ color: '#965009' }}> · {direct.wait}</small>
              )}
            </span>
          </button>
          <EvidenceLink item={q} />
        </div>
      ))}
    </>
  )
}
function ScreenInfo({ n, model, go, inspect }) {
  const { pick } = useDesk()
  const routes = model.edges.filter((e) => e.from === n.id || e.to === n.id)
  return (
    <>
      <div className="atlasOverline">화면 {no(n.no)}</div>
      <h2>{n.title}</h2>
      <button className="infoOpen" onClick={() => pick(n.id, null, true)}>
        <Play size={14} />
        캔버스에서 열기
        <ArrowUpRight size={14} />
      </button>
      <Score n={n} screen />
      <ScreenChecks screen={n.id} inspect={inspect} />
      {n.items.some((f) => f.screen !== n.id) && (
        <p className="atlasNote">
          연결된 다른 목표의 조건도 포함해요. 마일스톤에서는 각 조건을 한 번만 집계합니다.
        </p>
      )}
      <Tasks n={n} screen />
      <div className="atlasLabel">
        <Waypoints size={15} />
        화면 연결 <em>{routes.length}</em>
      </div>
      {routes.map((e) => {
        const next = e.from === n.id
        const other = model.nodes.find((t) => t.id === (next ? e.to : e.from))
        const Icon = e.kind === 'shared' ? Link2 : next ? ArrowRight : ArrowLeft
        const text = e.actions.map((a) => cleanLabel(a.label)).join(' · ')
        return (
          <button className="atlasJump" key={e.from + e.to} onClick={() => go(other.id)}>
            <i data-next={next}>
              <Icon size={15} />
            </i>
            <span>
              <b>{other.title}</b>
              <small>
                {e.kind === 'shared'
                  ? '조건 공유'
                  : e.kind === 'source'
                    ? '코드'
                    : e.kind === 'record'
                      ? '기록'
                      : next
                        ? '이동'
                        : '진입'}{' '}
                · {text}
              </small>
            </span>
            <ChevronRight size={14} />
          </button>
        )
      })}
      {!routes.length && (
        <p className="atlasNote">
          기록된 이동이나 공통 조건이 없어요. 캔버스의 실행에서 화면을 이동하면 여기에 표시돼요.
        </p>
      )}
    </>
  )
}
function FileInfo({ n, model, mod, go, file, drill }) {
  const { p, pick, modalOpen } = useDesk()
  const Icon = icons[n.kind] || CodeXml
  const rel = model.edges.filter((e) => e.from === n.id || e.to === n.id)
  const relevant = p.features.filter((f) => f.files.some((k) => n.files.includes(k)))
  const read = (path) => modalOpen('source', { file: path })
  const owner = mod.owner.get(file)
  return (
    <>
      <div className={'atlasOverline kind-' + n.kind}>
        <Icon size={14} />
        {codeTypes[n.kind]} · {n.file ? '파일' : n.title.endsWith('/') ? '폴더' : '대표 파일'}
      </div>
      <h2>{n.file ? n.id : n.title}</h2>
      {file ? (
        <div className="fileActions">
          <button
            className="infoOpen"
            disabled={n.kind === 'asset'}
            onClick={() => read(file)}
            aria-label={file + ' 소스 보기'}
          >
            <FileCode2 size={15} />
            소스 보기
          </button>
          <button className="infoOpen" onClick={() => drill('')}>
            <Network size={15} />
            전체 구조
          </button>
        </div>
      ) : (
        <p className="atlasNote">
          {n.files.length}개 파일 · 내부 참조 {n.internal.length}건
        </p>
      )}
      <div className="atlasStats">
        <span>
          <ArrowDownLeft size={16} />
          참조받음 <b>{n.inCount}</b>
        </span>
        <span>
          <ArrowUpRight size={16} />
          참조함 <b>{n.outCount}</b>
        </span>
      </div>
      {!file && (
        <>
          <div className="atlasLabel">
            <Folder size={15} />
            구성 파일 <em>{n.files.length}</em>
          </div>
          <div className="fileRoll overflow">
            {n.files.map((path) => (
              <div className="atlasFile" key={path}>
                <button title={path + ' 연결 보기'} onClick={() => drill(path)}>
                  <FileCode2 size={14} />
                  <span className="ell">{path}</span>
                </button>
                <IconBtn
                  label={path + ' 소스 보기'}
                  icon={CodeXml}
                  size={15}
                  disabled={p.scan.files[path].type === 'asset'}
                  onClick={() => read(path)}
                />
              </div>
            ))}
          </div>
        </>
      )}
      {file && owner && (
        <button className="atlasOwner" onClick={() => drill('')}>
          <Folder size={14} />
          소속 · {owner.title}
          <ChevronRight size={14} />
        </button>
      )}
      {['from', 'to'].map((dir) => {
        const links = rel.filter((e) => e[dir] === n.id)
        if (!links.length) return null
        const outgoing = dir === 'from'
        return (
          <React.Fragment key={dir}>
            <div className="atlasLabel">
              {outgoing ? <ArrowUpRight size={15} /> : <ArrowDownLeft size={15} />}
              {outgoing ? '참조하는' : '이곳을 참조하는'} {file ? '파일' : '묶음'}
              <em>{links.length}</em>
            </div>
            {links.map((e) => {
              const other = model.nodes.find((k) => k.id === (outgoing ? e.to : e.from))
              return (
                <button
                  key={other.id}
                  className="atlasRef"
                  title={e.refs.map((r) => r.join(' → ')).join('\n')}
                  onClick={() => (file ? drill(other.id) : go(other.id))}
                >
                  <span className="ell">{file ? other.id : other.title}</span>
                  {!file && <small>{e.refs.length}건</small>}
                  <ChevronRight size={13} />
                </button>
              )
            })}
          </React.Fragment>
        )
      })}
      {!rel.length && (
        <p className="atlasNote">
          {file ? '직접 참조를 찾지 못했어요.' : '다른 묶음으로 이어지는 참조가 없어요.'}
        </p>
      )}
      {!!relevant.length && (
        <>
          <div className="atlasLabel">
            <Link2 size={14} />
            관련 조건 <em>{relevant.length}</em>
          </div>
          {relevant.map((f) => (
            <button key={f.id} className="atlasRef" onClick={() => pick(f.screen, f.id, true)}>
              <span>{f.title}</span>
              <ArrowUpRight size={14} />
            </button>
          ))}
        </>
      )}
    </>
  )
}
function GoalInfo({ n, model, go, edit }) {
  const { modalOpen, p, pick, rowsByID } = useDesk()
  const pending = n.items?.find((f) => !rowsByID.get(f.id).verified)
  const predecessor = model.nodes.find((g) => g.id === n.parent)
  const children = model.nodes.filter((g) => (g.parent || rootId) === n.id && !g.root)
  return (
    <>
      <div className="atlasOverline">
        <Flag size={13} />
        {n.root ? '이번 목표' : n.custom ? '직접 만든 목표' : '화면별 목표'}
      </div>
      <h2>{n.title}</h2>
      <Score n={n} />
      <div className="fileActions">
        <button className="infoOpen" onClick={() => (n.root ? modalOpen('goals') : edit(n))}>
          <Pencil size={14} />
          {n.root ? '이번 목표 편집' : '목표 편집'}
        </button>
        <button
          className="infoOpen"
          onClick={() => (p.features.length ? edit({}) : modalOpen('feature'))}
        >
          <Plus size={14} />새 목표
        </button>
      </div>
      {n.root ? (
        <p className="atlasNote">
          기준 화면에 따라 조건을 한 번씩 집계해요. 목표를 선택하면 선행 조건과 근거를 볼 수 있어요.
        </p>
      ) : (
        <>
          <div className="atlasLabel">
            <GitBranch size={15} />
            선행 조건
          </div>
          {n.before ? (
            <button className="atlasJump" onClick={() => go(n.parent)}>
              <i data-next={n.ready}>{n.ready ? <Check size={16} /> : <Flag size={15} />}</i>
              <span>
                <b>{n.before.title}</b>
                <small>
                  {predecessor.title} · {n.manual ? '직접 지정' : '실행 경로'} ·{' '}
                  {n.ready ? '통과' : '대기'}
                </small>
              </span>
              <ChevronRight size={14} />
            </button>
          ) : (
            <p className="atlasNote">
              {n.orphan
                ? '기존 선행 조건을 확인할 수 없어요. 목표 편집에서 바꿔 주세요.'
                : '이번 목표에서 바로 시작해요.'}
            </p>
          )}
          <p className="atlasNote">
            이 목표에 배정한 조건만 집계해요. 다른 목표와 공유한 조건은 중복 계산하지 않습니다.
          </p>
          <Tasks n={n} />
          {pending && (
            <button className="atlasOwner" onClick={() => pick(pending.screen, pending.id, true)}>
              남은 조건 보기
              <ArrowUpRight size={14} />
            </button>
          )}
        </>
      )}
      {children.length > 0 && (
        <>
          <div className="atlasLabel">
            <Flag size={14} />
            {n.root ? '시작 목표' : '이어지는 목표'}
            <em>{children.length}</em>
          </div>
          {children.map((g) => (
            <button className="atlasRef" key={g.id} onClick={() => go(g.id)}>
              <span>{g.title}</span>
              <b>{pct(g.summary)}</b>
              <ChevronRight size={14} />
            </button>
          ))}
        </>
      )}
      <button
        className="atlasOwner"
        onClick={() => modalOpen('feature', { screen: n.custom || n.root ? undefined : n.id })}
      >
        <Plus size={14} />
        완료 조건 추가
      </button>
    </>
  )
}

export function Atlas({ title, icon: Icon, switcher, openList }) {
  const {
    p,
    view,
    report,
    s,
    f,
    right,
    toggleRight,
    modalOpen,
    observations,
    spot,
    setSpot,
    busy,
    refresh,
  } = useDesk()
  const [expanded, expand] = useState(false)
  const [restore, targetRecord] = useState(null)
  const [file, selectFile] = useState('')
  const [chosen, choose] = useState('')
  const [focus, aim] = useState()
  const [editing, edit] = useState(null)
  const [browser, browse] = useState(false)
  const map = view === 'map',
    tree = view === 'tree',
    arch = view === 'arch'
  const mod = useMemo(() => (arch ? moduleGraph(p.scan) : null), [arch, p.scan])
  const current = arch && Object.hasOwn(p.scan.files, file) ? file : ''
  const model = useMemo(
    () =>
      map
        ? screenGraph(p, report)
        : tree
          ? goalGraph(p, report)
          : current
            ? around(current, p.scan, mod)
            : mod,
    [p, report, mod, current, map, tree],
  )
  const initial = map
    ? s.id
    : tree
      ? model.nodes.find((n) => n.items?.some((item) => item.id === f?.id))?.id || rootId
      : current || mod.nodes[0]?.id
  const n =
    model.nodes.find((x) => x.id === (current || chosen)) ||
    model.nodes.find((x) => x.id === initial) ||
    model.nodes[0]
  const targets = useMemo(() => {
    if (!map) return null
    const shared = sharedControls(p.screens)
    return new Map(p.screens.map((page) => [page.id, flowTargets(page, forScreen(p, page), shared)]))
  }, [map, p.screens, p.features])
  const actions = targets?.get(n?.id)
  const detailed = map && expanded && !!actions?.length
  const openActions = (id) => {
    if (!targets?.get(id)?.length) return false
    choose(id)
    targetRecord(null)
    expand(true)
    return true
  }
  // Opened from a link in an answer: select what it names, and its control when it has one.
  useEffect(() => {
    if (spot?.view !== view) return
    setSpot(null)
    if (!spot.id) return
    const node = map
      ? model.nodes.find((x) => x.id === spot.id)
      : model.nodes.find((x) => !x.root && x.items?.some((item) => item.id === spot.id))
    if (!node) return
    if (map && actions && targets.get(node.id)?.some((t) => t.index === spot.index))
      return void openActions(node.id)
    expand(false)
    choose(node.id)
    aim({ id: node.id })
  }, [spot])
  const mode = current ? 'file' : view
  const storage = current ? 'file:' + file : map ? 'map-wide' : view
  const go = (id, locate = false) => {
    if (current) return drill(id)
    else {
      choose(id)
      if (locate) aim({ id })
    }
    if (!right) toggleRight()
  }
  const drill = (path) => {
    if (!path) choose(mod.owner.get(file)?.id || '')
    aim(null)
    selectFile(path)
    if (!right) toggleRight()
  }
  const editor = (g) => {
    edit(g)
  }
  const find = useMemo(
    () =>
      arch
        ? Object.keys(p.scan.files).map((id) => ({ id, label: id }))
        : model.nodes.map((n) => ({ id: n.id, label: n.root ? '이번 목표' : n.title })),
    [arch, model, p.scan],
  )
  const moveCount = model.edges.filter((e) => e.kind === 'run').length
  const homeless = map ? p.features.filter(unplaced).length : 0
  const details = map
    ? '화면 ' + model.nodes.length + '개 · 실행 경로 ' + moveCount + '개'
    : tree
      ? '목표 ' + (model.nodes.length - 1) + '개 · 조건 ' + report.total + '개'
      : current
        ? '직접 참조 ' + model.edges.length + '건'
        : '묶음 ' + mod.nodes.length + '개 · 참조 ' + mod.count + '건'
  const legend = map ? (
    <>
      <span>
        <ArrowRight size={15} />
        이동
      </span>
      <span>
        <ArrowRightLeft size={15} />
        왕복
      </span>
      {model.edges.some((e) => e.kind !== 'run') && <span>┄ 참조·연결</span>}
    </>
  ) : tree ? (
    <>
      <span>
        <i className="lgMint" />
        달성
      </span>
      <span>
        <i className="lgGold" />
        진행 중
      </span>
      <span>
        <i className="lgAmber" />
        통과 전
      </span>
    </>
  ) : (
    <>
      <span>
        <ArrowRight size={15} />
        참조 방향
      </span>
      <span>
        <ArrowRightLeft size={15} />
        상호 참조
      </span>
    </>
  )
  const show = (id) => {
    if (detailed && openActions(id)) return
    expand(false)
    go(id, true)
  }
  const back = () => {
    expand(false)
    aim(null)
  }
  return (
    <div className={'atlasLayout atlas-' + view}>
      <div className="board">
        <div className="boardhead">
          <div className="crumb">
            <Icon size={16} />
            {title}
          </div>
          <small className="atlasCounts">{details}</small>
          {switcher}
        </div>
        <div className="graph atlasGraph">
          <div className="atlasBar">
            {detailed ? (
              <>
                <button className="atlasContext" onClick={back}>
                  <ArrowLeft size={15} />
                  전체 화면
                </button>
                <span className="mapTrail ell">{n.title}</span>
              </>
            ) : arch ? (
              <button className="atlasContext" disabled={!current} onClick={() => drill('')}>
                {current ? <ArrowLeft size={15} /> : <Network size={15} />}
                {current ? '묶음으로' : '전체 구조'}
              </button>
            ) : (
              <strong>{map ? '화면 이동 경로' : '목표와 선행 조건'}</strong>
            )}
            {arch && (
              <button
                className="allSources"
                onClick={() => browse(true)}
                aria-label="프로젝트 파일 전체 보기"
              >
                <Folder size={14} />
                <span>프로젝트 파일 {find.length}개</span>
              </button>
            )}
            {arch && !current && <small className="fileSummary">참조 연결 {mod.owner.size}개</small>}
            {homeless > 0 && !detailed && (
              <button className="allSources" onClick={openList} title="목록에서 보기">
                화면 미지정 조건 {homeless}개
              </button>
            )}
            {map && !detailed && !!actions?.length && (
              <button className="actExpand" onClick={() => openActions(n.id)}>
                <Waypoints size={15} />
                동작 확대<span>{actions.length}</span>
              </button>
            )}
            <SearchBox
              placeholder={map ? '화면 검색' : tree ? '목표 검색' : '파일 경로 검색'}
              items={find}
              onPick={arch ? drill : show}
            />
            {tree && (
              <button
                className="play addGoal"
                aria-label="새 목표"
                title="새 목표"
                onClick={() => (p.features.length ? editor({}) : modalOpen('feature'))}
              >
                <Plus size={14} />
                <span>새 목표</span>
              </button>
            )}
          </div>
          {tree && !report.total && (
            <Nothing label="완료 조건 추가" act={() => modalOpen('feature')} disabled={p.offline}>
              마일스톤으로 나눌 완료 조건이 아직 없어요. 조건을 추가하면 화면별 목표가 만들어져요.
            </Nothing>
          )}
          {map && !report.total && (
            <Nothing label="완료 조건 추가" act={() => modalOpen('feature')} disabled={p.offline}>
              화면에 연결한 완료 조건이 아직 없어요. 조건을 추가하면 화면마다 진척이 표시돼요.
            </Nothing>
          )}
          {map && (
            <ObservationShelf
              open={(r) => {
                if (openActions(r.screen)) targetRecord(r)
              }}
            />
          )}
          {detailed ? (
            <ActionMap
              restore={observations?.entries
                .concat(observations.planned || [])
                .find((r) => r.id === restore?.id && r.screen === n.id && r.index >= 0)}
              key={n.id + (restore?.id || '')}
              n={n}
              targets={actions}
              model={model}
              go={show}
              back={back}
            />
          ) : n ? (
            <GraphCanvas
              key={storage}
              model={model}
              active={n.id}
              focus={focus}
              config={sizes[mode]}
              storage={storage}
              onPick={go}
              onExpand={map ? openActions : undefined}
              label={title}
              legend={legend}
              render={(item) =>
                map ? (
                  <ScreenCard
                    n={item}
                    count={targets.get(item.id).length}
                    live={item.no <= 12 || item === n}
                  />
                ) : tree ? (
                  <GoalCard n={item} />
                ) : (
                  <ModuleCard n={item} />
                )
              }
            />
          ) : (
            <div className="atlasEmpty">
              <Network size={34} />
              <h3>{find.length ? '파일 간 직접 참조를 찾지 못했어요.' : '분석할 코드가 없어요.'}</h3>
              <p>
                {find.length
                  ? '파일 경로 검색으로 개별 파일을 열어 보세요.'
                  : '연결한 폴더에 소스를 추가한 뒤 분석하거나 다른 폴더를 연결하세요.'}
              </p>
              {!find.length && (
                <button
                  type="button"
                  className="secondary"
                  disabled={!!busy || p.offline}
                  onClick={() => refresh(true)}
                >
                  변경 사항 분석
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      {right && n && (
        <aside className="inspector atlasInspector">
          <div className="tabs">
            <strong>
              {map ? '화면 정보' : tree ? '목표 상세' : current ? '파일 정보' : '모듈 정보'}
            </strong>
            <IconBtn label="상세 패널 접기" icon={X} onClick={toggleRight} />
          </div>
          <div className="pad overflow" key={n.id}>
            {map ? (
              <ScreenInfo
                n={n}
                model={model}
                go={show}
                inspect={(r) => {
                  if (openActions(r.screen)) targetRecord(r)
                }}
              />
            ) : tree ? (
              <GoalInfo n={n} model={model} go={show} edit={editor} />
            ) : (
              <FileInfo n={n} model={model} mod={mod} file={current} drill={drill} go={show} />
            )}
          </div>
        </aside>
      )}
      {browser && (
        <FileBrowser
          mod={mod}
          close={() => browse(false)}
          choose={(id) => {
            browse(false)
            drill(id)
          }}
        />
      )}
      {editing && (
        <GoalEditor
          target={editing}
          close={() => edit(null)}
          saved={(id) => {
            edit(null)
            choose(id)
            aim(null)
          }}
        />
      )}
    </div>
  )
}
