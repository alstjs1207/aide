import test from 'node:test'

// Keep standalone entry points for focused runs. Running this suite never opts into live AI.
process.env.AIDE_LIVE_AI = '0'
test('end to end · both demo choices, verification, reset, project switch, restart and recovery', async () => {
  await import('./desktop.mjs')
})
test('end to end · multiple gaps and one shared condition across two screens', async () => {
  await import('./workflow.mjs')
})
test('layout · captures, toolbar bounds, graphs, verification and keyboard shortcuts', async () => {
  await import('./visual.mjs')
})
