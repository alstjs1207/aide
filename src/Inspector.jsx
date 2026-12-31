import { PolicySource } from './PolicySource'
import { maxText } from '../desktop/limits.mjs'
import { ReviewList, ReviewDetail } from './Review'
import { reviewKind, reviewIntent, sessionFor } from '../desktop/review.mjs'
import { describe, edit, mentionOf, picksOf, removeBefore, segments } from './attachments.mjs'
import { createTwoFilesPatch } from 'diff'
import React, { useEffect, useLayoutEffect, useMemo, useState, useRef } from 'react'
import { exampleUnmade } from '../desktop/condition-rules.mjs'
import { unbuilt } from '../desktop/progress.mjs'
import { projectConversation } from '../desktop/conversation.mjs'
import {
  ArrowUp,
  CornerUpLeft,
  RotateCw,
  CheckCheck,
  Undo2,
  ChevronRight,
  Plus,
  ArrowRight,
  FileCode2,
  Pencil,
  Check,
  ShieldCheck,
  X,
  ScanLine,
  Play,
  MessageCircle,
  BookOpen,
  History,
  ListChecks,
  Square,
  ImagePlus,
} from 'lucide-react'
import {
  useDesk,
  useKept,
  State,
  IconBtn,
  StopButton,
  stamp,
  demoBase,
  Mark,
  displayProvider,
  displayHistory,
  Nothing,
  direct,
  Step,
  Name,
} from './ui'
import { canPreview, destinationSelection } from './Prototype'
import { Interaction } from './Interaction'
import { ChatModels } from './ChatModels'
import { Answer } from './Places'
import { ImagePanel } from './ImagePanel'
import { ResultPictures } from './ResultPictures'
import { EvidenceSummary } from './Evidence'
import { RequestedList, RevisionList } from './Modals'
import { StageProgress } from './Progress'
import { WorkStatus, checkingWork } from './Work'
import AideJelly from './AideJelly'
import { visual } from '../desktop/layout.mjs'
import { phases } from '../desktop/progress.mjs'
const tabs = [
  ['chat', '대화', MessageCircle],
  ['plan', '기획', BookOpen],
  ['proof', '검증', ListChecks],
  ['versions', '버전', History],
]
function Assistant({ children, name = 'Aide', time }) {
  return (
    <div className="assistant">
      <div className="who">
        <Mark size={21} />
        <b>{name}</b>
        {time && <small>{stamp(time)}</small>}
      </div>
      {children}
    </div>
  )
}
// A failed condition was run, so it is not counted once more among those still to be run.
function Tally() {
  const { report } = useDesk()
  const failed = report.rows.filter((r) => r.state === 'failed').length
  return (
    <>
      전체 {report.total}개 · <b>통과 {report.done}개</b> · 실패 {failed}개 · 미실행{' '}
      {report.total - report.done - failed}개
    </>
  )
}
// What the analysis found, in the first words of the conversation. It follows the background check.
function Found() {
  const { p, report } = useDesk()
  const { checking } = p.automation
  const states = new Map(report.rows.map((r) => [r.id, r.state]))
  const count = (test) => p.features.filter((f) => test(states.get(f.id), f)).length
  const works = count((state) => state === 'verified')
  const fails = count((state) => state === 'failed')
  const missing = count(
    (state, f) => state === 'missing' || (f.status === 'build' && state === 'unknown'),
  )
  const rest = report.total - works - fails - missing
  return (
    <div className="foundFeatures">
      <Assistant>
        <p>기능 {report.total}개를 찾아 왼쪽 목록에 넣었어요.</p>
        {checking ? (
          <p role="status">지금 동작을 확인하고 있어요. 기다리지 않고 바로 시작해도 돼요.</p>
        ) : p.codeOnly ? (
          <p>코드만 읽었어요. 동작은 아직 확인하지 않았어요.</p>
        ) : (
          <ul>
            {!!works && <li>{works}개는 잘 동작해요.</li>}
            {!!fails && <li>{fails}개는 기대와 다르게 동작해요.</li>}
            {!!rest && <li>{rest}개는 직접 확인이 필요해요.</li>}
            {!!missing && <li>{missing}개는 아직 만들지 않았어요.</li>}
          </ul>
        )}
        <p>빠진 기능이 있으면 “비밀번호 찾기도 추가해 줘”처럼 말해 주세요.</p>
      </Assistant>
    </div>
  )
}
function AutomaticResults() {
  const { p, report, modalOpen, pick, busy } = useDesk()
  const a = p.automation
  const example =
    p.features.find(
      (f) =>
        f.autoTest?.rules.some((r) => r.kind === 'increase' || r.kind === 'decrease') &&
        f.status === 'verified',
    ) || p.features.find((f) => f.autoTest && f.status === 'verified')
  return (
    <section className="automaticResults">
      <h4>자동 검증 결과</h4>
      <p>
        <Tally />
      </p>
      <p>
        {a.scenes
          ? '장면 ' + a.scenes + '개를 코드로 다시 그렸어요.'
          : '미리보기 주소를 연결하면 실행 화면을 확인할 수 있어요.'}{' '}
        {a.checking &&
          '동작을 확인하고 있어요' +
            (a.checking.left.length ? ' · 남은 기능 ' + a.checking.left.length + '개.' : '.')}
        {!a.checking &&
          a.tests > 0 &&
          '자동 검증 ' + a.tests + '건 중 ' + a.passed + '건이 기대한 결과와 일치했습니다.'}
        {!a.checking &&
          report.unknown.count > 0 &&
          ' 근거가 부족한 ' + report.unknown.count + '개는 확인 필요로 남겼습니다.'}
      </p>
      {a.audit?.units > 0 && (
        <p>
          기존 테스트 {a.audit.units}건 중 {a.audit.passed}건 통과
          {!!a.audit.failed && ' · 실패 ' + a.audit.failed + '건'}
          {!!a.audit.unavailable && ' · 실행 불가 ' + a.audit.unavailable + '건'}
          <br />
          단위 테스트로 검증한 조건{' '}
          {p.features.filter((f) => f.supplement?.kind === 'unit' && f.status === 'verified').length}개
        </p>
      )}
      <ReviewList />
      {a.unavailable?.length > 0 && (
        <details open={a.unavailable.length <= 3 && !p.features.some(reviewKind)}>
          <summary>불러오지 못한 경로 {a.unavailable.length}개</summary>
          {a.unavailable.map((x) => (
            <code key={x}>{x}</code>
          ))}
        </details>
      )}
      {example && (
        <button
          className="quick"
          disabled={!!busy}
          onClick={() => pick(example.screen, example.id, true)}
        >
          <CheckCheck size={15} />
          <span className="ell">{example.title} · 재생</span>
          <ChevronRight />
        </button>
      )}
      <button
        className="quick"
        disabled={!!busy}
        onClick={() => modalOpen('ledger', { metric: 'verified' })}
      >
        <ShieldCheck size={15} />
        판단 근거 보기
        <ChevronRight />
      </button>
    </section>
  )
}
function DemoActions() {
  const { f, p, run, setTab } = useDesk()
  const retry = p.features[1] === f
  if (retry && f.status === 'plan')
    return (
      <div className="choices">
        <button className="quick" onClick={() => run('decide', { kind: 'here' })}>
          <RotateCw />이 화면에서 바로 재시도
          <ChevronRight />
        </button>
        <button className="quick" onClick={() => run('decide', { kind: 'back' })}>
          <CornerUpLeft />
          주문 확인으로 돌아가기
          <ChevronRight />
        </button>
      </div>
    )
  if (retry && f.status === 'build')
    return (
      <button className="primary block" onClick={() => run('demoEdit', {}, '재시도 버튼 적용 중')}>
        <FileCode2 size={15} />
        예제에 버튼 구현하기
      </button>
    )
  if (f.status === 'verified')
    return (
      p.features.every((q) => q.status === 'verified') && (
        <div className="done">
          <CheckCheck />
          이번 목표를 모두 확인했어요.
        </div>
      )
    )
  return (
    <button
      className="primary block"
      onClick={async () => {
        if (await run('demoCheck', {}, f.title + ' 검증 중')) setTab('proof')
      }}
    >
      <Play size={14} />
      {f.title} 검증하기
    </button>
  )
}
function PlanSource({ f }) {
  return f.planSources?.length ? (
    <small className="planSource">
      {f.planSources.map((s) => s.file + ' · ' + s.line + '행').join(' / ')}
    </small>
  ) : null
}
function PrototypeControls({ feature: f }) {
  const { run, busy, setSelection } = useDesk()
  return (
    <div className="protoHelp">
      <b>
        <ScanLine size={15} />
        {f.prototype.provider ? 'AI 화면 시안' : '기획 문서 기반 시안'}
      </b>
      <p>탭이나 항목을 선택하고 수정을 요청하세요. 시안만 바뀌며 원본 파일은 그대로 유지됩니다.</p>
      {f.flow && (
        <details className="agentFlow">
          <summary>동작 설계와 검토 의견</summary>
          <p>
            <b>진입</b> {f.flow.action}
          </p>
          <p>
            <b>결과</b> {f.flow.result}
          </p>
          <p>
            <b>예외</b> {f.flow.exception}
          </p>
          {f.designReview && (
            <p>
              <b>설계 검토</b> {f.designReview}
            </p>
          )}
        </details>
      )}
      {f.previousPrototype && (
        <button
          disabled={!!busy}
          onClick={async () => {
            const result = await run('undoPrototype', { feature: f.id, version: f.version })
            if (result?.p) setSelection(destinationSelection(f))
          }}
        >
          <RotateCw size={13} />
          이전 시안으로 복원
        </button>
      )}
    </div>
  )
}
function ChatSummary({ draft, rows }) {
  const slot = draft?.layout.collection
  return (
    <section className="chatSummary">
      <header>
        <ListChecks size={15} />
        {draft
          ? draft.prototype
            ? '시안 초안'
            : draft.criteria.length
              ? '기획 초안'
              : '영역 제안'
          : '완료 조건 · ' + rows.length}
      </header>
      {draft && (
        <>
          <b>{draft.title}</b>
          {slot && !slot.manual && (
            <p className="placementInfo">
              {slot.columns}열 목록 · {Math.ceil(slot.position / slot.columns)}번째 줄{' '}
              {1 + ((slot.position - 1) % slot.columns)}번째 칸
            </p>
          )}
          {draft.plan && <p>{draft.plan}</p>}
        </>
      )}
      {(draft?.criteria || rows).map((c, i) => (
        <div key={i}>
          {draft ? <span>{i + 1}</span> : <State mini id={c.id} />}
          {c.condition}
        </div>
      ))}
      {draft && <small>대화에서 위치를 조정하거나 캔버스에서 끌어 옮기세요.</small>}
    </section>
  )
}
const InlineReview = React.memo(function InlineReview({ changes, revisions, requested }) {
  return (
    <div className="chatDiff">
      {requested && <RequestedList requested={requested} />}
      {revisions?.length > 0 && <RevisionList revisions={revisions} />}
      {changes.map((c) => (
        <details open key={c.file}>
          <summary>{c.file}</summary>
          <pre>
            {createTwoFilesPatch(c.file, c.file, c.before || '', c.after, '', '', { context: 1 })
              .split('\n')
              .slice(4)
              .map((line, i) => (
                <span
                  key={i}
                  className={line.startsWith('+') ? 'added' : line.startsWith('-') ? 'removed' : ''}
                >
                  {line + '\n'}
                </span>
              ))}
          </pre>
        </details>
      ))}
    </div>
  )
})
function SavedPlan({ id }) {
  const { p } = useDesk()
  const note = p.screenPlans?.find((v) => v.id === id)
  if (!note) return null
  return (
    <details className="chatPending">
      <summary>저장한 기획 보기</summary>
      <div>{note.plan}</div>
    </details>
  )
}
// A title alone does not say how to settle a condition the run could not reach. Each row
// carries the way to check it and opens the condition, where it can be confirmed by hand.
function PendingList({ titles }) {
  const { p, pick, busy } = useDesk()
  return (
    <details className="chatPending">
      <summary>확인이 필요한 조건 {titles.length}개 보기</summary>
      {titles.map((title, i) => {
        const rows = p.features.filter((v) => v.title === title)
        const f = rows.length === 1 ? rows[0] : null
        const later = { verified: '이후 통과', failed: '이후 실패' }[f?.status]
        return f ? (
          <button key={i} disabled={!!busy} onClick={() => pick(f.screen, f.id, true)}>
            <span>
              {i + 1}. {title}
              {later && ' · ' + later}
            </span>
            {later
              ? f.proof?.note && <small>검사한 내용 · {f.proof.note}</small>
              : f.check && <small>확인 방법 · {f.check}</small>}
          </button>
        ) : (
          <div key={i}>
            {i + 1}. {title}
          </div>
        )
      })}
      <p>항목을 누르면 조건이 열려요. 직접 확인한 뒤 통과 또는 실패를 남길 수 있어요.</p>
    </details>
  )
}
const ChatHistory = React.memo(function ChatHistory({ history }) {
  return history.map(({ message: m }) => (
    <React.Fragment key={m.order}>
      {m.who === 'user' ? (
        <div className="bubble">
          {m.selection && <small>{m.selection}</small>}
          {m.text}
        </div>
      ) : (
        <Assistant name={m.who === 'error' ? '변경안 오류' : 'Aide'}>
          <Answer message={m} />
          {m.screenPlanId && <SavedPlan id={m.screenPlanId} />}
          {m.shown?.length > 0 && <ResultPictures shown={m.shown} />}
          {m.pending?.length > 0 && <PendingList titles={m.pending} />}
        </Assistant>
      )}
    </React.Fragment>
  ))
})
function Conversation() {
  const {
    f,
    p,
    s,
    selection: canvas,
    setSelection,
    drafts,
    setDrafts,
    caretAt,
    draftKey: key,
    modalOpen,
    auth,
    run,
    busy,
    job,
    fileChanges,
    diffKey,
    revisions,
    requested,
    applied,
    setMode,
    setTool,
    openImage,
  } = useDesk()
  const proposal = !f && s.chatDraft
  const related =
    f?.chatGroup && f.messages?.length ? p.features.filter((v) => v.chatGroup === f.chatGroup) : []
  const ref = useRef(),
    input = useRef(),
    text = drafts[key]?.text || ''
  const latestImage = s.images?.find((image) => image.thread === p.activeThread)
  const draft = drafts[key]
  // Elements named in the sentence, in the order they stand there.
  const picks = picksOf(draft).filter((m) => m.area.pic === s.pic?.src)
  const attachment = draft?.attachment
  const special =
    attachment &&
    attachment.pic === s.pic?.src &&
    (!attachment.draftId || attachment.draftId === s.chatDraft?.id)
      ? attachment
      : null
  // A draft region, a list slot or an open prototype is sent alone and shown above the box.
  const chip = canvas?.prototype ? canvas : special
  // Requests about one place (its image, its condition) use the first one named.
  const selection = chip || picks[0]?.area || null
  const layer = useRef()
  const showing = selection?.prototype && selection.prototype === f?.id && canPreview(f, s)
  const history = useMemo(() => projectConversation(p), [p])
  // How a text is handled belongs to that text: what was written to be kept is not sent to the AI
  // because another project or condition was looked at in between.
  const usual = !p.demo ? 'chat' : showing ? 'prototype' : 'ask'
  const offers = {
    chat: !p.demo,
    prototype: !!showing && !f?.chatGroup,
    ask: true,
    edit: !!f,
    // Without a condition there is no plan to write into. It waits for one, or for another choice.
    record: !!f || !!text.trim(),
  }
  const mode = offers[draft?.mode] ? draft.mode : usual
  const homeless = mode === 'record' && !f
  const choose = (mode) => setDrafts((prev) => ({ ...prev, [key]: { text: '', ...prev[key], mode } }))
  const previewOnly = selection?.collectionId && !selection.sourceBox
  // Taking an element out of the sentence also lets go of it on the canvas.
  const write = (next) => {
    if (canvas && picks.some((m) => m.area === canvas) && !picksOf(next).some((m) => m.area === canvas))
      setSelection(null)
    setDrafts((prev) => ({ ...prev, [key]: next }))
  }
  const set = (text) => write(edit(draft, text))
  const keep = (box) => (caretAt.current = { key, text: box.value, at: box.selectionStart })
  // An image is made for one place, so its request does not need that place named again.
  const worded =
    picks.length === 1
      ? segments({ ...draft, picks })
          .map((part) => (part.area ? '' : part.text))
          .join('')
          .replace(/\s+/g, ' ')
          .trim()
      : text
  const detach = () => {
    setDrafts((prev) => ({ ...prev, [key]: { text, picks: prev[key]?.picks, mode: prev[key]?.mode } }))
    if (selection === canvas || showing) setSelection(null)
  }
  useLayoutEffect(() => {
    const talk = ref.current
    if (talk) talk.scrollTop = talk.scrollHeight
  }, [history.length, busy, p.activeThread])
  useEffect(() => {
    // Nothing written yet: a new place starts with the usual way.
    setDrafts((prev) => {
      if (!prev[key]?.mode || prev[key].text?.trim()) return prev
      const { mode, ...rest } = prev[key]
      return { ...prev, [key]: rest }
    })
  }, [key, showing, selection?.section, selection?.row])
  async function send() {
    if (!text.trim() || busy || homeless) return
    const local = mode === 'chat' && reviewIntent(p, f, text)
    if (!local && mode !== 'record' && !auth.ready) {
      modalOpen('settings')
      return
    }
    const result =
      mode === 'record'
        ? await run('record', { text })
        : await run(
            'ai',
            {
              mode,
              diffKey,
              area: selection?.box,
              ...(!chip &&
                picks.length > 1 && {
                  areas: picks.map((m) => m.area.box),
                  selections: picks.map((m) => describe(m.area)),
                  mentions: picks.map((m) => mentionOf(m.area)),
                }),
              text,
              provider: auth.provider,
              model: auth.model,
              fast: auth.fast,
              feature: f?.id,
              version: f?.version,
              selection: selection ? describe(selection) : '',
            },
            local ? direct.doing : 'AI 작업 중',
          )
    if (result) {
      setDrafts((prev) => ({ ...prev, [key]: { mode: prev[key]?.mode } }))
      if (result.chatAction === 'image') openImage(selection, null, text)
      if (
        [
          'focus',
          'propose',
          'move',
          'plan',
          'register',
          'design',
          'implement',
          'applied',
          'reverted',
          'verify',
          'cancel',
        ].includes(result.chatAction)
      ) {
        const page = result.p.screens.find((v) => v.id === result.p.selected)
        const target = result.p.features.find((v) => v.id === result.p.focus) || page.chatDraft
        const preview = result.chatAction === 'design' && target?.prototype
        if (['propose', 'move', 'plan', 'register', 'design'].includes(result.chatAction))
          setTool('pointer')
        setMode(['applied', 'reverted', 'verify'].includes(result.chatAction) ? 'current' : 'goal')
        setSelection(preview ? destinationSelection(target) : null)
      }
      if (result.fileChanges && mode === 'edit') modalOpen('diff')
    }
  }
  // Pictures still waiting for an answer, from the message box one Tab away.
  const waitingFor = (x) => !x.answer && p.features.some((v) => v.id === x.id && v.version === x.version)
  const unanswered =
    history.map(({ message }) => message.shown?.filter(waitingFor).length || 0).findLast(Boolean) || 0
  const showResult = () => {
    const pictures = [...ref.current.querySelectorAll('.resultPictures')]
    pictures
      .findLast((el) => el.querySelector('.actions button'))
      .querySelector('.actions button')
      .focus()
  }
  // The request that moves a draft forward is easy to forget. The empty box shows it dimmed.
  // Tab writes it into the box, and it is sent only when the user presses Enter.
  // Conditions left waiting are offered again after a restart, when the applied change is no longer listed.
  const waiting = (v) => ['check', 'stale', 'unknown'].includes(v.status)
  // Any condition of the group stands for the whole request, also one that holds no messages.
  const members = f?.chatGroup ? p.features.filter((v) => v.chatGroup === f.chatGroup) : []
  const next =
    busy || mode !== 'chat' || p.demo || sessionFor(p, f)
      ? []
      : fileChanges
        ? ['변경안 적용하고 검증해 줘']
        : proposal
          ? proposal.prototype
            ? []
            : proposal.criteria?.length
              ? ['완료 조건을 등록하고 이대로 구현해 줘', '완료 조건만 등록해 줘']
              : ['여기 좋아. 기획과 완료 조건을 정리해 줘']
          : !applied && members.some((v) => unbuilt(v))
            ? ['이대로 구현해 줘']
            : members.some(waiting)
              ? ['미검증 조건을 다시 확인해 줘', '단위 테스트를 추가해 검증해 줘']
              : []
  // After the last suggestion Tab moves on as usual, so the keyboard never stays in the box.
  const offered = text ? next.indexOf(text) : -1
  const tabHint =
    !text && next.length ? '입력' : offered >= 0 && offered < next.length - 1 ? '다른 제안' : ''
  return (
    <>
      <div className="talk overflow" ref={ref}>
        {!history.length && !busy && p.demo && f === p.features[1] && f?.status === 'plan' ? (
          <Assistant>
            결제에 실패하면 주문서로 돌아가야 해요. 같은 주문으로 다시 결제하는 방법을 정해 볼까요?
          </Assistant>
        ) : (
          !history.length &&
          !busy &&
          (!f && p.automation && p.features.length > 0 ? (
            <Found />
          ) : (
            <div className="emptyThread">
              <span>무엇을 함께 만들까요?</span>
              {f ? (
                <p>
                  <b>{f.title}</b>
                  {f.condition}
                </p>
              ) : (
                <p>아직 주고받은 대화가 없어요. 아래 입력칸에 만들거나 고칠 내용을 적어 보세요.</p>
              )}
            </div>
          ))
        )}
        <ChatHistory history={history} />
        {!busy && (proposal || related.length > 0) && (
          <ChatSummary draft={proposal || undefined} rows={related} />
        )}
        {!busy && fileChanges && mode === 'chat' && (
          <InlineReview changes={fileChanges} revisions={revisions} requested={requested} />
        )}
        {fileChanges && (
          <button className="primary block" onClick={() => modalOpen('diff')}>
            변경안 검토 · 파일 {fileChanges.length}개
          </button>
        )}
        {!busy && !fileChanges && applied && (!f || applied.feature === f.id) && (
          <button className="quick" onClick={() => modalOpen('revert')}>
            <Undo2 />
            적용한 코드 되돌리기 · 파일 {applied.files.length}개
            <ChevronRight />
          </button>
        )}
        {p.demo && demoBase(p, f) && !busy && <DemoActions />}
        {showing && <PrototypeControls feature={f} />}
        {f?.layout && !related.length && visual(f) && !busy && !fileChanges && (
          <button
            className="quick planAction"
            onClick={() => {
              const request = showing
                ? '지금 보고 있는 시안대로 다음 조건과 연결 화면을 구현해 줘.\n' +
                  f.title +
                  '\n' +
                  f.condition
                : '선택한 영역에 ' + f.title + ' 기능을 구현해 줘. ' + f.condition
              write({ ...(text.trim() ? draft : edit(draft, request)), mode: 'edit' })
              input.current.focus()
            }}
          >
            <FileCode2 />이 영역 구현 요청
            <ChevronRight />
          </button>
        )}
        {selection?.tag === 'img' && !previewOnly && (
          <button
            className="quick editArt"
            disabled={!!busy}
            onClick={() => openImage(selection || canvas, null, worded)}
          >
            <ImagePlus />
            이미지 수정
            <ChevronRight />
          </button>
        )}
        {latestImage && (
          <button
            className="imageSnippet"
            onClick={() => openImage(null, latestImage)}
            disabled={!!busy}
          >
            <img alt="" src={latestImage.src} />
            <span>
              <b>{latestImage.appliedAt ? '저장된 이미지' : '이미지 시안'}</b>
              <small className="ell">{latestImage.prompt}</small>
            </span>
            <ChevronRight size={16} />
          </button>
        )}
        {job && ['ai', 'apply', 'demoEdit', 'demoCheck'].includes(job.op) && (
          <>
            {job.text && <div className="inFlight">{job.text}</div>}
            <div className="busy">
              <WorkStatus />
            </div>
          </>
        )}
      </div>
      <div className="composer">
        <div className="composeBox">
          {chip && (
            <div className="chiprow">
              <button className="anchor ell" title="선택한 영역" onClick={() => input.current.focus()}>
                <ScanLine size={13} />
                <span className="ell">{chip.label}</span>
              </button>

              {!showing && !previewOnly && (
                <IconBtn
                  label="이 영역에 완료 조건 추가"
                  icon={Plus}
                  size={14}
                  onClick={() =>
                    modalOpen('feature', {
                      box: chip.sourceBox || chip.box,
                      title: chip.label,
                    })
                  }
                />
              )}
              <IconBtn label="영역 선택 해제" icon={X} size={14} onClick={detach} />
            </div>
          )}
          <div className={'suggestBox' + (tabHint ? ' hinted' : '')}>
            {tabHint && (
              <span className="tabHint" id="chat-suggestion">
                <kbd>Tab</kbd> {tabHint}
              </span>
            )}
            {picks.length > 0 && job?.op !== 'ai' && (
              <div className="mentionLayer" aria-hidden="true" ref={layer}>
                {segments({ ...draft, picks }).map((part, n) =>
                  part.area ? <mark key={n}>{part.text}</mark> : <span key={n}>{part.text}</span>,
                )}
                {text.endsWith('\n') && ' '}
              </div>
            )}
            <textarea
              aria-label="메시지"
              aria-describedby={(tabHint ? 'chat-suggestion ' : '') + 'send-notice'}
              onScroll={(e) => layer.current && (layer.current.scrollTop = e.target.scrollTop)}
              ref={input}
              readOnly={!!busy}
              value={job?.op === 'ai' ? '' : text}
              rows={3}
              maxLength={maxText.message}
              placeholder={
                busy
                  ? '작업 중…'
                  : next.length
                    ? next[0]
                    : mode === 'chat'
                      ? sessionFor(p, f)
                        ? '모두 확인 후 통과, 실패 또는 취소를 입력하세요'
                        : fileChanges
                          ? '변경안을 검토하고 적용해줘'
                          : '기획부터 구현, 검증까지 요청하세요'
                      : mode === 'record'
                        ? '결정한 내용과 이유를 기록하세요'
                        : mode === 'prototype'
                          ? '선택한 시안을 어떻게 바꿀까요?'
                          : mode === 'edit'
                            ? '어떻게 구현할까요?'
                            : '선택한 영역에 대해 질문하세요'
              }
              onChange={(e) => {
                keep(e.target)
                set(e.target.value)
              }}
              onSelect={(e) => document.activeElement === e.target && keep(e.target)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  send()
                }
                const plain = !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey
                const box = e.target
                // Behind an element, one Backspace takes all of it out.
                if (
                  e.key === 'Backspace' &&
                  plain &&
                  !e.nativeEvent.isComposing &&
                  box.selectionStart === box.selectionEnd
                ) {
                  const cut = removeBefore({ ...draft, picks }, box.selectionStart)
                  if (cut) {
                    e.preventDefault()
                    write(cut.draft)
                    caretAt.current = { key, text: cut.draft.text, at: cut.caret }
                    requestAnimationFrame(() => box.setSelectionRange(cut.caret, cut.caret))
                  }
                }
                if (e.key === 'Tab' && plain && !e.nativeEvent.isComposing && tabHint) {
                  e.preventDefault()
                  set(next[offered + 1])
                }
              }}
            />
          </div>
          {!busy && fileChanges && (
            <button className="reviewJump" onClick={() => modalOpen('diff')}>
              변경안 검토 열기 <small>파일 {fileChanges.length}개</small>
            </button>
          )}
          {!busy && unanswered > 0 && (
            <button className="reviewJump" onClick={showResult}>
              결과 그림 확인 <small>{unanswered}개</small>
            </button>
          )}
          <div className="sendline">
            <div className="choice">
              {[
                ...(!p.demo ? [['chat', '자동']] : []),
                ...(showing && !f?.chatGroup ? [['prototype', '시안 수정']] : []),
                ['ask', '질문'],
                ['edit', '구현'],
                ['record', '기록'],
              ].map(([m, t]) => (
                <button
                  key={m}
                  disabled={!!busy || (!f && !['ask', 'chat'].includes(m))}
                  title={
                    m === 'chat'
                      ? '요청에 맞게 작업 선택'
                      : m === 'prototype'
                        ? '원본 파일을 유지하고 시안만 수정'
                        : m === 'edit'
                          ? '변경안 요청'
                          : m === 'record'
                            ? '기획에 결정 저장'
                            : 'AI에 질문'
                  }
                  aria-pressed={mode === m}
                  onClick={() => {
                    choose(m)
                    input.current.focus()
                  }}
                >
                  {t}
                </button>
              ))}
              {!chip && picks.length === 1 && (
                <IconBtn
                  label="이 영역에 완료 조건 추가"
                  icon={Plus}
                  size={14}
                  disabled={!!busy}
                  onClick={() =>
                    modalOpen('feature', { box: picks[0].area.box, title: picks[0].area.label })
                  }
                />
              )}
              {!showing && (
                <button
                  type="button"
                  className="artChoice"
                  title="이미지 생성 및 수정"
                  disabled={!!busy}
                  onClick={() => openImage(selection || canvas, null, worded)}
                >
                  이미지
                </button>
              )}
            </div>
            {busy.includes('AI') ? (
              <StopButton className="icon send" icon={Square} label="생성 중지" />
            ) : (
              <IconBtn
                label={mode === 'record' ? '기획에 저장' : '전송'}
                className="send"
                icon={mode === 'record' ? Check : ArrowUp}
                size={18}
                aria-describedby="send-notice"
                disabled={!text.trim() || !!busy || homeless}
                onClick={send}
              />
            )}
          </div>
        </div>
        <p className="sendNotice" id="send-notice" role="status">
          {homeless
            ? '기획에 저장하려면 완료 조건을 먼저 선택하세요. AI에 보내려면 자동이나 질문을 누르세요.'
            : mode === 'record'
              ? '기획에 저장 · 지금 AI에 보내지 않아요. 이후 AI 요청에 관련 기획이 포함될 수 있어요.'
              : 'AI로 보내면 구독 사용량이 발생할 수 있어요.' +
                (mode === 'chat' ? ' 자동일 때는 요청에 따라 AI를 쓸 수 있어요.' : '')}
        </p>
        <ChatModels local={mode === 'record'} />
      </div>
    </>
  )
}
function CodePlan({ element }) {
  const { s, run, busy, p } = useDesk()
  const [{ plan }, set, clear] = useKept([p.id, s.id, element.key].join('/'), { plan: '' })
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        const saved = await run(
          'recordElementPlan',
          { screen: s.id, key: element.key, plan },
          '요소 기획 저장 중',
        )
        if (saved?.p) clear()
      }}
    >
      <textarea
        aria-label="요소 변경 기획"
        placeholder="이 요소에서 바꾸고 싶은 점"
        rows={2}
        maxLength={maxText.plan}
        disabled={!!busy}
        value={plan}
        onChange={(e) => set({ plan: e.target.value })}
      />
      <button className="secondary" disabled={!!busy || !plan.trim()}>
        사용자 기획 저장
      </button>
    </form>
  )
}
function SourceControls() {
  const { p, s, f, modalOpen, codeElements = [], screenPlans = [] } = useDesk()
  const [{ query, key }, set] = useKept('source/' + p.id + '/' + s.id + '/' + (f?.id || ''), {
    query: '',
    key: f?.codeElement || '',
  })
  const found = codeElements.filter((e) =>
    [e.label, e.file, e.tag, e.guard].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  const el = found.find((e) => e.key === key)
  if (!codeElements.length) return <ScreenPlans />
  return (
    <>
      <details className="sourceControls" open={!s.pic}>
        <summary>코드 요소 {codeElements.length}개 · 실행 미확인</summary>
        <input
          type="search"
          aria-label="코드 요소 검색"
          placeholder="요소 이름이나 파일 검색"
          value={query}
          onChange={(e) => set({ query: e.target.value, key: '' })}
        />
        <div className="sourceChoices">
          {!found.length && <p>일치하는 요소가 없어요.</p>}
          {found.map((item) => {
            const count = screenPlans.filter((note) => note.elements.includes(item.key)).length
            return (
              <button
                type="button"
                key={item.key}
                aria-pressed={item === el}
                onClick={() => set({ key: item === el ? '' : item.key })}
              >
                <span>
                  {item.label} {count > 0 && <b>· {count}건</b>}
                </span>
                <small>
                  {item.tag} · {item.file.split('/').pop()} {item.line}행
                </small>
              </button>
            )
          })}
        </div>
        {el && (
          <>
            <div className="sourcePath">
              <button
                className="text"
                onClick={() => modalOpen('source', { file: el.file, line: el.line })}
              >
                {el.file} {el.line}행
              </button>
              {el.event && ' · ' + el.event}
              {el.guard && ' · 조건 ' + el.guard}
            </div>
            {p.features
              .filter((feature) => feature.codeElement === el.key)
              .map((feature) => (
                <div className="screenPlans" key={feature.id}>
                  <h4>연결된 완료 조건 · {feature.title}</h4>
                  <p>{feature.condition}</p>
                </div>
              ))}
            <ScreenPlans source={el} />
            <CodePlan element={el} />
          </>
        )}
      </details>
      {!el && <ScreenPlans />}
    </>
  )
}
function ScreenPlans({ area, source }) {
  const { screenPlans = [], s, codeElements = [] } = useDesk()
  const node = s.pic?.nodes?.[area?.index]
  const byName = node && s.pic.nodes.filter((n) => n.label === node.label).length === 1
  const byId = node?.key?.startsWith('#') && s.pic.nodes.filter((n) => n.key === node.key).length === 1
  const candidates = node ? codeElements.filter((e) => byId && e.selector === node.key) : []
  const named = byName ? codeElements.filter((e) => e.label === node.label) : []
  const controls = candidates.length ? candidates : named
  const target = source || (controls.length === 1 && controls[0])
  const matches = (v) =>
    (target && v.elements.includes(target.key)) ||
    (byName && v.elements.includes(node.label)) ||
    (byId && v.elements.includes(node.key))
  const related = screenPlans.filter(matches)
  const others = screenPlans.filter((v) => !matches(v))
  if (source && !related.length) return <p>이 요소에 연결된 기획이나 정책이 없어요.</p>
  if (!screenPlans.length) return null
  return (
    <section className="screenPlans" aria-label="화면 기획">
      {related.map((note) => (
        <article key={note.id || note.file + note.title}>
          <h4>{note.title}</h4>
          <p>{note.plan}</p>
          <PolicySource note={note} />
        </article>
      ))}
      {!!others.length && (
        <details
          open={
            (!source && !area) ||
            (!source && !related.length && others.length === 1 && !others[0].elements.length)
          }
        >
          <summary>
            {s.title} 화면의 {related.length ? '다른 ' : ''}기획 {others.length}건
          </summary>
          {others.map((note) => (
            <article key={note.id || note.file + note.title}>
              <h4>{note.title}</h4>
              <p>{note.plan}</p>
              <PolicySource note={note} />
            </article>
          ))}
        </details>
      )}
    </section>
  )
}
function HeldTest({ f }) {
  const { run, busy, p } = useDesk()
  const held = f.previousTest
  if (!held) return null
  return (
    <section className="heldTest" aria-label="연결이 풀린 자동 검사">
      <b>조건이 바뀌어 자동 검사 연결이 풀렸어요</b>
      <p>
        {held.condition} → {f.condition}
      </p>
      <p>
        기존 검사: <span>{held.note}</span>
      </p>
      <small>이 검사로 바뀐 조건도 확인할 수 있으면 다시 연결하세요.</small>
      <button
        className="secondary"
        disabled={!!busy || p.offline}
        onClick={() => run('relinkTest', { id: f.id, version: f.version }, '조건 다시 검사 중')}
      >
        <RotateCw size={14} />
        다시 연결하고 검사
      </button>
    </section>
  )
}
function Plan() {
  const { p, f, s, selection, modalOpen, run, codeElements = [] } = useDesk()
  const selected = selection?.box && selection.pic === s.pic?.src
  const left = f ? [f.status, ...(f.issues || [])].filter((k) => phases.includes(k)) : []
  const inspect = selected && (selection.collectionId || s.pic?.nodes[selection.index])
  return (
    <div className="pad overflow" key={selection?.key + ':' + selection?.box}>
      {selected ? <ScreenPlans area={selection} /> : <SourceControls key={s.id} />}
      {selected && !inspect && (
        <div className="traceBox">
          <b>선택 영역</b>{' '}
          {selection.box
            .map((n, i) => Math.round(n * (i % 2 ? s.pic?.h || s.h : s.pic?.w || s.w)))
            .map((n, i) => ['X ', 'Y ', '너비 ', '높이 '][i] + n + 'px')
            .join(' · ')}
        </div>
      )}
      {inspect && (
        <Interaction
          key={selection.pic + '-' + (selection.index ?? selection.box) + '-' + selection.touchPoint}
        />
      )}
      {!f && !selected && !s.chatDraft && !p.features.length && !codeElements.length && (
        <Nothing label="완료 조건 추가" act={() => modalOpen('feature')} disabled={p.offline}>
          기획을 볼 완료 조건이 아직 없어요. 조건을 추가하거나 캔버스에서 요소를 선택하면 위치와 동작을
          볼 수 있어요.
        </Nothing>
      )}
      {!f && (selected || s.chatDraft || !!p.features.length) && (
        <>
          {(!selected || selection.draftId) && s.chatDraft && (
            <ChatSummary draft={s.chatDraft} rows={[]} />
          )}
          {!selected && !s.chatDraft && !codeElements.length && (
            <p>
              선택한 완료 조건이 없어요. 왼쪽 목록에서 조건을 고르거나 캔버스에서 요소를 선택하면 기획과
              동작을 볼 수 있어요.
            </p>
          )}
          {(!selection?.collectionId || selection.sourceBox) && (
            <button
              className="quick"
              onClick={() =>
                modalOpen(
                  'feature',
                  selected ? { box: selection.sourceBox || selection.box, title: selection.label } : {},
                )
              }
            >
              <Plus />
              {selected ? '이 영역에 완료 조건 추가' : '완료 조건 추가'}
            </button>
          )}
        </>
      )}
      {f && (
        <>
          <h4>완료 조건</h4>
          <PlanSource f={f} />
          <p>{f.condition}</p>
          <EvidenceSummary />
          <StageProgress key={f.id + '-' + f.version} />
          {left.length > 0 && (
            <>
              <h4>남은 작업</h4>
              <div className="issueList">
                {left.map((step) => (
                  <Step key={step} step={step} />
                ))}
              </div>
            </>
          )}
          <h4>기획과 결정</h4>
          <p>{f.plan || '아직 정한 내용이 없어요. 대화의 기록 모드로 결정을 남기세요.'}</p>
          <HeldTest f={f} />
          <h4>확인 방법</h4>
          <p>{f.check || '확인할 동작과 예상 결과를 정해 주세요.'}</p>
          <h4>연결한 화면</h4>
          {p.screens
            .filter((x) => x.id === f.screen || f.links?.some((a) => a.screen === x.id))
            .map((x) => (
              <div className="linked" key={x.id}>
                <button className="text" onClick={() => run('select', { screen: x.id, focus: f.id })}>
                  {x.title} · {x.url}
                </button>
                {x.id !== f.screen && (
                  <IconBtn
                    icon={X}
                    label="화면 연결 해제"
                    onClick={() => run('unlink', { screen: x.id })}
                  />
                )}
              </div>
            ))}
          {!demoBase(p, f) && (
            <>
              <button className="quick" onClick={() => modalOpen('feature', { edit: true })}>
                <Pencil />
                기획·연결 수정
                <ChevronRight />
              </button>
              <button className="text danger" onClick={() => modalOpen('archive')}>
                이번 목표에서 제외
              </button>
            </>
          )}
        </>
      )}{' '}
    </div>
  )
}
function Evidence() {
  const { p, f, modalOpen, run, pick, busy, setMode, setSelection, setTab, focusMessage, report } =
    useDesk()
  const next = p.features.find((q) => q.status !== 'verified')
  const pending = exampleUnmade(p, f)
  const earlier = f?.portableResult
  return (
    <div className="pad overflow verification" key={f?.id}>
      {!report.total && (
        <Nothing label="완료 조건 추가" act={() => modalOpen('feature')} disabled={p.offline}>
          검증할 완료 조건이 아직 없어요. 조건을 추가하면 통과와 실패를 여기에서 확인할 수 있어요.
        </Nothing>
      )}
      {p.automation && report.total > 0 && !reviewKind(f) && <AutomaticResults />}
      {f && (
        <>
          {reviewKind(f) && !p.demo && (
            <ReviewDetail
              start={async () => {
                if (
                  await run(
                    'ai',
                    { mode: 'chat', feature: f.id, version: f.version, text: '이 기능 확인하자' },
                    direct.doing,
                  )
                ) {
                  setMode('current')
                  setSelection(null)
                  setTab('chat')
                  focusMessage()
                }
              }}
            />
          )}
          <EvidenceSummary />
          <h4>마지막 확인</h4>
          {f.proof ? (
            <>
              <p>
                {displayProvider(f.proof.method)} · v{f.proof.version}
                <br />
                {stamp(f.proof.at)}
              </p>
              <p>{f.proof.note}</p>
            </>
          ) : earlier ? (
            <div className="earlierResult">
              <p>
                <b>이전 결과 · {earlier.pass ? '통과' : '실패'}</b> · v{earlier.version}
                <br />
                {stamp(earlier.at)}
              </p>
              <p>
                이전 결과는 다시 검증한 뒤 검증률에 반영해요. 대화에서 검증을 요청하거나 직접 확인한
                결과를 기록하세요.
              </p>
              <button className="quick" onClick={() => setTab('versions')}>
                <History />
                버전에서 이력 보기
                <ChevronRight />
              </button>
            </div>
          ) : (
            <p>
              {pending
                ? '아직 검사하지 않았어요. 대화에서 재시도 방식을 고르고 버튼을 구현한 뒤 검증하세요.'
                : demoBase(p, f)
                  ? '아직 검사하지 않았어요. 아래 버튼으로 이 조건을 검증하세요.'
                  : '이 조건의 실행 결과가 없어요. 대화에서 검증을 요청하거나 직접 확인한 결과를 기록하세요.'}
            </p>
          )}
          {!demoBase(p, f) && (
            <button className="quick" onClick={() => modalOpen('proof')}>
              <CheckCheck />
              직접 확인 기록
              <ChevronRight />
            </button>
          )}
          {demoBase(p, f) && (
            <button
              className="quick"
              disabled={pending}
              onClick={() => run('demoCheck', {}, f.title + ' 검증 중')}
            >
              <Play />
              {f.title} {f.proof ? '다시 검증' : '검증하기'}
              <ChevronRight />
            </button>
          )}
          <h4>연결한 코드 · {f.files.length}</h4>
          {f.files.map((k) => (
            <button
              className="fileline"
              key={k}
              disabled={!p.scan.files[k] || p.scan.files[k].type === 'asset'}
              onClick={() => modalOpen('source', { file: k })}
            >
              <FileCode2 size={14} />
              {k}
              {!p.scan.files[k] && ' · 찾지 못함'}
            </button>
          ))}
          {!f.files.length && (
            <p>
              {Object.keys(p.scan.files).length
                ? '직접 연결한 파일이 없어 화면 소스 또는 전체 분석 파일을 기준으로 다시 확인합니다.'
                : '분석 파일이 없어요. 소스를 추가하고 변경 사항을 분석하거나 직접 확인한 결과를 기록하세요.'}
            </p>
          )}
          {!!f.files.length && <p className="hint">연결된 파일이 바뀌면 이 조건을 다시 확인합니다.</p>}
          {f.status === 'verified' && next && (
            <button className="quick" onClick={() => pick(next.screen, next.id, true)}>
              <ArrowRight />
              다음 · {next.title}
              <ChevronRight />
            </button>
          )}
        </>
      )}
      {!report.total ? null : p.automation ? (
        reviewKind(f) && <AutomaticResults />
      ) : (
        <>
          <h4>프로젝트 검증</h4>
          <p>
            <Tally />
          </p>
          <ReviewList />
          <button
            className="quick"
            disabled={!!busy}
            onClick={() => modalOpen('ledger', { metric: 'verified' })}
          >
            <ShieldCheck size={15} />
            판단 근거 보기
            <ChevronRight />
          </button>
        </>
      )}
    </div>
  )
}
function Versions() {
  const { f, modalOpen } = useDesk()
  return (
    <div className="pad overflow">
      {f.history.map((h) => (
        <div className="version" key={h.id}>
          <small>
            v{h.version} · {stamp(h.at)}
          </small>
          <strong>{displayHistory(h.label)}</strong>
          {(h.note || h.result) && <p>{h.note || h.result.note}</p>}
          {h.files && <p>{h.files.join(', ')}</p>}
          {h.before?.startsWith('sf-shot:') && h.after?.startsWith('sf-shot:') && (
            <button className="quick" onClick={() => modalOpen('version', { h })}>
              <History />
              변경 전후 비교
              <ChevronRight />
            </button>
          )}
        </div>
      ))}
    </div>
  )
}
function chatPhase(job, progress) {
  if (job.op !== 'ai' || !['chat', 'ask', 'edit', 'prototype'].includes(job.mode)) return 'idle'
  if (!progress) return 'request'
  if (checkingWork(job, progress) || progress.includes('결과')) return 'checking'
  if (['edit', 'prototype'].includes(job.mode) || /저장|적용/.test(progress)) return 'writing'
  return 'thinking'
}

function ChatJelly() {
  const { job, progress, busy, stopping, error, chatAction, p } = useDesk()
  const [phase, setPhase] = useState('idle')
  useLayoutEffect(() => {
    if (stopping || error || busy === direct.doing) setPhase('idle')
    else if (job) setPhase(chatPhase(job, progress))
    else if (phase !== 'idle' && phase !== 'done') {
      // A proposal error can arrive as a message in an otherwise successful response.
      const failed = chatAction === 'cancel' || projectConversation(p).at(-1)?.message.who === 'error'
      setPhase(failed ? 'idle' : 'done')
    }
  }, [job, progress, busy, stopping, error, chatAction, p, phase])
  useEffect(() => {
    if (phase !== 'done') return
    const timer = setTimeout(() => setPhase('idle'), 1450)
    return () => clearTimeout(timer)
  }, [phase])
  return <AideJelly phase={phase} />
}

export function Inspector() {
  const { p, s, f, tab, setTab, modalOpen, busy, changeThread, selection, inspectArea } = useDesk()
  const thread = p.threads.find((t) => t.id === p.activeThread)
  const title =
    tab === 'chat'
      ? thread.title
      : tab === 'plan' && selection?.label
        ? selection.label
        : f?.title || (tab === 'proof' ? '프로젝트 검증' : s.title)
  return (
    <aside className="inspector">
      <div className="tabs">
        {tabs.map(([k, t, Icon]) => (
          <button
            key={k}
            aria-pressed={tab === k || (tab === 'image' && k === 'chat')}
            disabled={!!busy}
            onClick={() =>
              k !== 'chat' && selection?.frameKind ? inspectArea(selection, k) : setTab(k)
            }
          >
            <Icon size={14} />
            {t}
          </button>
        ))}
      </div>
      {tab !== 'image' && (
        <div className="topic">
          {tab === 'chat' && <ChatJelly key={p.activeThread} />}
          <div className="topicName">
            <h3 title={title} aria-label={title}>
              <Name>{title}</Name>
            </h3>
            {tab === 'chat' && f && (
              <small className="ell" title={f.condition}>
                완료 조건 · {f.title}
              </small>
            )}
          </div>
          {tab === 'chat' ? (
            <IconBtn
              className="newThread"
              label="새 대화"
              icon={Plus}
              disabled={!!busy}
              onClick={() => changeThread('new')}
            />
          ) : (
            <>
              {f && (
                <button className="versionLink" onClick={() => setTab('versions')} title="버전 이력">
                  v{f.version}
                </button>
              )}
              {f ? (
                <State id={f.id} />
              ) : (
                <IconBtn
                  label="이 화면에 완료 조건 추가"
                  icon={Plus}
                  onClick={() => modalOpen('feature')}
                />
              )}
            </>
          )}
        </div>
      )}
      {tab === 'image' ? (
        <ImagePanel />
      ) : tab === 'chat' ? (
        <Conversation key={p.activeThread} />
      ) : tab === 'plan' ? (
        <Plan />
      ) : tab === 'versions' ? (
        f ? (
          <Versions />
        ) : (
          <div className="pad">
            {p.features.length ? (
              <p>왼쪽 목록에서 완료 조건을 선택하면 버전별 변경 내용을 볼 수 있어요.</p>
            ) : (
              <Nothing label="완료 조건 추가" act={() => modalOpen('feature')} disabled={p.offline}>
                변경 이력을 볼 완료 조건이 아직 없어요.
              </Nothing>
            )}
          </div>
        )
      ) : (
        <Evidence />
      )}
    </aside>
  )
}
