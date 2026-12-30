import React, { useEffect, useState } from 'react'
import { maxText } from '../desktop/limits.mjs'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  FolderOpen,
  FolderPlus,
  GitBranch,
  GitFork,
  GitPullRequest,
  Terminal,
  Asterisk,
  Check,
  ChevronRight,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  HardDrive,
  Monitor,
  TriangleAlert,
  X,
  Layers3,
  Gauge,
  Workflow,
} from 'lucide-react'
import { useDesk, IconBtn, Spin, StopButton, Reconnect } from './ui'
import { about } from './about.mjs'
import { Discovery } from './Discovery'
import { Mismatches } from './Mismatch'
import { Planning } from './Planning'
import { Goals, PreviewSettings } from './Modals'
import { productName, version } from '../package.json'
import { providerNames } from '../desktop/provider-names.mjs'

function PageHeading({ title, description }) {
  const { navigate, busy } = useDesk()
  return (
    <header className="pageHeading">
      <button className="backLink" disabled={!!busy} onClick={() => navigate(null)}>
        <ArrowLeft size={15} />
        작업 공간으로
      </button>
      <h1>{title}</h1>
      <p>{description}</p>
    </header>
  )
}

function Provider({ id, description, icon: Icon }) {
  const { connections, run, busy, fileChanges } = useDesk()
  const [copied, setCopied] = useState(false)
  const name = providerNames[id]
  const state = connections.accounts[id]
  const selected = connections.provider === id
  const enabled = selected && state?.ready
  const missing = state?.kind === 'CLI 설치 필요'
  const action = missing ? 'installGuide' : state?.ready ? 'selectProvider' : 'login'
  const choose = () =>
    run(
      action,
      { provider: id },
      action === 'login'
        ? name + ' 로그인 중 · 브라우저에서 로그인을 완료하세요'
        : action === 'selectProvider'
          ? 'AI 연결 확인 중'
          : '',
    )
  async function copyLogin() {
    setCopied(!!(await run('copyLoginCommand', { provider: id })))
  }
  return (
    <div className={'providerCard ' + id + (enabled ? ' selected' : '')} data-provider={id}>
      <div className="providerTop">
        <div className="pageIcon">
          <Icon size={23} />
        </div>
        <div>
          <h3>{name}</h3>
          <small>{description}</small>
        </div>
        {enabled && (
          <span className="useBadge">
            <Check size={13} />
            사용 중
          </span>
        )}
      </div>
      <div className="providerBottom">
        <span className="accountState">
          <i className={state?.ready ? 'online' : ''} />
          {state?.ready ? '연결됨 · ' + state.kind : state?.kind || '확인 중'}
        </span>
        {!enabled && (
          <button
            className={missing ? 'secondary' : 'primary'}
            disabled={!state || !!busy}
            onClick={choose}
          >
            {missing ? '설치 안내' : state?.ready ? name + ' 사용' : name + ' 연결'}
            {state?.ready ? <ArrowRight size={14} /> : <ArrowUpRight size={14} />}
          </button>
        )}
      </div>
      {state && !state.ready && !missing && (
        <div className="providerHelp">
          브라우저가 열리지 않으면 로그인 명령을 터미널에서 실행한 뒤 연결을 다시 확인하세요.
          <button type="button" className="text" disabled={!!busy} onClick={copyLogin}>
            로그인 명령 복사
          </button>
          <span role="status">{copied && '로그인 명령을 복사했어요.'}</span>
        </div>
      )}
      {fileChanges && !selected && <p className="providerHelp">전환하면 적용 전 변경안은 사라집니다.</p>}
    </div>
  )
}
const amount = (n) => new Intl.NumberFormat('ko-KR', { notation: 'compact' }).format(n)
function UsageBlock() {
  const { p, busy, run } = useDesk()
  const [data, set] = useState(null)
  useEffect(() => {
    window.aide.request('usage').then((r) => set(r.usage))
  }, [busy])
  if (!data) return null
  return (
    <section className="settingsBlock usageBlock" aria-label="AI 사용량">
      <div className="gitLine">
        <Gauge size={16} />
        <span>
          오늘 AI 요청 <b>{data.calls}회</b> · 입력 {amount(data.input)} · 출력 {amount(data.output)}{' '}
          토큰
          <small>Aide에서 보낸 요청만 셉니다. 실제 한도와 요금은 연결한 서비스에서 확인하세요.</small>
        </span>
      </div>
      <label className="gitLine">
        <Workflow size={16} />
        <span>
          자동 화면 설계 하루 한도 <b>{data.background}회 사용</b>
          <small>연결 후 뒤에서 만드는 시안에만 적용합니다. 직접 보낸 요청은 막지 않아요.</small>
        </span>
        <select
          value={data.limit}
          onChange={async (e) => {
            const r = await window.aide.request('usage', { limit: Number(e.target.value) })
            if (!r.usage) return
            set(r.usage)
            if (p.agents?.reason && r.usage.background < r.usage.limit)
              run('agents', { action: 'resume' })
          }}
        >
          {[0, 10, 30, 100].map((n) => (
            <option key={n} value={n}>
              {n ? n + '회' : '사용 안 함'}
            </option>
          ))}
        </select>
      </label>
    </section>
  )
}
function SettingsPage() {
  const { p, run, busy, refreshAuth, navigate, fail } = useDesk()
  const [confirm, setConfirm] = useState(false)
  const [checking, setChecking] = useState(false)
  async function refresh() {
    setChecking(true)
    fail('')
    try {
      await refreshAuth()
    } finally {
      setChecking(false)
    }
  }
  return (
    <>
      <PageHeading title="설정" description="이 Mac에서 사용할 AI와 현재 프로젝트를 관리하세요." />
      <div className="sectionLine">
        <h2>AI 연결</h2>
        <button className="quiet" disabled={checking || !!busy} onClick={refresh}>
          <RefreshCw size={14} className={checking ? 'spinning' : ''} />
          {checking ? '확인 중' : '연결 다시 확인'}
        </button>
      </div>
      <section className="providerGrid" aria-label="AI 연결">
        <Provider id="codex" description="CLI 연결" icon={Terminal} />
        <Provider id="claude" description="Anthropic · Claude Code" icon={Asterisk} />
      </section>
      <div className="pageNote">
        <ShieldCheck size={16} />
        <span>
          선택한 AI에는 분석한 소스의 복사본만 전달합니다. 비밀번호와 키로 보이는 값은 가리고, 프로젝트
          밖의 파일은 읽지 못하게 막아요. 코드 변경은 검토 후 적용할 수 있어요.
        </span>
      </div>
      <div className="sectionLine">
        <h2>AI 사용량</h2>
      </div>
      <UsageBlock />
      <div className="sectionLine">
        <h2>현재 프로젝트</h2>
        <button className="quiet" onClick={() => navigate('projects')}>
          <FolderPlus size={15} />
          프로젝트 연결
        </button>
      </div>
      <section className="settingsBlock">
        <button
          className="projectDetails"
          onClick={() => run('reveal')}
          disabled={p.offline || !!busy}
          title={p.root}
        >
          <span className="pageIcon">
            <FolderOpen size={20} />
          </span>
          <span className="detailsText">
            <b>
              {p.name}
              {p.demo && <em>예제</em>}
            </b>
            <small>{p.demo ? '주문부터 결제 완료까지 살펴보는 예제 프로젝트' : p.root}</small>
          </span>
          <ArrowUpRight size={16} />
        </button>
        {p.git && (
          <div className="gitLine">
            <GitBranch size={15} />
            {p.git.branch || 'Git 저장소'} <small>{p.git.remote}</small>
          </div>
        )}
        {p.demo ? (
          confirm ? (
            <div className="confirmReset">
              <span>현재 예제를 목록에서 제외하고 새 예제를 시작할까요?</span>
              <button className="secondary" onClick={() => setConfirm(false)}>
                취소
              </button>
              <button
                className="primary"
                disabled={!!busy}
                onClick={() => run('reset', {}, '예제 여는 중')}
              >
                다시 시작
              </button>
            </div>
          ) : (
            <button className="settingRow" onClick={() => setConfirm(true)}>
              <RotateCcw size={16} />새 예제로 다시 시작
              <ChevronRight size={16} />
            </button>
          )
        ) : (
          <button className="settingRow" onClick={() => navigate('preview')}>
            <Monitor size={16} />
            미리보기 설정
            <ChevronRight size={16} />
          </button>
        )}
      </section>
      <footer className="configFoot">
        <span>
          <HardDrive size={14} />
          기획과 대화, 화면 재생 절차, 확인 이력은 이 Mac에 저장됩니다.
        </span>
        <span>
          {productName} {version}
        </span>
      </footer>
    </>
  )
}
function Recent() {
  const { list, p, run, busy } = useDesk()
  return (
    <aside className="recent">
      <div className="sectionLine">
        <h2>최근 프로젝트</h2>
        <span className="count">{list.length}</span>
      </div>
      <div className="recentList">
        {!list.length && (
          <p className="hint">
            최근에 연 프로젝트가 없어요. Git 저장소나 폴더를 연결하면 여기에 표시돼요.
          </p>
        )}
        {list.map((m) => {
          const Icon = m.demo ? Layers3 : m.git ? GitFork : FolderOpen
          return (
            <button
              key={m.id}
              className="recentItem"
              disabled={!!busy}
              title={m.root}
              onClick={() => run('switch', { id: m.id }, '프로젝트 여는 중')}
            >
              <span className="pageIcon">
                <Icon size={18} />
              </span>
              <span className="detailsText">
                <b className="ell">{m.name}</b>
                <small className="ell">
                  {m.demo ? '결제 흐름 예제' : m.git?.branch ? 'Git · ' + m.git.branch : m.root}
                </small>
              </span>
              {m.id === p.id ? <span className="useBadge">현재</span> : <ChevronRight size={16} />}
            </button>
          )
        })}
      </div>
    </aside>
  )
}
function ConnectPage() {
  const { run, attach, busy, connections, fail } = useDesk()
  const [online, setOnline] = useState(false)
  const [fresh, setFresh] = useState(false)
  const [setup, setSetup] = useState('auto')
  const [automatic, auto] = useState(() => localStorage.getItem('discovery') !== 'off')
  const [mode, change] = useState('git')
  const [url, setUrl] = useState('')
  const [branch, setBranch] = useState('')
  const name = url
    .trim()
    .replace(/\/$/, '')
    .split(/[/:]/)
    .at(-1)
    .replace(/\.git$/i, '')
  const git = mode === 'git'
  const target =
    (connections.destination || '') +
    (name && url.includes('/') && /^[\p{L}\p{N}_~+][\p{L}\p{N}._~+-]*$/u.test(name) ? '/' + name : '')
  const destination = connections.destination
  return (
    <>
      <PageHeading
        title="프로젝트 연결"
        description="Git 저장소를 가져오거나 이 Mac에 있는 프로젝트를 여세요."
      />
      <p className="about">{about}</p>
      <div className="connectGrid">
        <section className="connectCard">
          <div className="sourceTabs">
            {[
              ['git', 'Git 저장소', GitBranch],
              ['folder', '폴더 추가', FolderOpen],
            ].map(([key, title, Icon]) => (
              <button
                key={key}
                aria-pressed={mode === key}
                disabled={!!busy}
                onClick={() => {
                  change(key)
                  fail('')
                }}
              >
                <Icon size={16} />
                {title}
              </button>
            ))}
          </div>
          <p className="storageNote">
            기획·시안과 검증 요약은 프로젝트의 <b>.aide/</b>에 저장합니다. 개인 대화는 이 Mac에만 남아요.
          </p>
          <label className="autoDiscover">
            <input
              type="checkbox"
              checked={automatic}
              disabled={!!busy}
              onChange={(e) => {
                auto(e.target.checked)
                localStorage.setItem('discovery', e.target.checked ? 'on' : 'off')
              }}
            />
            <span>
              <b>연결 후 AI로 기능 분석</b>
              <small>
                {automatic
                  ? setup === 'auto'
                    ? '선택한 AI에 코드·기획 발췌, 화면 동작과 테스트 결과를 보냅니다. 기획 문장은 나눠서 코드와 대조하고, 예정 UI 설계·검토는 여러 번 요청하고 재시작 후 이어집니다. 구독 사용량이 발생해요.'
                    : '선택한 AI에 파일 경로, 코드·기획 발췌와 기존 조건을 보냅니다. 기능 분석 최대 2회와 기획 문장 대조를 요청하며 구독 사용량이 발생할 수 있어요.'
                  : '파일 목록은 이 Mac에서만 분석합니다. 나중에 AI 분석을 시작할 수 있어요.'}
              </small>
            </span>
          </label>
          {automatic && (
            <label className="setupChoice">
              분석 방식
              <select
                aria-label="분석 방식"
                disabled={!!busy}
                value={setup}
                onChange={(e) => setSetup(e.target.value)}
              >
                <option value="auto">실행 · 조건 설정 · 검증 자동화</option>
                <option value="review">AI 기능 분석의 제안을 검토한 뒤 추가</option>
              </select>
            </label>
          )}
          {automatic && setup === 'auto' && (
            <label className="newRecord">
              <input
                type="checkbox"
                checked={online}
                disabled={!!busy}
                onChange={(e) => setOnline(e.target.checked)}
              />
              배포 사이트의 공개 목록도 확인 (대표 주소 · 익명 GET)
            </label>
          )}
          {!git && (
            <label className="newRecord">
              <input
                type="checkbox"
                checked={fresh}
                onChange={(e) => setFresh(e.target.checked)}
                disabled={!!busy}
              />
              기존 기록을 보존하고 새로 연결
            </label>
          )}
          {git ? (
            <form
              className="gitForm"
              onSubmit={(e) => {
                e.preventDefault()
                if (url.trim() && !busy && destination)
                  attach({ url, branch }, automatic, setup, false, online)
              }}
            >
              <label>
                저장소 주소
                <input
                  required
                  maxLength={maxText.repository}
                  autoComplete="off"
                  spellCheck="false"
                  placeholder="https://github.com/owner/repository.git"
                  value={url}
                  onChange={(e) => {
                    setUrl(e.target.value)
                    fail('')
                  }}
                />
              </label>
              <p className="fieldNote">
                HTTPS 또는 SSH 주소를 입력하세요. 이 Mac의 Git 인증을 사용합니다.
              </p>
              <label>
                브랜치 <small>선택 사항</small>
                <input
                  maxLength={maxText.branch}
                  spellCheck="false"
                  placeholder="저장소의 기본 브랜치"
                  value={branch}
                  onChange={(e) => {
                    setBranch(e.target.value)
                    fail('')
                  }}
                />
              </label>
              <div className="destination">
                <b>저장 위치</b>
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => run('destination', {}, '저장 위치 선택 중')}
                >
                  <FolderOpen size={16} />
                  <span className="ell" title={target}>
                    <bdi dir="ltr">{target || '확인 중'}</bdi>
                  </span>
                  <strong>변경</strong>
                </button>
              </div>
              <button className="primary submitProject" disabled={!url.trim() || !!busy || !destination}>
                {busy?.includes('Git') ? <Spin /> : <GitPullRequest size={16} />}저장소 연결
              </button>
            </form>
          ) : (
            <div className="folderChoice">
              <div className="folderDrawing">
                <span />
                <FolderOpen size={54} strokeWidth={1.3} />
              </div>
              <h2>폴더 추가</h2>
              <p>
                프로젝트의 최상위 폴더를 선택하세요.
                <br />
                기존 Git 저장소도 여기서 바로 열 수 있어요.
              </p>
              <button
                className="primary"
                disabled={!!busy}
                onClick={() => attach(null, automatic, setup, fresh, online)}
              >
                <FolderPlus size={16} />
                폴더 선택
              </button>
            </div>
          )}
        </section>
        <Recent />
      </div>
      <div className="pageNote">
        <ShieldCheck size={16} />
        <span>
          {git
            ? '연결한 저장소가 있으면 기존 폴더를 엽니다. 원격에 변경 사항을 자동으로 푸시하지 않습니다.'
            : '폴더를 연결하면 소스, 기획 문서, 테스트 파일과 최근 커밋을 분석합니다.'}
        </span>
      </div>
    </>
  )
}
function SetupStep() {
  const { p, page, navigate } = useDesk()
  const preview = page === 'preview'
  return (
    <>
      <PageHeading
        title={preview ? '미리보기 설정' : '이번 목표'}
        description={
          p.name +
          ' · ' +
          (preview
            ? '실행 주소와 화면 크기를 설정하세요.'
            : '프로젝트 연결을 마쳤어요. 이번에 만들 기능을 정해 보세요.')
        }
      />
      <section className="stepCard modalContent">
        {preview ? <PreviewSettings /> : <Goals onDone={() => navigate(null)} />}
      </section>
      {!preview && (
        <button className="quiet later" onClick={() => navigate(null)}>
          작업 공간으로
          <ArrowRight size={14} />
        </button>
      )}
    </>
  )
}
export function Pages() {
  const { p, page, error, busy, progress, modal, fail } = useDesk()
  const pending =
    busy.includes('AI가 목표') ||
    busy.includes('AI가 기능') ||
    busy.includes('로그인') ||
    busy.includes('Git')
  return (
    <main
      className={'configPage overflow ' + page}
      aria-label={
        {
          settings: '설정',
          projects: '프로젝트 연결',
          preview: '미리보기 설정',
          discovery: 'AI 기능 분석',
          planning: '기획·정책',
          mismatches: '기획과 코드 불일치',
        }[page] || '이번 목표'
      }
    >
      <div className="configInner">
        {page === 'settings' ? (
          <SettingsPage />
        ) : page === 'projects' ? (
          <ConnectPage />
        ) : page === 'discovery' ? (
          <Discovery />
        ) : page === 'mismatches' ? (
          <>
            <PageHeading title="기획과 코드 불일치" description={p.name} />
            <Mismatches />
          </>
        ) : page === 'planning' ? (
          <>
            <PageHeading title="기획·정책" description={p.name} />
            <Planning />
          </>
        ) : (
          <SetupStep />
        )}
      </div>
      {!modal && page !== 'discovery' && (error || busy) && (
        <div className={'feedback pageFeedback ' + (error ? 'bad' : '')} role="status">
          {error ? <TriangleAlert size={16} /> : <Spin />}
          {error || progress || busy}
          {error && <Reconnect />}
          {pending && <StopButton className="" />}
          {error && <IconBtn label="오류 닫기" icon={X} onClick={() => fail('')} />}
        </div>
      )}
    </main>
  )
}
