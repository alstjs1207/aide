import { maxText } from './limits.mjs'
import path from 'node:path'
import fs from 'node:fs'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'

const git = '/usr/bin/git'
const run = promisify(execFile)
const config = ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false']
// A connected folder's own .git/config is untrusted. Reading history or the origin must
// never fetch: a promisor remote with an ext:: address would otherwise run its command.
export const readOnlyGit = {
  args: [...config, '-c', 'protocol.ext.allow=never', '-c', 'safe.bareRepository=explicit'],
  env: (cwd) => ({
    ...process.env,
    GIT_CEILING_DIRECTORIES: path.dirname(cwd),
    GIT_NO_LAZY_FETCH: '1',
    GIT_ALLOW_PROTOCOL: 'https:ssh',
    GIT_TERMINAL_PROMPT: '0',
    GIT_ASKPASS: '/usr/bin/false',
  }),
}
export function repository(input) {
  const value = String(input ?? '')
    .trim()
    .replace(/\/$/, '')
  const invalid = () => {
    throw Error('HTTPS 또는 SSH 저장소 주소를 입력하세요. 비밀번호나 토큰은 주소에 넣지 마세요.')
  }
  if (!value || value.length > maxText.repository || /[\s\\?#%\x00-\x1f]/.test(value)) invalid()
  const scp = value.match(/^git@([a-zA-Z0-9.-]+):(.+)$/)
  const raw = scp ? 'ssh://git@' + scp[1] + '/' + scp[2] : value
  if (!/^(https|ssh):\/\/[^/]+\/[^/]/.test(raw) || /\/\.{1,2}(\/|$)/.test(raw)) invalid()
  let u
  try {
    u = new URL(raw)
  } catch {
    invalid()
  }
  if (
    (raw.startsWith('https:') && raw.split('/')[2].includes('@')) ||
    !/^[a-zA-Z0-9][a-zA-Z0-9.-]*$/.test(u.hostname) ||
    u.password ||
    (u.username && (u.protocol !== 'ssh:' || !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(u.username)))
  )
    invalid()
  const parts = raw.slice(raw.indexOf('/', raw.indexOf('://') + 3) + 1).split('/')
  if (!parts.every((part) => /^[\p{L}\p{N}._~+-]+$/u.test(part))) invalid()
  const name = parts.at(-1).replace(/\.git$/i, '')
  if (!name || name.startsWith('.') || name.startsWith('-') || Buffer.byteLength(name) > 200) invalid()
  return {
    url: value,
    name,
    identity:
      u.origin === 'null' ? u.href.replace(/\.git$/i, '') : u.origin + u.pathname.replace(/\.git$/i, ''),
  }
}
export function branchName(input) {
  const name = String(input ?? '').trim()
  if (
    name &&
    (name.length > maxText.branch ||
      !/^[\p{L}\p{N}_][\p{L}\p{N}_./+-]*$/u.test(name) ||
      name.includes('..') ||
      name.split('/').some((k) => !k || k.startsWith('.') || k.endsWith('.') || k.endsWith('.lock')))
  )
    throw Error('브랜치 이름을 확인하세요.')
  return name
}
async function gitText(cwd, ...args) {
  try {
    const { stdout } = await run(git, [...readOnlyGit.args, ...args], {
      cwd,
      timeout: 3500,
      env: readOnlyGit.env(cwd),
    })
    return stdout.trim()
  } catch {
    return ''
  }
}
export async function gitInfo(root) {
  if (!fs.existsSync(path.join(root, '.git'))) return null
  const branch = await gitText(root, 'branch', '--show-current')
  const origin = await gitText(root, 'config', '--get', 'remote.origin.url')
  let remote = ''
  try {
    remote = repository(origin).url
  } catch {}
  return { branch, remote }
}
export function matchesRepo(info, repo, branch) {
  if (!info?.remote || (branch && info.branch !== branch)) return false
  try {
    return repository(info.remote).identity === repo.identity
  } catch {
    return false
  }
}
function clone(url, branch, cwd, signal, progress) {
  if (signal.aborted) throw Error('저장소 연결을 취소했어요.')
  return new Promise((resolve, reject) => {
    const args = [
      ...config,
      '-c',
      'protocol.ext.allow=never',
      'clone',
      '--progress',
      '--no-recurse-submodules',
      ...(branch ? ['--branch', branch] : []),
      '--',
      url,
      '.',
    ]
    const proc = spawn(git, args, {
      cwd,
      stdio: ['ignore', 'ignore', 'pipe'],
      detached: true,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GIT_ALLOW_PROTOCOL: 'https:ssh',
        GIT_SSH_COMMAND: '/usr/bin/ssh -o BatchMode=yes -o ConnectTimeout=15',
        GIT_ASKPASS: '/usr/bin/false',
        LC_ALL: 'C',
      },
    })
    let recent = '',
      ended = '',
      force
    function cancel() {
      if (ended) return
      ended = signal.aborted ? '저장소 연결을 취소했어요.' : '저장소 다운로드 시간이 초과됐어요.'
      const kill = (sig) => {
        if (proc.pid)
          try {
            process.kill(-proc.pid, sig)
          } catch {}
      }
      kill('SIGTERM')
      force = setTimeout(() => kill('SIGKILL'), 2000)
    }
    signal.addEventListener('abort', cancel, { once: true })
    const timer = setTimeout(cancel, 10 * 60_000)
    proc.stderr.on('data', (chunk) => {
      recent = (recent + chunk).slice(-3000)
      const pct = String(chunk).match(/Receiving objects:\s+(\d+)%/)
      if (pct) progress('저장소 받는 중 · ' + pct[1] + '%')
    })
    proc.once('error', () => {
      ended = 'Git을 실행할 수 없어요. 설치 상태를 확인하세요.'
    })
    proc.once('close', (code) => {
      clearTimeout(timer)
      clearTimeout(force)
      signal.removeEventListener('abort', cancel)
      if (ended) return reject(Error(ended))
      if (code === 0) return resolve()
      const message = /remote branch|remote ref/i.test(recent)
        ? '브랜치를 찾을 수 없어요. 이름을 확인하세요.'
        : /permission denied|authentication|could not read username|host key verification/i.test(recent)
          ? 'Git 인증에 실패했어요. 이 Mac의 Git 로그인 또는 SSH 키를 확인하세요.'
          : '저장소를 가져오지 못했어요. 주소와 접근 권한, 네트워크를 확인하세요.'
      reject(Error(message))
    })
  })
}

// Clone only into a new, private staging directory. Never replace an existing project.
export async function cloneRepository({ url, branch, parent, signal, progress = () => {} }) {
  const repo = repository(url)
  const ref = branchName(branch)
  if (signal.aborted) throw Error('저장소 연결을 취소했어요.')
  if (!path.isAbsolute(parent)) throw Error('저장 위치를 다시 선택하세요.')
  fs.mkdirSync(parent, { recursive: true })
  const base = fs.realpathSync(parent)
  const root = path.join(base, repo.name)
  const occupied = () => fs.lstatSync(root, { throwIfNoEntry: false })
  const conflict = () =>
    Error('같은 이름의 폴더가 있어요. 다른 위치를 선택하거나 폴더 추가로 열어 주세요.')
  const current = occupied()
  if (current) {
    if (current.isDirectory() && matchesRepo(await gitInfo(root), repo, ref)) return root
    throw conflict()
  }
  const stage = fs.mkdtempSync(path.join(base, '.aide-'))
  let moved = false
  try {
    progress('Git 저장소에 연결하고 있어요')
    await clone(repo.url, ref, stage, signal, progress)
    if (signal.aborted) throw Error('저장소 연결을 취소했어요.')
    if (occupied()) throw conflict()
    fs.renameSync(stage, root)
    moved = true
    return root
  } finally {
    if (!moved) fs.rmSync(stage, { recursive: true, force: true })
  }
}
