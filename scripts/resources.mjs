import fs from 'node:fs'
import { createRequire } from 'node:module'
import { build } from 'esbuild'

const packages = [
  'react',
  'react-dom',
  'scheduler',
  '@fontsource-variable/inter',
  'lucide-react',
  'diff',
  'parse5',
  'entities',
  '@babel/parser',
  'pngjs',
  '@vue/compiler-sfc',
  '@vue/compiler-core',
  '@vue/compiler-dom',
  '@vue/compiler-ssr',
  '@vue/shared',
  'estree-walker',
  'magic-string',
  'postcss',
  'source-map-js',
  'nanoid',
  'picocolors',
]
const notice = packages
  .map((pkg) => '## ' + pkg + '\n\n' + fs.readFileSync('node_modules/' + pkg + '/LICENSE', 'utf8'))
  .join('\n\n')
fs.writeFileSync(
  'dist/NOTICE.md',
  notice + '\n\n## esbuild\n\n' + fs.readFileSync('node_modules/esbuild/LICENSE.md', 'utf8'),
)
// The Vue compiler can call template engines such as Pug, which are not installed or supported here.
const optionalEngines = {
  name: 'optional-engines',
  setup(b) {
    b.onResolve({ filter: /^[^./]/ }, ({ path, importer, kind }) => {
      if (kind !== 'require-call' || !importer.includes('/@vue/compiler-sfc/')) return
      try {
        createRequire(importer).resolve(path)
      } catch {
        return { path, external: true }
      }
    })
  },
}
for (const name of ['image-tools', 'vue-tools'])
  await build({
    entryPoints: ['scripts/' + name + '.cjs'],
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    outfile: 'dist/' + name + '.cjs',
    minify: true,
    plugins: [optionalEngines],
  })
