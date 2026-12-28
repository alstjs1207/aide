import fs from 'node:fs'
import { randomUUID } from 'node:crypto'

// Replace one file at a time. Never overwrite the last readable copy with a corrupt one.
// What this process last wrote to each file, with the file's size and time at that moment.
const written = new Map()
const stamp = (file) => {
  const stat = fs.statSync(file, { throwIfNoEntry: false })
  return stat ? stat.size + ':' + stat.mtimeMs + ':' + stat.ino : ''
}
export function save(file, value, accept = () => true) {
  const text = JSON.stringify(value)
  // The project list is saved with every change and rarely differs. Skip a write that
  // would replace a file with the same text, unless something else touched the file.
  const last = written.get(file)
  if (last && last.text === text && last.stamp === stamp(file)) {
    // The backup must still end up holding this copy, as it would after a second write.
    if (!last.backed && accept(value)) fs.copyFileSync(file, file + '.bak')
    last.backed = true
    return
  }
  const tmp = file + '.' + randomUUID() + '.tmp'
  try {
    fs.writeFileSync(tmp, text, { mode: 0o600, flag: 'wx', flush: true })
    if (fs.existsSync(file)) {
      let valid = false
      try {
        valid = accept(JSON.parse(fs.readFileSync(file, 'utf8')))
      } catch {}
      if (valid) fs.copyFileSync(file, file + '.bak')
    }
    fs.renameSync(tmp, file)
    written.set(file, { text, stamp: stamp(file) })
  } finally {
    fs.rmSync(tmp, { force: true })
  }
}
export function load(file, accept) {
  for (const candidate of [file, file + '.bak']) {
    try {
      const data = JSON.parse(fs.readFileSync(candidate, 'utf8'))
      if (accept(data)) return { value: data, recovered: candidate !== file }
    } catch {}
  }
  throw Error('저장된 기록을 불러올 수 없어요. 파일을 보존했습니다. ' + file)
}
