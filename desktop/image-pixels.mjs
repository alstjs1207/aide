import fs from 'node:fs'
import path from 'node:path'
import { PNG } from './image-tools.mjs'
import { MAX_IMAGE } from './image-cli.mjs'
import { hash, sourcePath } from './analyze.mjs'
import { validBox } from './image-target.mjs'
import { elementsOf } from './targets.mjs'

export function decode(data) {
  const bad = () => {
    throw Error('유효한 PNG 이미지를 확인하지 못했어요. 12MB 이하의 이미지를 사용하세요.')
  }
  if (
    !Buffer.isBuffer(data) ||
    data.length < 33 ||
    data.length > MAX_IMAGE ||
    data.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a'
  )
    bad()
  const w = data.readUInt32BE(16),
    h = data.readUInt32BE(20)
  if (!w || !h || w > 8192 || h > 8192 || w * h > 16_000_000) bad()
  try {
    return PNG.sync.read(data, { checkCRC: true })
  } catch {
    bad()
  }
}
function pixels(box, w, h) {
  const [x, y, width, height] = validBox(box)
  const left = Math.min(w - 1, Math.floor(x * w)),
    top = Math.min(h - 1, Math.floor(y * h))
  return [
    left,
    top,
    Math.min(w, Math.max(left + 1, Math.ceil((x + width) * w))),
    Math.min(h, Math.max(top + 1, Math.ceil((y + height) * h))),
  ]
}
export function crop(png, box) {
  const src = decode(png)
  const [x, y, r, b] = pixels(box, src.width, src.height)
  const piece = new PNG({ width: r - x, height: b - y })
  PNG.bitblt(src, piece, x, y, r - x, b - y, 0, 0)
  return PNG.sync.write(piece)
}

// Only replace the requested rectangle. Outside pixels and the original dimensions are retained.
export function combine(original, generated, box) {
  const base = decode(original),
    out = decode(generated)
  const [x, y, right, bottom] = pixels(box, base.width, base.height)
  // Taper the inner edge on larger selections to avoid a visible color seam.
  const feather = Math.min(14, Math.floor(Math.min(right - x, bottom - y) * 0.017))
  for (let row = y; row < bottom; row++) {
    const sourceRow = Math.floor((row * out.height) / base.height)
    for (let col = x; col < right; col++) {
      const sourceCol = Math.floor((col * out.width) / base.width)
      const from = (sourceRow * out.width + sourceCol) * 4
      const to = (row * base.width + col) * 4
      const weight = feather
        ? Math.min(1, Math.min(col - x + 1, row - y + 1, right - col, bottom - row) / feather)
        : 1
      for (let c = 0; c < 4; c++)
        base.data[to + c] = Math.round(base.data[to + c] * (1 - weight) + out.data[from + c] * weight)
    }
  }
  return PNG.sync.write(base)
}

export function remember(folder, data) {
  const { width, height } = decode(data)
  const name = hash(data) + '.png'
  const dir = path.join(folder, 'shots')
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  if (fs.lstatSync(dir).isSymbolicLink()) throw Error('이미지 보관 위치를 확인하세요.')
  const file = path.join(dir, name)
  if (!fs.existsSync(file)) fs.writeFileSync(file, data, { flag: 'wx', mode: 0o600 })
  const saved = { src: 'sf-shot://img/' + name, width, height }
  if (!loadPNG(folder, saved.src).equals(data)) throw Error('이미지 저장에 실패했어요.')
  return saved
}
export function loadPNG(folder, url) {
  const token = /^sf-shot:\/\/img\/([a-f0-9]{20})\.png$/.exec(url)?.[1]
  const fail = () => {
    throw Error('보관된 이미지가 변경되었거나 없어요. 다시 선택하세요.')
  }
  if (!token) fail()
  const file = path.join(folder, 'shots', token + '.png')
  const stat = fs.lstatSync(file, { throwIfNoEntry: false })
  if (
    !stat?.isFile() ||
    stat.nlink !== 1 ||
    stat.size > MAX_IMAGE ||
    fs.lstatSync(path.dirname(file)).isSymbolicLink()
  )
    fail()
  const data = fs.readFileSync(file)
  if (hash(data) !== token) fail()
  return data
}
export function referenceFor(p, s, placement, folder) {
  if (!placement.image) return null
  const img = elementsOf(s.pic)[placement.anchor.index]
  const src = img.imagePath
  if (src && /\.png$/i.test(src)) {
    const base = src.startsWith('/') ? '' : path.posix.dirname(s.file || '')
    const name = path.posix.join(base, src.replace(/^\/+/, ''))
    const names = src.startsWith('/') ? ['public/' + name, name] : [name]
    for (const file of names) {
      if (p.scan.files[file]?.type !== 'asset') continue
      try {
        const full = sourcePath(p.root, file, { asset: true })
        if (fs.statSync(full).size <= MAX_IMAGE) return remember(folder, fs.readFileSync(full))
      } catch {}
    }
  }
  // The kept picture ends with the first view.
  if (s.pic.src.startsWith('code-') || placement.box[1] + placement.box[3] > 1.00001) return null
  return remember(folder, crop(loadPNG(folder, s.pic.src), placement.box))
}
