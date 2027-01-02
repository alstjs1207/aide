import { maxFile, pageLimits, patterns } from './limits.mjs'
import { elementsOf, heightOf, placeOf } from './targets.mjs'
import path from 'node:path'
import { html, jsx } from './image-tools.mjs'
import { readText, hash } from './analyze.mjs'

const validFile = /\.(?:html?|jsx?|tsx?|vue)$/i
const simplify = (s) =>
  String(s || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, pageLimits.label)
function tagsIn(text, component) {
  const nodes = []
  if (!component) {
    const doc = html(text, { sourceCodeLocationInfo: true })
    const walk = (node) => {
      const at = node.sourceCodeLocation
      if (at?.startTag) {
        const attrs = Object.fromEntries(node.attrs.map((a) => [a.name, a.value]))
        nodes.push({
          tag: node.tagName,
          start: at.startTag.startOffset,
          open: at.startTag.endOffset,
          end: at.endTag?.startOffset,
          attrs,
          src: at.attrs?.src && [at.attrs.src.startOffset, at.attrs.src.endOffset],
          label: simplify(node.childNodes.map((n) => n.value).join(' ')),
        })
      }
      if (['script', 'style', 'noscript', 'textarea', 'svg'].includes(node.tagName)) return
      for (const child of node.childNodes || []) walk(child)
      if (node.tagName === 'template' && node.content) walk(node.content)
    }
    walk(doc)
  } else {
    const ast = jsx(text, { sourceType: 'unambiguous', plugins: ['jsx', 'typescript'] })
    const walk = (node) => {
      if (!node || typeof node !== 'object') return
      if (node.type === 'JSXElement') {
        const o = node.openingElement
        const attrs = Object.create(null)
        let src
        for (const attr of o.attributes) {
          const key = attr.name?.name
          if (!key) {
            attrs.spread = true
            continue
          }
          const val = attr.value?.type === 'JSXExpressionContainer' ? attr.value.expression : attr.value
          attrs[key] = val?.type === 'StringLiteral' ? val.value : null
          if (key === 'src' && attrs[key] != null) src = [attr.start, attr.end]
        }
        nodes.push({
          tag: o.name.name === 'Image' ? 'img' : o.name.name,
          attrs,
          src,
          start: o.start,
          open: o.end,
          end: node.closingElement?.start,
          label: simplify(
            node.children
              .filter((n) => n.type === 'JSXText')
              .map((n) => n.value)
              .join(' '),
          ),
        })
      }
      for (const v of Object.values(node)) {
        if (Array.isArray(v)) v.forEach(walk)
        else if (v?.type) walk(v)
      }
    }
    walk(ast.program)
  }
  return nodes
}

function unique(nodes) {
  return nodes.length === 1 ? nodes[0] : null
}
function findNode(nodes, node) {
  const alike = nodes.filter((n) => n.tag === node.tag)
  if (node.key?.startsWith('#')) {
    const match = unique(alike.filter((n) => n.attrs.id === node.key.slice(1)))
    if (node.tag === 'img' && node.imagePath && match?.attrs.src !== node.imagePath) return null
    return match
  }
  if (node.tag === 'img') {
    const matches = alike.filter((n) => node.imagePath && n.attrs.src === node.imagePath)
    if (matches.length === 1) return matches[0]
    return unique(
      (matches.length ? matches : alike).filter(
        (n) =>
          (node.alt || node.label) &&
          n.attrs.alt === (node.alt || node.label) &&
          (!node.imagePath || n.attrs.src === node.imagePath),
      ),
    )
  }
  return (
    unique(alike.filter((n) => n.label === node.label || n.attrs['aria-label'] === node.label)) ||
    (['header', 'nav', 'main', 'section', 'article', 'form'].includes(node.tag) ? unique(alike) : null)
  )
}

function locate(file, before, node, rect) {
  const component = /\.[jt]sx?$/i.test(file)
  const nodes = tagsIn(before, component)
  if (nodes.some((n) => n.tag === 'base' && n.attrs.href)) return
  let found
  if (node) found = findNode(nodes, node)
  else if (rect)
    found =
      unique(nodes.filter((n) => n.tag === 'body')) || unique(nodes.filter((n) => n.tag === 'main'))
  else
    found =
      unique(nodes.filter((n) => n.tag === 'main')) || unique(nodes.filter((n) => n.tag === 'body'))
  if (!found) return
  if (
    node?.tag === 'img' &&
    [':src', 'v-bind:src', 'v-bind', 'v-if', 'v-for'].some((name) => name in found.attrs)
  )
    return
  if (node?.tag === 'img') {
    if (
      !found.src ||
      found.attrs.spread ||
      'srcset' in found.attrs ||
      'srcSet' in found.attrs ||
      node.responsive
    )
      return
    return { range: found.src, mode: 'replace', component }
  }
  if (typeof found.end !== 'number') return
  if (
    ![
      'main',
      'body',
      'section',
      'article',
      'header',
      'nav',
      'form',
      'div',
      'button',
      'a',
      'li',
      'label',
      'p',
      'h1',
      'h2',
      'h3',
    ].includes(found.tag)
  )
    return
  const pos = rect ? found.end : found.open
  return { range: [pos, pos], mode: rect ? 'place' : 'insert', component }
}

export function validBox(box, bottom = 1) {
  if (
    !Array.isArray(box) ||
    box.length !== 4 ||
    box.some((n, i) => !Number.isFinite(n) || n < 0 || n > (i % 2 ? bottom : 1)) ||
    box[2] <= 0 ||
    box[3] <= 0 ||
    box[0] + box[2] > 1.00001 ||
    box[1] + box[3] > bottom + 0.00001
  )
    throw Error('이미지를 배치하거나 수정할 영역을 다시 선택하세요.')
  return box
}
export function targetFor(p, s, request) {
  if (request?.screen !== s.id) throw Error('화면이 바뀌었어요. 위치를 다시 선택하세요.')
  const pic = s.pic
  const frame = request.pic || null
  const index = request.index ?? null
  const rect = request.rect ? validBox(request.rect, heightOf(pic)) : null
  if ((index !== null || rect) && (!pic || pic.src !== frame || s.error || s.outdated))
    throw Error('캡처를 갱신한 뒤 이미지를 다시 선택하세요.')
  const node = Number.isInteger(index) ? elementsOf(pic)[index] : null
  if (index !== null && (!node || rect)) throw Error('한 개의 요소를 선택하세요.')
  const box = node ? validBox(placeOf(node, pic), heightOf(pic)) : rect
  const anchor = { screen: s.id, pic: frame, index, rect }
  const target = {
    anchor,
    box,
    label: node?.label || (rect ? '지정한 위치' : s.title),
    image: node?.tag === 'img',
    mode: 'file',
  }
  if (request.onlyFile) return { ...target, anchor: { ...anchor, onlyFile: true } }
  const files = [s.file]
  if (s.kind === 'web' && node?.tag === 'img') {
    for (const name of Object.keys(p.scan.files)) {
      if (/\.(?:jsx?|tsx?|vue)$/i.test(name) && !files.includes(name)) files.push(name)
      if (files.length >= 60) break
    }
  }
  const matches = []
  let budget = 3_000_000
  for (const file of files) {
    if (!file || !validFile.test(file) || !p.scan.files[file] || budget <= 0) continue
    let before, placement
    try {
      before = readText(p.root, file)
      budget -= before.length
      if (file !== s.file && (!node?.imagePath || !before.includes(node.imagePath))) continue
      if (s.kind === 'web' && /\.html?$/i.test(file) && p.scan.framework !== 'HTML' && !node) continue
      placement = locate(file, before, node, rect)
    } catch {
      continue
    }
    if (!placement) continue
    const fingerprint = hash(before)
    if (p.scan.files[file].hash !== fingerprint)
      throw Error('소스가 바뀌었어요. 변경 사항을 분석하고 다시 선택하세요.')
    const [from, to] = placement.range
    matches.push({
      ...target,
      ...placement,
      file,
      fingerprint,
      previous: before.slice(from, to).slice(0, 220),
    })
    if (file === s.file) break
  }
  return unique(matches) || target
}

export function destination(p, id) {
  if (!patterns.id.test(id)) throw Error('이미지 식별자를 확인하세요.')
  const folder = ['Next.js', 'Vite', 'React', 'Vue'].includes(p.scan.framework) ? 'public/' : ''
  return folder + 'aide-images/art-' + id + '.png'
}
export function patchFor(p, s, placement, asset) {
  const { file, mode, range, component } = placement
  if (mode === 'file') throw Error('소스 위치가 불명확해요. 이미지 파일로 저장할 수 있어요.')
  const before = readText(p.root, file)
  if (hash(before) !== placement.fingerprint)
    throw Error('미리보기 이후 원본이 변경됐어요. 위치를 다시 선택하세요.')
  const url = asset.startsWith('public/')
    ? '/' + asset.slice(7)
    : path.posix.relative(path.posix.dirname(file), asset)
  let code = 'src="' + url + '"'
  if (mode !== 'replace') {
    const style =
      mode === 'place'
        ? (() => {
            const [x, y, w, h] = placement.box
            const height = s.pic.h
            const attrs = {
              position: 'absolute',
              left: (x * 100).toFixed(3) + '%',
              top: Math.round(y * height) + 'px',
              width: (w * 100).toFixed(3) + '%',
              height: Math.round(h * height) + 'px',
              objectFit: 'cover',
            }
            return component
              ? 'style={' + JSON.stringify(attrs) + '}'
              : 'style="' +
                  Object.entries(attrs)
                    .map(([k, v]) => (k === 'objectFit' ? 'object-fit' : k) + ':' + v)
                    .join(';') +
                  '"'
          })()
        : component
          ? 'style={{display:"block",maxWidth:"100%",height:"auto"}}'
          : 'style="display:block;max-width:100%;height:auto"'
    code = '<img ' + code + ' alt="" ' + style + ' />'
  }
  const after = before.slice(0, range[0]) + code + before.slice(range[1])
  if (Buffer.byteLength(after) > maxFile) throw Error('변경 후 파일 크기가 1MB를 초과해요.')
  if (component) tagsIn(after, true)
  return { file, before, after, code }
}
