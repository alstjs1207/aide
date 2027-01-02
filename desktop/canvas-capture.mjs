import { BrowserWindow, session } from 'electron'
import { pageLimits } from './limits.mjs'

// Render the whole scene at its own viewport size, even when only one corner is
// visible on the board. The project still runs in its own sandboxed sf-render
// frame. Neither the board's controls nor any part of the desktop can be captured.
function loadFrame(url) {
  return new Promise((resolve) => {
    document.body.style.margin = '0'
    const frame = document.createElement('iframe')
    frame.style.cssText = 'display:block;border:none;width:100vw;height:100vh'
    frame.sandbox = 'allow-scripts allow-same-origin'
    frame.referrerPolicy = 'no-referrer'
    addEventListener('message', function received(e) {
      if (e.source !== frame.contentWindow || e.data?.kind !== 'aide-render') return
      removeEventListener('message', received)
      if (e.data.ok !== true) return resolve(null)
      // Wait for a compositor frame after layout adjustments (e.g. a menu spacer).
      requestAnimationFrame(() => requestAnimationFrame(() => resolve({ geometry: e.data.geometry })))
    })
    frame.src = url
    document.body.append(frame)
  })
}

// Moves the page in the frame and answers how far it really went.
function scrollFrame(top) {
  return new Promise((resolve) => {
    const frame = document.querySelector('iframe').contentWindow
    const timer = setTimeout(() => done(null), 3000)
    function done(at) {
      clearTimeout(timer)
      removeEventListener('message', received)
      if (at === null) return resolve(null)
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(at)))
    }
    function received(e) {
      if (e.source === frame && e.data?.kind === 'aide-scrolled')
        done(Number.isFinite(e.data.top) ? e.data.top : null)
    }
    addEventListener('message', received)
    frame.postMessage({ kind: 'aide-scroll', top }, '*')
  })
}

export class CanvasCapture {
  constructor(surfaces) {
    this.surfaces = surfaces
    this.session = session.fromPartition('aide-canvas')
    this.session.setPermissionRequestHandler((wc, permission, done) => done(false))
    this.session.setPermissionCheckHandler(() => false)
    this.session.on('will-download', (event) => event.preventDefault())
    this.session.protocol.handle('sf-render', (req) => surfaces.handle(req))
    this.active = new Map()
    this.queue = new Map()
  }

  capture(project, url) {
    if (typeof url !== 'string' || !URL.canParse(url)) return null
    const entry = this.surfaces.entries.get(new URL(url).hostname)
    if (
      !entry ||
      entry.project !== project ||
      entry.url !== url ||
      this.active.has(url) ||
      this.queue.has(url)
    )
      return null
    return new Promise((resolve) => {
      this.queue.set(url, { entry, resolve })
      this.pump()
    })
  }

  cancel(url) {
    this.queue.get(url)?.resolve(null)
    this.queue.delete(url)
    this.active.get(url)?.()
  }

  close() {
    for (const url of this.queue.keys()) this.cancel(url)
    for (const cancel of this.active.values()) cancel()
  }

  pump() {
    while (this.active.size < 2 && this.queue.size) {
      const [url, { entry, resolve }] = this.queue.entries().next().value
      this.queue.delete(url)
      this.render(url, entry)
        .catch(() => null)
        .then(resolve)
        .finally(() => {
          this.active.delete(url)
          this.pump()
        })
    }
  }

  async render(url, entry) {
    const { w, h, full } = entry.screen.pic
    if (![w, h].every((n) => Number.isSafeInteger(n) && n > 0 && n <= 4096) || w * h > 4000000)
      return null
    const win = new BrowserWindow({
      width: w,
      height: h,
      frame: false,
      show: false,
      useContentSize: true,
      enableLargerThanScreen: true,
      webPreferences: {
        session: this.session,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webSecurity: true,
        disableDialogs: true,
        backgroundThrottling: false,
      },
    })
    const wc = win.webContents
    const destroy = () => {
      if (!win.isDestroyed()) win.destroy()
    }
    this.active.set(url, destroy)
    // Destroying a frame does not necessarily settle an outstanding script promise.
    const closed = new Promise((resolve) => win.once('closed', () => resolve(null)))
    const timeout = setTimeout(destroy, 22000)
    try {
      wc.setAudioMuted(true)
      wc.setWindowOpenHandler(() => ({ action: 'deny' }))
      wc.on('will-navigate', (event) => event.preventDefault())
      wc.on('will-redirect', (event) => event.preventDefault())
      wc.on('will-frame-navigate', (event, details) => {
        if ((details?.url || event.url || details) !== url) event.preventDefault()
      })
      const capture = async () => {
        await wc.loadURL('about:blank')
        const result = await wc.executeJavaScriptInIsolatedWorld(347, [
          { code: '(' + String(loadFrame) + ')(' + JSON.stringify(url) + ')' },
        ])
        if (!result || win.isDestroyed()) return null
        const snapshot = () => wc.capturePage(undefined, { stayHidden: true, stayAwake: true })
        const image = await snapshot().catch(async (error) => {
          // A newly created hidden window can lose its first compositor frame.
          // Retry the readback, never the project's actions.
          if (wc.isDestroyed() || !error.message?.includes('UnknownVizError')) throw error
          await new Promise((resolve) => setTimeout(resolve, 120))
          return snapshot()
        })
        if (image.isEmpty()) return null
        // What is further down. A view that cannot be reached is left out, the others stay.
        const more = []
        const longer = result.geometry?.full
        const end = full && longer > full ? Math.min(longer, pageLimits.tall) : full
        const until = Date.now() + 9000
        for (let top = h; top < end && Date.now() < until && !win.isDestroyed(); top += h) {
          const at = await wc
            .executeJavaScriptInIsolatedWorld(347, [
              { code: '(' + String(scrollFrame) + ')(' + top + ')' },
            ])
            .catch(() => null)
          if (at === null || at <= (more.at(-1)?.top ?? 0)) break
          const view = await snapshot().catch(() => null)
          if (!view || view.isEmpty()) break
          more.push({ top: at, png: view.toPNG() })
        }
        return { png: image.toPNG(), more, geometry: result.geometry }
      }
      return await Promise.race([capture(), closed])
    } finally {
      clearTimeout(timeout)
      destroy()
    }
  }
}
