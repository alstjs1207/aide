// Keep decoded pixels only for the current project. An on-screen canvas has its
// own copy, so dropping a cache entry cannot blank a currently displayed scene.
export class CanvasCache {
  constructor(limit = 96 * 1024 * 1024) {
    this.limit = limit
    this.capacity = 32
    this.bytes = 0
    this.entries = new Map()
    this.pending = new Map()
  }

  has(key) {
    return this.entries.has(key)
  }

  get(key) {
    const entry = this.entries.get(key)
    if (entry) {
      this.entries.delete(key)
      this.entries.set(key, entry)
    }
    return entry
  }

  // A comparison, a map card and its detail can all request the same scene.
  // Publish the pixels synchronously on a hit, before the browser paints.
  subscribe(key, load, show, fail) {
    const hit = this.get(key)
    if (hit) {
      show(hit, true)
      return
    }
    let job = this.pending.get(key)
    if (!job) {
      job = { controller: new AbortController(), viewers: new Set() }
      this.pending.set(key, job)
      load(job.controller.signal).then(
        (entry) => {
          if (this.pending.get(key) !== job) return entry.bitmap.close()
          this.pending.delete(key)
          for (const viewer of job.viewers) viewer.show(entry, false)
          this.put(key, entry.bitmap, entry.geometry)
        },
        (error) => {
          if (this.pending.get(key) !== job) return
          this.pending.delete(key)
          for (const viewer of job.viewers) viewer.fail(error)
        },
      )
    }
    const viewer = { show, fail }
    job.viewers.add(viewer)
    return () => {
      job.viewers.delete(viewer)
      // The next view can subscribe in the same React commit.
      queueMicrotask(() => {
        if (!job.viewers.size && this.pending.get(key) === job) {
          this.pending.delete(key)
          job.controller.abort()
        }
      })
    }
  }

  put(key, bitmap, geometry) {
    this.drop(key)
    const bytes = bitmap.width * bitmap.height * 4
    if (bytes > this.limit) return bitmap.close()
    this.entries.set(key, { bitmap, geometry, bytes })
    this.bytes += bytes
    while (this.bytes > this.limit || this.entries.size > this.capacity)
      this.drop(this.entries.keys().next().value)
  }

  drop(key) {
    const entry = this.entries.get(key)
    if (!entry) return
    this.entries.delete(key)
    this.bytes -= entry.bytes
    entry.bitmap.close()
  }

  clear() {
    for (const job of this.pending.values()) job.controller.abort()
    this.pending.clear()
    for (const key of this.entries.keys()) this.drop(key)
  }
}

export function canvasKey(p, page, placement, item, tall) {
  const { src, at, w, h, full, state } = page.pic
  return JSON.stringify([
    p.id,
    p.origin,
    !!p.offline,
    page.id,
    page.example,
    page.file,
    page.url,
    page.steps,
    src,
    at,
    w,
    h,
    (tall && full) || 0,
    state,
    page.outdated,
    page.error,
    placement,
    item,
  ])
}
