// A small stand-in for the Vitest and Jest interfaces, bundled into a copy of one test file.
// It never loads the project's own runner. Anything it cannot reproduce exactly is skipped,
// so an unsupported feature is reported as not run, never as a pass or a failure.
import assert from 'node:assert/strict'
import { test as run } from 'node:test'

class Unsupported extends Error {}
const unsupported = (name) => {
  throw new Unsupported(name)
}
const missing =
  /^(?:document|window|localStorage|sessionStorage|navigator|HTMLElement|jest|vi) is not defined/
const asymmetric = (v, depth = 0) =>
  !!v &&
  typeof v === 'object' &&
  (v.$$aide === true || (depth < 6 && Object.values(v).some((x) => asymmetric(x, depth + 1))))
const loose = (v) => {
  // toEqual ignores undefined properties, while toStrictEqual does not.
  if (Array.isArray(v)) return Array.from(v, loose)
  if (v && Object.getPrototypeOf(v) === Object.prototype)
    return Object.fromEntries(
      Object.entries(v)
        .filter(([, x]) => x !== undefined)
        .map(([k, x]) => [k, loose(x)]),
    )
  return v
}
const same = (a, b, strict) => {
  if (asymmetric(b)) unsupported('asymmetric matcher')
  try {
    assert.deepStrictEqual(strict ? a : loose(a), strict ? b : loose(b))
    return true
  } catch (error) {
    if (error.code !== 'ERR_ASSERTION') throw error
    // Class instances and typed values compare differently between runners.
    return false
  }
}
const contains = (a, b) =>
  Object.entries(b).every(([k, v]) =>
    v && Object.getPrototypeOf(v) === Object.prototype ? a?.[k] && contains(a[k], v) : same(a?.[k], v),
  )
const thrown = (fn, expected) => {
  if (typeof fn !== 'function') unsupported('toThrow without a function')
  try {
    fn()
  } catch (error) {
    if (error instanceof Unsupported || missing.test(error?.message)) throw error
    return matchesError(error, expected)
  }
  return false
}
const matchesError = (error, expected) => {
  if (expected === undefined) return true
  if (typeof expected === 'string') return String(error?.message).includes(expected)
  if (expected instanceof RegExp) return expected.test(error?.message)
  if (typeof expected === 'function') return error instanceof expected
  return unsupported('toThrow argument')
}
const matchers = {
  toBe: (a, b) => Object.is(a, b),
  toEqual: (a, b) => same(a, b),
  toStrictEqual: (a, b) => same(a, b, true),
  toBeTruthy: (a) => !!a,
  toBeFalsy: (a) => !a,
  toBeNull: (a) => a === null,
  toBeUndefined: (a) => a === undefined,
  toBeDefined: (a) => a !== undefined,
  toBeNaN: (a) => Number.isNaN(a),
  toBeGreaterThan: (a, b) => a > b,
  toBeGreaterThanOrEqual: (a, b) => a >= b,
  toBeLessThan: (a, b) => a < b,
  toBeLessThanOrEqual: (a, b) => a <= b,
  toBeCloseTo: (a, b, digits = 2) => Math.abs(a - b) < 10 ** -digits / 2,
  toBeInstanceOf: (a, b) => a instanceof b,
  toContain: (a, b) => (typeof a === 'string' ? a.includes(b) : Array.from(a).includes(b)),
  toContainEqual: (a, b) => Array.from(a).some((x) => same(x, b)),
  toHaveLength: (a, b) => a.length === b,
  toMatch: (a, b) => (b instanceof RegExp ? b.test(a) : a.includes(b)),
  toMatchObject: (a, b) =>
    asymmetric(b) || Array.isArray(b) ? unsupported('toMatchObject') : contains(a, b),
  toHaveProperty: (a, key, ...value) => {
    const parts = Array.isArray(key) ? key : String(key).split('.')
    let at = a
    for (const part of parts) {
      if (at === null || at === undefined || !(part in Object(at))) return false
      at = at[part]
    }
    return !value.length || same(at, value[0])
  },
  toThrow: thrown,
  toThrowError: thrown,
}
function build(check, negate) {
  return new Proxy(
    {},
    {
      get(_, name) {
        if (name === 'then') return undefined
        if (name === 'not' && !negate) return build(check, true)
        if (!Object.hasOwn(matchers, name)) return () => unsupported(String(name))
        return (...args) =>
          check(name, args, (pass) => {
            if (pass === negate) assert.fail('expect.' + (negate ? 'not.' : '') + name)
          })
      },
    },
  )
}
export const expect = Object.assign(
  (value) => {
    const direct = (name, args, done) => done(!!matchers[name](value, ...args))
    const later = (rejects) => async (name, args, done) => {
      let result
      try {
        result = await (typeof value === 'function' ? value() : value)
      } catch (error) {
        if (!rejects) throw error
        if (/^toThrow/.test(name)) return done(matchesError(error, args[0]))
        return done(!!matchers[name](error, ...args))
      }
      if (rejects) assert.fail('expected a rejection')
      return done(!!matchers[name](result, ...args))
    }
    return new Proxy(build(direct, false), {
      get: (target, name) =>
        name === 'resolves'
          ? build(later(false), false)
          : name === 'rejects'
            ? build(later(true), false)
            : target[name],
    })
  },
  Object.fromEntries(
    ['any', 'anything', 'objectContaining', 'arrayContaining', 'stringContaining', 'stringMatching'].map(
      (name) => [name, () => ({ $$aide: true })],
    ),
  ),
)
const stack = [{ name: '', before: [], after: [] }]
export function describe(name, fn) {
  stack.push({ name, before: [], after: [] })
  try {
    fn()
  } finally {
    stack.pop()
  }
}
export function test(name, fn) {
  const scope = [...stack]
  run([...scope.map((s) => s.name).filter(Boolean), name].join(' > '), async (t) => {
    try {
      for (const s of scope) for (const hook of s.before) await hook()
      await fn()
      for (const s of scope.toReversed()) for (const hook of s.after) await hook()
    } catch (error) {
      if (error instanceof Unsupported || missing.test(error?.message)) return t.skip('unsupported')
      throw error
    }
  })
}
export const it = test
export const beforeEach = (fn) => stack.at(-1).before.push(fn)
export const afterEach = (fn) => stack.at(-1).after.push(fn)
const once = (list) => (fn) => {
  let result
  list().push(() => (result ??= Promise.resolve(fn())))
}
export const beforeAll = once(() => stack.at(-1).before)
export const afterAll = () => {}
for (const f of [describe, test]) {
  f.skip = f.todo = () => {}
  f.only = f.each = f.concurrent = f.skipIf = f.runIf = () => unsupported('modifier')
}
export const vi = new Proxy({}, { get: (_, name) => () => unsupported('vi.' + String(name)) })
export const jest = vi
