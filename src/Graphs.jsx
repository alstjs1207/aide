import { Inspector } from './Inspector'
import { Atlas } from './Atlas'
import { List, Share2 } from 'lucide-react'
import { Surface } from './Surface'
import React, { useEffect, useState } from 'react'
import {
  ArrowRight,
  ChevronRight,
  FileCode2,
  Plus,
  Target,
  Workflow,
  Network,
  Milestone,
  PanelTop,
} from 'lucide-react'
import { useDesk, State, forScreen, EvidenceLink } from './ui'
import { metrics } from '../desktop/progress.mjs'
function FeatureMap() {
  const { p, f, pick, modalOpen } = useDesk()
  return (
    <div className="mapNodes">
      {p.screens.map((s) => {
        const list = forScreen(p, s)
        return (
          <div key={s.id} className="nodeRow">
            <button className="screenNode" onClick={() => pick(s.id, list[0]?.id, true)}>
              <div>{s.pic ? <Surface page={s} thumbnail /> : <PanelTop size={22} />}</div>
              <b className="ell">{s.title}</b>
            </button>
            <div className="lines">
              {list.map((q) => (
                <div key={q.id} className={'node conditionNode ' + (q.id === f?.id ? 'sel' : '')}>
                  <button onClick={() => pick(s.id, q.id)}>
                    <b>{q.title}</b>
                    <State status={q.status} />
                  </button>
                  <EvidenceLink item={q} />
                </div>
              ))}
              <button className="node ghostNode" onClick={() => modalOpen('feature', { screen: s.id })}>
                <Plus size={15} />
                완료 조건 추가
              </button>
            </div>
          </div>
        )
      })}
    </div>
  )
}
function Arch() {
  const { p, f, s, pick, modalOpen } = useDesk(),
    [filter, set] = useState('')
  const edges = p.scan.edges,
    files = p.scan.files
  const all = [...new Set([...(f?.files || []), s.file, ...edges.flat(), ...Object.keys(files)])].filter(
    (k) => files[k],
  )
  const [file, focus] = useState(all[0]),
    key = file || all[0]
  if (!key) return <p className="hint">분석할 코드가 없어요. 웹 프로젝트 폴더를 연결하세요.</p>
  const links = edges.filter(([a, b]) => a === key || b === key)
  function select(k) {
    focus(k)
    const match = p.features.find((q) => q.files.includes(k))
    if (match) pick(match.screen, match.id)
  }
  return (
    <div className="architecture">
      <p>소스에서 찾은 파일 참조 관계입니다. 노드를 누르면 연결된 기능을 함께 선택해요.</p>
      <input placeholder="파일 경로 검색" value={filter} onChange={(e) => set(e.target.value)} />
      <select aria-label="기준 파일" value={key} onChange={(e) => select(e.target.value)}>
        {[...new Set([key, ...all.filter((k) => k.toLowerCase().includes(filter.toLowerCase()))])].map(
          (k) => (
            <option key={k}>{k}</option>
          ),
        )}
      </select>
      {filter && (
        <div className="filtered">
          {all
            .filter((k) => k.toLowerCase().includes(filter.toLowerCase()))
            .slice(0, 8)
            .map((k) => (
              <button
                key={k}
                className="fileline"
                onClick={() => {
                  select(k)
                  set('')
                }}
              >
                {k}
              </button>
            ))}
        </div>
      )}
      <div className="nodeRow archRow">
        <button
          className="screenNode"
          disabled={files[key]?.type === 'asset'}
          onClick={() => modalOpen('source', { file: key })}
        >
          <FileCode2 size={24} />
          <b>{key}</b>
          <small>
            {
              { code: '소스', test: '테스트', doc: '문서', server: '서버', asset: '리소스' }[
                files[key]?.type
              ]
            }
          </small>
        </button>
        <div className="lines">
          {links.map(([a, b]) => (
            <button key={a + '|' + b} className="node" onClick={() => select(a === key ? b : a)}>
              <strong>{a === key ? b : a}</strong>
              <small>{a === key ? '참조함 ↗' : '참조됨 ↙'}</small>
            </button>
          ))}
          {!links.length && <p className="hint">파일 간 직접 참조를 찾지 못했어요.</p>}
        </div>
      </div>
    </div>
  )
}
function Tree() {
  const { p, f, total, done, pick, modalOpen, report } = useDesk()
  const stages = [
    ['먼저 정할 것', ['plan', 'design', 'unknown']],
    ['구현과 연동', ['build', 'backend', 'connect']],
    ['실행 확인', ['check', 'stale', 'failed']],
    ['검증 통과', ['verified']],
  ]
  return (
    <div className="tree">
      <div className="treeSummary">
        <button className="treeRoot" onClick={() => modalOpen('goals')}>
          <Target size={19} />
          {p.goal || '목표 설정'}
          <small>
            <span>
              {done} / {total}
            </span>{' '}
            통과
          </small>
        </button>
        {!!total && (
          <div className="treeMetrics">
            {Object.entries(metrics).map(([key, name]) => (
              <button key={key} className={key} onClick={() => modalOpen('ledger', { metric: key })}>
                {name} <b>{report[key].value}%</b>
              </button>
            ))}
          </div>
        )}
      </div>
      {stages.map(([name, statuses]) => (
        <div key={name} className="branch">
          <h4>
            {name} <small>{p.features.filter((q) => statuses.includes(q.status)).length}개</small>
          </h4>
          {p.features
            .filter((q) => statuses.includes(q.status))
            .map((q) => (
              <button
                className={'node ' + (q.id === f?.id ? 'sel' : '')}
                key={q.id}
                onClick={() => pick(q.screen, q.id)}
              >
                <State mini status={q.status} />
                <span>{q.condition}</span>
                <ChevronRight size={15} />
              </button>
            ))}
        </div>
      ))}
      <button className="quick" onClick={() => modalOpen('feature')}>
        <Plus />
        완료 조건 추가
      </button>
    </div>
  )
}
export function Graphs() {
  const { view, f, s, pick, right, spot } = useDesk()
  const [list, setList] = useState(false)
  useEffect(() => {
    if (spot?.view === view) setList(false)
  }, [spot])
  const [title, Icon, Graph] = {
    map: ['기능 맵', Workflow, FeatureMap],
    arch: ['아키텍처', Network, Arch],
    tree: ['마일스톤', Milestone, Tree],
  }[view]
  const switcher = (
    <div className="segment atlasChoices" aria-label={title + ' 표시 방식'}>
      <button aria-label="그래프 보기" aria-pressed={!list} onClick={() => setList(false)}>
        <Share2 size={14} />
        <span>그래프</span>
      </button>
      <button aria-label="목록 보기" aria-pressed={list} onClick={() => setList(true)}>
        <List size={15} />
        <span>목록</span>
      </button>
    </div>
  )
  if (!list) return <Atlas title={title} icon={Icon} switcher={switcher} />
  return (
    <div className="atlasLayout">
      <div className="board">
        <div className="boardhead">
          <div className="crumb">
            <Icon size={16} />
            {title}
          </div>
          {switcher}
          <button className="play" onClick={() => pick(s.id, f?.id, true)}>
            화면 열기 <ArrowRight size={13} />
          </button>
        </div>
        <div className="graph overflow">
          <Graph key={view} />
        </div>
      </div>
      {right && <Inspector />}
    </div>
  )
}
