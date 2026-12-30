import fs from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { PNG } from 'pngjs'
import { fixture } from './fixtures.mjs'
import { validBox, targetFor, destination, patchFor } from '../desktop/image-target.mjs'
import { combine, crop, decode, loadPNG, remember, referenceFor } from '../desktop/image-pixels.mjs'
import { resultFile, generatePNG, codexImagePrompt } from '../desktop/image-cli.mjs'
import { writeImage, removeDraft, applyImage, describeImage, createImage } from '../desktop/images.mjs'
import { hash, id, analyze, projectFrom } from '../desktop/analyze.mjs'
const png = (w, h, color) => {
  const img = new PNG({ width: w, height: h })
  img.data.fill(color)
  return PNG.sync.write(img)
}
const node = {
  key: 'img',
  tag: 'img',
  imagePath: 'old.png',
  label: '상품',
  alt: '상품',
  box: [0, 0, 80, 60],
}
async function setup(t, markup = '<main><img alt="상품" src="old.png"></main>', name = 'index.html') {
  const tmp = fixture(t)
  tmp.write('app/' + name, markup)
  tmp.write('app/old.png', png(40, 30, 15))
  const root = tmp.file('app')
  const p = projectFrom(root, await analyze(root))
  const s = p.screens[0]
  s.file = name
  s.pic = { src: 'sf-shot://img/123.png', w: 800, h: 600, nodes: [{ ...node }] }
  const anchor = { pic: s.pic.src, index: 0, screen: s.id }
  return { ...tmp, p, s, name, markup, anchor, asset: destination(p, id()) }
}

test('image target · only the selected src changes, comments, markup and other images are preserved', async (t) => {
  const raw =
    '<!-- <img src="old.png"> --> <img alt="다른 상품" src="old.png"><img alt="상품" class="photo" src=\'old.png\' loading="lazy" />'
  const { p, s, anchor, asset } = await setup(t, raw, 'shop/offer.html')
  const target = targetFor(p, s, anchor)
  assert.equal(target.mode, 'replace')
  assert.equal(
    patchFor(p, s, target, asset).after,
    raw.replace("src='old.png'", 'src="../' + asset + '"'),
  )
  s.pic.nodes[0].alt = '중복'
  assert.equal(targetFor(p, s, anchor).mode, 'file')
})

test('image target · Vue template, including an older capture without alt or file metadata', async (t) => {
  const raw = '<template><section><img src="old.png" alt="상품"></section></template>'
  const { p, s, anchor, asset } = await setup(t, raw, 'src/pages/home.vue')
  delete s.pic.nodes[0].imagePath
  delete s.pic.nodes[0].alt
  assert.equal(
    patchFor(p, s, targetFor(p, s, anchor), asset).after,
    raw.replace('old.png', '../../' + asset),
  )
})

test('image target · typed TSX and static JSX attributes map to the public image folder', async (t) => {
  const raw = 'export default function Hero(){return <main><img alt="상품" src={"old.png"} /></main>}'
  const { p, s, anchor } = await setup(t, raw, 'src/app/page.tsx')
  p.scan.framework = 'Next.js'
  const asset = destination(p, id())
  assert.match(asset, /^public\/aide-images/)
  assert.equal(
    patchFor(p, s, targetFor(p, s, anchor), asset).after,
    raw.replace('{"old.png"}', '"/' + asset.slice(7) + '"'),
  )
  const next = targetFor(p, s, { screen: s.id, pic: s.pic.src, rect: [0.1, 0.1, 0.4, 0.3] })
  const inserted = patchFor(p, s, next, asset).after
  assert.match(inserted, /objectFit/)
  assert.match(inserted, /style=\{\{/)
})

test('image target · duplicate or computed sources, a base URL or an image set use file-only mode', async (t) => {
  for (const [markup, file] of [
    ['<img src="old.png" alt="상품"><img src="old.png" alt="상품">', 'index.html'],
    ['<base href="https://example.invalid"><img src="old.png" alt="상품">', 'index.html'],
    ['<img src="old.png" alt="상품" srcset="old.png 2x">', 'index.html'],
    ['export default ()=> <img src={photo} alt="상품" />', 'src/pages/a.jsx'],
    ['export default ()=> <img {...props} src="old.png" />', 'src/pages/a.jsx'],
    ['<template><img alt="상품" :src="picture" src="old.png"></template>', 'a.vue'],
  ]) {
    const { p, s, anchor } = await setup(t, markup, file)
    assert.equal(targetFor(p, s, anchor).mode, 'file', file)
  }
})

test('image target · inserting into a container retains children, no ambiguous duplicate edits', async (t) => {
  const { p, s, anchor, asset } = await setup(t, '<main><section id="hero"><b>문구</b></section></main>')
  s.pic.nodes[0] = { ...node, key: '#hero', tag: 'section' }
  const inside = patchFor(p, s, targetFor(p, s, anchor), asset)
  assert.match(inside.after, /<section id="hero"><img .*><b>문구<\/b>/)
  assert.match(patchFor(p, s, targetFor(p, s, { screen: s.id }), asset).after, /<main><img /)
})
test('image target · reject stale captures, invalid rectangles and unrelated screen IDs', async (t) => {
  const { p, s, anchor } = await setup(t)
  for (const update of [
    { screen: 'other' },
    { pic: 'bad' },
    { index: -1 },
    { index: 1.4 },
    { rect: [0, 0, 1, 1] },
  ])
    assert.throws(() => targetFor(p, s, { ...anchor, ...update }))
  for (const box of [
    [0, 0, 0, 1],
    [0, 0, 1, 1.1],
    [1, 0, 0.001, 0.4],
    [-1, 0, 1, 1],
    [NaN, 0, 1, 1],
    {},
    'hello',
    null,
  ])
    assert.throws(() => validBox(box), /영역/)
  s.outdated = true
  assert.throws(() => targetFor(p, s, anchor), /캡처/)
  assert.throws(() => destination(p, '../../file'), /식별자/)
})
test('image pixels · crop and localized edit preserve every outside RGBA value and source dimensions', () => {
  const input = png(50, 40, 36)
  const box = [0.2, 0.25, 0.4, 0.5]
  const piece = decode(crop(input, box))
  assert.equal(piece.height, 20)
  const edited = decode(combine(input, png(100, 80, 223), box))
  assert.equal(edited.width, 50)
  assert.equal(edited.height, 40)
  for (let y = 0; y < 40; y++)
    for (let x = 0; x < 50; x++) {
      const inside = x >= 10 && x < Math.ceil((0.2 + 0.4) * 50) && y >= 10 && y < 30
      const idx = (y * 50 + x) * 4
      assert.deepEqual([...edited.data.subarray(idx, idx + 4)], Array(4).fill(inside ? 223 : 36))
    }
})
test('image pixels · larger regions blend only inside edges, keeping the original exterior', () => {
  const edited = decode(combine(png(500, 500, 50), png(500, 500, 200), [0.1, 0.1, 0.8, 0.8]))
  const at = (x, y) => edited.data[4 * (y * 500 + x)]
  assert.equal(at(49, 150), 50)
  assert.equal(at(450, 150), 50)
  assert.ok(at(50, 150) > 50 && at(50, 150) < 200)
  assert.equal(at(150, 150), 200)
})
test('image pixels · malformed, oversized or corrupted PNG and substituted cached files fail closed', (t) => {
  const { root, file } = fixture(t)
  const data = png(3, 5, 68)
  const original = remember(root, data)
  assert.deepEqual(loadPNG(root, original.src), data)
  assert.throws(() => loadPNG(root, 'sf-shot://img/../../etc'), /보관/)
  fs.writeFileSync(file('shots/' + hash(data) + '.png'), 'changed')
  assert.throws(() => loadPNG(root, original.src), /변경/)
  for (const bad of [Buffer.alloc(3), Buffer.alloc(12000001), data.subarray(0, 38)])
    assert.throws(() => decode(bad), /PNG/)
  data.writeUInt32BE(900000, 16)
  assert.throws(() => decode(data), /PNG/)
})
test('image references · use the original PNG when available, otherwise only the captured image region', async (t) => {
  const { p, s, anchor, root } = await setup(t)
  const source = describeImage(root, p, s, anchor)
  assert.equal(source.original.width, 40)
  const shot = remember(root, png(800, 600, 132))
  s.pic.src = shot.src
  s.pic.nodes[0].imagePath = 'vector.svg'
  const ref = referenceFor(p, s, source, root)
  assert.equal(ref.width, 80)
  assert.equal(ref.height, 60)
})
test('Codex image · restrict output to this new session and a unique regular PNG', (t) => {
  const { root, file, write } = fixture(t)
  const session = id()
  const dir = 'generated_images/' + session
  const started = Date.now() - 1500
  const data = png(4, 4, 48)
  write(dir + '/art.png', data)
  assert.deepEqual(resultFile(root, session, started), data)
  assert.throws(() => resultFile(root, id(), started), /이미지 파일을 받지 못했어요/)
  assert.throws(() => resultFile(root, '../../elsewhere', started), /세션/)
  assert.throws(() => resultFile(root, session, Date.now() + 5000), /한 장/)
  write(dir + '/another.png', data)
  assert.throws(() => resultFile(root, session, started), /한 장/)
  const linked = id()
  fs.symlinkSync(file(dir), file('generated_images/' + linked))
  assert.throws(() => resultFile(root, linked, started), /이미지 파일을 받지 못했어요/)
})
test('Codex image · pre-cancelled jobs, provider mismatch and missing prompts never launch a real request', async (t) => {
  const { p, s, anchor, root } = await setup(t)
  const repo = { p, connections: { provider: 'claude' }, folder: root }
  await assert.rejects(createImage(repo, s, null, { text: 'text' }), /설정에서 OpenAI를 선택/)
  repo.connections.provider = 'codex'
  await assert.rejects(createImage(repo, s, null, {}), /요청/)
  await assert.rejects(createImage(repo, s, null, { anchor, token: 'forged', text: 'x' }), /변경/)
  await assert.rejects(generatePNG({ signal: AbortSignal.abort() }), /중지/)
  assert.match(codexImagePrompt('색상', true, '1:1', [0.15, 0, 0.25, 0.5]), /15\.0%/)
})
test('Codex image · the request hides every kind of secret and keeps the rest', () => {
  // Assembled here, so that no scanner mistakes this file for a leak.
  const key = 'sk-' + 'proj-' + 'FAKE1234'.repeat(3)
  const token = 'gh' + 'p_' + 'FAKEfake12'.repeat(3)
  const pem = ['BEGIN', 'END'].map((word) => '-----' + word + ' PRIVATE' + ' KEY-----')
  for (const [text, value] of [
    ["password = 'FakePw!Hunter42'", 'FakePw!Hunter42'],
    ['비밀번호는 FakePw!Hunter42입니다', 'FakePw!Hunter42'],
    ['키는 ' + key, key],
    ['토큰 ' + token, token],
    [pem.join('\nFAKEKEYBODY1234567890\n'), 'FAKEKEYBODY1234567890'],
  ]) {
    const request = codexImagePrompt('라일락 배너 ' + text + '\n글자 없이', false, '1:1')
    assert.ok(!request.includes(value), request)
    assert.match(request, /라일락 배너 .*\[비공개\].*글자 없이/)
  }
})
test('image writes · preexisting file, symlink, failed source edit and rollback preserve local content', async (t) => {
  const { p, asset, write, file, read, markup } = await setup(t)
  const data = png(5, 8, 128)
  const change = { file: 'index.html', before: 'mismatch', after: 'new' }
  assert.throws(() => writeImage(p, asset, data, change), /원본/)
  assert.equal(fs.existsSync(file('app/' + asset)), false)
  assert.equal(read('app/index.html'), markup)
  write('app/' + asset, 'unrelated')
  assert.throws(() => writeImage(p, asset, data), /EEXIST/)
  assert.equal(read('app/' + asset), 'unrelated')
  fs.symlinkSync(file('app/aide-images'), file('app/redirect'))
  assert.throws(() => writeImage(p, 'redirect/link.png', data), /링크라서/)
  assert.throws(() => writeImage(p, '../unrelated.png', data), /폴더 밖.*unrelated\.png/)
})
test('image writes · reject edits after source changes and duplicate application, never delete the original', async (t) => {
  const { p, s, anchor, asset, root, markup, write, file } = await setup(t)
  const repo = { p, folder: root, progress: () => {}, refresh: async () => {}, proposals: new Map() }
  const target = describeImage(root, p, s, anchor)
  const draft = {
    id: asset.split('art-').pop().slice(0, -4),
    asset,
    target,
    ...remember(root, png(4, 4, 146)),
    code: patchFor(p, s, target, asset).code,
  }
  s.images = [draft]
  write('app/index.html', markup + '<!--manual-->')
  await assert.rejects(applyImage(repo, s, { id: draft.id }), /바뀌|변경/)
  assert.ok(!fs.existsSync(file('app/' + asset)))
  write('app/index.html', markup)
  await applyImage(repo, s, { id: draft.id })
  assert.ok(fs.existsSync(file('app/' + asset)))
  assert.ok(fs.existsSync(file('app/old.png')))
  await assert.rejects(applyImage(repo, s, { id: draft.id }), /이미 적용/)
  assert.throws(() => removeDraft(s, draft.id), /삭제/)
})
