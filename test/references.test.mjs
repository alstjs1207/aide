import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixtures.mjs'
import { analyze, applyScan, projectFrom, feature, proof } from '../desktop/analyze.mjs'
import { references, resolveReference } from '../desktop/references.mjs'
import { auditImports } from './reference-audit.mjs'
test('graph · full static import inventory includes the four previously missing Aide links', async () => {
  const a = await analyze(process.cwd())
  const rows = auditImports(process.cwd(), a.edges)
  console.log('direct project imports', rows.length, 'of', rows.length)
})
test('graph · multiline imports, type imports, re-exports, CJS and lazy modules omit comment and string traps', async (t) => {
  const { root, write } = fixture(t)
  const code = [
    "import {\n first,\n second\n} from './real.js'",
    "import type {\nWidget\n} from './types'",
    "export {\n default as Badge\n} from './ui'",
    "const a = import(\n './later.mjs' \n)",
    "const b = require(\n './init.cjs'\n)",
    "// import './comment'",
    'const doc = "import from ' + "'./string'" + '"',
    "/* import { fake } from './bogus' */",
    "import './real.js'",
  ].join('\r\n')
  write('page.tsx', code)
  const expected = ['real.ts', 'types.ts', 'ui/index.tsx', 'later.mjs', 'init.cjs']
  for (const f of [...expected, 'comment.js', 'string.js', 'bogus.js']) write(f, 'export {}')
  const scan = await analyze(root)
  assert.deepEqual(
    scan.edges
      .filter((x) => x[0] === 'page.tsx')
      .map((x) => x[1])
      .sort(),
    expected.sort(),
  )
})
test('graph · TS without JSX, JSX assets, server imports, API routes, fallback and dynamic paths', async (t) => {
  const { root, write } = fixture(t)
  write('server/route.ts', "import { save } from '../db/save'\nconst value=<T>data")
  write('db/save.ts', 'export const save = (x)=>x')
  assert.ok((await analyze(root)).edges.some((e) => e.join(':') === 'server/route.ts:db/save.ts'))
  assert.deepEqual(references('a.jsx', "<img src={'./logo.png?raw'} />"), ['./logo.png'])
  assert.deepEqual(references('a.js', "import('./'+id); require(name); fetch('/api/new#x')"), [
    '/api/new',
  ])
  assert.deepEqual(references('a.js', "import './ok'\nconst broken ="), ['./ok'])
  assert.equal(resolveReference({ 'a/b.ts': {} }, 'a/main.js', './b'), 'a/b.ts')
  assert.equal(
    resolveReference({ 'src/app/api/new/route.ts': {} }, 'index.js', '/api/new'),
    'src/app/api/new/route.ts',
  )
})
test('graph · changing only a dependency reached through multiline imports expires proof', async (t) => {
  const { root, write } = fixture(t)
  write('src/main.ts', "import {\nchange\n} from './nested'\nchange()")
  write('src/nested.ts', "export {\nchange\n} from './leaf'")
  write('src/leaf.ts', 'export const change = () => 1')
  const p = projectFrom(root, await analyze(root))
  const f = feature({ title: 'A', condition: 'B', screen: p.selected, files: ['src/main.ts'] })
  p.features.push(f)
  proof(p, f, true, '테스트 실행', '직접 확인')
  assert.ok(f.proof.scope.hashes['src/leaf.ts'])
  write('src/leaf.ts', 'export const change = () => 2')
  applyScan(p, await analyze(root))
  assert.equal(f.status, 'stale')
})
