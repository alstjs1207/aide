import fs from 'node:fs'
import { randomUUID } from 'node:crypto'

// Replace one file at a time. Never overwrite the last readable copy with a corrupt one.
export function save(file, value, accept = () => true) {
  const tmp = file + '.' + randomUUID() + '.tmp'
  try {
    fs.writeFileSync(tmp, JSON.stringify(value), { mode: 0o600, flag: 'wx', flush: true })
    if (fs.existsSync(file)) {
      let valid = false
      try {
        valid = accept(JSON.parse(fs.readFileSync(file, 'utf8')))
      } catch {}
      if (valid) fs.copyFileSync(file, file + '.bak')
    }
    fs.renameSync(tmp, file)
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
