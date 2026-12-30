import React, { useState } from 'react'
import { Check, X } from 'lucide-react'
import { Dialog, useDesk } from './ui'

function Picture({ image, name, title, open }) {
  return (
    <figure>
      <button onClick={() => open({ image, name })} aria-label={`${title} · ${name} 그림 크게 보기`}>
        <img src={image.src} width={image.width} height={image.height} alt={`${title} · ${name}`} />
      </button>
      <figcaption>{name}</figcaption>
    </figure>
  )
}
// What a change made, drawn by the project's own code, with the answer given in the same place.
export function ResultPictures({ shown }) {
  const { p, run, busy, pick } = useDesk()
  const [large, open] = useState(null)
  // Conditions seen in the same picture stand below it, each with its own answer.
  const groups = [...new Map(shown.map((x) => [x.after.src, x])).keys()].map((src) =>
    shown.filter((x) => x.after.src === src),
  )
  return (
    <section className="resultPictures" aria-label="결과 그림">
      <h4>결과 그림 {groups.length}개</h4>
      {groups.map((items) => (
        <article key={items[0].after.src}>
          <div className="pictures">
            {items[0].before && !items[0].same && (
              <Picture image={items[0].before} name="적용 전" title={items[0].title} open={open} />
            )}
            <Picture image={items[0].after} name="적용 후" title={items[0].title} open={open} />
          </div>
          {items[0].same && <p>적용 전과 그림이 같아요. 요청한 내용이 바뀌었는지 살펴봐 주세요.</p>}
          {items.map((x) => {
            const f = p.features.find((v) => v.id === x.id)
            const answer = (pass) =>
              run(
                'confirmPicture',
                { id: x.id, src: x.after.src, pass },
                pass ? '통과로 기록하고 있어요' : '실패로 기록하고 있어요',
              )
            const moved = f && f.version !== x.version
            return (
              <div className="judged" key={x.id} role="group" aria-label={x.title}>
                <b>{x.title}</b>
                <p>{x.condition}</p>
                {x.checked && <p>자동으로 확인한 내용 · {x.checked}</p>}
                {x.rest.length > 0 && <p>그림에서 확인할 내용 · {x.rest.join(', ')}</p>}
                {x.answer ? (
                  <button
                    className="answered"
                    disabled={!!busy || !f}
                    onClick={() => pick(f.screen, f.id, true)}
                  >
                    {x.answer === 'pass' ? '통과로 기록했어요' : '실패로 기록했어요'} · 조건 보기
                  </button>
                ) : !f || moved ? (
                  <p>완료 조건이 바뀌었어요. 다시 검증하면 새 그림을 보여 드려요.</p>
                ) : (
                  <div className="actions">
                    <button className="secondary" disabled={!!busy} onClick={() => answer(true)}>
                      <Check size={14} />
                      통과로 기록
                    </button>
                    <button className="secondary" disabled={!!busy} onClick={() => answer(false)}>
                      <X size={14} />
                      실패로 기록
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </article>
      ))}
      {large && (
        <Dialog wide title={'결과 그림 · ' + large.name} close={() => open(null)}>
          <img className="largePicture" src={large.image.src} alt={large.name} />
        </Dialog>
      )}
    </section>
  )
}
