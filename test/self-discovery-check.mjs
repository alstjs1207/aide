import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { inventory } from '../desktop/discovery.mjs'

// Test oracle only. The model prompt and source inventory contain no test files.
const targets = [
  {
    key: 'map',
    title: /기능\s*(?:맵|지도)|feature\s*map/i,
    file: 'src/Graphs.jsx',
    tokens: ['forScreen(p, s)', 'pick(s.id, q.id)', '<EvidenceLink item={q}'],
  },
  {
    key: 'apply',
    title: /변경.*적용|코드.*적용|수정.*적용/,
    file: 'desktop/projects.mjs',
    tokens: [
      "case 'apply':",
      'a.diffKey !== this.review(f.id).diffKey',
      'applyChanges(p.root, changes)',
      'await this.updated(',
    ],
  },
]
// Finds both features among those registered, each with the code the analysis cited.
export function checkDiscovered(p) {
  const { request, ranges } = inventory(p)
  const found = targets.map((t) => {
    const f = p.features.find((q) => q.implementation?.file === t.file && t.title.test(q.title))
    assert.ok(
      f,
      t.key +
        ' needs direct evidence: ' +
        p.features.map((x) => x.title + ' ' + (x.implementation?.file || '—')).join(', '),
    )
    const { file, start, end, digest, note } = f.implementation
    const ref = request.snippets.find((s) => {
      const r = ranges.get(s.id)
      return r.file === file && r.start === start && r.end === end
    })
    assert.ok(ref && f.condition.trim() && f.check.trim() && note.trim())
    assert.match(ref.entry?.label || '', t.title)
    const raw = fs.readFileSync(file)
    const code = raw
      .toString('utf8')
      .split(/\r?\n/)
      .slice(start - 1, end)
      .join('\n')
    assert.equal(digest, createHash('sha256').update(raw).digest('hex').slice(0, 20))
    assert.equal(code, ref.code)
    for (const token of t.tokens) assert.ok(code.includes(token), token)
    // Reading the code is no test of it.
    assert.ok(!f.proof)
    return { key: t.key, title: f.title, condition: f.condition, file, start, end, digest }
  })
  const { discovery } = p
  return {
    at: new Date(discovery.at).toISOString(),
    project: p.name,
    provider: discovery.name,
    requests: discovery.passes,
    files: discovery.used,
    eligible: discovery.available,
    features: p.features.length,
    withCode: p.features.filter((f) => f.implementation).length,
    found,
  }
}
