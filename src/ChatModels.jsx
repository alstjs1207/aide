import React, { useEffect, useRef, useState } from 'react'
import { maxText } from '../desktop/limits.mjs'
import { claudeModelName } from '../desktop/claude-models.mjs'
import { Check, ChevronDown, SlidersHorizontal, Zap } from 'lucide-react'
import { useDesk } from './ui'

const services = { codex: 'Codex', claude: 'Claude' }

export function ChatModels({ local }) {
  const { auth, connections, run, busy, fileChanges, modalOpen } = useDesk()
  const [panel, setPanel] = useState(null)
  const [custom, setCustom] = useState('')
  const bar = useRef()
  const trigger = useRef()
  const { provider, model, ready, fast } = auth
  const options = [{ id: '', name: '기본 모델' }, ...(connections.modelOptions?.[provider] || [])]
  if (model && !options.some((m) => m.id === model))
    options.push({ id: model, name: provider === 'claude' ? claudeModelName(model) : model })
  const current = options.find((m) => m.id === model)?.name || '기본 모델'
  const supportsFast = options.find((m) => m.id === model)?.fast !== false
  const fastHint = !supportsFast
    ? '이 모델은 패스트 모드를 지원하지 않아요.'
    : '패스트 모드를 켜면 답이 빨라지고 사용량이 늘 수 있어요.'
  const settings = () => {
    setPanel(null)
    modalOpen('settings')
  }
  useEffect(() => {
    setPanel(null)
  }, [provider, local, busy])
  useEffect(() => {
    if (!panel) return
    const outside = (e) => {
      if (!bar.current?.contains(e.target)) setPanel(null)
    }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
  }, [panel])
  function select(key, id) {
    setPanel(null)
    if (!connections.accounts?.[key]?.ready) return settings()
    if (key !== provider && fileChanges && panel !== key) return setPanel(key)
    if (key === provider && (id === undefined || id === model)) return
    run('selectProvider', { provider: key, model: id }, '연결 확인 중')
  }
  function speed(on) {
    setPanel(null)
    run('selectProvider', { provider, fast: on }, '연결 확인 중')
  }
  if (local) return null
  return (
    <div
      className="chatModels"
      ref={bar}
      onKeyDown={(e) => {
        if (panel && e.key === 'Escape') {
          e.stopPropagation()
          setPanel(null)
          trigger.current.focus()
        }
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setPanel(null)
      }}
    >
      <div className="chatServices" role="group" aria-label="대화 AI 선택">
        {Object.entries(services).map(([key, title]) => (
          <button
            key={key}
            aria-pressed={provider === key}
            disabled={!!busy}
            title={connections.accounts?.[key]?.ready ? title : title + ' · AI 연결 설정'}
            onClick={() => select(key)}
          >
            {title}
          </button>
        ))}
      </div>
      <button
        className="modelTrigger"
        aria-label={ready ? current + ' · 모델 선택' : 'AI 연결 설정'}
        disabled={!!busy}
        aria-expanded={panel === 'models' || panel === 'custom'}
        ref={trigger}
        title={ready ? model || current : 'AI 연결 설정'}
        onClick={() => (ready ? setPanel(panel ? null : 'models') : settings())}
      >
        <span>{ready ? current : 'AI 연결 설정'}</span>
        <ChevronDown size={13} />
      </button>
      {provider === 'codex' && ready && (
        <button
          className="fastMode"
          aria-label="패스트 모드"
          aria-pressed={fast}
          title={fastHint}
          aria-description={fastHint}
          disabled={!!busy || !supportsFast}
          onClick={() => {
            // What it costs is said before the first time, not only to whoever waits for a tooltip.
            if (!fast && localStorage.getItem('fastKnown') !== 'yes')
              return setPanel(panel === 'fast' ? null : 'fast')
            speed(!fast)
          }}
        >
          <Zap size={14} fill={fast ? 'currentColor' : 'none'} />
          Fast
        </button>
      )}
      {panel && (
        <div className="modelMenu" role="group" aria-label="대화 모델 설정">
          {panel === 'fast' ? (
            <>
              <p>{fastHint}</p>
              <button
                autoFocus
                onClick={() => {
                  localStorage.setItem('fastKnown', 'yes')
                  speed(true)
                }}
              >
                패스트 모드 켜기
              </button>
              <button onClick={() => setPanel(null)}>취소</button>
            </>
          ) : services[panel] ? (
            <>
              <p>{services[panel]}로 전환하면 적용 전 변경안이 사라집니다.</p>
              <button onClick={() => select(panel)}>변경안 삭제 후 전환</button>
              <button onClick={() => setPanel(null)}>취소</button>
            </>
          ) : (
            <>
              <strong>{services[provider]} 모델</strong>
              {panel === 'custom' ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (custom.trim()) select(provider, custom.trim())
                  }}
                >
                  <input
                    aria-label="모델 ID"
                    maxLength={maxText.model}
                    autoFocus
                    spellCheck={false}
                    placeholder={provider === 'codex' ? 'gpt-…' : 'claude-…'}
                    value={custom}
                    onChange={(e) => setCustom(e.target.value)}
                  />
                  <button disabled={!custom.trim()}>선택</button>
                </form>
              ) : (
                <>
                  <div className="modelOptions">
                    {options.map(({ id, name }) => (
                      <button
                        key={id}
                        title={id || 'CLI 기본 모델 사용'}
                        aria-pressed={model === id}
                        onClick={() => select(provider, id)}
                      >
                        <span>{name}</span>
                        {model === id && <Check size={14} />}
                      </button>
                    ))}
                  </div>
                  <button
                    className="customModel"
                    onClick={() => {
                      setCustom(model)
                      setPanel('custom')
                    }}
                  >
                    모델 ID 직접 입력
                  </button>
                </>
              )}
            </>
          )}
        </div>
      )}
      <button
        className="connection"
        aria-label="AI 연결 설정"
        title="AI 연결 설정"
        disabled={!!busy}
        onClick={settings}
      >
        <i className={ready ? 'online' : ''} />
        <SlidersHorizontal size={14} />
      </button>
    </div>
  )
}
