import React, { useState } from 'react'
import { Workflow, ChevronDown, ChevronRight, FolderCheck, AlertCircle, RefreshCw } from 'lucide-react'
import { useDesk } from './ui'
import './agents.css'
const roles = { ux: '화면 설계', behavior: '동작 설계', audit: '독립 검토' }
export default function AgentStatus() {
  const { p, run, busy, pick, analyzeAgain, connections } = useDesk()
  const [expanded, expand] = useState(false)
  const pool = p.agents
  const jobs = pool?.jobs || []
  const completed = jobs.filter((j) => j.state === 'done').length
  const failed = jobs.filter((j) => j.state === 'failed')
  const running = pool?.running || []
  const byId = new Map(p.features.map((f) => [f.id, f]))
  const waiting = jobs.filter((j) => j.state === 'waiting')
  const command = (action) => run('agents', { action })
  const warning = p.portable?.warning
  // Results carried in the shared record were observed on another Mac.
  const unchecked = p.features.filter((f) => !f.proof)
  const recorded = [
    [true, '통과'],
    [false, '실패'],
  ].flatMap(([pass, name]) => {
    const n = unchecked.filter((f) => f.portableResult?.pass === pass).length
    return n ? [n + '개가 ' + name] : []
  })
  return (
    <>
      {warning && (
        <p className="sfWarning">
          <AlertCircle size={14} />
          {warning}
        </p>
      )}
      {p.portable?.restored && (
        <p className="sfStored">
          <FolderCheck size={14} />
          프로젝트 기록 복원 · 다시 검증하세요
        </p>
      )}
      {p.portable?.restored && !p.automation && unchecked.length > 0 && (
        <div className="sfRecheck">
          <small>
            {recorded.length ? '기록에는 ' + recorded.join(', ') + '로 남아 있어요. ' : ''}이 Mac에서
            실행해 확인하기 전이라 진척률에는 넣지 않았어요.
          </small>
          <button
            disabled={!!busy || p.offline || !connections?.provider}
            title="같은 폴더를 새 프로젝트로 분석하고 자동 검사를 실행합니다. 지금 기록은 프로젝트 목록에 그대로 남아요."
            onClick={analyzeAgain}
          >
            <RefreshCw size={13} />
            새로 분석해 다시 검증
          </button>
        </div>
      )}
      {jobs.length > 0 && (
        <section className="agents">
          <button className="agentHeader" aria-expanded={expanded} onClick={() => expand(!expanded)}>
            <Workflow size={15} /> 자동 화면 설계{' '}
            <strong>
              {completed} / {jobs.length}
            </strong>
            {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
          <div className="agentBar">
            <i style={{ width: (100 * completed) / jobs.length + '%' }} />
          </div>
          <small role="status">
            {pool.blocked
              ? '분석에 사용한 AI로 전환하세요'
              : pool.paused
                ? '일시정지'
                : pool.awaitScan
                  ? '변경 확인 중'
                  : waiting.length
                    ? '실행 중 ' + running.length + '개 · 남은 시안 ' + waiting.length + '개'
                    : failed.length
                      ? '검토 필요 ' + failed.length + '개'
                      : '모든 시안 검토 완료'}
          </small>
          {expanded && (
            <div className="agentDetails">
              {Object.entries(roles).map(([key, title]) => {
                const count = jobs.filter((j) => j.state === 'done' || j[key]).length
                const active = running.filter((b) => b.role === key)
                return (
                  <div
                    key={key}
                    className="agentStage"
                    title={active.flatMap((b) => b.ids.map((id) => byId.get(id)?.title)).join(', ')}
                  >
                    <i className={active.length ? 'liveDot' : count === jobs.length ? 'doneDot' : ''} />
                    {title}
                    <span>
                      {active.length ? active.length + '개 실행 중' : count + ' / ' + jobs.length}
                    </span>
                  </div>
                )
              })}
              {pool.reason && <p>{pool.reason}</p>}
              <div className="agentActions">
                {!!waiting.length && (
                  <button
                    disabled={!!busy || pool.blocked}
                    onClick={() => command(pool.paused ? 'resume' : 'pause')}
                  >
                    {pool.paused ? '이어서 실행' : '일시정지'}
                  </button>
                )}
                {!!failed.length && (
                  <button disabled={!!busy || pool.blocked} onClick={() => command('retry')}>
                    실패 재시도
                  </button>
                )}
              </div>
              {(!!waiting.length || !!failed.length) && (
                <div className="agentTasks">
                  {[...failed, ...waiting].map((j) => {
                    const f = byId.get(j.id)
                    return (
                      f && (
                        <button
                          key={j.id}
                          disabled={!!busy}
                          title={j.error || '선택한 시안을 먼저 처리합니다'}
                          onClick={() => pick(f.screen, f.id, true)}
                        >
                          <span className="ell">{f.title}</span>
                          <b>
                            {j.error
                              ? '확인'
                              : pool.priority === j.id
                                ? '우선'
                                : running.some((b) => b.ids.includes(j.id))
                                  ? '진행'
                                  : '대기'}
                          </b>
                          {j.error && <small>{j.error}</small>}
                        </button>
                      )
                    )
                  })}
                </div>
              )}
              <small>설계 검토는 구현율과 검증률에 포함되지 않아요.</small>
            </div>
          )}
        </section>
      )}
    </>
  )
}
