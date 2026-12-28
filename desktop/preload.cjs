const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('aide', {
  request: (op, params) => ipcRenderer.invoke('workspace', op, params),
  onNavigate: (fn) => {
    const handle = (_, page) => fn(page)
    ipcRenderer.on('navigate', handle)
    return () => ipcRenderer.off('navigate', handle)
  },
  onProgress: (fn) => {
    const handle = (_, text) => fn(text)
    ipcRenderer.on('progress', handle)
    return () => ipcRenderer.off('progress', handle)
  },
})
