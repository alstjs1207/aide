import { maxText, pageLimits, inPage } from './limits.mjs'
import { visibleTargets, viewportBox, pageBottom } from './targets.mjs'
import {
  traceInput,
  observeTouch,
  traceData,
  summarizeTouch,
  interactionSources,
} from './interaction.mjs'
import { predict, waitForSpec, finishComparison } from './specs.mjs'
import { startCoverage, endCoverage } from './impact.mjs'
import { scanCollections } from './collections.mjs'
import { BrowserWindow, WebContentsView, nativeImage, session, protocol, net } from 'electron'
import path from 'node:path'
import { listPath } from './public-check.mjs'
import { target } from './locations.mjs'
import { hashOf } from './hash-routes.mjs'
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import { hash, id } from './analyze.mjs'
import { builtFile } from './compiler.mjs'
import { asset, assetResponse, Surfaces } from './render.mjs'
import { recipeCode, playSteps, canTouch } from './runtime.mjs'
import { testScope } from './chat-steps.mjs'
import { picture } from './picture.mjs'
export const surfaces = new Surfaces()
// '#top' is a place on the page. Only '#/shop' names another screen.
const withoutQuery = (hash) =>
  hashOf(
    decodeURIComponent(hash)
      .replace(/[?].*$/, '')
      .replace(/\/$/, ''),
  )

protocol.registerSchemesAsPrivileged(
  ['sf-shot', 'sf-local', 'sf-render'].map((scheme) => ({
    scheme,
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: scheme !== 'sf-shot' },
  })),
)
export function registerShots(folder) {
  protocol.handle('sf-render', (req) => surfaces.handle(req))
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 })
  protocol.handle('sf-shot', ({ url }) => {
    const name = new URL(url).pathname.slice(1)
    if (!/^[a-f0-9]{20}\.png$/.test(name)) return new Response('', { status: 404 })
    return net.fetch(pathToFileURL(path.join(folder, name)).href)
  })
}
// Adds the place of one named element to the views a check looks at, such as a row that the
// pressed button pushed below the fold. An element that is not there, or is there twice, adds none.
const seekView = ({ key, label }, limit) => {
  const flat = (text) => text.trim().replace(/\s+/g, ' ').slice(0, limit)
  const found = [
    ...document.querySelectorAll(key[0] === '#' ? '#' + CSS.escape(key.slice(1)) : key),
  ].filter(
    (el) =>
      el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }) &&
      [el.getAttribute('aria-label'), el.alt, el.innerText, el.placeholder].some(
        (text) => typeof text === 'string' && flat(text) === label,
      ),
  )
  globalThis.aideSeek = found.length === 1 ? found[0] : null
  if (!globalThis.aideSeek) return
  const boxes = []
  for (let at = found[0].parentElement; at; at = at.parentElement) boxes.push(at)
  // What a box cuts off stays cut off. The page takes over what its body says.
  const cuts = (at, axis) => {
    const own = getComputedStyle(at)[axis]
    const page = at === document.documentElement && own === 'visible' && document.body
    return (page ? getComputedStyle(page)[axis] : own) === 'hidden'
  }
  const now = () => boxes.map((at) => [at, at.scrollLeft, at.scrollTop])
  const here = now()
  found[0].scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
  const there = now().map(([at, left, top], i) => [
    at,
    cuts(at, 'overflowX') ? here[i][1] : left,
    cuts(at, 'overflowY') ? here[i][2] : top,
  ])
  for (const [at, left, top] of here) at.scrollTo({ left, top, behavior: 'instant' })
  const [first = [], ...rest] = globalThis.aideViews || []
  // The first view is also how the page is put back, so it has to know every box that moves.
  const start = [...first, ...here.filter(([at]) => !first.some(([x]) => x === at))]
  globalThis.aideViews = [start, ...rest, there]
}
const isErrorPage = (status) => status >= 400
const inspect =
  inPage(function (scanCollections, visibleTargets, bounds, pageBottom) {
    const groups = [...document.querySelectorAll('nav,[role=navigation],[role=menubar],[role=tablist]')]
    function navigation(el) {
      const group = el.closest('nav,[role=navigation],[role=menubar],[role=tablist]')
      if (!group || !el.matches('button,a[href],[role=button],[role=tab],[role=menuitem]')) return {}
      const siblings = [
        ...group.querySelectorAll('button,a[href],[role=button],[role=tab],[role=menuitem]'),
      ]
      return { nav: groups.indexOf(group), order: siblings.indexOf(el) }
    }
    const found = visibleTargets(bounds)
    // Listed before anything below moves the page, and apart from what the first view shows.
    const reach = pageBottom()
    const bottom = Math.min(reach, pageLimits.tall)
    let below = []
    if (bottom > innerHeight) {
      const whole = (el) => bounds(el, bottom)
      const known = new Set(found.map((n) => n.el))
      for (const n of found) {
        const box = whole(n.el)
        if (box[3] !== n.box[3]) n.whole = box
      }
      below = visibleTargets(whole, bottom, pageLimits.listed)
        .filter((n) => !known.has(n.el))
        .map(({ row, ...n }) => n)
    }
    // The button of a check can be further down. The view the page opens with and the one around
    // the button both count, before the action and after it, or scrolling alone would look like a
    // result. The page itself stays where it is.
    let wide
    if (globalThis.aideViews) {
      const move = (places) => {
        for (const [at, left, top] of places) at.scrollTo({ left, top, behavior: 'instant' })
      }
      const here = globalThis.aideViews[0].map(([at]) => [at, at.scrollLeft, at.scrollTop])
      const sought = globalThis.aideSeek
      const extra = sought ? [sought] : []
      wide = found.filter((n) => n.el !== sought)
      const known = new Set(wide.map((n) => n.el))
      for (const places of globalThis.aideViews) {
        move(places)
        for (const n of visibleTargets(bounds, innerHeight, pageLimits.targets, extra))
          if (!known.has(n.el)) {
            known.add(n.el)
            wide.push(n)
          }
      }
      move(here)
      wide.sort((a, b) => (a.el.compareDocumentPosition(b.el) & 4 ? -1 : 1))
      wide = wide.map(({ row, ...n }) => n)
      for (const list of Map.groupBy(wide, (n) => n.key).values())
        if (list.length > 1) list.forEach((n, row) => (n.row = row))
    }
    const pressed = (el) => {
      if (el.matches('input[type=checkbox],input[type=radio]')) return { pressed: el.checked }
      const on = ['aria-pressed', 'aria-checked', 'aria-selected', 'aria-expanded']
        .map((name) => el.getAttribute(name))
        .find((value) => ['true', 'false'].includes(value))
      return on ? { pressed: on === 'true' } : {}
    }
    const read = ({ el, ...target }) => ({
      ...target,
      ...navigation(el),
      ...(globalThis.aideTestScope && {
        scoped:
          el
            .closest('[' + globalThis.aideTestScope.attribute + ']')
            ?.getAttribute(globalThis.aideTestScope.attribute) === globalThis.aideTestScope.value,
      }),
      ...(el.closest('dialog[open],[role=dialog][aria-modal=true]') ? { inDialog: true } : {}),
      ...(el.hasAttribute('role') ? { role: el.getAttribute('role').slice(0, 40) } : {}),
      ...(el.localName === 'canvas' && el.width > 0 && el.height > 0
        ? {
            canvas: { width: el.width, height: el.height, rect: el.getBoundingClientRect().toJSON() },
          }
        : {}),
      // Capture markup identity only, never data URLs, queries or credentials.
      ...(el.localName === 'img'
        ? {
            imagePath: (() => {
              const src = el.getAttribute('src') || ''
              return src.length <= 500 && !/[\\?#:\u0000-\u001f]/.test(src) && !src.startsWith('//')
                ? src
                : ''
            })(),
            alt: (el.getAttribute('alt') || '').slice(0, 160),
            responsive: el.hasAttribute('srcset') || !!el.closest('picture'),
          }
        : {}),
      ...pressed(el),
    })
    const nodes = found.map(read)
    const main = [...document.querySelectorAll('main,[role=main]')].find(
      (el) => el.checkVisibility() && bounds(el)[2] > innerWidth / 2,
    )
    const header = groups.find((el) => el.checkVisibility() && bounds(el)[1] < innerHeight / 4)
    const bar = header?.closest('header,[role=banner]') || header
    const offset = bar?.getBoundingClientRect().bottom || 0
    const start = main?.getBoundingClientRect().top || 0
    const primary = document.querySelector(
      'button.primary,button[type=submit],[role=tab][aria-selected=true]',
    )
    const accent = primary && getComputedStyle(primary).backgroundColor
    const links = [...document.querySelectorAll('a[href^="#/"]')].map((el) => ({
      hash: el
        .getAttribute('href')
        .replace(/[?].*$/, '')
        .replace(/\/$/, ''),
      label: (el.getAttribute('aria-label') || el.innerText || '').trim().replace(/\s+/g, ' '),
      nav: !!el.closest('nav,[role=navigation]'),
    }))
    // The menu names a screen better than a sentence that happens to lead there.
    links.sort((a, b) => b.nav - a.nav)
    const named = new Map()
    for (const { hash, label } of links)
      if (hash.length > 2 && hash.length < 120 && label && !named.has(hash))
        named.set(hash, { hash, label: label.slice(0, 40) })
    const shell = {
      ...(named.size && { hashes: [...named.values()].slice(0, 30) }),
      collections: scanCollections(),
      top:
        Math.min(
          innerHeight,
          Math.max(start < innerHeight / 3 ? start : 0, offset < innerHeight / 3 ? offset : 0),
        ) / innerHeight,
      accent: /^rgb\(\d+, \d+, \d+\)$/.test(accent) ? accent : null,
    }
    return {
      shell,
      state: (document.body?.dataset.state || document.documentElement.dataset.state || '').slice(
        0,
        pageLimits.state,
      ),
      w: innerWidth,
      h: innerHeight,
      nodes,
      ...(bottom > innerHeight && { full: bottom, below: below.map(read) }),
      ...(reach > bottom && { cut: true }),
      complete: true,
      ...(wide && { wide: wide.map(read) }),
      readOnly:
        !!document.querySelector('body > [inert]:only-child') ||
        !!document.querySelector('#root[inert], [data-aide-preview="read-only"]'),
      title: document.title.slice(0, 64),
    }
  }) +
  '(' +
  inPage(scanCollections) +
  ',' +
  inPage(visibleTargets) +
  ',' +
  inPage(viewportBox) +
  ',' +
  inPage(pageBottom) +
  ')'
async function deadline(action, ms = 7500) {
  let timer
  try {
    return await Promise.race([
      action,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('화면이 응답하지 않아요. 다시 실행해 주세요.')), ms)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}
const wait = (time) => new Promise((r) => setTimeout(r, time))
export class Preview {
  constructor(folder, host) {
    this.folder = folder
    this.host = host
    this.partitions = new Map()
    this.missing = new Map()
    this.probes = new Map()
  }
  prefs(p) {
    const key = JSON.stringify([p.id, p.root, p.origin, !!p.probe])
    if (!this.partitions.has(key)) {
      const ses = session.fromPartition(p.probe ? 'aide-probe-' + id() : 'persist:aide-' + hash(key))
      const root = p.root,
        origin = p.origin
      ses.setPermissionRequestHandler((wc, perm, answer) => answer(false))
      ses.setPermissionCheckHandler(() => false)
      ses.on('will-download', (e) => e.preventDefault())
      ses.protocol.handle('sf-local', async (req) => {
        try {
          const u = new URL(req.url)
          if ((!p.probe && u.host !== 'project') || origin || !['GET', 'HEAD'].includes(req.method))
            throw Error()
          const probe = this.probes.get(u.hostname)
          const key = u.pathname + u.search
          if (probe && req.method === 'GET' && listPath(key)) {
            if (probe.requests.size < 5) probe.requests.add(key)
            if (probe.reply?.path === key) {
              probe.replayed = true
              return Response.json(probe.reply.data)
            }
          }
          const { type, data, source } = await asset(root, u, probe?.draft)
          if (probe && source && probe.sources.size < 2000) probe.sources.set(u.href, source)
          return assetResponse(req, data, {
            'Content-Type': type,
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          })
        } catch {
          const u = new URL(req.url)
          const misses = this.missing.get(u.hostname)
          let name = u.pathname
          try {
            name = decodeURIComponent(name)
          } catch {}
          // A name that is not written down still counts: the page may show it once it is there.
          if (
            misses?.size < 60 &&
            /^\/[\p{L}\p{M}\w ./()-]{1,100}$/u.test(name) &&
            !/(?:secret|token|private|\.env|credential)/i.test(name)
          )
            misses.add(name.normalize('NFC'))
          else if (misses) misses.unlisted = true
          return new Response('Not found', { status: 404 })
        }
      })
      ses.webRequest.onBeforeRequest((details, cb) => {
        let ok = false
        try {
          const u = new URL(details.url)
          ok = !!(origin
            ? u.origin === origin || u.origin === origin.replace(/^http/, 'ws')
            : u.protocol === 'sf-local:' && (p.probe || u.host === 'project'))
          if (['data:', 'blob:'].includes(u.protocol) && details.resourceType !== 'mainFrame') ok = true
        } catch {}
        if (
          p.probe &&
          (!['GET', 'HEAD'].includes(details.method) ||
            details.resourceType === 'webSocket' ||
            details.resourceType === 'subFrame')
        )
          ok = false
        cb({ cancel: !ok })
      })
      this.partitions.set(key, ses)
    }
    return {
      session: this.partitions.get(key),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
      backgroundThrottling: false,
      disableDialogs: true,
    }
  }
  async load(wc, p, s) {
    let url = target(p, s)
    if (p.probe) {
      wc.setAudioMuted(true)
      if (!p.origin) {
        wc.probeKey = id()
        this.missing.set(wc.probeKey, new Set())
        this.probes.set(wc.probeKey, {
          requests: new Set(),
          sources: new Map(),
          reply: p.reply,
          draft: p.draft,
        })
        url = url.replace('sf-local://project/', 'sf-local://' + wc.probeKey + '/')
      }
      wc.on('will-redirect', (e) => e.preventDefault())
    }
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    wc.on('will-navigate', (e, href) => {
      if (p.probe || !URL.canParse(href)) {
        e.preventDefault()
        return
      }
      const u = new URL(href)
      if (p.origin ? u.origin !== p.origin : u.protocol !== 'sf-local:' || u.host !== 'project')
        e.preventDefault()
    })
    try {
      const status = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('시간 초과')), 13000)
        let status = 0
        wc.on('did-navigate', (_, url, code) => {
          status = code
        })
        wc.loadURL(url)
          .then(() => resolve(status), reject)
          .finally(() => clearTimeout(timer))
      })
      if (isErrorPage(status)) throw Error('HTTP ' + status)
      await wait(240)
      // Games can finish loading their sprites well after the HTML load event.
      if (s.portrait || s.scene) {
        for (let i = 0; i < 20; i++) {
          const loading = await deadline(
            wc.executeJavaScriptInIsolatedWorld(347, [
              {
                code: "!!document.querySelector('#loading, [aria-busy=true]')?.getClientRects().length",
              },
            ]),
            1200,
          )
          if (!loading) break
          await wait(100)
        }
      }
    } catch {
      throw Error('화면을 열 수 없어요. 실행 주소와 페이지 경로를 확인하세요.')
    }
  }
  async probe(p, s, steps, signal, verify = false, reply, seek, { startAt, scope } = {}) {
    if (signal?.aborted) throw Error('요청을 중지했어요.')
    return this.hidden(
      { ...p, probe: true, trace: verify, reply },
      s,
      async (wc) => {
        const run = (code) => wc.executeJavaScriptInIsolatedWorld(347, [{ code }])
        const look = async () => {
          if (seek) await run(inPage(seekView) + `(${JSON.stringify(seek)},${pageLimits.label})`)
          return run(inspect)
        }
        const abort = () => {
          if (!wc.isDestroyed()) wc.close()
        }
        signal?.addEventListener('abort', abort, { once: true })
        let start, before
        try {
          if (signal?.aborted) throw Error('요청을 중지했어요.')
          if (testScope({ within: scope }))
            await run('globalThis.aideTestScope = ' + JSON.stringify(scope))
          if (Number.isInteger(startAt)) {
            await run(recipeCode(steps.slice(0, startAt)))
            start = await run(inspect)
            steps = steps.slice(startAt)
          }
          const last = steps.at(-1)
          if (last && (verify || last.type === 'click')) {
            await run(recipeCode(steps.slice(0, -1)))
            if (verify) before = await look()
            // The step itself says why its button cannot be found.
            const scrolled =
              last.type === 'click' && (await run(recipeCode([last], { find: true })).catch(() => {}))
            if (scrolled) {
              const start = await look()
              before = { ...(before || start), wide: start.wide }
            }
          }
          const controls = await run(
            recipeCode(last && (verify || last.type === 'click') ? [last] : steps, {
              controls: true,
              requireContent: true,
            }),
          )
          const probe = this.probes.get(wc.probeKey)
          if (reply) await wait(320)
          const meta = await look()
          if (probe) {
            meta.requests = [...probe.requests]
            meta.replayed = !!probe.replayed
          }
          if (!p.origin && meta.nodes.some((n) => n.tag === 'a')) {
            meta.download = await run(inPage(inspectDownload) + '()').catch(() => null)
          }
          return {
            ...meta,
            before,
            ...(start && { start }),
            controls,
            errors: [...wc.pageErrors],
            unavailable: [...(this.missing.get(wc.probeKey) || [])],
            ...(this.missing.get(wc.probeKey)?.unlisted && { unlisted: true }),
            at: Date.now(),
          }
        } catch (error) {
          // The page is gone once this reaches the caller, and with it what it could tell.
          const seen = await run(inspect).catch(() => null)
          throw Object.assign(error, {
            unavailable: [...(this.missing.get(wc.probeKey) || [])],
            readOnly: !!seen?.readOnly,
            errors: [...wc.pageErrors],
            start,
            before,
          })
        } finally {
          signal?.removeEventListener('abort', abort)
        }
      },
      signal,
    )
  }
  // Runs the drawing code in a hidden copy of the page and keeps the picture it returns.
  async picture(p, s, code, signal) {
    const url = await this.hidden(
      { ...p, probe: true },
      s,
      (wc) =>
        wc.executeJavaScript(
          inPage(drawPicture) + '(async()=>{' + code + '\nreturn AidePicture.default()})',
        ),
      signal,
    )
    const data = /^data:image\/png;base64,([A-Za-z\d+/=]+)$/.exec(url || '')?.[1]
    if (!data) throw Error('결과 그림을 만들지 못했어요.')
    const image = nativeImage.createFromBuffer(Buffer.from(data, 'base64'))
    if (image.isEmpty()) throw Error('결과 그림을 만들지 못했어요.')
    const png = image.toPNG()
    const name = hash(png) + '.png'
    fs.writeFileSync(path.join(this.folder, name), png, { mode: 0o600 })
    return { src: 'sf-shot://img/' + name, ...image.getSize() }
  }
  async interaction(p, s, node, signal, gesture = 'tap', point) {
    const fallback = (message) => ({ message, refs: p.offline ? [] : interactionSources(p, s, node) })
    if (p.offline || p.origin || s.kind !== 'html' || s.outdated || (s.scene && !Array.isArray(s.steps)))
      return fallback('최신 로컬 HTML 화면에서만 입력을 재현해요.')
    const rules = predict(p, s, node, gesture)
    if (!canTouch(node)) return fallback('이 요소는 터치 재현 대상이 아니에요.')
    try {
      return await this.hidden(
        { ...p, probe: true, trace: true, interactionTimeout: 16500 + waitForSpec(rules) },
        s,
        async (wc) => {
          const abort = () => {
            if (!wc.isDestroyed()) wc.close()
          }
          const run = (code) => wc.executeJavaScriptInIsolatedWorld(347, [{ code }])
          if (signal.aborted) throw Error()
          signal.addEventListener('abort', abort, { once: true })
          try {
            await run(recipeCode(s.steps || [], { requireContent: true }))
            await wc.executeJavaScript(inPage(traceInput) + '()')
            const { key, label, box } = node
            const result = await run(
              inPage(playSteps) +
                '([],' +
                JSON.stringify({ touch: { key, label, box, point } }) +
                ',' +
                inPage(observeTouch) +
                ')',
            )
            if (!result) return fallback('안전하게 재현할 수 있는 단일 요소인지 확인하지 못했어요.')
            // Deliver input only to this hidden, local probe. Native pointer capture
            // allows the page to distinguish a short tap, a hold and a drag.
            if (!wc.debugger.isAttached()) wc.debugger.attach()
            const touch = (type, x) =>
              wc.debugger.sendCommand('Input.dispatchTouchEvent', {
                type,
                touchPoints: x === undefined ? [] : [{ x, y: result.y, id: 1 }],
              })
            await touch('touchStart', result.x)
            if (gesture === 'hold') await wait(950)
            if (gesture === 'drag')
              for (let i = 1; i <= 6; i++) {
                await wait(28)
                await touch('touchMove', result.x + (Math.min(90, result.width * 0.38) * i) / 6)
              }
            await touch('touchEnd')
            await wait(45)
            const animations = await run('window.__aideEffects()')
            const calls = traceData(await wc.executeJavaScript('window.__aideInputCalls()'), wc.probeKey)
            await wait(330)
            const first = await run('window.__aideObserve()')
            const expected = waitForSpec(rules)
            const end = Math.max(
              expected ? expected + 650 : 0,
              ...calls
                .filter((c) => c.kind === 'timer' && c.ms <= pageLimits.timer)
                .map((c) => c.ms || 0),
            )
            let later
            if (end > first.elapsed) {
              await wait(end - first.elapsed + 320)
              if (signal.aborted) throw Error()
              later = await run('window.__aideObserve()')
            }
            return {
              ...summarizeTouch({ ...result, animations, calls, first, later }),
              rules,
              trace: (later || first).trace,
              hint: result.hint,
              observed: true,
              refs: interactionSources(p, s, node, calls, animations),
            }
          } finally {
            signal.removeEventListener('abort', abort)
          }
        },
        signal,
      )
    } catch {
      return signal.aborted
        ? {}
        : fallback('같은 위치에서 입력을 재현하지 못했어요. 화면을 갱신해 주세요.')
    }
  }
  async snap(wc) {
    await deadline(
      wc.executeJavaScriptInIsolatedWorld(347, [{ code: recipeCode([], { requireContent: true }) }]),
    )
    const meta = await deadline(wc.executeJavaScriptInIsolatedWorld(347, [{ code: inspect }]))
    const capture = () => deadline(wc.capturePage(undefined, { stayHidden: true, stayAwake: true }))
    const frame = async () => {
      const image = await capture()
      if (image.isEmpty()) throw Error('화면 캡처에 실패했어요. 다시 시도해 주세요.')
      return image
    }
    const image = await frame().catch(async (error) => {
      if (wc.isDestroyed()) throw error
      await wait(120)
      return frame()
    })
    const png = (image.getSize().width > 1500 ? image.resize({ width: 1500 }) : image).toPNG()
    const name = hash(png) + '.png'
    fs.writeFileSync(path.join(this.folder, name), png, { mode: 0o600 })
    return { ...meta, src: 'sf-shot://img/' + name, at: Date.now() }
  }
  // A stop ends the hidden page at once, also while it is still loading.
  async hidden(p, s, fn, signal) {
    if (signal?.aborted) throw Error('요청을 중지했어요.')
    let stop
    const stopped = new Promise((_, reject) => {
      stop = () => reject(Error('요청을 중지했어요.'))
      signal?.addEventListener('abort', stop, { once: true })
    })
    const win = new BrowserWindow({
      width: s.w,
      height: s.h,
      useContentSize: true,
      frame: false,
      show: false,
      paintWhenInitiallyHidden: true,
      webPreferences: this.prefs(p),
    })
    const wc = win.webContents
    // What the page itself could not run. A missing picture or a server out of reach is not that.
    wc.pageErrors = []
    wc.on('console-message', (details) => {
      if (details.level !== 'error' || !/^Uncaught\b/.test(details.message)) return
      const file = URL.canParse(details.sourceId) ? new URL(details.sourceId).pathname.slice(1) : ''
      const at = file && ' · ' + decodeURIComponent(file) + ' ' + details.lineNumber + '행'
      if (wc.pageErrors.length < 5) wc.pageErrors.push(details.message.slice(0, maxText.error) + at)
    })
    const work = async () => {
      const trace = p.trace && !p.origin
      if (trace) await deadline(wc.loadURL('about:blank'))
      const enabled = trace && (await deadline(startCoverage(wc), 1800).catch(() => false))
      await this.load(wc, p, s)
      const result = await deadline(fn(win.webContents), p.interactionTimeout || 16500)
      const entries = []
      if (trace && result && (result.observed || result.nodes))
        result.dependencies = await deadline(
          endCoverage(wc, this.probes.get(wc.probeKey), p, s, enabled, entries),
          3000,
        ).catch(() => null)
      if (result?.observed) finishComparison(p, result, entries)
      return result
    }
    const working = work()
    try {
      return await Promise.race([working, stopped])
    } finally {
      // Whatever still runs in the closed page fails on its own and has no reader left.
      working.catch(() => {})
      signal?.removeEventListener('abort', stop)
      this.probes.delete(wc.probeKey)
      this.missing.delete(wc.probeKey)
      if (!win.isDestroyed()) {
        win.destroy()
      }
    }
  }
  async capture(p, s, signal) {
    if (s.scene) {
      if (p.origin || s.kind !== 'html' || !Array.isArray(s.steps))
        throw Error('저장한 장면은 실행 중에 해당 화면으로 이동해 갱신하세요.')
      const base = p.screens.find((page) => page.id === s.auto?.base) || s
      const meta = await this.probe(p, { ...base, w: s.w, h: s.h }, s.steps, signal)
      if (s.auto?.state && meta.state !== s.auto.state) throw Error('저장한 상태에 도달하지 못했어요.')
      s.pic = picture(meta, id())
      delete s.outdated
      delete s.error
      return s.pic
    }
    if (!p.origin && s.file === 'index.html' && builtFile(p.root, s.file)) {
      s.pic = picture(await this.probe(p, s, [], signal), id())
      delete s.outdated
      return s.pic
    }
    const pic = await this.hidden(p, s, (wc) => this.snap(wc), signal)
    s.pic = pic
    delete s.outdated
    return pic
  }
  async open(p, s, bounds) {
    this.close()
    const view = new WebContentsView({ webPreferences: this.prefs(p) })
    this.view = view
    view.webContents.on('before-input-event', (event, input) => {
      if (
        input.type === 'keyDown' &&
        (input.meta || input.control) &&
        input.shift &&
        input.code === 'KeyS'
      ) {
        event.preventDefault()
        if (!input.isAutoRepeat && !this.host.isDestroyed())
          this.host.webContents.send('navigate', 'saveScene')
      }
    })
    view.webContents.on('did-navigate', (_, url, status) => {
      view.failed = isErrorPage(status)
    })
    this.host.contentView.addChildView(view)
    this.resize(bounds)
    try {
      await this.load(view.webContents, p, s)
      await view.webContents.executeJavaScriptInIsolatedWorld(347, [
        { code: recipeCode([], { record: true }) },
      ])
    } catch (e) {
      if (view === this.view) this.close()
      throw e
    }
  }
  resize(b) {
    if (!this.view) return
    const [w, h] = this.host.getContentSize()
    const x = Math.max(0, Math.round(b.x)),
      y = Math.max(52, Math.round(b.y))
    this.view.setBounds({
      x,
      y,
      width: Math.max(1, Math.min(Math.round(b.width), w - x)),
      height: Math.max(1, Math.min(Math.round(b.height), h - y)),
    })
  }
  async keep(p, { scene, title, replace } = {}) {
    if (!this.view || this.view.failed || this.view.webContents.isLoadingMainFrame())
      throw Error('프로젝트의 실행 화면을 다시 열어 주세요.')
    const wc = this.view.webContents
    const url = new URL(wc.getURL())
    if (p.origin ? url.origin !== p.origin : url.protocol !== 'sf-local:' || url.hostname !== 'project')
      throw Error('프로젝트의 실행 화면을 다시 열어 주세요.')
    const pic = await this.snap(wc)
    const file = p.origin ? '' : decodeURIComponent(url.pathname.slice(1)) || 'index.html'
    const route = withoutQuery(url.hash)
    const sameRoute = (item) =>
      (p.origin || hashOf(item.url) === route) &&
      (p.origin
        ? new URL(item.url, p.origin).pathname === url.pathname
        : item.file?.normalize('NFC') === file.normalize('NFC') ||
          (item.kind === 'html' && new URL(target(p, item)).pathname === url.pathname))
    const current = p.screens.find((item) => item.id === p.selected)
    const base = p.screens.find((item) => !item.scene && sameRoute(item))
    if (replace && (!current?.scene || !sameRoute(current)))
      throw Error('선택한 장면의 경로로 돌아간 뒤 갱신하세요.')
    let s = replace ? current : base
    if (scene || !s) {
      s = {
        id: id(),
        url: base?.url ?? (p.origin ? url.pathname : (file === 'index.html' ? '/' : '/' + file) + route),
        title: pic.title || url.pathname,
        file: base?.file || file,
        kind: base?.kind || (p.origin ? 'web' : 'html'),
        w: pic.w,
        h: pic.h,
      }
      if (scene) {
        const group = p.screens.filter(sameRoute)
        s.scene = true
        s.title = title || '장면 ' + (group.filter((x) => x.scene).length + 1)
        const after = group.at(-1)
        p.screens.splice(after ? p.screens.indexOf(after) + 1 : p.screens.length, 0, s)
      } else {
        const first = p.screens.findIndex(sameRoute)
        p.screens.splice(first < 0 ? p.screens.length : first, 0, s)
      }
    }
    const steps = await wc.executeJavaScriptInIsolatedWorld(347, [{ code: 'globalThis.aideSteps||[]' }])
    if (s.scene || steps.length) s.steps = steps
    else delete s.steps
    if (steps.length) pic.imported = true
    s.pic = pic
    delete s.outdated
    if (!scene) this.close()
    return s
  }
  close() {
    if (this.view) {
      if (!this.host.isDestroyed()) this.host.contentView.removeChildView(this.view)
      this.view.webContents.session.flushStorageData()
      this.view.webContents.close()
      this.view = null
    }
  }
}

// The page hands back a finished canvas or a PNG. Anything else, or a picture in one color,
// shows nothing worth confirming.
async function drawPicture(draw) {
  const made = await draw()
  const drawable = made instanceof Blob ? await createImageBitmap(made) : made
  const { width, height } = drawable || {}
  if (!(width > 0 && height > 0 && width <= pageLimits.side && height <= pageLimits.side)) return
  const scale = Math.min(1, 1400 / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d', { willReadFrequently: true })
  context.drawImage(drawable, 0, 0, canvas.width, canvas.height)
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
  const pixels = new Uint32Array(data.buffer)
  if (pixels.every((v) => v === pixels[0])) return
  return canvas.toDataURL('image/png')
}
// Inspect a generated browser blob without granting filesystem or sharing access.
async function inspectDownload() {
  const read = async (a) => {
    try {
      const blob = await (await fetch(a.href)).blob()
      if (blob.type !== 'image/png' || blob.size > pageLimits.bytes) return
      const data = await blob.arrayBuffer()
      const view = new DataView(data)
      if (
        view.getUint32(0) !== 0x89504e47 ||
        view.getUint32(4) !== 0x0d0a1a0a ||
        view.getUint32(16) > pageLimits.side ||
        view.getUint32(20) > pageLimits.side
      )
        return
      const image = await createImageBitmap(blob)
      const size = [image.width, image.height]
      image.close()
      return { size, bytes: new Uint8Array(data) }
    } catch {
      return
    }
  }
  const shown = (selector) =>
    [...document.querySelectorAll(selector)].filter((a) => a.getClientRects().length)
  for (let i = 0; i < 9; i++) {
    const a = shown('a[download][href^="blob:"]')[0]
    if (a) {
      const saved = await read(a)
      if (!saved) return
      const { size, bytes } = saved
      // Every other link to a made picture is read as well. One of them can be broken.
      const links = []
      for (const link of shown('a[href^="blob:"]').slice(0, 6)) {
        const other = link === a ? saved : await read(link)
        links.push({
          label: (link.getAttribute('aria-label') || link.textContent).trim().slice(0, 60),
          opens: !link.hasAttribute('download'),
          same: other?.bytes.length === bytes.length && other.bytes.every((v, k) => v === bytes[k]),
        })
      }
      return {
        kind: 'download',
        links,
        note:
          '다운로드 링크에 연결된 PNG 디코딩 성공 · ' +
          size.join(' × ') +
          ' · ' +
          bytes.length +
          '바이트 (디스크 저장 제외)' +
          links
            .filter((x) => x.opens)
            .map(
              (x) =>
                ' · ‘' + x.label + '’ 링크는 ' + (x.same ? '같은 이미지' : '다른 결과이거나 열 수 없음'),
            )
            .join(''),
      }
    }
    if (!document.querySelector('a[download]')) return
    await new Promise((r) => setTimeout(r, 130))
  }
}
