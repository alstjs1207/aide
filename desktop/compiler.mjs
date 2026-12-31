import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { html } from './image-tools.mjs'
import { sourcePath, safeName, readText } from './analyze.mjs'
import { aliasesFrom, resolveReference } from './references.mjs'
import { vuePlugin } from './vue.mjs'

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
// Names inside a dependency are not checked for private words such as "token".
const packageFile = /\.(?:[cm]?[jt]sx?|json|css|svg|png|jpe?g|webp|gif|avif|ico|woff2?|wasm)$/i
// Follow the aliases the project declares, without running its build configuration.
function aliasPlugin(root, scan) {
  const files = scan?.files || {}
  const aliases =
    scan?.aliases ||
    ['tsconfig.json', 'tsconfig.app.json', 'jsconfig.json', 'vite.config.js', 'vite.config.ts'].flatMap(
      (file) => {
        try {
          return aliasesFrom(file, readText(root, file))
        } catch {
          return []
        }
      },
    )
  return {
    name: 'project-aliases',
    setup(api) {
      api.onResolve({ filter: /^[^./]/ }, ({ path: name, importer, pluginData }) => {
        if (pluginData?.package || importer.includes(path.sep + 'node_modules' + path.sep)) return
        const from = path.relative(root, importer).split(path.sep).join('/')
        const clean = name.replace(/[?].*$/, '')
        const target = resolveReference(files, from, clean, aliases)
        if (target) return { path: path.join(root, target) }
      })
      // The browser serves public/ from the root, so stylesheets can name such files directly.
      api.onResolve({ filter: /^\// }, ({ path: name, kind }) => {
        if (kind === 'url-token') return { path: name, external: true }
        const target = resolveReference(files, 'index.html', name.replace(/[?].*$/, ''))
        if (target && target !== 'index.html') return { path: path.join(root, target) }
      })
    },
  }
}
// A file the proposal adds is not on disk, so the compiler cannot find it by itself.
function overlayPlugin(root, overlay) {
  const endings = ['', '.js', '.jsx', '.ts', '.tsx', '.mjs', '.vue', '.css', '.json']
  return {
    name: 'proposed-files',
    setup(api) {
      if (!overlay.size) return
      api.onResolve({ filter: /^\.{1,2}\// }, ({ path: name, resolveDir }) => {
        const full = path.resolve(resolveDir, name.replace(/[?].*$/, ''))
        const rel = path.relative(root, full).split(path.sep).join('/')
        const found = [
          ...endings.map((x) => rel + x),
          ...endings.slice(1).map((x) => rel + '/index' + x),
        ]
          .filter((file) => overlay.has(file))
          .find((file) => !fs.existsSync(path.join(root, file)))
        if (found && !fs.existsSync(full)) return { path: path.join(root, found) }
      })
    },
  }
}
// Use Aide's own compiler, never npm scripts, plugins, env files or a project-provided binary.
// `overlay` holds the text of files a proposal would change. They win over the ones on disk.
export async function buildModule(root, scan, overlay = new Map()) {
  const markup = overlay.get('index.html') ?? readText(root, 'index.html')
  const entry = entryFor(markup)
  if (!entry) throw Error('모듈 진입점을 확인할 수 없어요.')
  const source = entry.src.replace(/^(?:\.\/|\/)/, '').split('?')[0]
  const file = overlay.has(source) ? path.join(root, source) : sourcePath(root, source)
  if (!/\.[jt]sx?$|\.mjs$/.test(file)) throw Error('지원하지 않는 모듈입니다.')
  const { build } = require('esbuild')
  let budget = 48_000_000
  // Every file passes here. Package managers may link packages, but only inside this project.
  function load(full) {
    const rel = path.relative(root, full).split(path.sep).join('/')
    if (overlay.has(rel) && safeName(rel, true)) return Buffer.from(overlay.get(rel))
    const dep = rel.startsWith('node_modules/')
    if (
      !(dep ? packageFile.test(rel) : safeName(rel, true)) ||
      fs.realpathSync(full) !== full ||
      !full.startsWith(root + path.sep)
    )
      throw Error('프로젝트 외부 모듈')
    const stat = fs.lstatSync(full)
    if (!stat.isFile() || stat.size > 8000000 || (!dep && stat.nlink !== 1) || (budget -= stat.size) < 0)
      throw Error('모듈 크기 또는 파일 형식 오류')
    return fs.readFileSync(full)
  }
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
      'import.meta.env': '{"DEV":false,"PROD":true,"SSR":false,"MODE":"production","BASE_URL":"/"}',
      __VUE_OPTIONS_API__: 'true',
      __VUE_PROD_DEVTOOLS__: 'false',
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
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
      '.gif': 'dataurl',
      '.avif': 'dataurl',
      '.ico': 'dataurl',
    },
    plugins: [
      overlayPlugin(root, overlay),
      aliasPlugin(root, scan),
      vuePlugin(root, (full) => load(full)),
      {
        name: 'project-boundary',
        setup(api) {
          api.onLoad({ filter: /.*/ }, ({ path: full }) => ({ contents: load(full), loader: 'default' }))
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
  const styles = output.has('aide-entry.css') ? '<link rel="stylesheet" href="/aide-entry.css">' : ''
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
      const output = await buildModule(p.root, p.scan)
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
