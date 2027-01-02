import { publicOrigin } from './public-check.mjs'
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, shell } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Preview, registerShots, surfaces } from './preview.mjs'
import { CanvasCapture } from './canvas-capture.mjs'
import { analyze, scanned } from './analyze.mjs'
import { affected } from './impact.mjs'
import { Projects } from './projects.mjs'
import { Connections, loginCommand } from './providers.mjs'
import { usage } from './usage.mjs'
import { reachable } from './reach.mjs'
import { cloneRepository, gitInfo, matchesRepo, repository, branchName } from './git.mjs'

import { AgentPool } from './orchestrator.mjs'
import { FirstCheck } from './first-check.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const index = path.join(root, 'dist', 'index.html')
app.setName('Aide')
const requestedData = process.env.AIDE_DATA || process.env.SIDEFLOW_DATA
const isolated = requestedData && path.isAbsolute(requestedData)
const appData = app.getPath('appData')
const profile = path.join(appData, 'Aide')
const previousProfile = path.join(appData, 'Sideflow')
let userData = isolated ? requestedData : profile
// Reuse the previous profile in place; its records can reference files by absolute path.
if (
  !isolated &&
  !fs.existsSync(path.join(profile, 'workspace')) &&
  fs.existsSync(path.join(previousProfile, 'workspace'))
)
  userData = previousProfile
fs.mkdirSync(userData, { recursive: true, mode: 0o700 })
app.setPath('userData', userData)
const folder = path.join(app.getPath('userData'), 'workspace')
fs.mkdirSync(folder, { recursive: true, mode: 0o700 })
const shots = path.join(folder, 'shots')
const connections = new Connections(folder)
usage.use(folder)
let destination = path.join(isolated ? folder : app.getPath('home'), 'Aide')
let canvasCapture
let inspecting
let host,
  preview,
  projects,
  running,
  watcher,
  watched,
  dirtyAt = 0,
  lastScan = 0,
  probing = false
// Background agents never mutate the project while a foreground request is pending.
const pool = new AgentPool(pump)
const firstCheck = new FirstCheck((outdated) => {
  if (outdated) dirtyAt = Date.now() - 500
  pump()
})
function pump() {
  if (running || !projects || !host || host.isDestroyed()) return
  try {
    firstCheck.pump(projects, () => {
      if (projects.p.agents) projects.p.agents.revision++
      projects.persist()
    })
  } catch {
    // The results are still in memory. The next request saves them.
    firstCheck.close()
  }
  try {
    pool.pump(projects.p, connections.provider, () => {
      for (const job of projects.p.agents.jobs)
        if (job.state === 'done' && !job.published) {
          projects.proposals.delete(job.id)
          job.published = true
        }
      projects.persist()
      if (projects.p.agents.awaitScan) dirtyAt = Date.now()
    })
  } catch (error) {
    pool.close()
    if (projects.p?.agents) {
      projects.p.agents.paused = true
      projects.p.agents.reason = '설계 상태를 저장하지 못했어요. 저장 공간을 확인하세요.'
      projects.p.agents.revision++
    }
  }
}
function trackChanges() {
  const p = projects.p
  const root =
    p && (p.automation || projects.observations.trusted.size) && !p.offline && !p.demo ? p.root : null
  if (root === watched) return
  watcher?.close()
  watcher = null
  watched = root
  lastScan = Date.now()
  dirtyAt =
    projects.unchecked || (p?.automation && !p.automation.revision && !p.automation.checking)
      ? Date.now()
      : 0
  if (!root) return
  try {
    watcher = fs.watch(root, { recursive: true, persistent: false }, (event, name) => {
      if (!name || scanned(name.split(path.sep).join('/'))) dirtyAt = Date.now()
    })
    watcher.on('error', () => {
      watcher?.close()
      watcher = null
    })
  } catch {
    /* Periodic scans cover filesystems without native events. */
  }
}
// The watcher reports a change within half a second. This slower pass finds one it missed.
// It reads in the background and asks for a visible scan only when something differs, so an
// unchanged folder never interrupts typing with a notice every 45 seconds.
function lookForChanges() {
  const p = projects.p
  probing = true
  analyze(p.root)
    .then(async (scan) => {
      const git = p.demo ? p.git : await gitInfo(p.root)
      const open = !p.origin || (await reachable(p.origin))
      if (projects.p !== p) return
      const names = new Set([...Object.keys(p.scan.files), ...Object.keys(scan.files)])
      const differs =
        open === !!p.originDown ||
        [...names].some((name) => p.scan.files[name]?.hash !== scan.files[name]?.hash) ||
        JSON.stringify(git) !== JSON.stringify(p.git)
      if (differs) dirtyAt = Date.now() - 500
      else lastScan = Date.now()
    })
    // A folder that can no longer be read is reported by the scan the user sees.
    .catch(() => {
      if (projects.p === p) dirtyAt = Date.now() - 500
    })
    .finally(() => {
      probing = false
    })
}
const progress = (text) => {
  if (host && !host.isDestroyed()) host.webContents.send('progress', text)
}
async function open() {
  host = new BrowserWindow({
    width: 1480,
    height: 932,
    minWidth: 920,
    minHeight: 645,
    backgroundColor: '#fff3cd',
    show: false,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 18, y: 21 },
    title: 'Aide',
    webPreferences: {
      preload: path.join(root, 'desktop', 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      webSecurity: true,
      backgroundThrottling: false,
    },
  })
  host.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  host.webContents.on('will-navigate', (e) => e.preventDefault())
  host.webContents.on('will-frame-navigate', (event, details) => {
    const url = details?.url || event.url || details
    if (
      !details?.isMainFrame &&
      !(
        typeof url === 'string' &&
        url.startsWith('sf-render://') &&
        surfaces.entries.has(new URL(url).hostname)
      )
    )
      event.preventDefault()
  })
  host.webContents.setAudioMuted(true)
  host.webContents.session.setPermissionRequestHandler((wc, perm, answer) => answer(false))
  host.webContents.session.setPermissionCheckHandler(() => false)
  host.on('closed', () => {
    canvasCapture.close()
    surfaces.entries.clear()
  })
  preview = new Preview(shots, host)
  projects = new Projects(folder, path.join(root, 'example'), preview, progress, connections)
  host.once('ready-to-show', () => host.show())
  host.on('closed', () => {
    pool.close()
    firstCheck.close()
    preview.close()
    watcher?.close()
    running?.abort()
  })
  await host.loadFile(index)
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (host && !host.isDestroyed()) {
      if (host.isMinimized()) host.restore()
      host.focus()
    }
  })
  // Preview sessions block HTTP and WebSocket. Without this a project page could still
  // reach an outside host over a WebRTC connection that skips those request filters.
  app.on('web-contents-created', (_, contents) =>
    contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp'),
  )
  app.whenReady().then(() => {
    if (!app.isPackaged) app.dock?.setIcon(path.join(root, 'dist', 'aide-icon.png'))
    registerShots(shots)
    canvasCapture = new CanvasCapture(surfaces)
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        {
          label: 'Aide',
          submenu: [
            { role: 'about', label: 'Aide 정보' },
            {
              label: '설정…',
              accelerator: 'CommandOrControl+,',
              click: () => host?.webContents.send('navigate', 'settings'),
            },
            {
              label: '프로젝트 연결…',
              accelerator: 'CommandOrControl+O',
              click: () => host?.webContents.send('navigate', 'projects'),
            },
            { type: 'separator' },
            { role: 'hide', label: 'Aide 가리기' },
            { role: 'quit', label: 'Aide 종료' },
          ],
        },
        {
          label: '편집',
          submenu: [
            { role: 'undo' },
            { role: 'redo' },
            { type: 'separator' },
            { role: 'cut' },
            { role: 'copy' },
            { role: 'paste' },
            { role: 'selectAll' },
          ],
        },
        {
          label: '윈도우',
          submenu: [{ role: 'minimize' }, { role: 'togglefullscreen' }, { role: 'close' }],
        },
      ]),
    )
    ipcMain.handle('workspace', async (e, op, params = {}) => {
      if (
        !host ||
        host.isDestroyed() ||
        e.sender !== host.webContents ||
        e.senderFrame !== host.webContents.mainFrame ||
        e.senderFrame.url !== pathToFileURL(index).href
      )
        return { error: '잘못된 요청입니다.' }
      if (op === 'agentUpdates') {
        const p = projects.p
        if (!running && p?.agents && p.id === params.project && p.agents.revision !== params.revision)
          return { ...projects.view(), ...projects.review(p.focus) }
        return {}
      }
      if (op === 'dirty') {
        const watching =
          !!(projects.p?.automation || projects.observations.trusted.size) && !running && !inspecting
        if (watching && !dirtyAt && !probing && Date.now() - lastScan > (watcher ? 45000 : 3000))
          lookForChanges()
        return { pending: watching && !!dirtyAt && Date.now() - dirtyAt > 500 }
      }
      if (op === 'interaction') {
        const p = projects.p
        // The graph has its own cursor. Inspect a saved screen without changing canvas focus.
        const map = params.scope === 'map'
        const s = p?.screens.find((page) => page.id === (map ? params.screen : p.selected))
        const node = Number.isInteger(params.index) && s?.pic?.nodes[params.index]
        if (!node || p.id !== params.project || s.id !== params.screen || s.pic.src !== params.pic)
          return { error: '선택한 화면이 변경됐어요.' }
        const gesture = params.gesture ?? 'tap'
        if (!['tap', 'hold', 'drag'].includes(gesture)) return { error: '지원하지 않는 입력이에요.' }
        const point = params.point
        if (
          point !== undefined &&
          (!node.canvas ||
            !Array.isArray(point) ||
            point.length !== 2 ||
            !point.every(
              (v, i) =>
                Number.isFinite(v) && v >= node.box[i] - 1 && v <= node.box[i] + node.box[i + 2] + 1,
            ))
        )
          return { error: '캔버스 터치 위치가 올바르지 않아요.' }
        inspecting?.abort()
        const controller = (inspecting = new AbortController())
        const scan = p.scan
        const result = await preview.interaction(p, s, node, controller.signal, gesture, point)
        const current =
          result.observed && result.dependencies?.length && !controller.signal.aborted
            ? await analyze(p.root).catch(() => null)
            : null
        if (inspecting === controller) inspecting = null
        if (
          result.observed &&
          result.dependencies?.length &&
          (!current || affected({ ...p, scan: current }, result.dependencies).length)
        ) {
          dirtyAt = Date.now()
          return { error: '관찰 도중 코드가 변경됐어요. 화면 갱신 후 다시 관찰하세요.' }
        }
        if (
          controller.signal.aborted ||
          projects.p !== p ||
          p.scan !== scan ||
          (!map && p.selected !== s.id) ||
          !p.screens.includes(s) ||
          s.pic?.src !== params.pic
        )
          return { error: '선택한 요소가 변경됐어요.' }
        const saved = projects.observations.remember(p, s, node, gesture, point, result)
        if (saved) trackChanges()
        const { dependencies, ...summary } = result
        return { ...summary, saved, observations: projects.observations.view(p) }
      }
      if (op === 'surface') {
        const p = projects.p
        if (!p || params.project !== p.id) return { error: '다른 프로젝트입니다.' }
        try {
          if (params.draft) {
            const made = await projects.outcome(p.focus, params.draft)
            const page = made && p.screens.find((s) => s.id === made.screen)
            if (!page || page.id !== params.screen || projects.p !== p)
              return { error: '변경안이 바뀌었어요.' }
            return surfaces.issue(
              p,
              { ...page, pic: made.pic, steps: made.steps },
              [],
              undefined,
              made.draft,
              params.tall === true,
            )
          }
          const example = params.example ? projects.shownScene() : null
          return surfaces.issue(
            p,
            example?.example === params.example && example?.id === params.screen
              ? example
              : p.screens.find((s) => s.id === params.screen),
            params.slots,
            params.collection,
            undefined,
            params.tall === true,
          )
        } catch (err) {
          return { error: err.message }
        }
      }
      // The page with the proposal on it. Only this app's copy changes, never the project.
      if (op === 'outcome') {
        const p = projects.p
        if (!p || params.project !== p.id) return { error: '다른 프로젝트입니다.' }
        try {
          const made = await projects.outcome(params.feature, params.diffKey)
          if (!made) return { error: '변경안이 바뀌었어요.' }
          const { draft, ...scene } = made
          return { scene }
        } catch (err) {
          return { error: err.message }
        }
      }
      if (op === 'captureSurface') {
        if (params.project !== projects.p?.id) return null
        return canvasCapture.capture(params.project, params.url)
      }
      if (op === 'releaseSurface') {
        canvasCapture.cancel(params.url)
        surfaces.forget(params.url)
        return {}
      }
      if (op === 'reviewBrowser') {
        const p = projects.p,
          r = p?.reviewSession
        if (
          !r ||
          params.project !== p.id ||
          r.id !== p.focus ||
          r.id !== params.feature ||
          !r.url ||
          r.url !== publicOrigin(p)
        )
          return { error: '검증할 앱 주소를 다시 확인하세요.' }
        try {
          await shell.openExternal(r.url)
          return {}
        } catch {
          return { error: '브라우저에서 앱을 열 수 없습니다. 연결 주소를 확인하세요.' }
        }
      }
      if (op === 'usage') {
        try {
          if (params.limit !== undefined) usage.setLimit(params.limit)
          return { usage: usage.today() }
        } catch (err) {
          return { error: err.message }
        }
      }
      // Reading saved records stays available during a long analysis.
      if (op === 'planningDocuments' && projects.p?.id === params.project)
        return projects.request(op, params).catch((err) => ({ error: err.message }))
      if (op === 'status') return { ...(await connections.status()), destination }
      if (op === 'stop') {
        running?.abort()
        return {}
      }
      if (op === 'resize') {
        preview.resize(params.bounds)
        return {}
      }
      if (op === 'close') {
        preview.close()
        return {}
      }
      if (op === 'reveal') {
        if (
          projects.p &&
          !projects.p.offline &&
          fs.statSync(projects.p.root, { throwIfNoEntry: false })?.isDirectory()
        ) {
          // Finder launches a folder named like a bundle (todo.app, x.workflow) instead of
          // listing it. Point at such a folder rather than opening it.
          if (path.extname(projects.p.root)) shell.showItemInFolder(projects.p.root)
          else await shell.openPath(projects.p.root)
        }
        return {}
      }
      if (running) return { error: '진행 중인 작업을 마친 뒤 다시 시도하세요.' }
      const controller = new AbortController()
      running = controller
      if (op === 'scan') {
        dirtyAt = 0
        lastScan = Date.now()
      }
      try {
        if (op === 'boot') {
          const project = await projects.request('boot', params, controller.signal)
          return { ...project, provider: connections.provider, destination }
        }
        if (op === 'installGuide') {
          const link =
            params.provider === 'claude'
              ? 'https://code.claude.com/docs/en/setup'
              : 'https://developers.openai.com/codex/cli/'
          await shell.openExternal(link)
          return {}
        }
        if (op === 'copyLoginCommand') {
          clipboard.writeText(loginCommand(params.provider))
          return {}
        }
        if (op === 'selectProvider' || op === 'login') {
          if (params.project !== projects.p?.id) throw Error('현재 프로젝트가 변경됐어요.')
          const last = connections.provider
          const status = await (op === 'login'
            ? connections.login(params.provider, controller.signal)
            : connections.choose(params.provider, params.model, params.fast))
          if (last !== status.provider)
            projects.cancelProposals('사용할 AI를 바꾸면서 이전 AI가 만든 변경안을 지웠어요.')
          return { ...status, destination }
        }
        if (op === 'destination') {
          const picked = await dialog.showOpenDialog(host, {
            title: '저장소를 받을 위치',
            buttonLabel: '여기에 저장',
            properties: ['openDirectory', 'createDirectory'],
          })
          if (picked.canceled) return { cancelled: true }
          destination = fs.realpathSync(picked.filePaths[0])
          return { destination }
        }
        if (op === 'clone') {
          if (params.project !== projects.p?.id) throw Error('현재 프로젝트가 변경됐어요.')
          const repo = repository(params.url),
            branch = branchName(params.branch)
          const known = projects.knownProjects.find((m) => matchesRepo(m.git, repo, branch))
          if (known && matchesRepo(await gitInfo(known.root), repo, branch))
            return await projects.request(
              'switch',
              { project: params.project, id: known.id },
              controller.signal,
            )
          const root = await cloneRepository({
            url: repo.url,
            branch,
            parent: destination,
            signal: controller.signal,
            progress,
          })
          return await projects.request(
            'connect',
            { project: params.project, root, automate: params.automate, codeOnly: params.codeOnly },
            controller.signal,
          )
        }
        // A record restored from the project folder carries no checks this Mac can replay.
        // Analysing the same folder again needs no folder dialog, and the folder is the one
        // this process already holds, never one the page names.
        if (op === 'connect' && params.again === true && projects.p && !projects.p.demo) {
          params.root = projects.p.root
          params.fresh = true
        } else if (op === 'connect') {
          const picked = await dialog.showOpenDialog(host, {
            title: '프로젝트 폴더 추가',
            buttonLabel: '프로젝트 연결',
            properties: ['openDirectory'],
          })
          if (picked.canceled) return { cancelled: true }
          params.root = picked.filePaths[0]
        }
        return await projects.request(op, params, controller.signal)
      } catch (err) {
        const label =
          err.code === 'ENOENT'
            ? '폴더 또는 파일을 찾지 못했어요. 다시 연결하세요.'
            : err.code === 'EACCES' || err.code === 'EPERM'
              ? '폴더의 읽기·쓰기 권한을 확인하세요.'
              : err.message
        return { error: label, ...(projects.p?.originDown && { originDown: true }) }
      } finally {
        running = null
        if (!host.isDestroyed()) {
          trackChanges()
          pump()
        }
      }
    })
    open()
  })
  app.on('window-all-closed', () => app.quit())
}
