import { patterns } from './limits.mjs'
import { hashOf } from './hash-routes.mjs'
const local = 'sf-local://project'
export function originOf(input) {
  if (!input?.trim()) return ''
  let u
  try {
    u = new URL(input)
  } catch {
    throw Error('주소에 http:// 와 포트를 포함해 주세요.')
  }
  if (
    !['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname) ||
    !['http:', 'https:'].includes(u.protocol) ||
    u.username ||
    u.password ||
    u.pathname !== '/' ||
    u.search ||
    u.hash
  )
    throw Error('로컬 서버의 기본 주소를 입력하세요. 예) http://localhost:5173')
  return u.origin
}
export function target(p, s) {
  if (!p.origin && s.kind === 'html') {
    const nested = patterns.experiment.exec(s.file)
    if (nested && s.url === '/' + nested[1] + '/') return local + s.url
    return local + '/' + s.file.split('/').map(encodeURIComponent).join('/') + hashOf(s.url)
  }
  if (!p.origin) throw Error('로컬 서버를 실행한 뒤 미리보기 주소를 연결하세요.')
  const url = new URL(s.url, p.origin)
  if (url.origin !== p.origin || url.username || url.password)
    throw Error('프로젝트 안의 화면만 열 수 있어요.')
  return url.href
}
