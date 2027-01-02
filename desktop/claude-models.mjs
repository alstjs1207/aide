// The picker pins a version, so the name on screen is the model that answers.
export const claudeModels = [
  { id: 'claude-sonnet-5-6', name: 'Sonnet 5.6' },
  { id: 'claude-opus-5-6', name: 'Opus 5.6' },
  { id: 'claude-haiku-5-5', name: 'Haiku 5.5' },
  { id: 'claude-fable-5-2', name: 'Fable 5.2' },
]

// Aliases saved by earlier releases still work, but the CLI decides their version.
const aliases = new Map([
  ['sonnet', 'Sonnet · 버전 자동'],
  ['opus', 'Opus · 버전 자동'],
  ['haiku', 'Haiku · 버전 자동'],
  ['fable', 'Fable · 버전 자동'],
])
export const isClaudeAlias = (id) => aliases.has(id)
export function claudeModelName(id) {
  return claudeModels.find((m) => m.id === id)?.name || aliases.get(id) || id
}
