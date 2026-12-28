import { BrowserWindow, session } from 'electron'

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
    const { w, h } = entry.screen.pic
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
        return { png: image.toPNG(), geometry: result.geometry }
      }
      return await Promise.race([capture(), closed])
    } finally {
      clearTimeout(timeout)
      destroy()
    }
  }
}
