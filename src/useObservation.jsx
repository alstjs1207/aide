import { useState, useEffect } from 'react'
import { useDesk } from './ui'
import { observationKey } from './flowModel.mjs'

export function remembered(book, s, target, gesture) {
  return book?.entries.find(
    (r) =>
      r.screen === s.id &&
      r.index === target.index &&
      r.gesture === gesture &&
      JSON.stringify(r.point) === JSON.stringify(target.touchPoint),
  )
}
export function useObservation(s, selection, gesture, scope) {
  const { p, observations, updateObservations } = useDesk()
  const key = observationKey(p, s, selection, gesture)
  const [retry, refresh] = useState(null)
  const [response, set] = useState(null)
  const stored = remembered(observations, s, selection, gesture)
  const forced = retry === key
  const data = forced ? null : response?.key === key ? response.result : stored
  useEffect(() => {
    if (!Number.isInteger(selection.index) || (!forced && (stored || response?.key === key))) return
    let active = true
    const timer = setTimeout(async () => {
      let result
      try {
        result = await window.aide.request('interaction', {
          project: p.id,
          screen: s.id,
          index: selection.index,
          pic: selection.pic,
          gesture,
          point: selection.touchPoint,
          scope,
        })
      } catch {
        result = { error: '동작을 불러오지 못했어요.' }
      }
      if (!active) return
      if (result.observations) updateObservations(result.observations)
      const saved = remembered(result.observations, s, selection, gesture)
      set({
        key,
        result:
          result.saved && saved
            ? saved
            : { ...result, observedAt: result.observed ? Date.now() : undefined },
      })
      refresh(null)
    }, 160)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [key, forced, scope, stored?.observedAt])
  function repeat() {
    set(null)
    refresh(key)
  }
  return { data, repeat }
}
