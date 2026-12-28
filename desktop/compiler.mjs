import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { html } from './image-tools.mjs'
import { sourcePath, safeName, readText } from './analyze.mjs'

const require = createRequire(import.meta.url)
let bundle
export function builtFile(root, name) {
  if (bundle?.root === root) return bundle.output.get(name)
}
function entryFor(markup) {
  const doc = html(markup, { sourceCodeLocationInfo: true })
  const items = []
  function walk(node) {
    if (node.tagName === 'script') {
      const attrs = Object.fromEntries(node.attrs.map((x) => [x.name, x.value]))
      if (attrs.type === 'module' && attrs.src)
        items.push({ src: attrs.src, loc: node.sourceCodeLocation })
    }
    for (const c of node.childNodes || []) walk(c)
  }
  walk(doc)
  return items.length === 1 ? items[0] : null
}
// Use Aide's own compiler, never npm scripts, plugins, env files or a project-provided binary.
export async function buildModule(root) {
  const markup = readText(root, 'index.html')
  const entry = entryFor(markup)
  if (!entry) throw Error('모듈 진입점을 확인할 수 없어요.')
  const source = entry.src.replace(/^(?:\.\/|\/)/, '').split('?')[0]
  const file = sourcePath(root, source)
  if (!/\.[jt]sx?$|\.mjs$/.test(file)) throw Error('지원하지 않는 모듈입니다.')
  const { build } = require('esbuild')
  let budget = 48_000_000
  const result = await build({
    absWorkingDir: root,
    entryPoints: [file],
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'esm',
    target: 'es2022',
    outdir: 'aide-output',
    entryNames: 'aide-entry',
    logLevel: 'silent',
    define: {
      'process.env.NODE_ENV': '"production"',
      'import.meta.env': '{"DEV":false,"PROD":true,"BASE_URL":"/"}',
    },
    tsconfigRaw: { compilerOptions: {} },
    jsx: 'automatic',
    loader: {
      '.js': 'jsx',
      '.svg': 'dataurl',
      '.png': 'dataurl',
      '.jpg': 'dataurl',
      '.webp': 'dataurl',
      '.woff': 'dataurl',
      '.woff2': 'dataurl',
    },
    plugins: [
      {
        name: 'project-boundary',
        setup(api) {
          api.onLoad({ filter: /.*/ }, ({ path: full }) => {
            const rel = path.relative(root, full)
            const dep = rel.startsWith('node_modules/')
            const allowed = dep
              ? rel.replace(/\b(?:node_modules|dist|build|lib|out)\//g, 'packages/')
              : rel
            if (
              !safeName(allowed, true) ||
              fs.realpathSync(full) !== full ||
              !full.startsWith(root + path.sep)
            )
              throw Error('프로젝트 외부 모듈')
            const stat = fs.lstatSync(full)
            if (
              !stat.isFile() ||
              stat.size > 8000000 ||
              (!dep && stat.nlink !== 1) ||
              (budget -= stat.size) < 0
            )
              throw Error('모듈 크기 또는 파일 형식 오류')
            return { contents: fs.readFileSync(full), loader: 'default' }
          })
        },
      },
    ],
  })
  const output = new Map()
  for (const item of result.outputFiles) {
    const name = path.basename(item.path)
    if (item.contents.length > 12_000_000) throw Error('모듈이 너무 큽니다.')
    output.set(name, {
      data: Buffer.from(item.contents),
      type: name.endsWith('.css') ? 'text/css' : 'text/javascript',
    })
  }
  const styles = output.has('aide-entry.css')
    ? '<link rel="stylesheet" href="/aide-entry.css">'
    : ''
  const page =
    markup.slice(0, entry.loc.startOffset) +
    styles +
    '<script type="module" src="/aide-entry.js"></script>' +
    markup.slice(entry.loc.endOffset)
  output.set('index.html', { data: Buffer.from(page), type: 'text/html; charset=utf-8' })
  return output
}
export async function prepareModules(p, version) {
  if (p.origin || !['Vite', 'React', 'Vue'].includes(p.scan.framework) || !p.scan.files['index.html'])
    return
  const pages = p.screens.filter((s) => s.file === 'index.html')
  if (!pages.length) return
  if (bundle?.root !== p.root || bundle.version !== version) {
    bundle = undefined
    try {
      const output = await buildModule(p.root)
      bundle = { root: p.root, version, output }
    } catch {
      for (const s of pages) {
        s.kind = 'web'
        s.error = '앱 모듈을 빌드할 수 없어요. 의존성을 확인하거나 로컬 미리보기 주소를 연결하세요.'
        delete s.pic
      }
      return
    }
  }
  for (const s of pages) {
    s.kind = 'html'
    if (!s.auto) delete s.error
  }
}
