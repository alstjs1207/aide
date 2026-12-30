import net from 'node:net'

// A page can still come out of a browser cache after its server stopped. Only an open port
// tells whether the address answers now, whatever the server would reply.
export const unreachable = (origin) =>
  '서버 주소에 연결할 수 없어요. ' +
  origin +
  ' · 로컬 서버를 다시 실행한 뒤 ‘다시 연결’을 누르거나 미리보기 설정에서 주소를 확인하세요.'
export function reachable(origin, signal, timeout = 2500) {
  return new Promise((resolve) => {
    const { hostname, port, protocol } = new URL(origin)
    const socket = net.connect({
      host: hostname.replace(/^\[|\]$/g, ''),
      port: Number(port) || (protocol === 'https:' ? 443 : 80),
    })
    const end = (value) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
      socket.destroy()
      resolve(value)
    }
    const stop = () => end(false)
    const timer = setTimeout(stop, timeout)
    signal?.addEventListener('abort', stop, { once: true })
    socket.once('connect', () => end(true))
    socket.once('error', stop)
  })
}
// Returns whether the screens of the project can be opened right now.
export async function checkServer(p, signal) {
  const open = !p.origin || (await reachable(p.origin, signal))
  if (signal?.aborted) return true
  if (open) delete p.originDown
  else p.originDown = true
  return open
}
