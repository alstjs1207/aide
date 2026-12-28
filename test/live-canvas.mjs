import { canvasWorkflow } from './canvas-flow.mjs'
if (process.env.AIDE_LIVE_CANVAS !== '1')
  throw Error('Requires explicit opt-in to three live AI requests.')
canvasWorkflow(true)
