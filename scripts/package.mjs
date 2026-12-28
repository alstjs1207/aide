import { packager } from '@electron/packager'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import sharp from 'sharp'
import './resources.mjs'

const { productName, version: appVersion } = JSON.parse(fs.readFileSync('package.json', 'utf8'))
const iconset = path.resolve('.tmp', productName + '.iconset')
fs.mkdirSync(iconset, { recursive: true })
for (const n of [16, 32, 128, 256, 512]) {
  for (const multiple of [1, 2]) {
    const px = n * multiple
    await sharp('public/aide-icon.png')
      .resize(px, px)
      .png()
      .toFile(path.join(iconset, 'icon_' + n + 'x' + n + (multiple === 1 ? '' : '@2x') + '.png'))
  }
}
const icon = path.resolve('.tmp', productName + '.icns')
execFileSync('iconutil', ['-c', 'icns', iconset, '-o', icon])
const version = JSON.parse(fs.readFileSync('node_modules/electron/package.json', 'utf8')).version
const cache = path.join(os.homedir(), 'Library/Caches/electron')
const zip = 'electron-v' + version + '-darwin-arm64.zip'
const hash =
  fs.existsSync(cache) && fs.readdirSync(cache).find((key) => fs.existsSync(path.join(cache, key, zip)))
const result = await packager({
  dir: '.',
  out: path.join('release', appVersion),
  platform: 'darwin',
  arch: 'arm64',
  name: productName,
  appBundleId: 'kr.aide.desktop',
  icon,
  electronVersion: version,
  electronZipDir: hash ? path.join(cache, hash) : undefined,
  overwrite: true,
  prune: false,
  asar: false,
  ignore: (file) =>
    file !== '' && !/^\/(?:desktop|dist|example|package\.json|NOTICE\.md)(?:\/|$)/.test(file),
  extendInfo: {
    NSHighResolutionCapable: true,
    NSLocalNetworkUsageDescription: '내가 연결한 로컬 웹 프로젝트의 화면을 확인합니다.',
  },
})
const app = path.join(result[0], productName + '.app')
// Only the trusted compiler runtime, outside the application source tree.
for (const name of [
  'esbuild/package.json',
  'esbuild/lib/main.js',
  'esbuild/LICENSE.md',
  '@esbuild/darwin-arm64/bin/esbuild',
]) {
  const dest = path.join(app, 'Contents/Resources/node_modules', name)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.copyFileSync(path.resolve('node_modules', name), dest)
  if (name.endsWith('/esbuild')) {
    fs.chmodSync(dest, 0o755)
    execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', '--timestamp=none', dest])
  }
}
execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', '--timestamp=none', app], {
  stdio: 'inherit',
})
execFileSync('/usr/bin/codesign', ['--verify', '--strict', '--deep', app], { stdio: 'inherit' })
console.log(path.resolve(app))
const archive = path.resolve('release', productName + '-' + appVersion + '-mac-arm64.zip')
const stage = path.join(path.dirname(archive), '.zip-' + process.pid + '.tmp')
try {
  execFileSync('/usr/bin/ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', result[0], stage])
  execFileSync('/usr/bin/unzip', ['-tq', stage])
  fs.renameSync(stage, archive)
  console.log(archive)
} finally {
  fs.rmSync(stage, { force: true })
}
