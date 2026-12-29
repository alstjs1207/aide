import React from 'react'
import { ListChecks, MapPin } from 'lucide-react'
import { useDesk, State } from './ui'
import { findPlaces, trailOf } from '../desktop/place-targets.mjs'

const quoted = /^(‘’|“”|''|""|「」)$/

// Words of an answer that lead to the place they name. A place that is gone reads as plain text.
function Place({ to, children }) {
  const { p, busy, goPlace } = useDesk()
  const trail = trailOf(p, to)
  if (!trail) return children
  return (
    <button
      type="button"
      className="place"
      title={trail + ' 위치로 이동'}
      disabled={!!busy}
      onClick={() => goPlace(to)}
    >
      <MapPin size={12} aria-hidden="true" />
      {children}
    </button>
  )
}
export function PlaceList({ ids, title }) {
  const { p, busy, goPlace } = useDesk()
  const rows = ids.map((id) => p.features.find((f) => f.id === id)).filter(Boolean)
  if (!rows.length) return null
  return (
    <details className="chatPending placeList" open={rows.length <= 6}>
      <summary>{title || '관련 완료 조건 ' + rows.length + '개'}</summary>
      {rows.map((f) => (
        <button
          type="button"
          key={f.id}
          disabled={!!busy}
          title={trailOf(p, { kind: 'condition', id: f.id }) + ' 위치로 이동'}
          onClick={() => goPlace({ kind: 'condition', id: f.id })}
        >
          <span>
            <State status={f.status} mini />
            {f.title}
          </span>
        </button>
      ))}
    </details>
  )
}
export function Answer({ message: m }) {
  const { p } = useDesk()
  // Answers saved before links existed are read the same way. Removing a condition shifts the
  // numbers they mention, so numbers are only trusted while none has been removed.
  const places = m.places || (m.who === 'ai' && !p.archived?.length ? findPlaces(p, m.text) : [])
  const parts = []
  let at = 0
  for (let { start, end, to } of places) {
    if (start < at || end > m.text.length) continue
    // A quoted name keeps its quotes, or a line could break between the two.
    if (start > at && quoted.test(m.text[start - 1] + m.text[end])) {
      start--
      end++
    }
    parts.push(m.text.slice(at, start))
    const words = m.text.slice(start, end)
    parts.push(
      to.kind === 'conditions' ? (
        <span className="placeGroup" key={start}>
          <ListChecks size={12} aria-hidden="true" />
          {words}
        </span>
      ) : (
        <Place to={to} key={start}>
          {words}
        </Place>
      ),
    )
    at = end
  }
  parts.push(m.text.slice(at))
  const links = m.links || []
  const conditions = links.filter((to) => to.kind === 'condition').map((to) => to.id)
  return (
    <>
      {parts}
      {places
        .filter(({ to }) => to.kind === 'conditions')
        .map(({ start, end, to }) => (
          <PlaceList key={start} ids={to.ids} title={m.text.slice(start, end)} />
        ))}
      <PlaceList ids={conditions} />
      {links
        .filter((to) => to.kind !== 'condition' && trailOf(p, to))
        .map((to, i) => (
          <div className="placeRow" key={i}>
            <Place to={to}>{trailOf(p, to)}</Place>
          </div>
        ))}
    </>
  )
}
