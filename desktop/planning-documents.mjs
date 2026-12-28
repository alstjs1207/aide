import fs from 'node:fs'
import path from 'node:path'
import { safeName } from './analyze.mjs'

const maxFileBytes = 128 * 1024
const maxFiles = 24
const markdown = (name) => safeName(name) && /^.+\.md$/i.test(name)
const byName = (a, b) => a.localeCompare(b, 'ko')

function readDocument(root, directory, name) {
  const file = path.join(directory, name)
  try {
    const existing = fs.lstatSync(file)
    if (!existing.isFile() || existing.nlink !== 1 || existing.size > maxFileBytes) return null
    if (fs.realpathSync(file) !== file) return null
    const fd = fs.openSync(
      file,
      fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK,
    )
    try {
      const opened = fs.fstatSync(fd)
      if (
        !opened.isFile() ||
        opened.nlink !== 1 ||
        opened.dev !== existing.dev ||
        opened.ino !== existing.ino
      )
        return null
      const buffer = Buffer.alloc(maxFileBytes + 1)
      let offset = 0
      while (offset < buffer.length) {
        const read = fs.readSync(fd, buffer, offset, buffer.length - offset, null)
        if (!read) break
        offset += read
      }
      if (offset > maxFileBytes) return null
      const bytes = buffer.subarray(0, offset)
      if (bytes.includes(0)) return null
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim()
      if (!text) return null
      const heading = /^#\s+([^\r\n]+)(?:\r?\n|$)/.exec(text)
      return {
        file: path.relative(root, file),
        title: heading?.[1].trim() || path.basename(name, path.extname(name)),
        body: heading ? text.slice(heading[0].length).trim() : text,
      }
    } finally {
      fs.closeSync(fd)
    }
  } catch {
    return null
  }
}

function listDocuments(root, directory) {
  try {
    if (fs.realpathSync(directory) !== directory) return []
    return fs
      .readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isFile() && markdown(entry.name))
      .map((entry) => entry.name)
      .sort(byName)
      .slice(0, maxFiles)
      .map((name) => readDocument(root, directory, name))
      .filter(Boolean)
  } catch {
    return []
  }
}

export function planningDocuments({ root, offline }) {
  const documents = { planning: [], features: [], policies: [], proposals: [], decisions: [] }
  if (offline || !fs.existsSync(root) || fs.realpathSync(root) !== root) return documents
  const recordName = fs.lstatSync(path.join(root, '.aide'), { throwIfNoEntry: false })
    ? '.aide'
    : '.sideflow'
  const record = path.join(root, recordName)
  for (const group of ['planning', 'features', 'policies', 'decisions']) {
    documents[group] = listDocuments(root, path.join(record, group))
  }
  documents.proposals = listDocuments(root, path.join(record, 'policies', 'proposals'))
  const tasks = readDocument(root, root, 'TASKS.md')
  if (tasks) documents.features.unshift(tasks)
  return documents
}
