import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fixture } from './fixtures.mjs'
import { analyze, applyScan, feature, isTest, projectFrom, scopeOf } from '../desktop/analyze.mjs'
import { buildModule } from '../desktop/compiler.mjs'
import { inspectTests } from '../desktop/checks.mjs'
import { aliasesFrom } from '../desktop/references.mjs'
import { recheck, stamp } from '../desktop/automation.mjs'

const project = async (root) => projectFrom(root, await analyze(root))
test('scan · routes named release or test, SvelteKit pages and every app of a monorepo are listed', async (t) => {
  const { root, write } = fixture(t)
  const page = 'export default function Page(){return <h1>Page</h1>}'
  for (const name of [
    'app/release/page.tsx',
    'app/test/page.tsx',
    'app/coverage/layout.tsx',
    'app/test/page.test.tsx',
    'release/page/app.tsx',
    'coverage/index.html',
    'apps/web/app/page.tsx',
    'apps/web/app/orders/page.tsx',
    'apps/admin/src/app/page.tsx',
    'packages/site/src/routes/(main)/about/+page.svelte',
  ])
    write(name, page)
  write('package.json', JSON.stringify({ devDependencies: { turbo: '2' } }))
  write('apps/web/package.json', JSON.stringify({ dependencies: { next: '15' } }))
  const p = await project(root)
  assert.deepEqual(
    p.screens.map((s) => s.url + ' ' + s.file).sort(),
    [
      '/admin apps/admin/src/app/page.tsx',
      '/about packages/site/src/routes/(main)/about/+page.svelte',
      '/orders apps/web/app/orders/page.tsx',
      '/release app/release/page.tsx',
      '/test app/test/page.tsx',
      '/ apps/web/app/page.tsx',
    ].sort(),
  )
  assert.ok(p.screens.some((s) => s.title === 'Page · admin'))
  assert.equal(p.scan.framework, 'Next.js')
  assert.ok(!p.scan.files['coverage/index.html'] && !p.scan.files['release/page/app.tsx'])
  for (const name of [
    'app/test/page.test.tsx',
    'test/helper.ts',
    'src/__tests__/a.ts',
    'e2e/app/page.tsx',
  ])
    assert.ok(isTest(name), name)
})
test('scan · aliases come from tsconfig comments and Vite objects as data, never from execution', () => {
  assert.deepEqual(
    aliasesFrom(
      'web/tsconfig.json',
      '{ // 설명\n "compilerOptions": { "baseUrl": ".", "paths": { "@ui/*": ["./src/ui/*"], "~env": ["env.ts"], "bad/*": ["../../x/*"], }, } }',
    ),
    [
      { dir: 'web', prefix: '@ui/', target: 'web/src/ui/', exact: false },
      { dir: 'web', prefix: '~env', target: 'web/env.ts', exact: true },
      { dir: 'web', prefix: '', target: 'web/', exact: false },
    ],
  )
  const vite =
    "resolve: { alias: { '@': fileURLToPath(new URL('./client', import.meta.url)), lib: path.resolve(__dirname, 'shared/lib') } }"
  assert.deepEqual(
    aliasesFrom('vite.config.ts', vite).map((a) => [a.prefix, a.target]),
    [
      ['@/', 'client/'],
      ['lib/', 'shared/lib/'],
    ],
  )
  assert.deepEqual(aliasesFrom('tsconfig.json', '{ broken'), [])
})
test('evidence · a change behind an alias, a JSON file or a stylesheet expires a pass', async (t) => {
  const { root, write } = fixture(t)
  write('index.html', '<script type="module" src="/src/main.ts"></script>')
  write('src/main.ts', "import '@/look.css'\nimport { max } from '@/rules'\nshow(max)")
  write('src/rules.ts', "import data from './rules.json'\nexport const max = data.max")
  write('src/rules.json', '{"max":3}')
  write('src/look.css', 'b{color:red}')
  write('src/other.ts', 'export const other = 1')
  const p = await project(root)
  const f = feature({ title: '한도', condition: '3까지', screen: p.selected, files: ['index.html'] })
  p.features = [f]
  assert.deepEqual(Object.keys(scopeOf(p, f).hashes).sort(), [
    'index.html',
    'src/look.css',
    'src/main.ts',
    'src/rules.json',
    'src/rules.ts',
  ])
  let last = scopeOf(p, f).key
  for (const [file, text, changes] of [
    ['src/other.ts', 'export const other = 2', false],
    ['src/rules.json', '{"max":4}', true],
    ['src/look.css', 'b{display:none}', true],
  ]) {
    write(file, text)
    applyScan(p, await analyze(root))
    assert.equal(scopeOf(p, f).key !== last, changes, file)
    last = scopeOf(p, f).key
  }
})
test('preview build · aliases, linked packages and Vue components compile without project tools', async (t) => {
  const { root, write, file } = fixture(t)
  write('index.html', '<div id="app"></div><script type="module" src="/src/main.ts"></script>')
  write(
    'src/main.ts',
    "import App from '@/App.vue'\nimport { tokens } from 'design-tokens'\nstart(App, tokens)",
  )
  write(
    'src/App.vue',
    '<script setup lang="ts">\nimport { ref } from "vue"\nimport { step } from "@/step"\nconst n = ref<number>(0)\n</script>\n<template><button @click="n += step">담기 {{ n }}</button></template>\n<style scoped>button{color:teal}</style>',
  )
  write('src/step.ts', 'export const step: number = 7')
  // pnpm keeps the real files in a store and links them.
  const store = 'node_modules/.pnpm/design-tokens@1.0.0/node_modules/design-tokens/'
  write(store + 'package.json', '{"name":"design-tokens","main":"token.js"}')
  write(store + 'token.js', 'export const tokens = "store-package"')
  fs.symlinkSync(
    '.pnpm/design-tokens@1.0.0/node_modules/design-tokens',
    file('node_modules/design-tokens'),
  )
  write('node_modules/vue/package.json', '{"name":"vue","main":"index.js"}')
  const helpers = 'defineComponent ref unref openBlock createElementBlock toDisplayString'
  write(
    'node_modules/vue/index.js',
    helpers
      .split(' ')
      .map((n) => 'export const ' + n + ' = () => {}')
      .join('\n'),
  )
  const p = await project(root)
  const output = await buildModule(root, p.scan)
  const js = output.get('aide-entry.js').data.toString()
  for (const text of ['store-package', 'step = 7', 'onClick', 'color:teal', 'data-v-'])
    assert.ok(js.includes(text), text)
  const outside = fixture(t)
  outside.write('secret/index.js', 'export const tokens = "outside"')
  fs.rmSync(file('node_modules/design-tokens'))
  fs.symlinkSync(path.join(outside.root, 'secret'), file('node_modules/design-tokens'))
  await assert.rejects(buildModule(root, p.scan), /프로젝트 외부/)
})
test('unit tests · Vitest and Jest files run in the sandbox, unsupported ones are never a verdict', async (t) => {
  const { root, write } = fixture(t)
  write(
    'src/fee.ts',
    'export const fee = (n: number): number => { if (n < 0) throw Error("음수"); return n * 2 }',
  )
  write(
    'src/fee.test.ts',
    `import { describe, expect, it, beforeEach, vi } from 'vitest'
import { fee } from '@/fee'
describe('요금', () => {
  let base = 0
  beforeEach(() => { base = 2 })
  it('두 배', async () => {
    expect(fee(base)).toBe(4)
    expect({ a: 1, b: undefined }).toEqual({ a: 1 })
    expect(() => fee(-1)).toThrow('음수')
    await expect(Promise.resolve(3)).resolves.not.toBe(4)
  })
  it('틀린 기대', () => {
    expect(fee(1)).toBe(3)
  })
  it('스냅샷', () => {
    expect(fee(1)).toMatchSnapshot()
  })
  it('화면', () => {
    expect(document.title).toBe('')
  })
  it('시간', () => {
    vi.useFakeTimers()
    expect(1).toBe(1)
  })
})`,
  )
  write(
    'src/jest.test.js',
    "const { fee } = require('./fee')\ntest('전역', () => {\n  expect(fee(3)).toBe(6)\n})",
  )
  write(
    'src/ui.test.tsx',
    "import { render } from '@testing-library/react'\ntest('렌더', () => {\n  expect(render()).toBe(1)\n})",
  )
  const results = await inspectTests(await project(root))
  assert.deepEqual(Object.fromEntries(results.map((r) => [r.name, r.status])), {
    '요금 > 두 배': 'pass',
    '요금 > 틀린 기대': 'fail',
    '요금 > 스냅샷': 'unavailable',
    '요금 > 화면': 'unavailable',
    '요금 > 시간': 'unavailable',
    전역: 'pass',
    렌더: 'unavailable',
  })
  assert.deepEqual(results[0].imports, ['src/fee.ts'])
})
test('unit tests · editing one test leaves the others linked, while its own change needs a new review', async (t) => {
  const { root, write } = fixture(t)
  const body = (name, n) =>
    "test('" + name + "', () => {\n  assert.equal(rate(" + n + '), ' + n * 2 + ')\n})\n'
  const suite = (...tests) =>
    write(
      'test/rate.test.mjs',
      "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { rate } from '../src/rate.js'\n" +
        tests.join(''),
    )
  write('index.html', '<script type="module" src="src/rate.js"></script>')
  write('src/rate.js', 'export const rate = (n) => n * 2')
  suite(body('하나', 1), body('둘', 2))
  const p = await project(root)
  p.automation = {}
  p.features = (await inspectTests(p)).map((unit) => {
    const f = feature({
      title: unit.name,
      condition: unit.name,
      screen: p.selected,
      files: ['src/rate.js'],
    })
    const { file, digest, name, line, print } = unit
    f.supplement = { kind: 'unit', cases: [{ file, digest, name, line, print }], stamp: stamp(f) }
    return f
  })
  const preview = { probe: async () => assert.fail('no page to open') }
  const check = async () => {
    applyScan(p, await analyze(root))
    await recheck(p, preview, { progress() {}, signal: new AbortController().signal })
    return p.features.map((f) => f.status)
  }
  assert.deepEqual(await check(), ['verified', 'verified'])
  suite('// 설명\n', body('하나', 1), body('둘', 3))
  const [first, second] = await check()
  assert.equal(first, 'verified')
  assert.notEqual(second, 'verified')
})
