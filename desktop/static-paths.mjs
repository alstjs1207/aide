import { patterns } from './limits.mjs'
// Only top-level reference archives are excluded. Keep product routes such as
// docs/reference and pages/reference available, and keep the archive in the file list.
export const archivedHTML = (file) => /^\/?references?\/.*\.html?$/i.test(file)

// A nested app can use its own public prefix, e.g. experiments/lab/index.html
// loading /lab/app.js. Infer it from the entry point without running a build script.
export function mountFor(file, refs) {
  const name = patterns.experiment.exec(file)?.[1]
  if (name && refs.some((ref) => ref.startsWith('/' + name + '/') && /\.(?:m?js|css)$/.test(ref)))
    return '/' + name + '/'
}

// Candidates are relative names only. The reader still validates each component.
export function experimentEntry(name) {
  const prefix = /^([\w-]+)\//.exec(name)?.[1]
  return prefix && 'experiments/' + prefix + '/index.html'
}
