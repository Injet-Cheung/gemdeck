import { BrowserWindow, screen, nativeTheme } from 'electron'
import { pathToFileURL } from 'node:url'

export function lockShellNavigation(win, entryPath) {
  const wc = win.webContents
  const entryUrl = pathToFileURL(entryPath).href
  const blockOtherPages = (event, legacyUrl) => {
    const url = event.url ?? legacyUrl
    if (typeof url !== 'string' || url.split(/[?#]/, 1)[0] !== entryUrl) event.preventDefault()
  }
  wc.on('will-navigate', blockOtherPages)
  wc.on('will-redirect', blockOtherPages)
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
}

export function createQuick(ctx) {
  const win = new BrowserWindow({
    width: 640,
    height: 420,
    show: false,
    frame: false,
    resizable: false,
    skipTaskbar: process.platform !== 'darwin',
    alwaysOnTop: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#282a2c' : '#ffffff',
    webPreferences: { preload: ctx.PRELOAD, contextIsolation: true, sandbox: true },
  })
  if (process.platform === 'darwin') {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  }
  lockShellNavigation(win, ctx.INDEX_HTML)
  win.loadFile(ctx.INDEX_HTML, { search: 'quick=1' })
  win.on('close', (e) => {
    if (!ctx.isQuitting?.()) {
      e.preventDefault()
      win.hide()
    }
  })
  win.on('blur', () => {
    setTimeout(() => {
      if (!win.isDestroyed() && !win.isFocused()) win.hide()
    }, 180)
  })

  const api = {
    win,
    get webContents() { return win.webContents },
    toggle() {
      if (win.isDestroyed()) return
      if (win.isVisible() && win.isFocused()) api.hide()
      else api.show()
    },
    show() {
      if (win.isDestroyed()) return
      const [w] = win.getSize()
      const pt = screen.getCursorScreenPoint()
      const wa = screen.getDisplayNearestToPoint(pt).workArea
      const x = wa.x + Math.round((wa.width - w) / 2)
      const maxTop = Math.max(wa.y + 16, wa.y + wa.height - 556)
      const y = Math.min(maxTop, wa.y + Math.round(Math.max(40, Math.min(140, wa.height * 0.16))))
      win.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#282a2c' : '#ffffff')
      win.setPosition(Math.round(x), Math.round(y))
      win.show()
      win.focus()
      if (!win.webContents.isDestroyed()) {
        win.webContents.send('quick-reset')
        win.webContents.focus()
      }
    },
    hide() {
      if (!win.isDestroyed()) win.hide()
    },
    resize(h) {
      if (win.isDestroyed()) return
      const [w] = win.getSize()
      win.setSize(w, Math.round(Math.max(140, Math.min(540, h))))
    },
  }
  return api
}
