import { maxText } from './limits.mjs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'

const require = createRequire(import.meta.url)
let compiler
// Loaded only for projects that contain Vue components.
const vue = () =>
  (compiler ??=
    process.versions.electron && !process.defaultApp
      ? require('../dist/vue-tools.cjs')
      : require('../scripts/vue-tools.cjs'))

// Compile single-file components as text. Preprocessors would need project packages to run,
// so a component using one keeps its behavior and loses only that style block.
export function vuePlugin(root, load) {
  return {
    name: 'vue-components',
    setup(api) {
      api.onLoad({ filter: /\.vue$/ }, ({ path: full }) => {
        const source = load(full).toString('utf8')
        const { parse, compileScript, compileTemplate, compileStyle, rewriteDefault } = vue()
        const filename = path.relative(root, full).split(path.sep).join('/')
        const { descriptor, errors } = parse(source, { filename, sourceMap: false })
        const fail = (list) =>
          list.map((e) => ({ text: String(e.message || e).slice(0, maxText.error) }))
        if (errors.length) return { errors: fail(errors) }
        const { template, script, scriptSetup, styles } = descriptor
        if (
          [template, script, scriptSetup, ...styles].some((b) => b?.src) ||
          (template?.lang && template.lang !== 'html')
        )
          return { errors: [{ text: '지원하지 않는 Vue 컴포넌트입니다.' }] }
        const key = createHash('sha256').update(filename).digest('hex').slice(0, 8)
        const scopeId = 'data-v-' + key
        const scoped = styles.some((s) => s.scoped)
        const typed = [script, scriptSetup].some((b) => /^tsx?$/.test(b?.lang))
        const expressionPlugins = typed ? ['typescript'] : []
        let code = 'const component = {}'
        let bindings
        if (script || scriptSetup) {
          const compiled = compileScript(descriptor, {
            id: key,
            inlineTemplate: !!scriptSetup,
            isProd: true,
            templateOptions: { scoped, id: scopeId, compilerOptions: { expressionPlugins } },
          })
          bindings = compiled.bindings
          code = rewriteDefault(compiled.content, 'component', expressionPlugins)
        }
        if (template && !scriptSetup) {
          const result = compileTemplate({
            source: template.content,
            filename,
            id: scopeId,
            scoped,
            isProd: true,
            compilerOptions: { bindingMetadata: bindings, expressionPlugins },
          })
          if (result.errors.length) return { errors: fail(result.errors) }
          code += '\n' + result.code + '\ncomponent.render = render'
        }
        const css = styles
          .filter((s) => !s.module && (!s.lang || s.lang === 'css'))
          .map(
            (s) => compileStyle({ source: s.content, filename, id: scopeId, scoped: !!s.scoped }).code,
          )
          .join('\n')
        if (scoped) code += '\ncomponent.__scopeId = ' + JSON.stringify(scopeId)
        if (css)
          code +=
            "\nconst style = document.createElement('style')\nstyle.textContent = " +
            JSON.stringify(css) +
            '\ndocument.head.append(style)'
        return {
          contents: code + '\nexport default component',
          loader: typed ? 'ts' : 'js',
          resolveDir: path.dirname(full),
        }
      })
    },
  }
}
