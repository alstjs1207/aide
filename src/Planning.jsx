import { PolicySource } from './PolicySource'
import { MismatchNotice, decided } from './Mismatch'
import React, { useEffect, useRef, useState } from 'react'
import { isOpen } from '../desktop/mismatch-rules.mjs'
import { useDesk, State, stamp, Spin } from './ui'
import './planning.css'

const sections = ['서비스 기획', '기능 명세', '운영 정책', '의사결정 이력']
const decisionLabel = '기획에 결정을 저장했어요.'

// An empty section says how something gets here and opens the place where that starts.
function Empty({ section, children }) {
  const { p, busy, navigate, modalOpen, reviewDiscovery, toChat, focusMessage } = useDesk()
  const locked = !!busy || p.offline
  const [hint, label, open, needsFolder] = {
    '서비스 기획': [
      '이번 목표를 정하거나 .aide/planning 폴더에 Markdown 문서를 추가하면 여기에 표시돼요.',
      '이번 목표 정하기',
      () => navigate('projectGoal'),
    ],
    '기능 명세': [
      '완료 조건을 추가하거나 AI 기능 분석을 실행하면 기능마다 조건과 상태를 볼 수 있어요.',
      '완료 조건 추가',
      () => {
        navigate(null)
        modalOpen('feature')
      },
    ],
    '운영 정책': [
      'AI 기능 분석이 코드에서 정책을 찾아요. .aide/policies 폴더에 Markdown 문서로 직접 등록할 수도 있어요.',
      'AI 기능 분석',
      reviewDiscovery,
      true,
    ],
    '의사결정 이력': [
      '대화에서 결정을 기록해 달라고 하거나 기획과 코드 불일치에서 맞는 쪽을 고르면 여기에 남아요.',
      '대화로 이동',
      () => {
        navigate(null)
        toChat()
        focusMessage()
      },
    ],
  }[section]
  return (
    <div className="planningEmpty">
      <p>{children}</p>
      <p className="hint">{hint}</p>
      <button
        type="button"
        className="secondary"
        disabled={needsFolder ? locked : !!busy}
        onClick={open}
      >
        {label}
      </button>
    </div>
  )
}
function Document({ document }) {
  return (
    <details className="planningDocument" data-place={'document:' + document.file}>
      <summary>{document.title}</summary>
      <small>{document.file}</small>
      <div className="planningBody">{document.body}</div>
    </details>
  )
}

function FeatureTable({ features, documents }) {
  if (!features.length && !documents.length)
    return <Empty section="기능 명세">등록된 기능 명세가 없어요.</Empty>
  return (
    <table className="planningTable">
      <thead>
        <tr>
          <th scope="col">기능·문서</th>
          <th scope="col">완료 조건</th>
          <th scope="col">상태</th>
        </tr>
      </thead>
      <tbody>
        {features.map((f) => (
          <tr key={f.id} data-place={'spec:' + f.id}>
            <th scope="row">{f.title}</th>
            <td>
              {f.condition}
              {f.check && <small>확인 방법 · {f.check}</small>}
            </td>
            <td>
              <State id={f.id} />
            </td>
          </tr>
        ))}
        {documents.map((document) => (
          <tr key={document.file}>
            <td colSpan={3}>
              <Document document={document} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function DecisionTable({ features, documents, mismatches }) {
  const history = features
    .flatMap((f) =>
      f.history
        .filter((entry) => entry.label === decisionLabel)
        .map((entry) => ({
          ...entry,
          feature: f.title,
        })),
    )
    .concat(
      mismatches
        .filter((m) => !isOpen(m))
        .map((m) => ({
          id: m.id,
          at: m.decidedAt || m.at,
          feature: m.title + ' · ' + decided[m.state],
          note: '기획: ' + m.planned + '\n코드: ' + m.actual,
        })),
    )
    .sort((a, b) => b.at - a.at)
  if (!history.length && !documents.length)
    return <Empty section="의사결정 이력">기록한 의사결정이 없어요.</Empty>
  return (
    <table className="planningTable">
      <thead>
        <tr>
          <th scope="col">결정·문서</th>
          <th scope="col">기록일</th>
        </tr>
      </thead>
      <tbody>
        {history.map((entry) => (
          <tr key={entry.id}>
            <td>
              <strong>{entry.feature}</strong>
              {entry.note && <small>{entry.note}</small>}
            </td>
            <td>
              <time dateTime={new Date(entry.at).toISOString()}>{stamp(entry.at)}</time>
            </td>
          </tr>
        ))}
        {documents.map((document) => (
          <tr key={document.file}>
            <td colSpan={2}>
              <Document document={document} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function Planning() {
  const { p, spot, setSpot } = useDesk()
  const target = useRef(spot?.view === 'planning' ? spot : null)
  const panel = useRef()
  const [missing, miss] = useState(false)
  const [section, setSection] = useState(target.current?.section || sections[0])
  const [result, setResult] = useState(null)
  useEffect(() => {
    if (!window.aide) {
      setResult({
        documents: { planning: [], features: [], policies: [], proposals: [], decisions: [] },
      })
      return
    }
    let active = true
    window.aide.request('planningDocuments', { project: p.id }).then(
      (value) => {
        if (active) setResult(value)
      },
      () => {
        if (active) setResult({ error: '프로젝트 문서를 열 수 없어요.' })
      },
    )
    return () => {
      active = false
    }
  }, [p.id])
  // Opened from a link in an answer: unfold the entry it names and bring it into view.
  useEffect(() => {
    const key = target.current?.key
    if (!key || !result) return
    target.current = null
    setSpot(null)
    const entry = [...panel.current.querySelectorAll('[data-place]')].find(
      (el) => el.dataset.place === key,
    )
    if (!entry) return miss(true)
    if (entry.tagName === 'DETAILS') entry.open = true
    entry.classList.add('located')
    entry.scrollIntoView({ block: 'center' })
  }, [result])

  const docs = result?.documents
  const policies = p.screenPlans?.filter((n) => n.sources) || []
  const audit = p.automation?.policies
  return (
    <>
      <div className="planningNav" role="group" aria-label="기획·정책 분류">
        {sections.map((title) => (
          <button
            type="button"
            className="secondary"
            key={title}
            aria-pressed={section === title}
            onClick={() => {
              miss(false)
              setSection(title)
            }}
          >
            {title}
          </button>
        ))}
      </div>
      <MismatchNotice />
      {missing && (
        <p className="hint" role="status">
          답변에 나온 항목을 찾지 못해 분류만 열었어요. 이름이나 파일이 바뀌었을 수 있어요.
        </p>
      )}
      <section className="planningPanel" aria-label={section} ref={panel}>
        {!result ? (
          <p role="status">
            <Spin /> 프로젝트 기록을 읽는 중
          </p>
        ) : result.error ? (
          <p role="alert">{result.error}</p>
        ) : (
          <>
            {p.offline && <p className="hint">연결한 폴더를 찾을 수 없어 저장된 기록을 표시합니다.</p>}
            {section === '서비스 기획' && (
              <div className="planningCards">
                {p.goal && (
                  <article>
                    <h2>이번 목표</h2>
                    <p>{p.goal}</p>
                  </article>
                )}
                {p.screenPlans
                  ?.filter((n) => !n.sources)
                  .map((note) => (
                    <details className="planningDocument" key={note.id} data-place={'note:' + note.id}>
                      <summary>
                        {note.screen} · {note.title}
                      </summary>
                      <div className="planningBody">{note.plan}</div>
                    </details>
                  ))}
                {docs.planning.map((document) => (
                  <Document key={document.file} document={document} />
                ))}
                {policies.length > 0 && (
                  <button
                    type="button"
                    className="secondary policyLink"
                    onClick={() => setSection('운영 정책')}
                  >
                    코드에서 찾은 정책 {policies.length}건 보기
                  </button>
                )}
                {!p.goal && !p.screenPlans?.some((n) => !n.sources) && !docs.planning.length && (
                  <Empty section="서비스 기획">등록된 서비스 기획이 없어요.</Empty>
                )}
              </div>
            )}
            {section === '기능 명세' && <FeatureTable features={p.features} documents={docs.features} />}
            {section === '운영 정책' && (
              <>
                <h2>현재 적용 중인 정책</h2>
                {docs.policies.length ? (
                  <ul>
                    {docs.policies.map((document) => (
                      <li key={document.file}>
                        <Document document={document} />
                      </li>
                    ))}
                  </ul>
                ) : policies.length ? (
                  <p>
                    문서로 등록한 운영 정책은 없어요. 코드에서 찾은 정책은 아래에 있어요. 직접 등록하려면
                    .aide/policies 폴더에 Markdown 문서를 추가하세요.
                  </p>
                ) : (
                  <Empty section="운영 정책">등록된 운영 정책이 없어요.</Empty>
                )}
                <div className="planningCards">
                  {(policies.length > 0 || audit) && (
                    <div className="policyHeading">
                      <h2>코드에서 찾은 정책 {policies.length}건</h2>
                      <p>
                        화면에서 관련 요소를 선택하면 기획 보기에서도 확인할 수 있어요. 실행 검증은
                        별도로 진행합니다.
                      </p>
                      {audit?.unexplained > 0 && (
                        <p>
                          설정표 {audit.unexplained}개는 적용 방식을 확인하지 못해 코드의 항목명과 값을
                          표시했어요.
                        </p>
                      )}
                      {audit?.skipped > 0 && (
                        <p>근거나 연결 대상을 확인하지 못한 후보 {audit.skipped}건은 제외했어요.</p>
                      )}
                    </div>
                  )}
                  {policies.map((note) => (
                    <details className="planningDocument" key={note.id} data-place={'note:' + note.id}>
                      <summary>
                        {note.screen} · {note.title}
                      </summary>
                      <div className="planningBody">{note.plan}</div>
                      <PolicySource note={note} />
                    </details>
                  ))}
                </div>
                {!!docs.proposals.length && (
                  <>
                    <h2>제안</h2>
                    <ul>
                      {docs.proposals.map((document) => (
                        <li key={document.file}>
                          <Document document={document} />
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </>
            )}
            {section === '의사결정 이력' && (
              <DecisionTable
                features={p.features}
                documents={docs.decisions}
                mismatches={p.mismatches || []}
              />
            )}
          </>
        )}
      </section>
    </>
  )
}
