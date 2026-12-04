import { app, clipboard, BrowserWindow, Menu, globalShortcut, nativeTheme, Notification, dialog, screen } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { initStore, getStore, scheduleSave, saveNow } from './store.js'
import { checkAuth, ViewManager, openStandaloneWindow, getFocusedPageWebContents, adjustZoom } from './views.js'
import { registerIpc, activateService, clearData, snapshot } from './ipc.js'
import { createTray } from './tray.js'
import { buildAppMenu } from './menus.js'
import { createQuick, lockShellNavigation } from './quick.js'
import { GeminiCliManager } from './cli.js'
import { VERSION, WORKFLOW_PRESETS, SERVICE_GROUPS } from './services.js'
import { t, trServiceName, trWorkflow } from '../renderer/i18n.js'
import {
  getSession, activeAccount, accountById, setActiveAccount,
  watchSession, listAccounts, setDownloadHandler,
  partitionForService, accountForService, applyProxyToAllSessions,
  syncPartitionAccounts, detectUrlAuthUser, urlForAccount,
} from './accounts.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const PRELOAD = path.join(ROOT, 'src/preload/hub.cjs')
const INDEX_HTML = path.join(ROOT, 'src/renderer/index.html')
const ICON = path.join(ROOT, 'build/icon.png')

const SELF_TEST = process.argv.includes('--self-test')
let selfTestDir = null
const cleanupSelfTestDir = () => {
  if (!selfTestDir) return
  try { fs.rmSync(selfTestDir, { recursive: true, force: true }) } catch {}
  selfTestDir = null
}
if (SELF_TEST) {
  selfTestDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gemdeck-selftest-'))
  app.setPath('userData', selfTestDir)
  process.on('exit', cleanupSelfTestDir)
} else {
  const legacyDir = path.join(app.getPath('appData'), 'Google AI Hub')
  const targetDir = app.getPath('userData')
  if (legacyDir !== targetDir && fs.existsSync(path.join(legacyDir, 'settings.json')) && !fs.existsSync(path.join(targetDir, 'settings.json'))) {
    try {
      if (fs.existsSync(targetDir) && fs.readdirSync(targetDir).length === 0) {
        fs.rmdirSync(targetDir)
      }
      if (!fs.existsSync(targetDir)) fs.renameSync(legacyDir, targetDir)
      else app.setPath('userData', legacyDir)
    } catch {
      app.setPath('userData', legacyDir)
    }
  }
}

let quitting = false
const ctx = { ROOT, PRELOAD, INDEX_HTML, ICON }

if (!app.requestSingleInstanceLock()) {
  if (SELF_TEST) {
    console.error('SELFTEST failed to acquire single-instance lock')
    cleanupSelfTestDir()
    app.exit(1)
  } else {
    app.quit()
  }
} else {
  boot()
}

function boot() {
  app.on('second-instance', () => {
    if (ctx.quick?.win?.isVisible?.()) { ctx.quick.show(); return }
    if (ctx.win) { if (ctx.win.isMinimized()) ctx.win.restore(); ctx.win.show(); ctx.win.focus() }
  })
  app.whenReady().then(init).catch((err) => {
    console.error('FATAL', err)
    cleanupSelfTestDir()
    app.exit(1)
  })
  app.on('before-quit', () => {
    quitting = true
    ctx.cli?.dispose()
    saveNow()
  })
  app.on('will-quit', () => {
    globalShortcut.unregisterAll()
    cleanupSelfTestDir()
  })
  app.on('activate', () => {
    if (!ctx.win || ctx.win.isDestroyed()) return
    if (ctx.win.isMinimized()) ctx.win.restore()
    if (!ctx.win.isVisible()) ctx.win.show()
    ctx.win.focus()
  })
  app.on('window-all-closed', () => {
    const prefs = getStore()?.prefs
    if (process.platform !== 'darwin' && !prefs?.closeToTray) app.quit()
  })
}

function sidebarWidth(prefs) {
  return prefs.sidebarMode === 'compact' ? 80 : 224
}

function hasVisibleDisplayOverlap(bounds) {
  if (!Number.isFinite(bounds?.x) || !Number.isFinite(bounds?.y)) return false
  const displays = screen.getAllDisplays()
  return displays.some((d) => {
    const wa = d.workArea
    const ox = Math.min(bounds.x + bounds.width, wa.x + wa.width) - Math.max(bounds.x, wa.x)
    const oy = Math.min(bounds.y + bounds.height, wa.y + wa.height) - Math.max(bounds.y, wa.y)
    return ox >= 120 && oy >= 80
  })
}

function createMainWindow(prefs) {
  const last = prefs.lastWindowState
  const rawBounds = last?.bounds
  const width = Math.max(960, Number.isFinite(rawBounds?.width) ? Math.round(rawBounds.width) : 1280)
  const height = Math.max(620, Number.isFinite(rawBounds?.height) ? Math.round(rawBounds.height) : 820)
  const posValid = hasVisibleDisplayOverlap({ x: rawBounds?.x, y: rawBounds?.y, width, height })
  const win = new BrowserWindow({
    width,
    height,
    ...(posValid ? { x: Math.round(rawBounds.x), y: Math.round(rawBounds.y) } : {}),
    minWidth: 960,
    minHeight: 620,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#131314' : '#f8fafd',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : undefined,
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 14, y: 15 } } : {}),
    icon: process.platform !== 'darwin' ? ICON : undefined,
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true },
  })
  lockShellNavigation(win, INDEX_HTML)
  win.loadFile(INDEX_HTML)
  if (!SELF_TEST) {
    win.once('ready-to-show', () => win.show())
    if (last?.maximized) win.maximize()
    if (last?.fullscreen) win.setFullScreen(true)
  }

  let saveTimer = null
  const saveState = () => {
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      if (win.isDestroyed()) return
      getStore().prefs.lastWindowState = {
        bounds: win.isMaximized() ? win.getNormalBounds() : win.getBounds(),
        maximized: win.isMaximized(),
        fullscreen: win.isFullScreen(),
      }
      scheduleSave()
    }, 600)
  }
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) {
    win.on(ev, saveState)
  }
  win.on('close', (e) => {
    if (!quitting && getStore().prefs.closeToTray) {
      e.preventDefault()
      win.hide()
      notifyTrayOnce()
    }
  })
  return win
}

function notifyTrayOnce() {
  const data = getStore()
  if (data.prefs.trayNoticeShown) return
  data.prefs.trayNoticeShown = true
  scheduleSave()
  try {
    if (Notification.isSupported()) {
      const lang = data.prefs.lang || 'zh-CN'
      const n = new Notification({
        title: t(lang, 'notify.runningTitle'),
        body: t(lang, 'notify.runningBody', { shortcut: getStore().prefs.globalShortcut }),
      })
      n.show()
    }
  } catch {}
}

async function init() {
  initStore()
  const prefs = getStore().prefs

  if (process.platform === 'darwin') {
    try { app.dock.setIcon(ICON) } catch {}
  }
  nativeTheme.themeSource = prefs.theme === 'system' ? 'system' : prefs.theme

  const ses = getSession(activeAccount().partition)
  const win = createMainWindow(prefs)
  const lastPageSync = new Map()
  const vm = new ViewManager(win, {
    sidebarWidth: sidebarWidth(prefs),
    getLang: () => getStore()?.prefs?.lang || 'zh-CN',
    getPartition: (id) => partitionForService(id),
    getServiceUrl: (svc) => urlForAccount(svc.url, accountForService(svc.id)),
    onPageSynced: async (svcId, wc) => {
      try {
        const curUrl = wc.getURL()
        const svcAcc = accountForService(svcId)
        const part = svcAcc.partition
        if (wc.session !== getSession(part)) return
        const { authuserIndex, email: urlEmail } = detectUrlAuthUser(curUrl)
        if (svcId === ctx.vm.activeId && !getStore().prefs.serviceAccounts?.[svcId]) {
          const partAccs = listAccounts().filter((a) => a.partition === part)
          const matched = (urlEmail && partAccs.find((a) => a.email?.toLowerCase() === urlEmail.toLowerCase()))
            || (Number.isInteger(authuserIndex) ? partAccs.find((a) => (a.authuser || 0) === authuserIndex) : null)
          if (matched && matched.id !== activeAccount().id) {
            setActiveAccount(matched.id)
            ctx.broadcast('accounts-changed')
          }
        }
        const needsProfile = !svcAcc.name || !svcAcc.email || !svcAcc.avatarDataUrl
        const fromAccounts = /^https:\/\/accounts\.google\.com\//i.test(curUrl)
        const now = Date.now()
        const prevTs = lastPageSync.get(part) || 0
        const minGap = fromAccounts ? 0 : (needsProfile ? 4000 : 15000)
        if (now - prevTs >= minGap) {
          lastPageSync.set(part, now)
          const { changed, signedInAny } = await syncPartitionAccounts(part, { wc })
          const curActive = activeAccount()
          if (curActive.partition === part) {
            const curAuth = curActive.signedIn || signedInAny
            if (ctx.lastAuth !== curAuth) {
              ctx.lastAuth = curAuth
              ctx.broadcast('auth-changed', curAuth)
            }
          }
          if (changed) ctx.broadcast('accounts-changed')
        }
      } catch {}
    },
    onLoading: (id, loading) => ctx.broadcast('view-loading', { id, loading }),
    onCmdK: () => { ctx.win?.show(); ctx.broadcast('open-palette') },
    onFind: () => { ctx.win?.show(); ctx.broadcast('open-find') },
    onFindResult: (res) => ctx.broadcast('find-result', res),
    onToggleSidebar: () => ctx.toggleSidebar(),
    onAudio: (id, info) => ctx.broadcast('view-audio', { id, ...info }),
    onActivity: (id, info) => ctx.broadcast('view-activity', { id, ...info }),
    onSendTo: (targetId, text) => ctx.sendTo?.(targetId, text),
    onViewsChanged: (ids) => ctx.broadcast('views-loaded', ids),
    onNav: (id, nav) => ctx.broadcast('active-nav', { id, ...nav }),
    onError: (id, err) => ctx.broadcast('view-error', { id, ...err }),
    onNumShortcut: (n) => {
      const data = getStore()
      const collapsed = new Set(data.prefs.collapsedGroups || [])
      const visible = data.services.filter((s) => !s.hidden)
      const ordered = []
      for (const g of SERVICE_GROUPS) {
        if (collapsed.has(g.id)) continue
        for (const s of visible) {
          if ((s.group || 'research') === g.id) ordered.push(s)
        }
      }
      const svc = ordered[n - 1]
      if (svc) activateService(ctx, svc.id)
    },
  })

  const downloads = new Map()
  setDownloadHandler((item) => {
    const id = `dl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`
    const lang = getStore()?.prefs?.lang || 'zh-CN'
    const filename = item.getFilename() || t(lang, 'toast.unnamedFile')
    let lastEmit = 0
    const emit = (stateName, force = false) => {
      const now = Date.now()
      if (!force && now - lastEmit < 180) return
      lastEmit = now
      ctx.broadcast('download-event', {
        id,
        filename,
        receivedBytes: item.getReceivedBytes(),
        totalBytes: item.getTotalBytes(),
        state: stateName,
        savePath: item.getSavePath() || '',
      })
    }
    emit('progressing', true)
    item.on('updated', (_e, stateName) => emit(stateName))
    item.once('done', (_e, stateName) => {
      const savePath = item.getSavePath() || ''
      if (savePath) {
        downloads.set(id, savePath)
        if (downloads.size > 100) {
          downloads.delete(downloads.keys().next().value)
        }
      }
      emit(stateName, true)
      if (stateName === 'completed') {
        const curLang = getStore()?.prefs?.lang || 'zh-CN'
        ctx.broadcast('toast', t(curLang, 'toast.downloaded', { filename }))
      }
    })
  })

  Object.defineProperty(ctx, 'ses', { get: () => getSession(activeAccount().partition) })
  Object.assign(ctx, {
    win, vm, downloads,
    shortcutStatus: { ok: true, error: null },
    accounts: listAccounts,
    activeAccount,
    accountById,
    watchNewSession(partition) {
      watchSession(getSession(partition), handleAuthChange)
    },
    broadcast(channel, ...args) {
      for (const wc of [ctx.win?.webContents, ctx.quick?.webContents]) {
        if (wc && !wc.isDestroyed()) wc.send(channel, ...args)
      }
    },
    services: () => getStore().services.filter((s) => !s.hidden),
    activate: (id) => activateService(ctx, id),
    openSettings: () => { ctx.win?.show(); ctx.broadcast('open-settings') },
    openPalette: () => { ctx.win?.show(); ctx.broadcast('open-palette') },
    openFind: () => { ctx.win?.show(); ctx.broadcast('open-find') },
    toggleSidebar: () => {
      const data = getStore()
      data.prefs.sidebarMode = data.prefs.sidebarMode === 'compact' ? 'cozy' : 'compact'
      scheduleSave()
      applyPrefs()
      const snap = snapshot(ctx)
      snap.auth = ctx.lastAuth ?? false
      ctx.broadcast('settings-changed', snap)
    },
    zoomActive: (mode) => {
      const wc = getFocusedPageWebContents(ctx)
      if (!wc) return 1
      const z = adjustZoom(wc, mode)
      if (wc === ctx.vm?.activeEntry?.view?.webContents) {
        const lang = getStore()?.prefs?.lang || 'zh-CN'
        ctx.broadcast('active-zoom', { id: ctx.vm.activeId, zoom: z })
        ctx.broadcast('toast', t(lang, 'toast.zoomPct', { pct: Math.round(z * 100) }))
      }
      return z
    },
    standalone: (id) => {
      const svc = getStore().services.find((s) => s.id === id)
      if (svc && svc.type !== 'terminal') {
        const acc = accountForService(id)
        const lang = getStore()?.prefs?.lang || 'zh-CN'
        openStandaloneWindow(svc, acc.partition, urlForAccount(svc.url, acc), () => getStore()?.prefs?.lang || 'zh-CN', trServiceName(lang, svc))
      }
    },
    pickCliDir: async () => {
      const res = await dialog.showOpenDialog(ctx.win, {
        properties: ['openDirectory', 'createDirectory'],
        defaultPath: ctx.cli?.effectiveCwd(),
      })
      if (res.canceled || !res.filePaths?.[0]) return null
      const chosen = ctx.cli?.setCwd(res.filePaths[0])
      if (!chosen) return null
      const lang = getStore()?.prefs?.lang || 'zh-CN'
      if (ctx.cli?.running) {
        await ctx.cli.start({ cwd: chosen, forceRestart: true })
      }
      ctx.broadcast('toast', t(lang, 'cli.dirSwitched', { dir: chosen }))
      return ctx.cli?.getStatus()
    },
    sendTo: async (targetId, text) => {
      const lang = getStore()?.prefs?.lang || 'zh-CN'
      if (targetId === 'geminicli') {
        activateService(ctx, 'geminicli')
        ctx.win?.focus()
        const sent = await ctx.cli?.sendText(text)
        if (!sent && text) clipboard.writeText(text)
        ctx.broadcast('toast', t(lang, sent ? 'toast.sentToCli' : 'toast.cliPasteFallback'))
        return
      }
      if (text) clipboard.writeText(text)
      const svc = getStore().services.find((s) => s.id === targetId)
      if (!svc) return
      activateService(ctx, targetId)
      ctx.win?.focus()
      const mod = process.platform === 'darwin' ? '⌘' : 'Ctrl+'
      ctx.broadcast('toast', t(lang, 'toast.sentSelection', { name: trServiceName(lang, svc), mod }))
    },
    runWorkflow: (presetId) => {
      const preset = WORKFLOW_PRESETS.find((w) => w.id === presetId)
      if (!preset) return
      const data = getStore()
      const primary = data.services.find((s) => s.id === preset.primaryId)
      const secondary = data.services.find((s) => s.id === preset.secondaryId)
      if (!primary) return
      let unhidden = false
      if (primary.hidden) { primary.hidden = false; unhidden = true }
      if (secondary?.hidden) { secondary.hidden = false; unhidden = true }
      if (ctx.vm.splitId === primary.id) ctx.vm.clearSplit()
      activateService(ctx, primary.id)
      if (secondary && secondary.id !== primary.id) {
        ctx.vm.setSplitRatio(preset.ratio || 0.52)
        ctx.vm.setSplit(secondary)
        data.prefs.splitSecondaryId = secondary.id
        data.prefs.splitRatio = ctx.vm.splitRatio
        ctx.broadcast('split-changed', { id: ctx.vm.splitId, ratio: ctx.vm.splitRatio })
      } else if (ctx.vm.splitId) {
        ctx.vm.clearSplit()
        data.prefs.splitSecondaryId = null
        ctx.broadcast('split-changed', { id: null, ratio: ctx.vm.splitRatio })
      }
      scheduleSave()
      ctx.rebuildMenus()
      if (unhidden) {
        const snap = snapshot(ctx)
        snap.auth = ctx.lastAuth ?? false
        ctx.broadcast('settings-changed', snap)
      }
      const lang = data.prefs.lang || 'zh-CN'
      const trPreset = trWorkflow(lang, preset)
      ctx.broadcast('toast', t(lang, 'toast.workflowStarted', { name: trPreset.name }))
    },
    clearData: () => clearData(ctx),
    rebuildMenus: () => { buildAppMenu(ctx); ctx.tray?.rebuild() },
    applyPrefs,
    isQuitting: () => quitting,
  })

  ctx.cli = new GeminiCliManager(ctx)
  ctx.quick = createQuick(ctx)
  ctx.tray = createTray(ctx)
  registerIpc(ctx)
  ctx.rebuildMenus()
  applyPrefs()
  nativeTheme.on('updated', () => {
    if (ctx.win && !ctx.win.isDestroyed()) {
      ctx.win.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#131314' : '#f8fafd')
    }
  })
  watchSession(ses, handleAuthChange)

  if (SELF_TEST) {
    console.log('SELFTEST windows-ready')
    const waitSelector = (wc, selector) => new Promise((resolve, reject) => {
      const deadline = Date.now() + 5000
      const check = async () => {
        if (!wc || wc.isDestroyed()) { reject(new Error(`destroyed before ${selector}`)); return }
        try {
          const ok = await wc.executeJavaScript(`Boolean(document.querySelector(${JSON.stringify(selector)}))`)
          if (ok) { resolve(true); return }
        } catch (err) {
          if (Date.now() >= deadline) { reject(err); return }
        }
        if (Date.now() >= deadline) { reject(new Error(`timeout waiting for ${selector}`)); return }
        setTimeout(check, 50)
      }
      if (wc.isLoading()) wc.once('did-finish-load', check)
      else check()
    })
    try {
      await Promise.all([
        waitSelector(ctx.win.webContents, '#app .shell'),
        waitSelector(ctx.quick.webContents, '#app .quick'),
      ])
      console.log('SELFTEST-OK')
      app.exit(0)
    } catch (err) {
      console.error('SELFTEST-FAIL', err?.message || err)
      app.exit(1)
    }
    return
  }

  await restoreSession()
}

async function restoreSession() {
  for (const part of new Set(listAccounts().map((a) => a.partition))) {
    ctx.watchNewSession(part)
  }
  const activePart = activeAccount().partition
  const [auth, syncRes] = await Promise.all([
    checkAuth(ctx.ses),
    syncPartitionAccounts(activePart),
  ])
  const effectiveAuth = auth || syncRes.signedInAny
  ctx.lastAuth = effectiveAuth
  ctx.broadcast('auth-changed', effectiveAuth)
  if (syncRes.changed) ctx.broadcast('accounts-changed')
  const otherParts = [...new Set(listAccounts().map((a) => a.partition))].filter((p) => p !== activePart)
  if (otherParts.length) {
    Promise.all(otherParts.map((p) => syncPartitionAccounts(p)))
      .then((resList) => {
        if (resList.some((r) => r.changed)) ctx.broadcast('accounts-changed')
      })
      .catch(() => {})
  }
  if (!effectiveAuth) return
  const data = getStore()
  const { restoreSession: restore, activeServiceId, splitSecondaryId } = data.prefs
  const svc = (restore && data.services.find((s) => s.id === activeServiceId && !s.hidden))
    || data.services.find((s) => !s.hidden)
  if (svc) activateService(ctx, svc.id)
  if (restore && splitSecondaryId) {
    const ssvc = data.services.find(
      (s) => s.id === splitSecondaryId && !s.hidden && s.id !== svc?.id,
    )
    if (ssvc) {
      ctx.vm.setSplitRatio(data.prefs.splitRatio)
      ctx.vm.setSplit(ssvc)
      data.prefs.splitSecondaryId = ssvc.id
      scheduleSave()
      ctx.broadcast('split-changed', { id: ctx.vm.splitId, ratio: ctx.vm.splitRatio })
    }
  }
}

async function handleAuthChange(ses) {
  try {
    const acc = listAccounts().find((a) => getSession(a.partition) === ses)
    if (!acc) return
    const [auth, syncRes] = await Promise.all([
      checkAuth(ses),
      syncPartitionAccounts(acc.partition),
    ])
    const effectiveAuth = auth || syncRes.signedInAny
    if (effectiveAuth && ctx.vm?.loginEntry && ctx.vm.loginEntry.partition === acc.partition) {
      const target = ctx.vm.destroyLogin()
      if (target) activateService(ctx, target)
    }
    if (acc.partition !== activeAccount().partition) {
      if (syncRes.changed) ctx.broadcast('accounts-changed')
      return
    }
    const wasAuth = !!ctx.lastAuth
    ctx.lastAuth = effectiveAuth
    ctx.broadcast('auth-changed', effectiveAuth)
    if (syncRes.changed || effectiveAuth) ctx.broadcast('accounts-changed')
    if (wasAuth && !effectiveAuth) {
      ctx.broadcast('auth-lost')
    }
  } catch {}
}

function applyPrefs() {
  const prefs = getStore().prefs
  nativeTheme.themeSource = prefs.theme === 'system' ? 'system' : prefs.theme
  if (ctx.win && !ctx.win.isDestroyed()) {
    ctx.win.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#131314' : '#f8fafd')
  }
  ctx.vm.setSidebarWidth(sidebarWidth(prefs))
  applyProxyToAllSessions(prefs.proxy).catch(() => {})
  globalShortcut.unregisterAll()
  let status = { ok: true, error: null }
  if (!SELF_TEST && prefs.globalShortcut) {
    const lang = prefs.lang || 'zh-CN'
    try {
      const ok = globalShortcut.register(prefs.globalShortcut, () => ctx.quick.toggle())
      if (!ok) {
        status = { ok: false, error: t(lang, 'toast.shortcutOccupied', { shortcut: prefs.globalShortcut }) }
      }
    } catch (err) {
      console.warn('global shortcut register failed:', err?.message)
      status = { ok: false, error: t(lang, 'toast.shortcutInvalidMain', { shortcut: prefs.globalShortcut }) }
    }
  }
  ctx.shortcutStatus = status
  ctx.broadcast('shortcut-status', status)
}

process.on('uncaughtException', (err) => {
  console.error('uncaughtException:', err)
  if (SELF_TEST) {
    cleanupSelfTestDir()
    process.exit(1)
  }
})
