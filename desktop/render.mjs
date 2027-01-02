import { inPage, pageLimits } from './limits.mjs'
import { scanCollections, validSlot } from './collections.mjs'
import { heightOf, visibleParts, visibleTargets, viewportBox } from './targets.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { experimentEntry, mountFor } from './static-paths.mjs'
import { references } from './references.mjs'
import { id, readText, safeName, sourcePath } from './analyze.mjs'
import { builtFile } from './compiler.mjs'
import { target, originOf } from './locations.mjs'
import { recipeCode } from './runtime.mjs'

const mime = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  css: 'text/css',
  js: 'text/javascript',
  mjs: 'text/javascript',
  svg: 'image/svg+xml',
  json: 'application/json',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  avif: 'image/avif',
  gif: 'image/gif',
  ico: 'image/x-icon',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  mp4: 'video/mp4',
}
const limit = 12_000_000
const isMedia = (type) => /^(audio|video)\//.test(type)
const byteLimit = (type) => (isMedia(type) ? 24_000_000 : limit)

// Chromium may request just the MP4 metadata or resume playback from a byte offset.
// Serve one range from the already bounded file, never forwarding request headers.
export function assetResponse(req, data, headers) {
  let status = 200
  if (isMedia(headers['Content-Type'])) {
    const length = data.length
    headers['Accept-Ranges'] = 'bytes'
    const range = req.method === 'GET' && req.headers?.get('range')
    const match = range && /^bytes=(\d*)-(\d*)$/.exec(range)
    if (match && (match[1] || match[2])) {
      const start = match[1] ? Number(match[1]) : Math.max(0, length - Number(match[2]))
      const end = match[1] && match[2] ? Math.min(Number(match[2]), length - 1) : length - 1
      if (start > end)
        return new Response(null, {
          status: 416,
          headers: { ...headers, 'Content-Range': 'bytes */' + length },
        })
      status = 206
      headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + length
      data = data.subarray(start, end + 1)
    }
    headers['Content-Length'] = String(data.length)
  }
  return new Response(req.method === 'HEAD' ? null : data, { status, headers })
}
function localFile(root, name, directory) {
  if (!safeName(name, true)) throw Error()
  const file = (rel) => sourcePath(root, rel, { asset: true })
  try {
    return file(name)
  } catch {
    try {
      return file('public/' + name)
    } catch {
      const entry = experimentEntry(name)
      if (!entry) throw Error()
      const refs = references(entry, readText(root, entry))
      const mount = mountFor(entry, refs)
      if (!mount) throw Error()
      // Only use the SPA entry for directory links declared by this app.
      if (directory && (directory === mount || refs.includes(directory))) return file(entry)
      return file('experiments/' + name)
    }
  }
}
// `draft` lays the files of a proposal over the project. See outcome.mjs.
export async function asset(root, u, draft) {
  const pathname = decodeURIComponent(u.pathname)
  const directory = pathname.endsWith('/') ? pathname : ''
  const name = pathname.slice(1) + (directory ? 'index.html' : '')
  const built = draft?.output ? draft.output.get(name) : builtFile(root, name)
  if (built) return built
  const type = mime[path.extname(name).toLowerCase().slice(1)]
  if (!type) throw Error()
  const proposed = (source) =>
    draft?.files.has(source) && { type, data: Buffer.from(draft.files.get(source)), source }
  const added = proposed(name) || proposed('public/' + name)
  if (added) return added
  const file = localFile(root, name, directory)
  const changed = proposed(path.relative(root, file).split(path.sep).join('/'))
  if (changed) return changed
  if (fs.statSync(file).size > byteLimit(type)) throw Error()
  return { type, data: await fs.promises.readFile(file), source: path.relative(root, file) }
}
// Local development servers are opt-in. Never proxy credentials, mutations or redirects.
async function served(origin, u) {
  const url = new URL(u.pathname + u.search, originOf(origin))
  if (url.origin !== origin) throw Error()
  const r = await fetch(url, {
    redirect: 'error',
    credentials: 'omit',
    signal: AbortSignal.timeout(5000),
  })
  if (!r.ok || !r.body) throw Error()
  const maxBytes = byteLimit(r.headers.get('content-type'))
  const chunks = []
  let length = 0
  for await (const chunk of r.body) {
    if ((length += chunk.length) > maxBytes) throw Error()
    chunks.push(chunk)
  }
  return {
    type: r.headers.get('content-type') || 'application/octet-stream',
    data: Buffer.concat(chunks),
  }
}
// Chromium pauses animation callbacks for out-of-view cross-origin frames. Give each
// requested callback one bounded fallback until the scene is ready, including in a scrolled grid.
function installClock() {
  const frame = window.requestAnimationFrame.bind(window)
  const cancel = window.cancelAnimationFrame.bind(window)
  const pending = new Map()
  let frozen = false
  window.cancelAnimationFrame = (id) => {
    if (pending.has(id)) clearTimeout(pending.get(id))
    pending.delete(id)
    cancel(id)
  }
  window.requestAnimationFrame = (fn) => {
    if (frozen) return 0
    const id = frame(finish)
    function finish(time) {
      if (!pending.has(id)) return
      window.cancelAnimationFrame(id)
      if (!frozen) fn(time)
    }
    pending.set(
      id,
      setTimeout(() => finish(performance.now()), 55),
    )
    return id
  }
  return () => {
    frozen = true
    for (const id of pending.keys()) window.cancelAnimationFrame(id)
  }
}
// Goal-only DOM spacers, never included in the analysis or proof browser.
// Send numeric positions back to the outer overlay, not DOM content.
function reserve(slots) {
  const groups = [...document.querySelectorAll('nav,[role=navigation],[role=menubar],[role=tablist]')]
  const selector = 'button,a[href],[role=button],[role=tab],[role=menuitem]'
  const members = groups.map((group) => [...group.querySelectorAll(selector)])
  const rect = (el) => {
    const r = el.getBoundingClientRect()
    return [r.left / innerWidth, r.top / innerHeight, r.width / innerWidth, r.height / innerHeight]
  }
  const placed = []
  const spaces = slots.map(({ nav, before, after, width }) => {
    const left = members[nav]?.[before],
      right = members[nav]?.[after]
    if (!left || !right) return null
    let a = left,
      b = right
    while (
      a.parentElement !== b.parentElement &&
      a.parentElement !== groups[nav] &&
      b.parentElement !== groups[nav]
    ) {
      a = a.parentElement
      b = b.parentElement
    }
    if (a.parentElement !== b.parentElement) return null
    const el = document.createElement('span')
    const height = Math.min(left.getBoundingClientRect().height, right.getBoundingClientRect().height)
    Object.assign(el.style, {
      display: 'inline-block',
      width: width + 'px',
      height: height + 'px',
      flex: 'none',
      alignSelf: 'center',
      verticalAlign: 'middle',
      pointerEvents: 'none',
    })
    el.setAttribute('aria-hidden', 'true')
    b.before(el)
    const r = el.getBoundingClientRect()
    const l = left.getBoundingClientRect(),
      t = right.getBoundingClientRect()
    const intersects = (other) => {
      const b = other.getBoundingClientRect()
      return b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top
    }
    if (
      !r.width ||
      r.left < 0 ||
      r.right > innerWidth ||
      r.top < 0 ||
      r.bottom > innerHeight ||
      r.left < l.right ||
      r.right > t.left ||
      r.top >= l.bottom ||
      r.bottom <= l.top ||
      [...members[nav], ...placed].some(intersects)
    ) {
      el.remove()
      return null
    }
    placed.push(el)
    return el
  })
  return {
    boxes: spaces.map((el) => el && rect(el)),
    rows: slots.map(({ nav }) => members[nav]?.map(rect)),
  }
}
// Inserting a tile can move every subsequent item and scroll previously unseen
// controls into view. Track the same DOM elements across both layouts.
function reserveCollection(slot, scan, targets, bounds, bottom, most) {
  const before = new Map(targets(bounds, bottom, most).map(({ el, box }) => [el, box]))
  const page = document.documentElement
  const [start, height] = [scrollY, page.scrollHeight]
  const collection = scan(slot)
  if (!collection) return null
  // A page drawn as a whole is not scrolled to the place. It is as much longer as the new item.
  const whole = bottom > innerHeight
  if (whole) {
    collection[1] += (scrollY - start) / innerHeight
    scrollTo({ top: start, left: scrollX, behavior: 'instant' })
    bottom += page.scrollHeight - height
  }
  return {
    collection,
    ...(whole && { full: bottom }),
    targets: targets((el) => bounds(el, bottom), bottom, most).map(({ el, ...target }) => ({
      ...target,
      before: before.get(el),
    })),
  }
}
// The canvas draws a long page one view at a time, in a window of its real size. A taller window
// would stretch everything that is as high as the window. Only the canvas asks for this.
function scrollViews() {
  const start = scrollY
  let pinned
  addEventListener('message', async (e) => {
    if (e.source !== parent || e.data?.kind !== 'aide-scroll') return
    if (!pinned) {
      pinned = true
      // A bar that lies over the page would be drawn too. One that takes up room keeps it.
      const page = document.documentElement
      if (page.clientWidth === innerWidth) page.style.setProperty('scrollbar-width', 'none', 'important')
      else page.style.setProperty('scrollbar-color', 'transparent transparent', 'important')
      for (const el of document.querySelectorAll('body *')) {
        const { position } = getComputedStyle(el)
        // What stays in view belongs to the first one. A backdrop of the whole page stays.
        if (position === 'fixed') {
          const r = el.getBoundingClientRect()
          const backdrop = r.width >= innerWidth - 1 && r.height >= innerHeight - 1
          if (!backdrop) el.style.setProperty('opacity', '0', 'important')
        } else if (position === 'sticky') {
          el.style.setProperty('position', 'relative', 'important')
          el.style.setProperty('inset', 'auto', 'important')
        }
      }
    }
    scrollTo({ top: start + e.data.top, left: scrollX, behavior: 'instant' })
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    await wait(60)
    // A picture can be loaded and still not be ready to paint.
    const shown = [...document.images].filter((el) => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.bottom > 0 && r.top < innerHeight
    })
    await Promise.race([Promise.allSettled(shown.map((el) => el.decode())), wait(1500)])
    parent.postMessage({ kind: 'aide-scrolled', top: scrollY - start }, '*')
  })
}
function instrument(html, s) {
  const script = recipeCode(s.steps || [], {
    wait: true,
    requireContent: true,
    localInput: s.localInput,
    expected: s.pic?.state || '',
  }).replace(/<\/script/gi, '<\\/script')
  // Stop the animation clock at the chosen scene. The live, interactive player has no such hook.
  const inject =
    '<script>(()=>{const freeze=(' +
    String(installClock) +
    ')();' +
    'const bottom=Math.max(innerHeight,' +
    (s.pic?.full || 0) +
    '),bounds=(el,end=bottom)=>(' +
    inPage(viewportBox) +
    ')(el,end);' +
    'const signal=(ok,geometry)=>{let parts=[];try{if(ok)parts=(' +
    inPage(visibleParts) +
    ')(bounds,' +
    (s.pic?.full ? pageLimits.listed : pageLimits.targets) +
    ')}catch{}freeze();if(ok)(' +
    String(scrollViews) +
    ')();parent.postMessage({kind:"aide-render",ok,geometry:{...geometry,parts}},"*")};' +
    'addEventListener("load",async()=>{try{await ' +
    script +
    ';await new Promise(r=>setTimeout(r,90));signal(true,' +
    (s.collection
      ? '(' +
        String(reserveCollection) +
        ')(' +
        JSON.stringify(s.collection) +
        ',' +
        inPage(scanCollections) +
        ',' +
        inPage(visibleTargets) +
        ',bounds,bottom,' +
        (s.pic?.full ? pageLimits.listed : pageLimits.targets) +
        ')'
      : s.slots?.length
        ? '(' + String(reserve) + ')(' + JSON.stringify(s.slots) + ')'
        : 'null') +
    ')}catch{signal(false)}},{once:true})})()</script>'
  return /<head\b[^>]*>/i.test(html)
    ? html.replace(/<head\b[^>]*>/i, (m) => m + inject)
    : html.replace(/^(?:\s*<!doctype[^>]*>)?/i, (m) => m + inject)
}
const csp =
  "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-src 'none'; object-src 'none'; worker-src 'none'"
export class Surfaces {
  entries = new Map()
  issue(p, s, slots, collection, draft, tall) {
    if (!p || p.offline || !s?.pic) throw Error('실행 화면을 확인하세요.')
    if (s.scene && !Array.isArray(s.steps)) throw Error('이전 장면은 실행에서 다시 저장해 주세요.')
    if (collection && !validSlot(collection)) throw Error('목록 위치를 확인하세요.')
    const u = new URL(target(p, s))
    const key = id()
    const url = 'sf-render://' + key + u.pathname + u.search + u.hash
    this.entries.set(key, {
      url,
      project: p.id,
      root: p.root,
      origin: p.origin,
      draft,
      path: u.pathname,
      screen: {
        localInput: !p.origin,
        collection: collection && {
          index: collection.index,
          count: collection.count,
          position: collection.position,
          fingerprint: collection.fingerprint,
        },
        slots: Array.isArray(slots)
          ? slots.map(({ nav, before, after, width }) => {
              if (![nav, before, after, width].every((n) => Number.isSafeInteger(n) && n >= 0))
                throw Error('시안 위치를 확인하세요.')
              return { nav, before, after, width }
            })
          : [],
        steps: s.steps,
        pic: {
          state: s.pic.state,
          w: s.pic.w,
          h: s.pic.h,
          full: tall && heightOf(s.pic) > 1 ? Math.min(s.pic.full, pageLimits.tall) : 0,
        },
      },
    })
    return { url }
  }
  forget(url) {
    if (URL.canParse(url)) this.entries.delete(new URL(url).hostname)
  }
  async handle(req) {
    try {
      const u = new URL(req.url),
        entry = this.entries.get(u.hostname)
      if (!entry || !['GET', 'HEAD'].includes(req.method) || u.port || u.username || u.password)
        throw Error()
      const { type, data } = entry.origin
        ? await served(entry.origin, u)
        : await asset(entry.root, u, entry.draft)
      const html = /^text\/html\b/i.test(type)
      if (html && u.pathname !== entry.path) throw Error()
      return assetResponse(req, html ? instrument(data.toString(), entry.screen) : data, {
        'Content-Type': type,
        'Content-Security-Policy': csp,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      })
    } catch {
      return new Response('Not found', { status: 404 })
    }
  }
}
