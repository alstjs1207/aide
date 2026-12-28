import { imageWorkflow } from './image-flow.mjs'
if (process.env.AIDE_LIVE_IMAGES !== '1')
  throw Error('Set AIDE_LIVE_IMAGES=1 for two live Codex image requests.')
imageWorkflow(true)
