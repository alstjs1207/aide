import { parse } from '@babel/parser'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'

// Independent of the production graph builder. Enumerate actual static ES imports.
export function auditImports(root, edges) {
  const rows = []
  for (const dir of ['src', 'desktop']) {
    for (const file of fs
      .readdirSync(path.join(root, dir), { recursive: true })
      .map((f) => dir + '/' + f)
      .filter((f) => /\.[cm]?jsx?$/.test(f))) {
      const body = parse(fs.readFileSync(path.join(root, file), 'utf8'), {
        sourceType: 'unambiguous',
        plugins: ['jsx'],
      }).program.body
      for (const n of body.filter(
        (n) => n.type === 'ImportDeclaration' && n.source.value.startsWith('.'),
      )) {
        const base = path.posix.join(path.posix.dirname(file), n.source.value)
        const target = ['', '.js', '.jsx', '.mjs', '.cjs', '.css']
          .map((ext) => base + ext)
          .find((k) => fs.statSync(path.join(root, k), { throwIfNoEntry: false })?.isFile())
        assert.ok(target, file + ' ' + base)
        rows.push({
          file,
          line: n.loc.start.line,
          target,
          found: edges.some(([a, b]) => a === file && b === target),
        })
      }
    }
  }
  assert.ok(rows.length >= 80)
  assert.deepEqual(
    rows.filter((x) => !x.found),
    [],
  )
  for (const [f, t] of [
    ['projects', 'analyze'],
    ['projects', 'progress'],
    ['projects', 'evidence'],
    ['Progress', 'progress'],
  ]) {
    const caller = f === 'Progress' ? 'src/Progress.jsx' : 'desktop/projects.mjs'
    assert.ok(rows.find((x) => x.file === caller && x.target === 'desktop/' + t + '.mjs' && x.found))
  }
  return rows
}
