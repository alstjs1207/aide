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
import { useDesk, State, forScreen, unplaced, EvidenceLink, Nothing } from './ui'
import { metrics } from '../desktop/progress.mjs'
function FeatureMap() {
  const { p, f, pick, modalOpen } = useDesk()
  // The same conditions the graph counts, also those the analysis could not place on a screen.
  const homeless = p.features.filter(unplaced)
  const row = (q, screen) => (
    <div key={q.id} className={'node conditionNode ' + (q.id === f?.id ? 'sel' : '')}>
      <button title={q.condition} aria-label={q.title + ' 조건 열기'} onClick={() => pick(screen, q.id)}>
        <b>{q.title}</b>
      </button>
      <EvidenceLink item={q} wide />
    </div>
  )
  return (
    <div className="mapNodes">
      {!p.features.length && (
        <Nothing label="완료 조건 추가" act={() => modalOpen('feature')} disabled={p.offline}>
          화면에 연결한 완료 조건이 아직 없어요. 조건을 추가하면 화면별로 상태를 볼 수 있어요.
        </Nothing>
      )}
      {p.screens.map((s) => {
        const list = forScreen(p, s)
        return (
          <div key={s.id} className="nodeRow">
            <button className="screenNode" onClick={() => pick(s.id, list[0]?.id, true)}>
              <div>{s.pic ? <Surface page={s} thumbnail /> : <PanelTop size={22} />}</div>
              <b className="ell">{s.title}</b>
            </button>
            <div className="lines">
              {list.map((q) => row(q, s.id))}
              <button className="node ghostNode" onClick={() => modalOpen('feature', { screen: s.id })}>
                <Plus size={15} />
                완료 조건 추가
              </button>
            </div>
          </div>
        )
      })}
      {homeless.length > 0 && (
        <section className="nodeRow unplacedRow" aria-label="화면 미지정 조건">
          <div className="screenNode">
            <b>화면 미지정 조건 {homeless.length}개</b>
            <small>조건을 열고 기획·연결 수정에서 화면을 고르면 그 화면 아래로 옮겨요.</small>
          </div>
          <div className="lines">{homeless.map((q) => row(q, q.screen))}</div>
        </section>
      )}
    </div>
  )
}
function Arch() {
  const { p, f, s, pick, modalOpen, refresh, busy } = useDesk(),
    [filter, set] = useState('')
  const edges = p.scan.edges,
    files = p.scan.files
  const all = [...new Set([...(f?.files || []), s.file, ...edges.flat(), ...Object.keys(files)])].filter(
    (k) => files[k],
  )
  const [file, focus] = useState(all[0]),
    key = file || all[0]
  if (!key)
    return (
      <Nothing label="변경 사항 분석" act={() => refresh(true)} disabled={!!busy || p.offline}>
        분석할 코드가 없어요. 연결한 폴더에 소스를 추가한 뒤 분석하거나 다른 폴더를 연결하세요.
      </Nothing>
    )
  const links = edges.filter(([a, b]) => a === key || b === key)
  const found = all.filter((k) => k.toLowerCase().includes(filter.trim().toLowerCase()))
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
        {[...new Set([key, ...found])].map((k) => (
          <option key={k}>{k}</option>
        ))}
      </select>
      {filter && (
        <div className="filtered">
          {found.slice(0, 8).map((k) => (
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
          {!found.length && (
            <Nothing label="검색어 지우기" act={() => set('')}>
              ‘{filter.trim()}’ 검색 결과가 없어요. 파일 이름이나 폴더의 일부만 입력해 보세요.
            </Nothing>
          )}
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
          {!links.length && (
            <p className="hint">이 파일과 이어진 직접 참조가 없어요. 위에서 다른 파일을 선택하세요.</p>
          )}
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
        <button className="treeRoot" title="이번 목표" onClick={() => modalOpen('goals')}>
          <Target size={19} />
          {p.goal || '이번 목표 정하기'}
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
              <button
                key={key}
                className={key}
                title={name + ' 판단 근거 보기'}
                onClick={() => modalOpen('ledger', { metric: key })}
              >
                {name} <b>{report[key].value}%</b>
              </button>
            ))}
          </div>
        )}
      </div>
      {!p.features.length && (
        <Nothing label="완료 조건 추가" act={() => modalOpen('feature')} disabled={p.offline}>
          마일스톤으로 나눌 완료 조건이 아직 없어요. 조건을 추가하면 단계별로 볼 수 있어요.
        </Nothing>
      )}
      {(p.features.length ? stages : []).map(([name, statuses]) => (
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
                <State mini id={q.id} />
                <span>{q.condition}</span>
                <ChevronRight size={15} />
              </button>
            ))}
        </div>
      ))}
      {!!p.features.length && (
        <button className="quick" onClick={() => modalOpen('feature')}>
          <Plus />
          완료 조건 추가
        </button>
      )}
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
  if (!list)
    return <Atlas title={title} icon={Icon} switcher={switcher} openList={() => setList(true)} />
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
            캔버스에서 열기 <ArrowRight size={13} />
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
