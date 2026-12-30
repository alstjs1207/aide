import { maxText } from './limits.mjs'
import path from 'node:path'
import fs from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { save, load } from './store.mjs'
import { providerNames } from './provider-names.mjs'

const run = promisify(execFile)
export const providers = Object.keys(providerNames)
export function label(key) {
  if (!providers.includes(key)) throw Error('지원하지 않는 AI입니다.')
  return providerNames[key]
}
const loginArgs = { codex: ['login'], claude: ['auth', 'login'] }
export function loginCommand(key) {
  label(key)
  return [key, ...loginArgs[key]].join(' ')
}
export const cliEnv = {
  PATH: [
    process.env.PATH,
    '/opt/homebrew/bin',
    '/usr/local/bin',
    path.join(process.env.HOME, '.local/bin'),
    '/usr/bin',
    '/bin',
  ]
    .filter(Boolean)
    .join(':'),
  HOME: process.env.HOME,
  LANG: 'en_US.UTF-8',
  TMPDIR: process.env.TMPDIR,
  USER: process.env.USER,
}
for (const name of ['CODEX_HOME', 'CLAUDE_CONFIG_DIR']) {
  if (process.env[name]) cliEnv[name] = process.env[name]
}
export function executable(key) {
  label(key)
  const locations = cliEnv.PATH.split(':')
    .filter((dir) => path.isAbsolute(dir))
    .map((dir) => path.join(dir, key))
  if (key === 'codex')
    locations.push(
      '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex',
    )
  return (
    locations.find((file) => {
      try {
        fs.accessSync(file, fs.constants.X_OK)
        return fs.statSync(file).isFile()
      } catch {
        return false
      }
    }) || locations[0]
  )
}
export async function account(key = 'codex') {
  const bin = executable(key)
  try {
    const claude = key === 'claude'
    const { stdout, stderr } = await run(
      bin,
      claude ? ['auth', 'status', '--json'] : ['login', 'status'],
      { cwd: cliEnv.HOME, env: cliEnv, timeout: 9000 },
    )
    if (claude) {
      const status = JSON.parse(stdout)
      if (!status.loggedIn) return { ready: false, kind: '로그인 필요' }
      return { ready: true, kind: status.authMethod === 'claude.ai' ? 'Claude.ai' : 'Claude Code' }
    }
    return { ready: true, kind: /ChatGPT/i.test(stdout + stderr) ? 'ChatGPT' : 'CLI 계정' }
  } catch (err) {
    return {
      ready: false,
      kind: ['ENOENT', 'EACCES'].includes(err.code)
        ? 'CLI 설치 필요'
        : err.killed
          ? '응답 없음'
          : '로그인 필요',
    }
  }
}
const claudeModels = ['Sonnet', 'Opus', 'Haiku', 'Fable'].map((name) => ({
  id: name.toLowerCase(),
  name,
}))
export function validModel(key, id) {
  if (typeof id !== 'string' || id.length > maxText.model || !providers.includes(key)) return false
  if (!id) return true
  return key === 'claude'
    ? claudeModels.some((m) => m.id === id) || /^claude-[a-z0-9][a-z0-9._-]*$/.test(id)
    : /^(?:gpt-[a-z0-9]|codex-[a-z0-9]|o[1-9])[a-z0-9._-]*$/.test(id)
}

// Only the public picker fields from the local CLI cache cross the IPC boundary.
function codexModels() {
  const file = path.join(cliEnv.CODEX_HOME || path.join(cliEnv.HOME, '.codex'), 'models_cache.json')
  try {
    const stat = fs.lstatSync(file)
    if (!stat.isFile() || stat.size > 8 * 1024 * 1024) return []
    const { models } = JSON.parse(fs.readFileSync(file, 'utf8'))
    const options = new Map()
    for (const model of models) {
      const id = model?.slug
      if (!id || model.visibility !== 'list' || !validModel('codex', id)) continue
      const name = model.display_name
      const speeds = model.additional_speed_tiers
      const tiers = model.service_tiers
      options.set(id, {
        id,
        ...(Array.isArray(speeds) || Array.isArray(tiers)
          ? {
              fast:
                (Array.isArray(speeds) && speeds.includes('fast')) ||
                (Array.isArray(tiers) && tiers.some((t) => t?.id === 'priority' || t?.id === 'fast')),
            }
          : {}),
        name: typeof name === 'string' && /^[a-zA-Z0-9 ._-]{1,64}$/.test(name) ? name : id,
      })
      if (options.size >= 50) break
    }
    return [...options.values()]
  } catch {
    // Without a cache the CLI default and explicit model IDs are still available.
    return []
  }
}
function supportsFast(options, model) {
  // The CLI resolves the default and custom models when the local cache has no entry.
  return options.find((m) => m.id === model)?.fast !== false
}
const valid = (v) => providers.includes(v?.provider)
export class Connections {
  constructor(folder) {
    this.file = path.join(folder, 'ai.json')
    this.provider = 'codex'
    this.models = {}
    this.codexFast = false
    if (fs.existsSync(this.file) || fs.existsSync(this.file + '.bak')) {
      try {
        const { provider, models, codexFast } = load(this.file, valid).value
        this.codexFast = codexFast === true
        this.provider = provider
        for (const key of providers) {
          if (models?.[key] && validModel(key, models[key])) this.models[key] = models[key]
        }
      } catch {
        this.provider = null
      }
    }
  }
  get model() {
    return this.models[this.provider] || ''
  }
  get fast() {
    return this.provider === 'codex' && this.codexFast && supportsFast(codexModels(), this.model)
  }
  async status() {
    const [codex, claude] = await Promise.all(providers.map(account))
    const options = codexModels()
    return {
      provider: this.provider,
      accounts: { codex, claude },
      models: this.models,
      modelOptions: { codex: options, claude: claudeModels },
      fast: this.provider === 'codex' && this.codexFast && supportsFast(options, this.model),
    }
  }
  async choose(key, model, fast) {
    const title = label(key)
    if (fast !== undefined && (key !== 'codex' || this.provider !== key || typeof fast !== 'boolean'))
      throw Error('패스트 모드는 Codex에서만 설정할 수 있어요.')
    if (model !== undefined) {
      if (key !== this.provider) throw Error('사용할 AI가 변경됐어요. 다시 선택하세요.')
      if (!validModel(key, model)) throw Error('선택한 서비스의 모델 ID를 확인하세요.')
    }
    const status = await this.status()
    if (!status.accounts[key].ready) throw Error(title + ' 연결을 먼저 확인하세요.')
    const models = { ...this.models }
    if (model) models[key] = model
    else if (model === '') delete models[key]
    const allowed = supportsFast(status.modelOptions.codex, models.codex)
    if (fast && !allowed) throw Error('선택한 모델은 패스트 모드를 지원하지 않아요.')
    const codexFast = (fast ?? this.codexFast) && allowed
    save(
      this.file,
      {
        provider: key,
        ...(Object.keys(models).length ? { models } : {}),
        ...(codexFast ? { codexFast } : {}),
      },
      valid,
    )
    this.provider = key
    this.models = models
    this.codexFast = codexFast
    return { ...status, provider: key, models, fast: key === 'codex' && codexFast }
  }
  async login(key, signal) {
    const title = label(key)
    const state = await account(key)
    if (state.kind === 'CLI 설치 필요') throw Error(title + ' CLI를 먼저 설치하세요.')
    if (!state.ready) {
      if (signal.aborted) throw Error('로그인을 취소했어요.')
      try {
        await run(executable(key), loginArgs[key], {
          cwd: cliEnv.HOME,
          env: cliEnv,
          timeout: 180000,
          signal,
        })
      } catch {
        if (signal.aborted) throw Error('로그인을 취소했어요.')
        throw Error(
          title + ' 로그인을 완료하지 못했어요. 터미널에서 로그인한 뒤 연결을 다시 확인하세요.',
        )
      }
    }
    if (signal.aborted) throw Error('로그인을 취소했어요.')
    return this.choose(key)
  }
}
