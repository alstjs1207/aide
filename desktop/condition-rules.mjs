import { maxCount, lastLine } from './limits.mjs'
// Conditions on a verdict that several screens and operations ask about. Each is written once
// here, free of file access, so the screen and the saved result cannot answer differently.

// A pass needs every file the condition is linked to.
export const filesPresent = (p, f) => f.files.every((file) => !!p.scan.files[file])

// Which files can show how something is implemented. Plans, tests and settings cannot.
export const sourceEligible = (scan, file) =>
  typeof file === 'string' &&
  ['code', 'server'].includes(scan.files[file]?.type) &&
  !/\.json$|(?:^|\/)package\.|\.d\.ts$/i.test(file)

// A record read from code counts while none of that code has changed.
export const sourcesCurrent = (p, sources) =>
  sources.length > 0 && sources.every((r) => p.scan.files[r.file]?.hash === r.digest)

// A condition that is still the one a proposal or a check was made for.
export const sameCondition = (f, made) => f.condition === made.condition && f.check === made.check

// An analysis may fill in a missing reason, never replace a verdict that still counts.
export const settled = (status) => !!(status.tested || status.activePin)

// The lines of code that can stand for an implementation: at most fifty, in order.
export const lineRange = ({ start, end } = {}) =>
  Number.isSafeInteger(start) &&
  Number.isSafeInteger(end) &&
  start > 0 &&
  end >= start &&
  end <= lastLine(start)

// The first three conditions of the example project are settled by its own checks.
export const builtInExample = (p, f) => !!p.demo && p.features.slice(0, 3).includes(f)
// The example's second condition is made in the conversation before anything can check it.
export const exampleUnmade = (p, f) =>
  !!p.demo && !!f && p.features[1] === f && ['plan', 'build'].includes(f.status)

// Why an answer a person gave no longer belongs to the condition they looked at, or ''.
// `asked` holds the version and the scope they were shown.
export function answerLapsed(p, f, asked, scope, pass) {
  if (asked.version !== undefined && asked.version !== f.version) return 'condition'
  if (asked.scope !== undefined && asked.scope !== scope) return 'files'
  return pass && !filesPresent(p, f) ? 'missing' : ''
}

// A unit test proves something about a condition only when the app can read what it asserts,
// it stands on no substitute and it imports the code the condition is linked to.
export const enoughUnits = (units) => units.length > 0 && units.length <= maxCount.units
export const unitProves = (unit, files) =>
  !!unit && !unit.mocked && !!unit.asserts && unit.imports.some((k) => files.includes(k))
// The verdict of the tests together. A test that could not run decides nothing.
export function unitVerdict(cases) {
  if (!cases.length || !cases.every((u) => ['pass', 'fail'].includes(u?.status))) return
  return {
    pass: cases.every((u) => u.status === 'pass'),
    note: cases
      .map((u) => `${u.file} ${u.line}행 · ${u.name} (${u.status === 'pass' ? '통과' : '실패'})`)
      .join(' / '),
  }
}
