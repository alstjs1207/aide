import React, { useState, useRef, useEffect } from 'react'
import { maxText } from '../desktop/limits.mjs'
import {
  ArrowLeft,
  ArrowUp,
  Check,
  ImagePlus,
  Scan,
  Maximize2,
  Sparkles,
  Square,
  X,
  RotateCcw,
  ChevronRight,
  Eye,
  EyeOff,
  Download,
  MousePointer2,
  History,
  Image as ImageIcon,
} from 'lucide-react'
import { WorkStatus } from './Work'
import { useDesk, IconBtn, StopButton, Dialog, pos, stamp } from './ui'

function InspectImage({ src, region, select, close, previous }) {
  const [drag, setDrag] = useState(null)
  const [before, setBefore] = useState(false)
  const start = useRef()
  function point(e) {
    const r = e.currentTarget.getBoundingClientRect()
    return [
      Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    ]
  }
  function rect(e) {
    const [x, y] = point(e),
      [a, b] = start.current
    return [Math.min(x, a), Math.min(y, b), Math.abs(a - x), Math.abs(b - y)]
  }
  return (
    <Dialog wide title="이미지 확인 및 부분 선택" close={close}>
      <div className="artReview overflow">
        <div className="artStage">
          <div
            className="artSelect"
            onPointerDown={(e) => {
              if (before || e.button !== 0) return
              e.currentTarget.setPointerCapture(e.pointerId)
              start.current = point(e)
              setDrag(null)
            }}
            onPointerMove={(e) => {
              if (start.current) setDrag(rect(e))
            }}
            onPointerCancel={() => {
              setDrag(null)
              start.current = null
            }}
            onPointerUp={(e) => {
              if (!start.current) return
              const [a, b] = start.current
              let box = rect(e)
              if (box[2] < 0.015 || box[3] < 0.015)
                box = [
                  Math.max(0, Math.min(0.8, a - 0.1)),
                  Math.max(0, Math.min(0.8, b - 0.1)),
                  0.2,
                  0.2,
                ]
              select(box)
              start.current = null
              setDrag(null)
            }}
          >
            <img
              src={before ? previous : src}
              draggable="false"
              alt={before ? '수정 전' : '수정할 이미지'}
            />
            {!before && (drag || region) && <span className="artBox" style={pos(drag || region)} />}
          </div>
        </div>
        <div className="reviewHelp">
          <span>
            <MousePointer2 size={15} />
            {before
              ? '수정 전 이미지입니다.'
              : '클릭하거나 대상을 여유 있게 감싸도록 드래그하세요. 선택 밖은 유지됩니다.'}
          </span>
          {previous && (
            <button className="text" onClick={() => setBefore(!before)}>
              {before ? '결과 보기' : '수정 전 보기'}
            </button>
          )}
        </div>
        <div className="artFooter">
          {region && (
            <button
              className="secondary"
              onClick={() => {
                select(null)
                setBefore(false)
              }}
            >
              부분 선택 해제
            </button>
          )}
          <button className="primary" onClick={close}>
            {region ? '선택한 부분 수정' : '확인'}
          </button>
        </div>
      </div>
    </Dialog>
  )
}

const modeName = {
  replace: '이미지 교체',
  insert: '안쪽 맨 앞에 추가',
  place: '지정 위치에 배치',
  file: '이미지 파일로 저장',
}
export function ImagePanel() {
  const {
    s,
    studio,
    setStudio,
    auth,
    run,
    openImage,
    setTab,
    notify,
    tool,
    setTool,
    busy,
    navigate,
    setSelection,
    fail,
  } = useDesk()
  const { id, target, region, fresh, draft, preview } = studio
  const item = s.images?.find((i) => i.id === id)
  const pending = item && !item.appliedAt
  const reference = !fresh && (item || target.original)
  const visible = item || target.original
  const input = useRef(null),
    scroll = useRef()
  const review = studio.review
  const setReview = (value) => setStudio((prev) => ({ ...prev, review: value }))
  const ready = auth.provider === 'codex' && auth.ready
  const update = (next) => setStudio((prev) => ({ ...prev, ...next }))
  const only = target.mode === 'file' || item?.unlinked
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0
    if (ready) input.current?.focus()
  }, [id, target.token, ready])
  const back = () => {
    setTab('chat')
    setTool('pointer')
    fail('')
  }
  async function send() {
    if (!ready || !draft?.trim() || busy) return
    setTool('pointer')
    const r = await run(
      'imageCreate',
      {
        text: draft,
        anchor: target.anchor,
        token: target.token,
        region,
        from: reference && item ? item.id : undefined,
        fresh: !!fresh,
      },
      reference ? 'AI 이미지 수정 중' : 'AI 이미지 생성 중',
    )
    if (r?.image)
      update({
        id: r.image.id,
        draft: '',
        fresh: false,
        region: null,
        preview: true,
        target: r.image.target,
      })
  }
  async function apply(fileOnly) {
    const r = await run('imageApply', { id: item.id, fileOnly }, '이미지 저장 중')
    if (!r) return
    setSelection(null)
    const screen = r.p.screens.find((m) => m.id === s.id)
    await openImage(null, r.image, '', screen)
    notify(
      fileOnly
        ? '프로젝트에 PNG를 저장했어요.'
        : r.visible
          ? '이미지를 적용하고 화면을 갱신했어요.'
          : '파일에 적용했어요. 현재 화면을 새로고침해 확인하세요.',
    )
  }
  async function discard() {
    if (await run('imageDiscard', { id: item.id }))
      update({ id: null, region: null, preview: true, fresh: false })
  }
  return (
    <>
      <div className="artHead">
        <IconBtn icon={ArrowLeft} label="대화로 돌아가기" onClick={back} disabled={!!busy} />
        <h3>이미지</h3>
        <span className="artTag">
          <Sparkles size={13} />
          OpenAI
        </span>
      </div>
      <div className="artBody overflow" ref={scroll}>
        <div className="artTarget">
          <div>
            <Scan size={15} />
            <b className="ell">{target.label}</b>
          </div>
          {s.pic && (
            <button
              className="text"
              disabled={!!busy}
              onClick={() => setTool(tool === 'imageBox' ? 'pointer' : 'imageBox')}
            >
              {tool === 'imageBox' ? '취소' : '위치 지정'}
            </button>
          )}
        </div>
        <p className="artCaption">
          {tool === 'imageBox'
            ? '캔버스에서 이미지를 넣을 위치를 드래그하세요.'
            : only
              ? '연결할 코드를 특정할 수 없어 PNG 파일만 저장합니다.'
              : modeName[target.mode] + ' · ' + target.file}
        </p>
        {visible ? (
          <div className="artCard">
            <button
              type="button"
              className="artPhoto"
              aria-label="이미지 확대 및 부분 선택"
              disabled={!!busy}
              onClick={() => setReview(true)}
            >
              <span className="artImageWrap">
                <img src={visible.src} draggable="false" alt="이미지 미리보기" />
                {region && <span className="artBox" style={pos(region)} />}
              </span>
              <span className="artZoom">
                <Maximize2 size={15} />
              </span>
              <span className="artStatus">
                {pending ? '적용 전' : item?.linked ? '적용됨' : item ? '저장됨' : '원본'}
              </span>
            </button>
            <div className="artMeta">
              <small>
                {visible.width} × {visible.height} · PNG
              </small>
              <button className="text" disabled={!!busy} onClick={() => setReview(true)}>
                <Scan size={13} />
                부분 선택
              </button>
            </div>
          </div>
        ) : (
          <div className="artIntro">
            <span>
              <ImagePlus size={30} />
            </span>
            <b>어떤 이미지를 만들까요?</b>
            <p>
              용도와 원하는 느낌을 적어 주세요.
              <br />
              결과를 보고 적용할 수 있어요.
            </p>
          </div>
        )}
        {pending && (
          <>
            <div className="artActions">
              <button className="primary" disabled={!!busy} onClick={() => apply(!!only)}>
                <Check size={15} />
                {only ? 'PNG 저장' : '이미지 적용'}
              </button>
              {['place', 'replace'].includes(target.mode) && (
                <IconBtn
                  icon={preview ? Eye : EyeOff}
                  label={preview ? '캔버스 시안 숨기기' : '캔버스 시안 보기'}
                  onClick={() => update({ preview: !preview })}
                />
              )}
              <IconBtn icon={X} label="시안 버리기" disabled={!!busy} onClick={discard} />
            </div>
            <details className="artDetails">
              <summary>{only ? '저장 경로 확인' : '파일과 변경 내용 확인'}</summary>
              <p>{item.asset}</p>
              {item.code && (
                <>
                  <b>{target.file}</b>
                  {target.previous && <del>{target.previous}</del>}
                  <code>{item.code}</code>
                </>
              )}
              {!only && (
                <button className="text" disabled={!!busy} onClick={() => apply(true)}>
                  <Download size={13} />
                  PNG 파일만 저장
                </button>
              )}
            </details>
          </>
        )}
        {item?.appliedAt && (
          <div className="artSaved">
            <Check size={14} />
            <span>{item.asset}</span>
          </div>
        )}
        {item && <p className="artPrompt">{item.prompt}</p>}
        {item?.redacted && (
          <p className="artCaption artNote" role="status">
            비밀번호나 키로 보이는 값은 [비공개]로 바꿔 AI에 보냈어요.
          </p>
        )}
        {!item && (
          <p className="artCaption artNote">
            캔버스에서 다른 요소를 선택해 대상을 바꿀 수 있어요. 원본 파일은 보존합니다.
          </p>
        )}
        {!!s.images?.length && (
          <section className="artGallery">
            <div>
              <History size={14} />이 화면의 이미지 <small>{s.images.length}</small>
            </div>
            <div className="artStrip">
              {s.images.map((i, n) => (
                <button
                  key={i.id}
                  title={stamp(i.at) + ' · ' + i.prompt}
                  disabled={!!busy}
                  aria-pressed={i.id === id}
                  aria-label={'이미지 기록 ' + (n + 1)}
                  onClick={() => openImage(null, i)}
                >
                  <img src={i.src} alt="" />
                  {i.appliedAt && <Check size={12} />}
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
      <div className="artCompose composer">
        {busy ? (
          <div className="artBusy">
            <WorkStatus compact />
            {busy.includes('AI') && (
              <StopButton className="icon" icon={Square} label="이미지 생성 중지" />
            )}
          </div>
        ) : !ready ? (
          <button className="quick" onClick={() => navigate('settings')}>
            <ImageIcon size={16} />
            설정에서 OpenAI {auth.provider === 'codex' ? '연결' : '선택'}
            <ChevronRight size={15} />
          </button>
        ) : (
          <>
            <div className="composeBox">
              <div className="artMode">
                <span>
                  <Sparkles size={13} />
                  {region ? '부분 수정' : reference ? '이미지 수정' : '새 이미지'}
                </span>
                {region ? (
                  <button onClick={() => update({ region: null })}>선택 해제</button>
                ) : (
                  visible && (
                    <button onClick={() => update({ fresh: !fresh })}>
                      <RotateCcw size={12} />
                      {fresh ? '수정 모드' : '새로 만들기'}
                    </button>
                  )
                )}
              </div>
              <textarea
                ref={input}
                aria-label="이미지 요청"
                placeholder={
                  region
                    ? '선택한 부분을 어떻게 바꿀까요?'
                    : reference
                      ? '바꿀 부분과 유지할 부분을 알려 주세요'
                      : '예) 연보라색 헤드폰을 3D 일러스트로 그려줘'
                }
                rows={2}
                maxLength={maxText.imageRequest}
                value={draft || ''}
                onChange={(e) => update({ draft: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    send()
                  }
                }}
              />
              <div className="artSend">
                <small>{reference ? '이 이미지와 요청을 OpenAI에 전송' : '요청을 OpenAI에 전송'}</small>
                <IconBtn
                  className="send"
                  icon={ArrowUp}
                  label={reference ? '이미지 수정 요청' : '이미지 생성 요청'}
                  size={18}
                  disabled={!draft?.trim()}
                  onClick={send}
                />
              </div>
            </div>
            <small className="artCost">이미지 생성과 수정에 OpenAI 사용량이 발생합니다.</small>
          </>
        )}
      </div>
      {review && visible && (
        <InspectImage
          src={visible.src}
          region={region}
          previous={item?.reference}
          select={(r) => update({ region: r, fresh: false })}
          close={() => {
            setReview(false)
            requestAnimationFrame(() => input.current?.focus())
          }}
        />
      )}
    </>
  )
}
