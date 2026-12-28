import https from 'node:https'
import { lookup } from 'node:dns'
import { readText } from './analyze.mjs'

// No arbitrary project URLs or query strings. Public checks are opt-in and
// limited to anonymous list reads on the site's declared canonical origin.
export function publicOrigin(p) {
  if (p.origin || !p.scan.files['index.html']) return
  const link = readText(p.root, 'index.html').match(/<link\b[^>]*\brel=["']canonical["'][^>]*>/i)?.[0]
  const host = link?.match(/\bhref=["']https:\/\/([a-z0-9.-]+\.[a-z]{2,})\/?["']/i)?.[1]?.toLowerCase()
  if (host && host.length < 254 && !/(?:^|\.)(?:localhost|local|internal|test|home|lan)$/.test(host))
    return 'https://' + host
}
export function listPath(value) {
  return (
    /^\/api\/(?:[\w-]+\/)?(?:[\w-]+\/(?:list|top|popular|recent)|leaderboard|rankings?|products|posts|items|articles|categories|catalog|feed|scores)(?:\?action=(?:top|list|recent|popular))?$/.test(
      value,
    ) && !/delete|remove|logout|create|reset|submit|update|token|account|auth|subscribe/i.test(value)
  )
}
export function publicIP(ip) {
  const [a, b, c] = ip.split('.').map(Number)
  return (
    a > 0 &&
    a < 224 &&
    ![10, 127].includes(a) &&
    !(a === 100 && b >= 64 && b <= 127) &&
    !(a === 169 && b === 254) &&
    !(a === 172 && b >= 16 && b <= 31) &&
    !(a === 192 && [0, 88, 168].includes(b)) &&
    !(a === 198 && [18, 19, 51].includes(b)) &&
    !(a === 203 && b === 0 && c === 113)
  )
}
function fetchList(origin, path, signal) {
  if (!listPath(path) || !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/.test(origin)) throw Error()
  return new Promise((resolve, reject) => {
    const req = https.get(
      origin + path,
      {
        agent: false,
        family: 4,
        signal,
        lookup(host, opts, cb) {
          lookup(host, { family: 4 }, (err, address) => {
            if (err || !publicIP(address)) return cb(Error())
            cb(null, address, 4)
          })
        },
        headers: { Accept: 'application/json' },
      },
      (res) => {
        if (res.statusCode !== 200 || !/^application\/json\b/i.test(res.headers['content-type'] || '')) {
          res.destroy()
          reject(Error())
          return
        }
        let size = 0
        const chunks = []
        res.on('error', reject)
        res.on('data', (chunk) => {
          if ((size += chunk.length) > 128000) res.destroy(Error())
          else chunks.push(chunk)
        })
        res.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString()))
          } catch {
            reject(Error())
          }
        })
      },
    )
    const timer = setTimeout(() => req.destroy(Error()), 6000)
    req.on('error', reject)
    req.on('close', () => clearTimeout(timer))
  })
}
export function listMatches(data, nodes) {
  const rows = Array.isArray(data) ? data : Object.values(data || {}).find(Array.isArray)
  if (!rows?.length || rows.length > 50) return 0
  const items = nodes
    .filter((n) => n.tag === 'li')
    .sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0])
  if (!items.length || items.length > rows.length) return 0
  const valid = items.every(({ label }, i) => {
    const row = rows[i]
    const name = row?.nickname ?? row?.title ?? row?.name
    return (
      typeof name === 'string' &&
      !!name.trim() &&
      label.includes(name) &&
      (row.score === undefined ||
        (Number.isFinite(row.score) &&
          (
            label
              .slice(label.indexOf(name) + name.length)
              .replaceAll(',', '')
              .match(/\d+/g) || []
          ).includes(String(row.score))))
    )
  })
  return valid ? items.length : 0
}
export async function probeList(p, preview, view, origin, path, signal) {
  if (!origin || origin !== publicOrigin(p) || !listPath(path) || !view.meta.requests?.includes(path))
    return
  try {
    const data = await fetchList(origin, path, signal)
    const meta = await preview.probe(p, view.base, view.steps, signal, false, { path, data })
    const count = listMatches(data, meta.nodes)
    if (count && meta.replayed && !listMatches(data, view.meta.nodes))
      return {
        kind: 'list',
        path,
        origin,
        count,
        note:
          '공개 GET ' +
          origin +
          path +
          ' · HTTP 200 · 로컬 화면에서 응답과 일치한 목록 ' +
          count +
          '행 (계정·등록 제외)',
      }
  } catch {
    /* unavailable is not a failed feature */
  }
}
