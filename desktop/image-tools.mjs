import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
// The distribution contains a self-contained bundle, never the development node_modules tree.
export const { html, jsx, PNG } =
  process.versions.electron && !process.defaultApp
    ? require('../dist/image-tools.cjs')
    : require('../scripts/image-tools.cjs')
