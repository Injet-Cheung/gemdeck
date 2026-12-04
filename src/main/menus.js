import { Menu, dialog, shell, app } from 'electron'
import { getStore } from './store.js'
import { VERSION } from './services.js'
import { getFocusedPageWebContents } from './views.js'
import { t, trServiceName } from '../renderer/i18n.js'

function showAbout(ctx) {
  const lang = getStore()?.prefs?.lang || 'zh-CN'
  dialog.showMessageBox(ctx.win, {
    type: 'info',
    title: t(lang, 'menu.aboutTitle'),
    message: t(lang, 'menu.aboutMsg', { version: VERSION }),
    detail: t(lang, 'menu.aboutDetail', {
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      userData: app.getPath('userData'),
    }),
    buttons: [t(lang, 'menu.ok')],
  })
}

function showShortcuts(ctx) {
  const prefs = getStore().prefs
  const lang = prefs.lang || 'zh-CN'
  const mod = process.platform === 'darwin' ? '⌘' : 'Ctrl+'
  dialog.showMessageBox(ctx.win, {
    type: 'info',
    title: t(lang, 'menu.shortcutsTitle'),
    message: t(lang, 'menu.shortcutsMsg'),
    detail: t(lang, 'menu.shortcutsDetail', {
      globalShortcut: prefs.globalShortcut,
      mod,
    }),
    buttons: [t(lang, 'menu.ok')],
  })
}

export function buildAppMenu(ctx) {
  const lang = getStore()?.prefs?.lang || 'zh-CN'
  const svcItems = ctx.services().map((s) => ({
    label: trServiceName(lang, s),
    click: () => ctx.activate(s.id),
  }))

  const appMenu = {
    label: 'GemDeck',
    submenu: [
      { label: t(lang, 'menu.about'), click: () => showAbout(ctx) },
      { type: 'separator' },
      { label: t(lang, 'menu.settings'), accelerator: 'CmdOrCtrl+,', click: () => ctx.openSettings() },
      { label: t(lang, 'menu.commandPalette'), accelerator: 'CmdOrCtrl+K', click: () => ctx.openPalette() },
      { type: 'separator' },
      ...(process.platform === 'darwin'
        ? [
            { label: t(lang, 'menu.hide'), role: 'hide' },
            { label: t(lang, 'menu.hideOthers'), role: 'hideOthers' },
            { label: t(lang, 'menu.showAll'), role: 'unhide' },
            { type: 'separator' },
          ]
        : []),
      { label: t(lang, 'menu.quit'), accelerator: 'CmdOrCtrl+Q', click: () => app.quit() },
    ],
  }

  const fileMenu = {
    label: t(lang, 'menu.file'),
    submenu: [
      { label: t(lang, 'menu.settings'), accelerator: 'CmdOrCtrl+,', click: () => ctx.openSettings() },
      { label: t(lang, 'menu.commandPalette'), accelerator: 'CmdOrCtrl+K', click: () => ctx.openPalette() },
      { type: 'separator' },
      { label: t(lang, 'menu.quit'), accelerator: 'CmdOrCtrl+Q', click: () => app.quit() },
    ],
  }

  const editMenu = {
    label: t(lang, 'menu.edit'),
    submenu: [
      { label: t(lang, 'menu.undo'), role: 'undo' },
      { label: t(lang, 'menu.redo'), role: 'redo' },
      { type: 'separator' },
      { label: t(lang, 'menu.cut'), role: 'cut' },
      { label: t(lang, 'menu.copy'), role: 'copy' },
      { label: t(lang, 'menu.paste'), role: 'paste' },
      { label: t(lang, 'menu.selectAll'), role: 'selectAll' },
      { type: 'separator' },
      { label: t(lang, 'menu.findInPage'), accelerator: 'CmdOrCtrl+F', click: () => ctx.openFind?.() },
    ],
  }

  const withFocusedWc = (fn) => {
    const wc = getFocusedPageWebContents(ctx)
    if (wc && !wc.isDestroyed()) fn(wc)
  }

  const viewMenu = {
    label: t(lang, 'menu.view'),
    submenu: [
      { label: t(lang, 'menu.back'), accelerator: 'CmdOrCtrl+[', click: () => withFocusedWc((wc) => wc.navigationHistory.canGoBack() && wc.navigationHistory.goBack()) },
      { label: t(lang, 'menu.forward'), accelerator: 'CmdOrCtrl+]', click: () => withFocusedWc((wc) => wc.navigationHistory.canGoForward() && wc.navigationHistory.goForward()) },
      { type: 'separator' },
      { label: t(lang, 'menu.reload'), accelerator: 'CmdOrCtrl+R', click: () => withFocusedWc((wc) => wc.reload()) },
      { label: t(lang, 'menu.forceReload'), accelerator: 'CmdOrCtrl+Shift+R', click: () => withFocusedWc((wc) => wc.reloadIgnoringCache()) },
      { type: 'separator' },
      { label: t(lang, 'menu.zoomReset'), accelerator: 'CmdOrCtrl+0', click: () => ctx.zoomActive?.('reset') },
      { label: t(lang, 'menu.zoomIn'), accelerator: 'CmdOrCtrl+=', click: () => ctx.zoomActive?.('in') },
      { label: t(lang, 'menu.zoomIn'), accelerator: 'CmdOrCtrl+Plus', visible: false, click: () => ctx.zoomActive?.('in') },
      { label: t(lang, 'menu.zoomOut'), accelerator: 'CmdOrCtrl+-', click: () => ctx.zoomActive?.('out') },
      { type: 'separator' },
      { label: t(lang, 'menu.toggleSidebar'), accelerator: 'CmdOrCtrl+\\', click: () => ctx.toggleSidebar?.() },
      { label: t(lang, 'menu.fullscreen'), role: 'togglefullscreen' },
    ],
  }

  const servicesMenu = {
    label: t(lang, 'menu.services'),
    submenu: [
      ...svcItems,
      { type: 'separator' },
      { label: t(lang, 'menu.manageServices'), click: () => ctx.openSettings() },
    ],
  }

  const windowMenu = {
    role: process.platform === 'darwin' ? 'windowMenu' : undefined,
    label: t(lang, 'menu.window'),
    submenu: [
      { label: t(lang, 'menu.minimize'), role: 'minimize' },
      {
        label: ctx.win?.isMaximized?.() ? t(lang, 'menu.restore') : t(lang, 'menu.maximize'),
        click: () => {
          if (!ctx.win || ctx.win.isDestroyed()) return
          if (ctx.win.isMaximized()) ctx.win.unmaximize()
          else ctx.win.maximize()
        },
      },
      { label: t(lang, 'menu.zoom'), role: 'zoom' },
    ],
  }

  const helpMenu = {
    label: t(lang, 'menu.help'),
    submenu: [
      { label: t(lang, 'menu.shortcuts'), click: () => showShortcuts(ctx) },
      { label: t(lang, 'menu.openDataDir'), click: () => shell.openPath(app.getPath('userData')) },
    ],
  }

  const first = process.platform === 'darwin' ? appMenu : fileMenu
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    first, editMenu, viewMenu, servicesMenu, windowMenu, helpMenu,
  ]))
}
