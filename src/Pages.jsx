import React, { useEffect, useState } from 'react'
import { maxText } from '../desktop/limits.mjs'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  FolderOpen,
  FolderPlus,
  GitBranch,
  Unlink,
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
  X,
  Layers3,
  Gauge,
  Workflow,
} from 'lucide-react'
import {
  useDesk,
  useKept,
  IconBtn,
  Spin,
  StopButton,
  Reconnect,
  Outcome,
  Limit,
  Name,
  folderEnd,
  stamp,
} from './ui'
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
    if (!window.aide) return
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
          <small>자동 시안에만 적용돼요. 직접 보낸 요청은 제한하지 않아요.</small>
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
      <PageHeading title="설정" description="사용할 AI와 현재 프로젝트를 관리하세요." />
      <div className="sectionLine">
        <h2>AI 연결</h2>
        <button className="quiet" disabled={checking || !!busy} onClick={refresh}>
          <RefreshCw size={14} className={checking ? 'spinning' : ''} />
          {checking ? '확인 중' : '연결 다시 확인'}
        </button>
      </div>
      <section className="providerGrid" aria-label="AI 연결">
        <Provider id="codex" description="이 컴퓨터의 명령줄 도구(CLI)로 연결해요." icon={Terminal} />
        <Provider id="claude" description="Anthropic · Claude Code" icon={Asterisk} />
      </section>
      <div className="pageNote">
        <ShieldCheck size={16} />
        <span>
          AI 요청에는 메시지와 관련 기획, 코드 발췌 등이 포함될 수 있어요. 비밀값으로 보이는 부분은
          가리고 프로젝트 밖의 파일은 읽지 못하게 막지만, 보내기 전 내용을 확인하세요. 코드 변경은 검토
          후 적용해요.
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
  const { list, disconnected = [], p, run, busy, modalOpen } = useDesk()
  const names = [...list, ...disconnected].map((m) => m.name)
  const shared = (m) => names.filter((name) => name === m.name).length > 1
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
            <div key={m.id} className="recentRow">
              <button
                className="recentItem"
                disabled={!!busy}
                title={m.root}
                onClick={() => run('switch', { id: m.id }, '프로젝트 여는 중')}
              >
                <span className="pageIcon">
                  <Icon size={18} />
                </span>
                <span className="detailsText">
                  <b>
                    <Name>{m.name}</Name>
                  </b>
                  <small className="ell">
                    {m.demo
                      ? '결제 흐름 예제'
                      : shared(m)
                        ? folderEnd(m.root) + (m.git?.branch ? ' · ' + m.git.branch : '')
                        : m.git?.branch
                          ? 'Git · ' + m.git.branch
                          : m.root}
                  </small>
                </span>
                {m.id === p.id ? <span className="useBadge">현재</span> : <ChevronRight size={16} />}
              </button>
              {!m.demo && (
                <button
                  className="disconnectProject"
                  disabled={!!busy}
                  aria-label={m.name + ' 연결 해제'}
                  title={m.name + ' 연결 해제'}
                  onClick={() => modalOpen('disconnect', { project: m })}
                >
                  <Unlink size={14} />
                  연결 해제
                </button>
              )}
            </div>
          )
        })}
      </div>
      {!!disconnected.length && (
        <section className="detached" aria-label="연결 해제한 프로젝트">
          <div className="sectionLine">
            <h2>연결 해제한 프로젝트</h2>
            <span className="detachedCount">{disconnected.length}</span>
          </div>
          <p className="hint">작업 기록은 그대로 있어요. 누르면 다시 연결하고 이어서 볼 수 있어요.</p>
          {disconnected.map((m) => (
            <button
              key={m.id}
              className="detachedItem"
              disabled={!!busy}
              title={m.root}
              onClick={() => run('switch', { id: m.id }, '프로젝트 여는 중')}
            >
              <span className="pageIcon">
                <Unlink size={16} />
              </span>
              <span className="detailsText">
                <b>
                  <Name>{m.name}</Name>
                </b>
                <small>
                  {m.root && folderEnd(m.root)}
                  {!!m.detached && ' · ' + stamp(m.detached) + ' 해제'}
                </small>
              </span>
              <span className="reopen">다시 열기</span>
            </button>
          ))}
        </section>
      )}
    </aside>
  )
}
function ConnectPage() {
  const { run, attach, busy, connections, fail } = useDesk()
  const [online, setOnline] = useState(false)
  const [fresh, setFresh] = useState(false)
  const [setup, setSetup] = useState('auto')
  const [automatic, auto] = useState(() => !window.aide || localStorage.getItem('discovery') !== 'off')
  // Kept while other pages are looked at. A saved connection clears it.
  const [{ url, branch }, type] = useKept('connect', { url: '', branch: '' })
  const [mode, change] = useState('git')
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
      <PageHeading title="프로젝트 연결" description="Git 저장소나 프로젝트 폴더를 선택하세요." />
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
            기획·시안·검증 요약은 프로젝트의 <b>.aide/</b>에 저장해요. 개인 대화는 공유 기록에서
            제외돼요. AI에 요청할 때는 메시지와 관련 자료를 보내요.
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
                  ? setup === 'code'
                    ? '새 기록으로 연결하고 선택한 AI에 코드 발췌와 요소 정보를 보내요. 로그인, 화면 실행, 테스트 없이 기획·정책을 연결해요. 구독 사용량이 발생할 수 있어요.'
                    : setup === 'auto'
                      ? '코드·기획 발췌, 화면 동작과 테스트 결과를 선택한 AI에 여러 번 보내요. 기획 문장을 코드와 대조하고 예정 UI를 설계·검토해요. 앱을 다시 열면 이어지고 구독 사용량이 발생해요.'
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
                <option value="code">코드만 분석 · 화면 실행 안 함</option>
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
              배포 사이트의 공개 목록도 확인 · 대표 주소에 로그인 없이 조회 요청(GET)을 보내요.
            </label>
          )}
          {!git && !(automatic && setup === 'code') && (
            <label className="newRecord">
              <input
                type="checkbox"
                checked={fresh}
                onChange={(e) => setFresh(e.target.checked)}
                disabled={!!busy}
              />
              기존 기록은 원래 항목에 남기고 새로 연결해요.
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
                    type({ url: e.target.value })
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
                    type({ branch: e.target.value })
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
              <p>
                기존 Git 저장소도 열 수 있어요.
                <br />
                프로젝트의 최상위 폴더를 선택하세요.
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
            ? '연결된 저장소라면 기존 폴더를 열어요. 원격에 자동으로 푸시하지 않아요.'
            : '폴더를 연결하면 소스·기획 문서·테스트 파일과 최근 커밋을 분석해요.'}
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
            ? p.demo
              ? '예제에서는 주소를 바꾸지 않아요.'
              : '실행 주소와 화면 크기를 설정하세요.'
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
  const { p, page, error, halted, busy, progress, modal, fail } = useDesk()
  const pending =
    busy.includes('AI가 목표') ||
    busy.includes('AI가 기능') ||
    busy.includes('로그인') ||
    busy.includes('Git')
  return (
    <main
      inert={!window.aide}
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
        <div className={'feedback pageFeedback ' + (error && !halted ? 'bad' : '')} role="status">
          {error ? <Outcome /> : <Spin />}
          {error || progress || busy}
          {error && <Reconnect />}
          {pending && <StopButton className="" />}
          {error && <IconBtn label="오류 닫기" icon={X} onClick={() => fail('')} />}
        </div>
      )}
    </main>
  )
}
