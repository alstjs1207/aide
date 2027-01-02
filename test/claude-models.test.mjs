import test from 'node:test'
import assert from 'node:assert/strict'
import { claudeModels, claudeModelName, isClaudeAlias } from '../desktop/claude-models.mjs'

test('Claude models · every choice names its version', () => {
  const names = claudeModels.map((m) => m.name)
  assert.deepEqual(names, ['Sonnet 5.6', 'Opus 5.6', 'Haiku 5.5', 'Fable 5.2'])
})

test('Claude models · each name is pinned to the matching model ID', () => {
  const ids = claudeModels.map((m) => m.id)
  const expected = ['claude-sonnet-5-6', 'claude-opus-5-6', 'claude-haiku-5-5', 'claude-fable-5-2']
  assert.deepEqual(ids, expected)
  assert.equal(claudeModelName('claude-opus-5-6'), 'Opus 5.6')
  assert.equal(claudeModelName('claude-haiku-5-5'), 'Haiku 5.5')
})

test('Claude models · saved aliases do not claim a version and custom IDs stay as typed', () => {
  assert.equal(isClaudeAlias('opus'), true)
  assert.equal(isClaudeAlias('gpt-test'), false)
  assert.equal(claudeModelName('opus'), 'Opus · 버전 자동')
  assert.equal(claudeModelName('claude-example'), 'claude-example')
})
