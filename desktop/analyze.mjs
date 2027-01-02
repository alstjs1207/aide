import { hashesIn, readsHash } from './hash-routes.mjs'
import { maxFile, maxScan, maxText, patterns } from './limits.mjs'
import { builtInExample, filesPresent } from './condition-rules.mjs'
import { archivedHTML, mountFor } from './static-paths.mjs'
import { aliasesFrom, references, resolveReference } from './references.mjs'
import {
  below,
  drawsScreen,
  flatConfig,
  flatFolder,
  flatRoute,
  isRouteList,
  mayDeclare,
  readRoutes,
  startsRoutes,
  usesRouter,
} from './routes.mjs'
import { completed, hasResult } from './progress.mjs'
import { readOnlyGit } from './git.mjs'
import { runStands } from './impact.mjs'
import { requiresBrowser } from './covers.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { execFile as exec } from 'node:child_process'
import { promisify } from 'node:util'

const execFile = promisify(exec)
export const id = () => randomUUID()
export const hash = (input) => createHash('sha256').update(input).digest('hex').slice(0, 20)
const omit = new Set([
  'node_modules',
  'dist',
  'build',
  'vendor',
  'target',
  'out',
  'coverage',
  'release',
  'Pods',
  '__pycache__',
  'bower_components',
  'venv',
])
// Product code uses these names too, e.g. app/release/page.tsx. Only skip them as generated
// output at the project or package level, not below a source folder.
const productNames = new Set(['release', 'coverage', 'target', 'vendor'])
const sourceFolder = /(?:^|\/)(?:app|pages|src|routes|components|features)\//
// macOS resolves Node_Modules to the same folder. Dependency folders stay excluded in any
// case, while words a product also uses (Build, Release) keep their exact spelling.
const dependencies = /^(?:node_modules|bower_components|__pycache__|pods|venv)$/i
const skipped = (name) => omit.has(name) || dependencies.test(name)
const omitted = (rel) => {
  const name = rel.slice(rel.lastIndexOf('/') + 1)
  return skipped(name) && !(productNames.has(name) && sourceFolder.test(rel))
}
// A change the scan would never read (.vite, dist, logs under .tmp) needs no new scan.
export const scanned = (rel) =>
  rel.split('/').every((x, i, all) => !x.startsWith('.') && !omitted(all.slice(0, i + 1).join('/')))
const source =
  /\.(?:[cm]?[jt]sx?|vue|svelte|html?|astro|py|rs|swift|rb|go|php|java|kt|cs|css|scss|sass|less|sql|mdx?|json|graphql|prisma)$/i
// Text notes are opt-in by conventional document name, never arbitrary .txt files.
const planText = /^(?:docs\/)?(?:readme|qa|기획|요구사항|spec|prd|tasks|checklist)\.txt$/i
export const isChecklist =
  /^(?:(?:docs\/)?(?:tasks|checklist)|openspec\/changes\/(?!archive\/)[^/]+\/tasks)\.(?:mdx?|txt)$/i
export function checklist(file, text, limit = 12) {
  let done = 0,
    total = 0,
    fence = ''
  const pending = []
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    const delimiter = line.match(/^\s*(`{3,}|~{3,})/)?.[1]
    if (delimiter) {
      if (!fence) fence = delimiter
      else if (delimiter.startsWith(fence)) fence = ''
      continue
    }
    if (fence) continue
    const item = line.match(/^\s*[-*+]\s+\[([ xX])\]\s+(.+)/)
    if (!item) continue
    total++
    if (item[1] !== ' ') done++
    else if (pending.length < limit)
      pending.push({ line: i + 1, text: item[2].trim().slice(0, limit === 12 ? 200 : 800) })
  }
  return { file, done, total, pending }
}
function portraitCanvas(html) {
  if (!/<meta\b[^>]*\bwidth\s*=\s*device-width\b/i.test(html)) return false
  const canvas = html.match(/<canvas\b[^>]*>/i)?.[0]
  const width = Number(canvas?.match(/\swidth\s*=\s*["']?(\d+)/i)?.[1])
  const height = Number(canvas?.match(/\sheight\s*=\s*["']?(\d+)/i)?.[1])
  return width > 0 && height > width
}
const media = /\.(?:png|jpg|jpeg|webp|ico|svg|avif|gif|woff2?|ttf|otf|wav|mp3|ogg|m4a|flac|mp4)$/i
const deny =
  /(?:^|\/)(?:yarn\.lock|package-lock\.json|pnpm-lock\.yaml|.*(?:credential|secret|token|private-key|service-account|\.min\.|\.bundle\.).*)$/i
export function safeName(name, asset = false) {
  return (
    typeof name === 'string' &&
    name.length <= 420 &&
    !/[\x00-\x1f\\:]/.test(name) &&
    name
      .split('/')
      .every(
        (x, i, all) =>
          x && !x.startsWith('.') && !(skipped(x) && omitted(all.slice(0, i + 1).join('/'))),
      ) &&
    !deny.test(name) &&
    (source.test(name) || planText.test(name) || (asset && media.test(name)))
  )
}
// Names the file and why it stays closed. A path outside the project may hold the account
// name, so only its last part is shown.
export function refusal(rel) {
  const path = String(rel)
  const outside = /^(?:[/~]|[a-z]:)|\\|(?:^|\/)\.\.(?:\/|$)/i.test(path)
  const name =
    path
      .replace(/[\x00-\x1f]/g, '')
      .split(/[\\/]/)
      .filter(Boolean)
      .at(-1) || '빈 경로'
  return (
    (outside
      ? '프로젝트 폴더 밖의 파일은 열거나 바꾸지 않아요. '
      : '숨김 파일이거나 지원하지 않는 형식이라 열거나 바꾸지 않아요. ') + name.slice(0, 80)
  )
}
// Reject symlinks in every component, including parent directories for a new file.
export function sourcePath(root, rel, { asset = false, create = false } = {}) {
  if (fs.realpathSync(root) !== root)
    throw Error('프로젝트 폴더의 위치가 바뀌어 파일을 열지 않았어요. 폴더를 다시 연결하세요.')
  if (!safeName(rel, asset)) throw Error(refusal(rel))
  let file = root
  const parts = rel.split('/')
  for (let i = 0; i < parts.length; i++) {
    file = path.join(file, parts[i])
    const stat = fs.lstatSync(file, { throwIfNoEntry: false })
    if (!stat && create) continue
    // Each reason has its own sentence: a link is refused on purpose, a missing file is not.
    if (!stat) throw Error('파일을 찾을 수 없어요. ' + rel)
    const at = parts.slice(0, i + 1).join('/')
    if (stat.isSymbolicLink())
      throw Error(
        '다른 위치를 가리키는 링크라서 열거나 바꾸지 않아요. 프로젝트 폴더 밖으로 이어질 수 있어요. ' +
          at,
      )
    if (i < parts.length - 1 ? !stat.isDirectory() : !stat.isFile())
      throw Error('일반 파일이나 폴더가 아니라서 열거나 바꾸지 않아요. ' + at)
    if (i === parts.length - 1 && stat.nlink > 1)
      throw Error('다른 이름과 내용을 함께 쓰는 하드 링크라서 열거나 바꾸지 않아요. ' + at)
  }
  return file
}
export function readText(root, rel) {
  const file = sourcePath(root, rel)
  if (fs.statSync(file).size > maxFile) throw Error('1MB 이하의 소스만 열 수 있어요.')
  const raw = fs.readFileSync(file)
  if (raw.includes(0)) throw Error('텍스트 파일이 아닙니다.')
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw)
}
const testPath = (rel) =>
  /^qa\/|(^|\/)(__tests__|tests?|e2e|cypress|specs?)(\/|$)|[.-](test|spec)\./i.test(rel)
// app/test/page.tsx is a screen named test, while page.test.tsx is not.
export const isTest = (rel) =>
  testPath(rel) &&
  (/\.html?$/i.test(rel) ||
    /(^|\/)(__tests__|e2e|cypress)\/|[.-](test|spec)\./i.test(rel) ||
    (routeOf(rel) === null &&
      !/^(?:(?:apps|packages)\/[^/]+\/)?(?:src\/)?(?:app|routes)\/(?:[^/]+\/)*(?:layout|template|loading|error|not-found|route|\+[\w.]+)\.\w+$/.test(
        rel,
      )))
// Screens below apps/ or packages/ belong to one application of a monorepo.
const packageOf = (rel) => /^(?:apps|packages)\/([^/]+)\//.exec(rel)
function routeOf(rel) {
  if (/\.html?$/i.test(rel)) return rel === 'index.html' ? '/' : '/' + rel
  const pkg = packageOf(rel)
  if (pkg) rel = rel.slice(pkg[0].length)
  // A slot without a page of its own only empties itself: @modal/[...rest].
  if (/^(?:src\/)?app\/(?:.*\/)?@[^/]+\/(?:.*\/)?\[{1,2}\.\.\./.test(rel)) return null
  // A private folder, a slot and an intercepted address are not pages of their own.
  if (/^(?:src\/)?app\/(?:[^/]+\/)*(?:_|\(\.)/.test(rel)) return null
  rel = rel.replace(/(?<=^(?:src\/)?app\/(?:[^/]+\/)*)@[^/]+\//g, '')
  let m = rel.match(/^src\/routes\/((?:[^/]+\/)*)\+page\.svelte$/)
  if (m) return '/' + m[1].replace(/\([^/]+\)\//g, '').replace(/\/$/, '')
  m = rel.match(/^(?:src\/)?app\/((?:[^/]+\/)*)page\.[jt]sx?$/)
  if (m) return '/' + m[1].replace(/\([^/]+\)\//g, '').replace(/\/$/, '')
  // rss.xml.js answers with a file. Nuxt 4 keeps its pages in app/pages.
  if (/\.\w+\.[jt]s$/.test(rel) && /^(?:src\/)?pages\//.test(rel)) return null
  m =
    rel.match(/^(?:src\/)?pages\/(?!_|api\/)(.+)\.(?:[jt]sx?|vue|astro)$/) ||
    rel.match(/^app\/pages\/(.+)\.vue$/)
  if (m) return '/' + m[1].replace(/(^|\/)index$/, '')
  return null
}
// Frameworks and plugins that make an address out of a file in pages/.
const pageRouters =
  /^(?:next|astro|nuxt|gatsby|blitz|waku|umi|vike|vitepress|vite-plugin-(?:pages|ssr|ssg)|unplugin-vue-router|generouted|@generouted\/.+|@umijs\/.+|@sveltejs\/kit|vite-plugin-react-pages)$/
function nameFor(route) {
  const leaf = route.split('/').filter(Boolean).at(-1)
  return leaf ? leaf.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' ') : '홈'
}
// The last two names of an address, or the part after the last named one: "orders / edit".
const fullName = (route) => {
  const parts = route.split('/').filter(Boolean)
  const from = Math.max(
    0,
    parts.findLastIndex((x, i) => i < parts.length - 1 && !/^[:[]/.test(x)),
  )
  return clean(parts.slice(from).map(nameFor).join(' / ')) || '홈'
}
const clean = (s) => s?.replace(/\s+/g, ' ').trim().slice(0, maxText.pageTitle)
async function commits(root) {
  try {
    const { stdout } = await execFile(
      '/usr/bin/git',
      [
        '--no-pager',
        '--no-optional-locks',
        ...readOnlyGit.args,
        'log',
        '--no-show-signature',
        '-5',
        '--format=%h %s',
      ],
      {
        cwd: root,
        timeout: 3200,
        maxBuffer: 16000,
        env: readOnlyGit.env(root),
      },
    )
    return stdout
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((i) => i.slice(0, 160))
  } catch {
    return []
  }
}
export async function analyze(root) {
  if (fs.realpathSync(root) !== root || !fs.statSync(root).isDirectory())
    throw Error('연결한 폴더가 이동했어요. 폴더를 다시 선택하세요.')
  const files = {},
    standalone = new Set(),
    routes = new Map(),
    queue = [''],
    links = [],
    aliases = [],
    checklists = [],
    declared = [],
    routers = [],
    // Folders whose file names are addresses, and screens found by the pages/ rule.
    flat = new Set(),
    byPages = new Set(),
    // Files of a router that reads pages/ by itself.
    byFile = new Set(),
    umi = new Set(),
    solid = new Set(),
    hashes = new Map(),
    todo = []
  let count = 0,
    filePages = new Map()
  let framework = '웹 프로젝트',
    budget = 48 * 1024 * 1024,
    truncated = false,
    seen = 0,
    dev = '',
    test = '',
    skipped = 0
  const log = commits(root)
  function route(file, url, title, kind) {
    // Two applications can both own the address "/". Keep each one in the list.
    const app = packageOf(file)?.[1]
    if (app && routes.has(url) && routes.get(url).file !== file) {
      title = (title || nameFor(url)) + ' · ' + app
      url = '/' + app + url.replace(/\/$/, '')
    }
    if (!routes.has(url) && routes.size < 100)
      routes.set(url, { file, url, title: title || nameFor(url), kind })
  }
  while (queue.length) {
    const dir = queue.shift()
    let entries
    try {
      entries = await fs.promises.readdir(path.join(root, dir), { withFileTypes: true })
    } catch (e) {
      if (!dir) throw e
      skipped++
      continue
    }
    for (const entry of entries) {
      if (++seen > maxScan.entries || count >= maxScan.files || budget <= 0) {
        truncated = true
        break
      }
      const rel = path.posix.join(dir, entry.name)
      if (entry.name.startsWith('.') || omitted(rel) || entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        if (rel.split('/').length < 14) queue.push(rel)
        else truncated = true
        continue
      }
      if (!entry.isFile() || !safeName(rel, true)) continue
      count++
      let text
      try {
        if (media.test(rel)) {
          const stat = fs.statSync(sourcePath(root, rel, { asset: true }))
          files[rel] = { hash: hash(stat.mtimeMs + '-' + stat.size), type: 'asset' }
          continue
        }
        text = readText(root, rel)
      } catch {
        skipped++
        continue
      }
      budget -= Buffer.byteLength(text)
      if (/['"]vue-router\/(?:vite|auto(?:-routes)?)['"]/.test(text)) byFile.add(rel)
      const type =
        /\.mdx?$/i.test(rel) || planText.test(rel)
          ? 'doc'
          : isTest(rel)
            ? 'test'
            : /(^|\/)(api|server|services?|controllers?|backend|db)(\.|\/)|\.sql$/.test(rel)
              ? 'server'
              : 'code'
      files[rel] = { hash: hash(text), type }
      if (type === 'code' && /#\/|hash/.test(text))
        hashes.set(rel, { names: hashesIn(text), reads: readsHash(text) })
      if (type === 'doc' && isChecklist.test(rel) && checklists.length < 50) {
        const list = checklist(rel, text)
        if (list.total) checklists.push(list)
      }
      if (aliases.length < 200) aliases.push(...aliasesFrom(rel, text))
      if (rel === 'package.json' || /^(?:apps|packages)\/[^/]+\/package\.json$/.test(rel)) {
        try {
          const pkg = JSON.parse(text),
            deps = { ...pkg.dependencies, ...pkg.devDependencies }
          const found = deps['@sveltejs/kit']
            ? 'SvelteKit'
            : deps.next
              ? 'Next.js'
              : deps.vite
                ? 'Vite'
                : deps.react
                  ? 'React'
                  : deps.vue
                    ? 'Vue'
                    : 'Node.js'
          filePages.set(
            path.posix.dirname(rel).replace(/^\.$/, ''),
            Object.keys(deps).some((name) => pageRouters.test(name)),
          )
          if (deps['@solidjs/router']) solid.add(path.posix.dirname(rel).replace(/^\.$/, ''))
          if (Object.keys(deps).some((name) => /^(?:umi|@umijs\/.+)$/.test(name)))
            umi.add(path.posix.dirname(rel).replace(/^\.$/, ''))
          if (Object.keys(deps).some((name) => name.startsWith('@remix-run/')))
            flat.add(path.posix.join(path.posix.dirname(rel), 'app/routes'))
          if (rel !== 'package.json') {
            if (['웹 프로젝트', 'Node.js'].includes(framework) && found !== 'Node.js') framework = found
            continue
          }
          framework = found
          dev = String(pkg.scripts?.dev || pkg.scripts?.start || '').slice(0, 200)
          test = String(pkg.scripts?.test || '').slice(0, 200)
        } catch {}
      }
      if (type !== 'code' && type !== 'server') continue
      if (archivedHTML(rel)) continue
      const mount = /^experiments\/[^/]+\/index\.html$/.test(rel)
        ? mountFor(rel, references(rel, text, files[rel].hash))
        : null
      if (mount) files[rel].mount = mount
      const url = mount || routeOf(rel)
      if (url !== null) {
        const title = clean(
          text.match(/<title[^>]*>([^<{}]+)</i)?.[1] || text.match(/<h1[^>]*>([^<{}]+)</i)?.[1],
        )
        const html = /\.html?$/i.test(rel)
        // A Vite repository may include separate HTML examples with plain scripts.
        if (html && /^examples?\//.test(rel) && !/<script\b[^>]*\btype\s*=\s*['"]?module\b/i.test(text))
          standalone.add(rel)
        route(rel, url, title, html ? 'html' : 'web')
        if (/(?:^|\/)pages\/.+\.(?:[jt]sx?|vue|astro)$/.test(rel) && routes.get(url)?.file === rel)
          byPages.add(url)
        if (html && routes.get(url)?.file === rel && portraitCanvas(text))
          routes.get(url).portrait = true
      }
      if (mayDeclare(rel, text)) routers.push([rel, text])
      if (/(?:^|\/)app\/routes\.[jt]s$/.test(rel) && flatConfig.test(text))
        flat.add(path.posix.join(path.posix.dirname(rel), flatFolder(text)))
      if (todo.length < maxScan.todo)
        for (const m of text.matchAll(/(?:\/\/|<!--|\/\*)\s*(?:TODO|FIXME)[:\s]+([^\n]{2,120})/gi)) {
          todo.push({ file: rel, text: clean(m[1].replace(/-->|\*\//g, '')) })
          if (todo.length >= maxScan.todo) break
        }
      if (links.length < maxScan.links) {
        for (const ref of references(rel, text, files[rel].hash)) {
          links.push([rel, ref])
          if (links.length >= maxScan.links) {
            truncated = true
            break
          }
        }
      }
    }
    if (truncated && (seen > maxScan.entries || budget <= 0 || count >= maxScan.files)) break
  }
  const isShell = (file) => {
    const dir = /^(?:(.*)\/)?index\.html$/.exec(file)?.[1]
    if (dir === undefined) return false
    const app = dir.replace(/(?:^|\/)(?:public|src)$/, '')
    const owned = declared.some(([from]) => from.startsWith(app ? app + '/' : ''))
    if (!owned && !files[app ? app + '/package.json' : 'package.json']) return false
    const body = readText(root, file).replace(/^[\s\S]*<body[^>]*>/i, '')
    const shown = body
      .replace(/<!--[\s\S]*?-->|<(script|noscript|style)\b[\s\S]*?<\/\1>/gi, '')
      .replace(/<(\w+-root)\b[\s\S]*?<\/\1>|<[^>]*>/gi, '')
    return !shown.trim() && /<\w+-root\b|\bid=["']?(?:root|app|__next|__nuxt)\b/i.test(body)
  }
  // The module a route names is the screen. It is known once every file has been seen.
  for (const folder of flat)
    for (const file of Object.keys(files).sort()) {
      const url = files[file].type !== 'test' && file.startsWith(folder + '/') && flatRoute(file, folder)
      if (url) declared.push([file, url, file, true])
    }
  const open = (from, spec) => {
    const file = resolveReference(files, from, spec, aliases)
    try {
      if (file) return { file, ...(patterns.script.test(file) && { source: readText(root, file) }) }
    } catch {}
  }
  open.nests = (file) => [...solid].some((dir) => !dir || file.startsWith(dir + '/'))
  // One list starts the others, so a part of it is not read again on its own.
  const starts = routers.some(([file, text]) => startsRoutes(file) && isRouteList(file, text))
  const lists = routers.filter(
    ([file, text]) => !starts || startsRoutes(file) || !isRouteList(file, text),
  )
  const texts = new Map(lists)
  let read = lists.map(([file, text]) => ({ file, ...readRoutes(file, text, open) }))
  // A list that is the children of a route in another file has no address of its own.
  const children = new Map()
  for (const { taken } of read)
    for (const { file, start } of taken) children.set(file, (children.get(file) || new Set()).add(start))
  read = read.map((r, i) =>
    children.has(r.file) ? { file: r.file, ...readRoutes(...lists[i], open, children.get(r.file)) } : r,
  )
  // ${match.path}/new in a component that another file shows at an address.
  const placed = new Map()
  for (let round = 0; round < 3; round++) {
    const next = read
      .flatMap((r) => r.places)
      .filter((x) => !placed.has(x.file) && /match/i.test(texts.get(x.file) || ''))
    if (!next.length) break
    for (const { file, base } of next) placed.has(file) || placed.set(file, base)
    read = read.map((r) =>
      next.some((x) => x.file === r.file)
        ? {
            file: r.file,
            ...readRoutes(r.file, texts.get(r.file), open, children.get(r.file), placed.get(r.file)),
          }
        : r,
    )
  }
  const shownAt = new Map()
  for (const { file, mounts } of read)
    for (const { file: to, base } of mounts)
      shownAt.set(to, [...(shownAt.get(to) || []), { file, base }])
  const basesOf = (file, depth = 0) =>
    (depth < 5 ? shownAt.get(file) || [] : []).flatMap((m) => {
      const above = basesOf(m.file, depth + 1)
      return above.length ? above.map((b) => below(b, m.base)) : [m.base]
    })
  const appOf = (file) =>
    [...filePages.keys()]
      .filter((dir) => !dir || file.startsWith(dir + '/'))
      .sort((a, b) => b.length - a.length)[0]
  for (const { file, routes: list } of read) {
    // In a Next.js app a list with paths is a menu, unless a router reads it.
    const app = appOf(file)
    if (filePages.get(app) && !umi.has(app) && !usesRouter(file, texts.get(file))) continue
    const bases = basesOf(file)
    for (const { url, module, file: from = file } of list)
      for (const base of bases.length ? bases : [''])
        declared.push([from, base ? below(base, url) : url, module, module !== file])
  }
  // Without a framework that turns the names in pages/ into addresses, they are only a folder.
  // A page that no readable route shows still says by its file that it is there.
  const fileRouted = new Set([...byFile].map(appOf))
  // Umi with a list of routes looks at nothing else.
  for (const [file] of declared)
    if (umi.has(appOf(file)) && /(?:^|\/)config\/(?:routes|config)\.[jt]s$|(?:^|\/)\.umirc\./.test(file))
      filePages.set(appOf(file) ?? '', false)
  const known = new Set(declared.map(([file]) => appOf(file)))
  // When the route says what it shows, the other files in pages/ are only parts.
  const unread = new Set(
    read.filter((r) => r.vague || (r.unread && !known.has(appOf(r.file)))).map((r) => appOf(r.file)),
  )
  const lost = new Set(read.flatMap((r) => r.lost))
  const views = new Set(read.flatMap((r) => r.views))
  for (const url of byPages) {
    const { file } = routes.get(url)
    const app = appOf(file)
    if (filePages.get(app) !== false || fileRouted.has(app)) continue
    if ((unread.has(app) || lost.has(file)) && !views.has(file)) continue
    // useCart.js and styles.js are parts of a page.
    const part =
      /(?:^|\/)[^/]*[A-Z][^/]*$/.test(url) ||
      (/\.[jt]s$/.test(file) && !/<\w/.test(readText(root, file)))
    if (known.has(app) || part) routes.delete(url)
  }
  for (const [file, url, module, loaded] of declared) {
    const known = module && [module, ...['.tsx', '.jsx', '.ts', '.js'].map((x) => module + x)]
    const from = known?.find((name) => files[name])
    // The address people start from stays, also when it only leads on to another one.
    if (
      url !== '/' &&
      loaded &&
      from &&
      patterns.script.test(from) &&
      !drawsScreen(readText(root, from))
    )
      continue
    route(from || file, url, null, 'web')
  }
  // <div id="root"></div> is where the app draws itself: the address of all its pages is not that
  // of the file.
  const shells = [...routes.values()].filter(
    (s) => s.kind === 'html' && s.file !== 'index.html' && isShell(s.file),
  )
  for (const { file, url, title, kind } of shells) {
    const app = file.replace(/(?:^|\/)(?:(?:public|src)\/)?index\.html$/, '')
    const drawn = declared.some(([from]) => from.startsWith(app ? app + '/' : ''))
    if (routes.has('/') && !drawn) continue
    routes.delete(url)
    if (!routes.has('/')) route(file, '/', title, kind)
  }
  // A real directory at the root wins over an inferred nested application.
  for (const [url, page] of routes) {
    if (
      files[page.file]?.mount === url &&
      (files[url.slice(1) + 'index.html'] || files['public' + url + 'index.html'])
    ) {
      delete files[page.file].mount
      routes.delete(url)
      route(page.file, routeOf(page.file), page.title, page.kind)
    }
  }
  const edges = []
  for (const [from, to] of links) {
    const target = resolveReference(files, from, to, aliases)
    if (target && target !== from && !edges.some((e) => e[0] === from && e[1] === target))
      edges.push([from, target])
  }
  // A page without a build that reads location.hash shows another screen for every name its own
  // scripts write after '#/'.
  for (const page of [...routes.values()]) {
    if (page.kind !== 'html') continue
    const own = new Set([page.file])
    for (const from of own)
      for (const [a, b] of edges) if (a === from && !/\.html?$/i.test(b)) own.add(b)
    const scripts = [...own].map((file) => hashes.get(file)).filter(Boolean)
    if (!scripts.some((x) => x.reads)) continue
    for (const name of new Set(scripts.flatMap((x) => x.names)))
      route(page.file, page.url + '#/' + name, name, 'html')
  }
  const screens = [...routes.values()].sort((a, b) => (a.url !== '/') - (b.url !== '/'))
  // "edit" and ":id" name nothing when several addresses end the same way.
  const same = (title) => screens.filter((s) => s.title === title).length > 1
  const unclear = screens.filter(
    (s) => s.title === nameFor(s.url) && (same(s.title) || /^:/.test(s.title)),
  )
  for (const s of unclear.map((s) => [s, fullName(s.url)])) s[0].title = s[1]
  if (['Vite', 'Next.js', 'React', 'Vue', 'SvelteKit'].includes(framework))
    for (const s of screens) if (framework !== 'Vite' || !standalone.has(s.file)) s.kind = 'web'
  return {
    framework:
      framework === '웹 프로젝트' && screens.some((s) => s.kind === 'html') ? 'HTML' : framework,
    files,
    screens,
    edges,
    aliases,
    todo,
    checklists,
    commits: await log,
    dev,
    test,
    skipped,
    truncated,
    at: Date.now(),
  }
}
export function signature(files, scan) {
  return hash(JSON.stringify(files.map((file) => [file, scan.files[file]?.hash ?? null])))
}
// Bind positive AND negative observations to their scope, not to a model estimate.
// Empty file selections use the project inventory so that an unbound pass cannot live forever.
const linksByScan = new WeakMap()
export function importsFor(scan) {
  if (!linksByScan.has(scan)) {
    const imports = new Map()
    for (const [from, to] of scan.edges || []) {
      if (!/\.(?:[cm]?[jt]sx?|vue|svelte|astro|py|swift|sql|json|css|scss|sass|less)$/i.test(to))
        continue
      if (!imports.has(from)) imports.set(from, [])
      imports.get(from).push(to)
    }
    linksByScan.set(scan, imports)
  }
  return linksByScan.get(scan)
}
export function scopeOf(p, f, scan = p.scan) {
  const ids = [f.screen, ...(f.links || []).map((x) => x.screen)]
  const routes = p.screens.filter((s) => ids.includes(s.id)).map((s) => [s.url, s.file])
  const files = new Set([...(f.files || []), ...routes.map((r) => r[1]).filter(Boolean)])
  const all = ![...files].some((k) => ['code', 'server', 'asset'].includes(scan.files[k]?.type))
  if (all) {
    for (const name of Object.keys(scan.files)) files.add(name)
  } else if (!builtInExample(p, f)) {
    // The built-in checks declare exact dependencies. The first payment uses
    // failed.html but does not exercise the separate retry action on that page.
    // Follow source imports, not links to unrelated pages or images.
    const imports = importsFor(scan)
    for (const from of files) for (const to of imports.get(from) || []) files.add(to)
  }
  const names = [...files].sort()
  const signatureOfFiles = signature(names, scan)
  const meaning = [f.title, f.condition, f.check, f.plan, f.screen, f.box, f.links, routes, p.origin]
  return {
    key: hash(JSON.stringify([...meaning, signatureOfFiles])),
    // The same condition on the same screen, whatever its files contain now.
    base: hash(JSON.stringify(meaning)),
    all,
    hashes: all ? {} : Object.fromEntries(names.map((k) => [k, scan.files[k]?.hash ?? null])),
  }
}
export function proofIsCurrent(p, f, scope = scopeOf(p, f)) {
  const proof = f.proof
  if (
    !proof ||
    typeof proof.pass !== 'boolean' ||
    !proof.note?.trim?.() ||
    !proof.method ||
    !Number.isFinite(proof.at) ||
    !Number.isInteger(proof.version) ||
    proof.version > f.version ||
    !Array.isArray(proof.files) ||
    JSON.stringify(proof.files) !== JSON.stringify(f.files) ||
    (!proof.scope && proof.hash !== signature(f.files, p.scan))
  )
    return false
  // A 1.3 record with no tracked file has no verifiable revision.
  const same = proof.hash === signature(f.files, p.scan)
  if (!proof.scope) return same && !!f.files.length
  if (proof.run && !runStands(p, proof.run)) return false
  if (same && proof.scope.key === scope.key) return true
  const equivalent = f.autoTest?.equivalent
  return (
    proof.method === '자동 실행 검사' &&
    equivalent?.version === proof.version &&
    equivalent.key === scope.key
  )
}
// Find a cited block again after unrelated edits. A changed or repeated block has no place.
export function relocate(p, source) {
  const digest = p.scan.files[source.file]?.hash
  if (!digest || digest === source.digest) return digest && source
  if (!source.print) return
  const text = readText(p.root, source.file)
  if (hash(text) !== digest) return
  const lines = text.split(/\r?\n/)
  const size = source.end - source.start
  const places = []
  for (let i = 0; i + size < lines.length; i++)
    if (hash(lines.slice(i, i + size + 1).join('\n')) === source.print) places.push(i + 1)
  if (places.length === 1) return { ...source, start: places[0], end: places[0] + size, digest }
}
export function printOf(p, { file, start, end, digest }) {
  try {
    const text = readText(p.root, file)
    if (hash(text) !== digest) return
    return hash(
      text
        .split(/\r?\n/)
        .slice(start - 1, end)
        .join('\n'),
    )
  } catch {
    return
  }
}
// Reviewed lines still prove the implementation when other lines of the file change.
// Whether the feature still works is a separate verdict, which does expire.
function keepPin(p, f, pin, scope) {
  if (pin.kind !== 'code' || pin.scope?.base !== scope.base || !f.files.includes(pin.file)) return false
  // A known failure outranks the reviewed code until it is checked again.
  if (f.proof?.pass === false && f.proof.at >= pin.at) return false
  if (Object.entries(pin.scope.hashes).some(([file, digest]) => digest && !p.scan.files[file]))
    return false
  try {
    const moved = relocate(p, pin)
    if (!moved) return false
    Object.assign(pin, moved, { scope })
    return true
  } catch {
    return false
  }
}
// The one place that sends a condition back to be checked again. A changed condition or its
// code ends every result; an added note or place only ends a pass, never a known failure.
export function needsRecheck(f, { passOnly = false } = {}) {
  if ((passOnly ? ['verified'] : ['verified', 'failed', 'check']).includes(f.status)) f.status = 'stale'
}
// The one rule for whether a recorded result and a reviewed place in the code still count.
export const resultStands = (p, f, scope = scopeOf(p, f)) =>
  hasResult(f) &&
  proofIsCurrent(p, f, scope) &&
  f.proof.pass === (f.status === 'verified') &&
  !(
    f.proof.pass &&
    f.proof.method === '격리 단위 테스트' &&
    requiresBrowser(f.title + ' ' + f.condition)
  ) &&
  (f.status === 'failed' || filesPresent(p, f))
export const pinStands = (pin, scope) => !!pin && !pin.expired && pin.scope?.key === scope.key

export function expireEvidence(p) {
  for (const f of p.features) {
    const pin = f.implementation
    if (!hasResult(f) && (!pin || pin.expired)) continue
    const scope = scopeOf(p, f)
    const invalidProof = hasResult(f) && !resultStands(p, f, scope)
    // Records made before 1.20 gain the fingerprint while their file is still unchanged.
    if (pin?.kind === 'code' && pinStands(pin, scope)) {
      if (!pin.print) pin.print = printOf(p, pin)
      pin.scope.base ??= scope.base
    }
    const invalidPin = pin && !pin.expired && !pinStands(pin, scope) && !keepPin(p, f, pin, scope)
    if (invalidPin) {
      pin.expired = true
    }
    if (invalidProof || (invalidPin && f.status === 'check')) needsRecheck(f)
    if (invalidProof || invalidPin) record(p, f, '연결한 파일이나 조건이 변경되어 다시 확인이 필요해요.')
    if (hasResult(f) && !invalidProof && !f.proof.scope) f.proof.scope = scope
  }
}
function initialScreen(s) {
  return {
    ...s,
    id: id(),
    w: s.portrait ? 390 : s.kind === 'html' ? 1024 : 1280,
    h: s.portrait ? 794 : 760,
  }
}
export function projectFrom(root, scan) {
  const screens = scan.screens.map(initialScreen)
  if (!screens.length)
    screens.push({ id: id(), title: '첫 화면', url: '/', file: '', kind: 'web', w: 1280, h: 760 })
  return {
    id: id(),
    root,
    name: path.basename(root),
    scan,
    screens,
    goal: '',
    features: [],
    proposals: [],
    selected: screens[0].id,
    focus: null,
    origin: '',
    activity: [],
    demo: false,
  }
}
export function applyScan(p, scan, stable = new Set()) {
  const previous = p.scan
  let changed = 0
  for (const name of new Set([...Object.keys(previous.files), ...Object.keys(scan.files)])) {
    if (previous.files[name]?.hash !== scan.files[name]?.hash) changed++
  }
  for (const s of scan.screens) {
    const known = p.screens.find((t) => !t.scene && t.url === s.url)
    if (!known) p.screens.push(initialScreen(s))
    else {
      known.file = s.file
      known.kind = s.kind
    }
  }
  if (changed)
    for (const s of p.screens) {
      if (!s.pic || stable.pages?.has(s)) continue
      const related = new Set([
        s.file,
        ...p.features
          .filter((f) => f.screen === s.id || f.links?.some((x) => x.screen === s.id))
          .flatMap((f) => f.files),
      ])
      for (const data of [previous, scan]) {
        for (const [from, to] of data.edges) if (from === s.file && !/\.html?$/.test(to)) related.add(to)
        const imports = importsFor(data)
        for (const from of related) for (const to of imports.get(from) || []) related.add(to)
      }
      if ([...related].some((k) => previous.files[k]?.hash !== scan.files[k]?.hash)) s.outdated = true
    }
  if (changed && p.localRoutes) {
    const invalid = new Set(p.screens.filter((s) => s.outdated).map((s) => s.id))
    p.localRoutes = p.localRoutes.filter((r) => !invalid.has(r.from) && !invalid.has(r.to))
  }
  p.scan = scan
  // Preserve the original evidence. An equivalence only applies to this exact
  // automatic proof and the new scope, never to a manual decision or pin.
  for (const f of stable) f.autoTest.equivalent = { version: f.proof.version, key: scopeOf(p, f).key }
  expireEvidence(p)
  return changed
}
export function record(p, f, label, extra = {}) {
  const item = { id: id(), at: Date.now(), label, ...extra }
  if (f) {
    f.history = [item, ...f.history].slice(0, 80)
    item.version = ++f.version
  }
  p.activity = [{ at: item.at, label, feature: f?.id, name: f?.title }, ...p.activity].slice(0, 60)
  return item
}
export const states = [
  'plan',
  'design',
  'build',
  'backend',
  'connect',
  'unknown',
  'check',
  'failed',
  'verified',
  'stale',
]
export function feature(values) {
  const {
    title,
    condition,
    files,
    screen,
    box,
    issues = [],
    plan = '',
    check = '',
    status = 'unknown',
  } = values
  return {
    id: id(),
    title,
    condition,
    files,
    screen,
    box,
    issues,
    links: [],
    plan,
    check,
    status,
    version: 0,
    history: [],
    messages: [],
    proof: null,
  }
}
// `run` is what a replay depended on, beyond the files the condition names.
export function proof(p, f, pass, note, method, run) {
  const result = {
    pass,
    note,
    method,
    at: Date.now(),
    hash: signature(f.files, p.scan),
    scope: scopeOf(p, f),
    files: [...f.files],
    version: f.version + 1,
    ...(run && { run }),
  }
  if (pass) {
    f.issues = []
    completed(f)
  }
  if (f.implementation?.kind === 'missing') f.implementation.expired = true
  f.proof = result
  f.status = pass ? 'verified' : 'failed'
  record(p, f, pass ? '동작 확인 통과' : '동작 확인 실패', { result })
}
