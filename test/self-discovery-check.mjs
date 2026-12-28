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
export async function checkDiscovered(page, p, capture) {
  const batch = p.discovery
  assert.ok(batch && batch.items.length > 0 && batch.items.length <= 24)
  assert.ok(batch.passes === 1 || batch.passes === 2)
  const { request, ranges } = inventory(p)
  const disabled = page.getByRole('button', { name: '선택 확정', exact: true })
  assert.ok(await disabled.isDisabled())
  const found = []
  for (const t of targets) {
    const row = batch.items.find((q) => q.candidate?.file === t.file && t.title.test(q.title))
    assert.ok(
      row,
      t.key +
        ' needs direct evidence: ' +
        batch.items.map((x) => x.title + ' ' + (x.candidate?.file || '—')).join(', '),
    )
    const index = batch.items.indexOf(row)
    const c = row.candidate
    const ref = request.snippets.find((s) => s.id === row.reference)
    assert.ok(ref && row.condition.trim() && row.check.trim() && row.reason.trim())
    assert.match(ref.entry?.label || '', t.title)
    const raw = fs.readFileSync(c.file)
    const lines = raw
      .toString('utf8')
      .split(/\r?\n/)
      .slice(c.start - 1, c.end)
    const code = lines.join('\n')
    assert.deepEqual(ranges.get(row.reference), {
      file: c.file,
      start: c.start,
      end: c.end,
      digest: c.digest,
    })
    assert.equal(c.digest, createHash('sha256').update(raw).digest('hex').slice(0, 20))
    assert.equal(code, ref.code)
    assert.equal(c.method, batch.name)
    for (const token of t.tokens) assert.ok(code.includes(token), token)
    const old = p.features.find((f) => t.title.test(f.title))
    if (old) assert.equal(row.match, old.id)
    await page.locator('.reviewList button').nth(index).click()
    const pane = page.locator('.discoveryDetail')
    await pane
      .locator('.reviewIndex')
      .filter({ hasText: '제안 ' + String(index + 1).padStart(2, '0') })
      .waitFor()
    const details = pane.locator('details summary')
    if (await details.count()) await details.click()
    const spans = pane.locator('.reviewSource pre span')
    await spans.nth(lines.length - 1).waitFor()
    const rendered = await spans.evaluateAll((nodes) =>
      nodes.map((el) => el.lastChild.textContent.replace(/\n$/, '')),
    )
    assert.deepEqual(rendered, lines)
    assert.ok((await pane.locator('.reviewSource').innerText()).includes(t.file))
    assert.equal(await pane.locator('input:checked').count(), 0)
    const panel = page.locator('.configPage.discovery')
    await panel.evaluate((el) => (el.scrollTop = 0))
    await capture(t.key + '-proposal')
    await pane.locator('.reviewSource').evaluate((el) => el.scrollIntoView({ block: 'center' }))
    if (t.key === 'map')
      await pane.locator('.reviewSource pre').evaluate((el) => (el.scrollTop = el.scrollHeight))
    await capture(t.key + '-code')
    const item = {
      key: t.key,
      title: row.title,
      condition: row.condition,
      check: row.check,
      reason: row.reason,
      index: index + 1,
      round: row.analysisRound,
      ref: row.reference,
      entry: ref.entry,
      prior: old?.title || null,
      file: c.file,
      start: c.start,
      end: c.end,
      digest: c.digest,
      excerpt: lines,
    }
    console.log(
      'checked',
      item.key,
      item.title,
      item.file,
      item.start,
      item.end,
      'AI round',
      item.round,
      item.ref,
    )
    found.push(item)
  }
  assert.ok(await disabled.isDisabled())
  assert.equal(found.length, 2)
  return {
    at: new Date(batch.at).toISOString(),
    project: p.name,
    provider: batch.name,
    requests: batch.passes,
    files: batch.used,
    eligible: batch.available,
    snippets: request.snippets.length,
    chars: JSON.stringify(request.snippets).length,
    existing: p.features.length,
    suggestions: batch.items.length,
    withCode: batch.items.filter((q) => q.candidate).length,
    found,
  }
}
