import { maxText } from './limits.mjs'
import { elementsOf } from './targets.mjs'
import path from 'node:path'
import fs from 'node:fs'
import { hash, id, sourcePath, record } from './analyze.mjs'
import { applyChanges } from './agent.mjs'
import { targetFor, destination, patchFor, validBox } from './image-target.mjs'
import { loadPNG, remember, combine, referenceFor, decode } from './image-pixels.mjs'
import { generatePNG } from './image-cli.mjs'
import { redact } from './workspace.mjs'

function getImage(s, key) {
  const image = s.images?.find((item) => item.id === key)
  if (!image) throw Error('이 화면의 이미지를 다시 선택하세요.')
  return image
}
export function describeImage(folder, p, s, anchor) {
  const layout = targetFor(p, s, anchor)
  const original = referenceFor(p, s, layout, folder)
  const token = hash(JSON.stringify([p.id, layout, original?.src]))
  return { ...layout, original, token }
}

export async function createImage(repo, s, f, args, signal) {
  const p = repo.p
  if (repo.connections.provider !== 'codex')
    throw Error('이미지를 만들려면 설정에서 OpenAI를 선택하세요.')
  const written = String(args.text || '').trim()
  if (!written || written.length > maxText.imageRequest)
    throw Error('이미지 요청을 1~' + maxText.imageRequest.toLocaleString() + '자로 입력하세요.')
  // Only what the AI receives is kept, so the draft shows what was hidden.
  const text = redact(written)
  const target = describeImage(repo.folder, p, s, args.anchor)
  if (target.token !== args.token) throw Error('이미지 또는 위치가 변경됐어요. 다시 선택하세요.')
  const parent = args.from ? getImage(s, args.from) : null
  const reference = parent || (!args.fresh && target.original)
  const region = args.region && validBox(args.region)
  if (region && !reference) throw Error('부분 수정할 이미지를 먼저 선택하세요.')
  const [, , width, height] = target.box || [0, 0, 1, 1]
  const ratio = target.box ? Math.round(width * s.pic.w) + ':' + Math.round(height * s.pic.h) : '1:1'
  const input = reference ? loadPNG(repo.folder, reference.src) : null
  if (input) decode(input)
  const generated = await generatePNG({
    text,
    ratio,
    reference: input,
    region,
    signal,
    progress: repo.progress,
  })
  if (signal.aborted) throw Error('이미지 생성을 중지했어요.')
  repo.progress('결과를 확인하고 있어요')
  const data = region ? combine(input, generated, region) : generated
  const image = remember(repo.folder, data)
  const key = id()
  const asset = destination(p, key)
  const draft = {
    id: key,
    ...image,
    asset,
    at: Date.now(),
    thread: p.activeThread,
    prompt: text,
    ...(text !== written && { redacted: true }),
    reference: reference?.src || null,
    region: region || null,
    feature: f?.id || null,
    target,
  }
  if (target.mode !== 'file') {
    try {
      draft.code = patchFor(p, s, target, asset).code
    } catch {
      draft.unlinked = true
    }
  }
  s.images = [draft, ...(s.images || [])].slice(0, 24)
  return draft
}

export function retarget(repo, s, args) {
  const image = getImage(s, args.id)
  if (image.appliedAt) throw Error('적용된 이미지입니다.')
  const next = describeImage(repo.folder, repo.p, s, args.anchor)
  const code = next.mode === 'file' ? null : patchFor(repo.p, s, next, image.asset).code
  image.target = next
  image.code = code
  image.unlinked = false
  image.feature = repo.p.focus
  return image
}

export function writeImage(p, asset, data, change) {
  const dest = sourcePath(p.root, asset, { asset: true, create: true })
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  sourcePath(p.root, asset, { asset: true, create: true })
  const fd = fs.openSync(dest, 'wx', 0o644)
  const stat = fs.fstatSync(fd)
  try {
    fs.writeFileSync(fd, data)
    fs.fsyncSync(fd)
    if (change) applyChanges(p.root, [change])
  } catch (error) {
    const after = fs.lstatSync(dest, { throwIfNoEntry: false })
    if (after?.ino === stat.ino && after.dev === stat.dev) fs.unlinkSync(dest)
    throw error
  } finally {
    fs.closeSync(fd)
  }
}

export async function applyImage(repo, s, args) {
  const p = repo.p
  const image = getImage(s, args.id)
  if (image.appliedAt) throw Error('이미 적용한 이미지입니다.')
  const asset = destination(p, image.id)
  if (asset !== image.asset) throw Error('저장 위치가 바뀌었어요. 새로 선택하세요.')
  const bytes = loadPNG(repo.folder, image.src)
  decode(bytes)
  const before = s.pic?.src
  let change
  if (!args.fileOnly) {
    const target = describeImage(repo.folder, p, s, image.target.anchor)
    if (image.unlinked || target.token !== image.target.token)
      throw Error('원본이나 위치가 바뀌었어요. 이미지를 다시 선택하세요.')
    change = patchFor(p, s, target, asset)
    if (change.code !== image.code) throw Error('적용할 코드가 변경됐어요. 다시 선택하세요.')
  }
  repo.progress('프로젝트에 저장하고 있어요')
  writeImage(p, asset, bytes, change)
  image.appliedAt = Date.now()
  image.linked = !!change
  const f = p.features.find((t) => t.id === image.feature)
  const files = change ? [asset, change.file] : [asset]
  if (change) {
    for (const [key, set] of repo.proposals)
      if (set.some((c) => c.file === change.file)) repo.proposals.delete(key)
    if (f) f.files = [...new Set([...f.files, ...files])]
  }
  try {
    if (change) repo.progress('적용한 화면을 불러오고 있어요')
    await repo.refresh(!!change)
    if (change && s.pic && !s.outdated) delete s.error
  } catch {
    s.outdated = true
    s.error = '이미지는 저장됐어요. 변경 사항을 다시 분석하세요.'
  }
  const observed =
    change && !s.error && !s.outdated
      ? elementsOf(s.pic).findIndex(
          (n) => n.tag === 'img' && n.imagePath?.endsWith(path.posix.basename(asset)),
        )
      : -1
  const visible = typeof observed === 'number' && observed >= 0
  record(p, f, change ? '이미지 적용 · ' + image.target.label : '이미지 파일 저장', {
    files,
    note: image.prompt,
    ...(change && visible ? { before, after: s.pic.src } : {}),
  })
  return { image, visible, index: visible ? observed : null }
}
export function removeDraft(s, key) {
  if (getImage(s, key).appliedAt) throw Error('적용된 파일은 삭제할 수 없어요.')
  s.images = s.images.filter((item) => item.id !== key)
}
