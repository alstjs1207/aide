import { maxCount, pageLimits } from './limits.mjs'
import { secret } from './discovery.mjs'

export const targetKey = /^(?:#[\w가-힣:-]+|[a-z][a-z0-9-]*)$/
const searchName = new RegExp(pageLimits.testSearch.name, 'i')
const query = new RegExp(pageLimits.testSearch.query, 'u')
const dataKey = new RegExp(pageLimits.testScope.attribute)
const dataValue = new RegExp(pageLimits.testScope.value, 'u')

export function testScope(test) {
  const { attribute, value } = test.within || {}
  return dataKey.test(attribute || '') && dataValue.test(value || '') ? { attribute, value } : null
}

export function testSteps(test) {
  const scope = testScope(test)
  return test.steps.map(({ key, label, type, value }) =>
    type === 'input'
      ? { type, key, label, value }
      : { type: 'click', key, label, ...(scope && key === test.key && { scope }) },
  )
}

export function validTestSteps(test) {
  const within = test.within
  return (
    (!within || (!within.attribute && !within.value) || testScope(test)) &&
    Array.isArray(test.steps) &&
    test.steps.length <= maxCount.steps &&
    (test.initial || []).length <= maxCount.steps &&
    (test.initial || []).every(
      (item) => targetKey.test(item.key) && typeof item.pressed === 'boolean',
    ) &&
    test.steps.every(({ type, key, label, value }) =>
      type === 'input'
        ? key.startsWith('#') &&
          searchName.test(key + ' ' + label) &&
          typeof value === 'string' &&
          query.test(value) &&
          !secret.test(value)
        : !type || type === 'click',
    ) &&
    [...test.steps, test].every(
      (x) => targetKey.test(x.key) && x.label.trim() && x.label.length <= pageLimits.label,
    )
  )
}

// Keep only replayable interactions. Checks and previews use this as an optional entry to
// the state the user imported from Run, even when it was saved as the route's main picture.
export const recordedEntry = (page) =>
  (page?.steps || []).filter((step) => ['click', 'select', 'tap', 'hold', 'long'].includes(step.type))
