// The AI never works in the project folder. Each request gets a disposable copy of
// the scanned sources, without credentials, instruction files or anything hidden.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { readText } from './analyze.mjs'
import { expression, hideLabeled, worded } from './labels.mjs'
import { redactSentences, withoutKeys, words } from './passwords.mjs'

export const REDACTED = '[비공개]'
const names =
  'pass(?:word|wd|phrase)|api[_-]?key|(?:client|app|session|jwt|signing|webhook)[_-]?secret|secret[_-]?(?:access[_-]?)?key|access[_-]?key(?:[_-]?id)?|(?:access|auth|refresh|bearer)[_-]?token|private[_-]?key|service[_-]?key'
const tokens =
  /\b(?:gh[pousr]_[A-Za-z0-9]{16,}|github_pat_\w{16,}|glpat-[\w-]{16,}|npm_[A-Za-z0-9]{24,}|sk-[\w-]{12,}|(?:sk|rk|pk)_(?:live|test)_\w{10,}|xox[abeoprs]-[\w-]{10,}|AKIA[A-Z0-9]{12,}|ASIA[A-Z0-9]{12,}|AIza[\w-]{25,}|ya29\.[\w-]{16,}|eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{6,}|SG\.[\w-]{16,}\.[\w-]{16,}|dop_v1_\w{16,}|shp(?:at|ca|pa|ss)_\w{16,}|hf_[A-Za-z0-9]{16,}|(?<=hooks\.slack\.com\/(?:services|workflows|triggers)\/)[\w/]{16,}|(?<=discord(?:app)?\.com\/api\/webhooks\/)[\w/-]{16,})/g
// Every unbounded run before a required character rescans the rest of a long line from
// each position. A minified bundle or a base64 blob then stalls the app for minutes, so
// each part has a length no real address or name reaches.
const login =
  /([a-z][a-z\d+.-]{0,30}:\/\/[^\s/:@'"`]{0,255}:)(?!(?:PASS(?:WORD|WD)?|PWD?|<\w{1,30}>|\$\{?\w{1,60}\}?|\*{3,})@)[^\s@'"`]{1,512}(@)/gi
const literal = new RegExp(
  '((?:' +
    names +
    ')[\\w-]{0,80}["\']?\\s{0,40}(?::|=>?)\\s{0,40}(["\'`]))(?!(?:' +
    words +
    ')["\'`])(?!\\$\\{|\\$[A-Z][A-Z\\d_]{1,60}["\'`]|https?:)([^"\'`\\s가-힣]{6,4096})(?=\\2)',
  'gi',
)
const variable =
  /(^[ \t]*(?:export[ \t]+|- +)?[A-Z\d_]*(?:(?:API|ACCESS|SECRET|PRIVATE|SERVICE|SIGNING|ENCRYPTION)_?KEY|TOKEN|SECRET|PASSWORD|PASSWD|DSN)[ \t]*[=:][ \t]*)(?!["'`]?\s*$|["']?\$\{?[A-Z_a-z]\w{0,60}\}?["']?\s*$|["']?\$[({]|["']?your[-_]|["']?\[비공개|process\.|import\.|os\.)\S{6,}/gm
// SQL names a password without : or =, as in CREATE USER app PASSWORD '…'.
const statement = /(\b(?:identified\s{1,8}by|password)\s{1,8}(['"]))[^'"\s가-힣]{6,256}(?=\2)/gi
const bearer = /(\b(?:bearer|basic)\s+)(?=[\w.~+/-]*\d)[\w.~+/-]{16,}=*/gi

// Keep code editable: only the value disappears, never the line or its name.
export function redactTokens(text) {
  return String(text).replace(tokens, REDACTED)
}
export function redact(text) {
  const safe = redactTokens(withoutKeys(text, REDACTED))
    .replace(login, '$1' + REDACTED + '$2')
    .replace(literal, (found, before) =>
      worded(found.slice(before.length)) ? found : before + REDACTED,
    )
    .replace(variable, (found, before) => {
      const value = found.slice(before.length)
      return worded(value) || expression(value) ? found : before + REDACTED
    })
    .replace(statement, '$1' + REDACTED)
    .replace(bearer, '$1' + REDACTED)
  return hideLabeled(redactSentences(safe, REDACTED), REDACTED)
}
// The same rules decide everywhere: a text holds a secret when hiding secrets changes it.
export const secret = { test: (text) => redact(text) !== String(text) }
// A cloned repository must not add instructions of its own to the request.
const instructions =
  /(?:^|\/)(?:agents(?:\.override)?|claude(?:\.local)?|gemini|copilot-instructions)\.md$/i

export function mirror(p) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aide-source-')))
  const remove = () => fs.rmSync(root, { recursive: true, force: true })
  try {
    for (const [name, info] of Object.entries(p.scan.files)) {
      if (info.type === 'asset' || instructions.test(name)) continue
      let text
      try {
        text = readText(p.root, name)
      } catch {
        continue
      }
      const file = path.join(root, name)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, redact(text), { mode: 0o400 })
    }
  } catch (error) {
    remove()
    throw error
  }
  return { root, remove }
}
