import fs from 'node:fs'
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
]
const notice = packages
  .map((pkg) => '## ' + pkg + '\n\n' + fs.readFileSync('node_modules/' + pkg + '/LICENSE', 'utf8'))
  .join('\n\n')
fs.writeFileSync(
  'dist/NOTICE.md',
  notice + '\n\n## esbuild\n\n' + fs.readFileSync('node_modules/esbuild/LICENSE.md', 'utf8'),
)
await build({
  entryPoints: ['scripts/image-tools.cjs'],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: 'dist/image-tools.cjs',
  minify: true,
})
