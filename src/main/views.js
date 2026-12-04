import { BrowserWindow, WebContentsView, Menu, clipboard, shell, nativeTheme } from 'electron'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { t } from '../renderer/i18n.js'
import { isTrustedGoogleUrl } from './accounts.js'

const PARTITION = 'persist:google-ai-hub'
const TOOLBAR_HEIGHT = 44
const FINDBAR_HEIGHT = 40
const MAX_KEEP = 4
const ICON = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../build/icon.png')
const IN_APP_HOST = /(^|\.)(google\.com|labs\.google|googleusercontent\.com|gstatic\.com|withgoogle\.com|google\.dev|firebaseapp\.com|web\.app)$/i

const standaloneViews = new WeakMap()

export function safeOpenExternal(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl) return false
  try {
    const u = new URL(rawUrl)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false
    shell.openExternal(u.toString()).catch(() => {})
    return true
  } catch {
    return false
  }
}

export function getFocusedPageWebContents(ctx) {
  const focused = BrowserWindow.getFocusedWindow()
  if (focused && focused !== ctx.win && focused !== ctx.quick?.win && !focused.isDestroyed()) {
    const view = standaloneViews.get(focused)
    if (view && !view.webContents.isDestroyed()) return view.webContents
    if (focused.webContents && !focused.webContents.isDestroyed()) return focused.webContents
  }
  const splitWc = ctx.vm?.splitSvc ? ctx.vm.views.get(ctx.vm.splitSvc.id)?.view?.webContents : null
  if (splitWc && !splitWc.isDestroyed() && splitWc.isFocused()) return splitWc
  const activeWc = ctx.vm?.activeEntry?.view?.webContents
  return activeWc && !activeWc.isDestroyed() ? activeWc : null
}

export function adjustZoom(wc, mode) {
  if (!wc || wc.isDestroyed()) return 1
  let next = 1
  if (mode === 'in' || mode === 'out') {
    const cur = wc.getZoomFactor()
    next = Math.round(Math.min(2.0, Math.max(0.5, cur + (mode === 'in' ? 0.1 : -0.1))) * 100) / 100
  }
  wc.setZoomFactor(next)
  return next
}

function shouldOpenInApp(rawUrl) {
  if (!rawUrl || rawUrl === 'about:blank') return 'popup'
  try {
    const u = new URL(rawUrl)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return 'deny'
    if (u.protocol === 'https:' && IN_APP_HOST.test(u.hostname)) return 'popup'
    return 'external'
  } catch {
    return 'deny'
  }
}

export async function checkAuth(ses) {
  try {
    for (const name of ['SAPISID', '__Secure-1PAPISID', '__Secure-3PAPISID']) {
      const list = await ses.cookies.get({ name, domain: '.google.com' })
      if (list.length > 0) return true
    }
  } catch {}
  return false
}

export function attachWebBits(wc, { onSendTo, getLang } = {}) {
  wc.setWindowOpenHandler(({ url }) => {
    const mode = shouldOpenInApp(url)
    if (mode === 'external') {
      safeOpenExternal(url)
      return { action: 'deny' }
    }
    if (mode !== 'popup') return { action: 'deny' }
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        width: 1020,
        height: 720,
        backgroundColor: nativeTheme.shouldUseDarkColors ? '#131314' : '#f8fafd',
        icon: ICON,
      },
    }
  })
  wc.on('did-create-window', (childWin) => {
    attachWebBits(childWin.webContents, { onSendTo, getLang })
  })
  wc.on('context-menu', (_e, p) => {
    const lang = getLang?.() || 'zh-CN'
    const items = []
    if (p.misspelledWord && p.dictionarySuggestions?.length) {
      for (const s of p.dictionarySuggestions) {
        items.push({ label: s, click: () => wc.replaceMisspelling(s) })
      }
      items.push({ type: 'separator' })
    }
    if (p.isEditable || p.selectionText) {
      if (p.isEditable) items.push({ label: t(lang, 'ctx.cut'), role: 'cut', enabled: !!p.editFlags?.canCut })
      if (p.selectionText) items.push({ label: t(lang, 'ctx.copy'), role: 'copy', enabled: !!p.editFlags?.canCopy })
      if (p.isEditable) items.push({ label: t(lang, 'ctx.paste'), role: 'paste', enabled: !!p.editFlags?.canPaste })
      items.push({ label: t(lang, 'ctx.selectAll'), role: 'selectAll' })
      if (p.selectionText?.trim() && onSendTo) {
        const sel = p.selectionText.trim()
        items.push({
          label: t(lang, 'ctx.sendToTitle'),
          submenu: [
            { label: t(lang, 'ctx.sendToGemini'), click: () => onSendTo('gemini', sel) },
            { label: t(lang, 'ctx.sendToGeminiCli'), click: () => onSendTo('geminicli', sel) },
            { label: t(lang, 'ctx.sendToAiStudio'), click: () => onSendTo('aistudio', sel) },
            { label: t(lang, 'ctx.sendToNotebookLM'), click: () => onSendTo('notebooklm', sel) },
            { label: t(lang, 'ctx.sendToDocs'), click: () => onSendTo('docs', sel) },
          ],
        })
      }
      items.push({ type: 'separator' })
    }
    items.push({ label: t(lang, 'ctx.reloadPage'), click: () => wc.reload() })
    items.push({ label: t(lang, 'ctx.copyPageUrl'), click: () => clipboard.writeText(wc.getURL()) })
    if (p.linkURL) {
      items.push({ type: 'separator' })
      items.push({ label: t(lang, 'ctx.copyLinkUrl'), click: () => clipboard.writeText(p.linkURL) })
      if (/^https?:\/\//i.test(p.linkURL)) {
        items.push({ label: t(lang, 'ctx.openLinkExternal'), click: () => safeOpenExternal(p.linkURL) })
      }
    }
    Menu.buildFromTemplate(items).popup()
  })
}

export function makeServiceView({ throttle = false, partition = PARTITION, onSendTo, getLang } = {}) {
  const view = new WebContentsView({
    webPreferences: {
      partition,
      backgroundThrottling: throttle,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  attachWebBits(view.webContents, { onSendTo, getLang })
  return view
}

const isNetworkError = (code) => code < 0 && code !== -3

export class ViewManager {
  constructor(win, {
    sidebarWidth = 224, onLoading, onCmdK, onNav, onError, onNumShortcut,
    onFind, onFindResult, onToggleSidebar, onAudio, onZoom,
    onActivity, onSendTo, onViewsChanged, getPartition, getServiceUrl, onPageSynced, getLang,
  } = {}) {
    this.win = win
    this.views = new Map()
    this.activeId = null
    this.activeSvc = null
    this.overlay = false
    this.findOpen = false
    this.sidebarWidth = sidebarWidth
    this.toolbarHeight = TOOLBAR_HEIGHT
    this.onLoading = onLoading
    this.onCmdK = onCmdK
    this.onNav = onNav
    this.onError = onError
    this.onNumShortcut = onNumShortcut
    this.onFind = onFind
    this.onFindResult = onFindResult
    this.onToggleSidebar = onToggleSidebar
    this.onAudio = onAudio
    this.onZoom = onZoom
    this.onActivity = onActivity
    this.onSendTo = onSendTo
    this.onViewsChanged = onViewsChanged
    this.getPartition = getPartition || (() => PARTITION)
    this.getServiceUrl = getServiceUrl || ((svc) => svc.url)
    this.onPageSynced = onPageSynced
    this.getLang = getLang || (() => 'zh-CN')
    this.lru = []
    this.loginEntry = null
    this.loginTargetId = null
    this.splitSvc = null
    this.splitRatio = 0.52
    win.on('resize', () => this.layout())
  }

  get topOffset() {
    return this.toolbarHeight + (this.findOpen ? FINDBAR_HEIGHT : 0)
  }

  getLoadedIds() {
    return [...this.views.keys()]
  }

  emitLoaded() {
    this.onViewsChanged?.(this.getLoadedIds())
  }

  ensure(svc, initialUrl = null) {
    let entry = this.views.get(svc.id)
    if (entry) return entry
    const view = makeServiceView({
      partition: this.getPartition(svc.id),
      onSendTo: this.onSendTo,
      getLang: this.getLang,
    })
    entry = { view, svc, pending: true, erroring: false, lastTitle: '' }
    this.views.set(svc.id, entry)
    this.win.contentView.addChildView(view)
    this.emitLoaded()
    const wc = view.webContents
    wc.on('did-start-loading', () => {
      if (entry.pending) this.onLoading?.(svc.id, true)
      this.emitNav(svc.id, wc)
    })
    let syncTimer = null
    const schedulePageSync = () => {
      clearTimeout(syncTimer)
      syncTimer = setTimeout(() => {
        if (!wc.isDestroyed()) this.onPageSynced?.(svc.id, wc)
      }, 400)
    }
    const finish = () => {
      setTimeout(() => {
        if (wc.isDestroyed() || wc.isLoading()) return
        if (entry.pending) {
          entry.pending = false
          this.evict()
          this.layout()
          this.onLoading?.(svc.id, false)
        }
        this.emitNav(svc.id, wc)
        schedulePageSync()
      }, 150)
    }
    wc.on('did-stop-loading', finish)
    wc.on('did-fail-load', (_e, code, desc, url, isMain) => {
      finish()
      if (isMain === false) return
      if (!isNetworkError(code)) return
      entry.erroring = true
      this.layout()
      this.onError?.(svc.id, { code, desc, url })
    })
    wc.on('did-navigate', () => {
      if (entry.erroring) {
        entry.erroring = false
        this.onError?.(svc.id, { cleared: true })
        this.layout()
      }
      this.emitNav(svc.id, wc)
      schedulePageSync()
    })
    wc.on('did-navigate-in-page', () => {
      this.emitNav(svc.id, wc)
      schedulePageSync()
    })
    wc.on('page-title-updated', (_e, title) => {
      if (title && entry.lastTitle && title !== entry.lastTitle && !entry.pending
        && svc.id !== this.activeId && svc.id !== this.splitId) {
        this.onActivity?.(svc.id, { title })
      }
      if (title) entry.lastTitle = title
      this.emitNav(svc.id, wc)
    })
    wc.on('found-in-page', (_e, res) => {
      if (svc.id !== this.activeId) return
      this.onFindResult?.({
        activeMatchOrdinal: res.activeMatchOrdinal,
        matches: res.matches,
        finalUpdate: res.finalUpdate,
      })
    })
    const emitAudio = () => {
      if (wc.isDestroyed()) return
      this.onAudio?.(svc.id, { audible: wc.isCurrentlyAudible(), muted: wc.isAudioMuted() })
    }
    wc.on('media-started-playing', emitAudio)
    wc.on('media-paused', emitAudio)
    wc.on('audio-state-changed', emitAudio)
    wc.on('render-process-gone', (_e, details) => {
      finish()
      if (details?.reason && details.reason !== 'clean-exit') {
        entry.erroring = true
        this.layout()
        this.onError?.(svc.id, {
          code: -1,
          desc: details.reason,
          url: this.effectiveEntryUrl(entry),
        })
      }
    })
    wc.on('before-input-event', (e, input) => {
      if (input.type !== 'keyDown') return
      const key = (input.key || '').toLowerCase()
      const mod = process.platform === 'darwin'
        ? (input.meta && !input.control)
        : (input.control && !input.meta)
      if (!mod || input.shift || input.alt) return
      if (key === 'k') {
        e.preventDefault()
        this.onCmdK?.()
      } else if (key === 'f') {
        e.preventDefault()
        this.onFind?.()
      } else if (key === '\\' || input.code === 'Backslash') {
        e.preventDefault()
        this.onToggleSidebar?.()
      } else if (/^[1-9]$/.test(key)) {
        e.preventDefault()
        this.onNumShortcut?.(Number(key))
      }
    })
    wc.loadURL(initialUrl || this.getServiceUrl(svc)).catch((err) => console.warn('loadURL failed:', err?.message))
    return entry
  }

  emitNav(id, wc) {
    if (id !== this.activeId) return
    try {
      const nh = wc.navigationHistory
      this.onNav?.(id, {
        canBack: nh.canGoBack(),
        canFwd: nh.canGoForward(),
        loading: wc.isLoading(),
        url: wc.getURL(),
        title: wc.getTitle(),
        zoom: Math.round(wc.getZoomFactor() * 100) / 100,
      })
    } catch {}
  }

  touchLru(id) {
    if (!id) return
    const i = this.lru.indexOf(id)
    if (i >= 0) this.lru.splice(i, 1)
    this.lru.unshift(id)
  }

  activate(svc, initialUrl = null) {
    if (this.loginEntry) this.destroyLogin()
    const prevId = this.activeId
    if (prevId && prevId !== svc.id && this.findOpen) {
      const prevWc = this.views.get(prevId)?.view?.webContents
      if (prevWc && !prevWc.isDestroyed()) prevWc.stopFindInPage('clearSelection')
    }
    if (svc.id === this.splitId && this.splitSvc) {
      const primary = this.activeSvc || this.views.get(this.activeId)?.svc || null
      const swapped = this.splitSvc
      this.splitSvc = primary
      this.activeId = swapped.id
      this.activeSvc = swapped
      if (primary && primary.type !== 'terminal') this.touchLru(primary.id)
      if (swapped.type !== 'terminal') this.touchLru(swapped.id)
      this.layout()
      if (swapped.type === 'terminal') {
        this.onNav?.(swapped.id, { canBack: false, canFwd: false, loading: false, url: '', title: '', zoom: 1 })
        return null
      }
      const pe = this.views.get(this.activeId)
      if (pe && !pe.pending && !pe.erroring) pe.view.webContents.focus()
      if (pe) this.emitNav(this.activeId, pe.view.webContents)
      return pe
    }
    this.activeId = svc.id
    this.activeSvc = svc
    if (svc.type === 'terminal') {
      this.layout()
      this.onNav?.(svc.id, { canBack: false, canFwd: false, loading: false, url: '', title: '', zoom: 1 })
      return null
    }
    const entry = this.ensure(svc, initialUrl)
    this.touchLru(svc.id)
    this.evict()
    this.layout()
    if (!entry.pending && !entry.erroring) entry.view.webContents.focus()
    this.emitNav(svc.id, entry.view.webContents)
    return entry
  }

  navigateService(svc, targetUrl) {
    const hadView = this.views.has(svc.id)
    const entry = this.activate(svc, targetUrl)
    if (hadView && targetUrl && entry?.view?.webContents && !entry.view.webContents.isDestroyed()) {
      const wc = entry.view.webContents
      if (wc.getURL() !== targetUrl) {
        wc.loadURL(targetUrl).catch(() => {})
      }
    }
    return entry
  }

  get splitId() {
    return this.splitSvc?.id ?? null
  }

  setSplit(svc) {
    if (!svc || svc.id === this.activeId) return
    this.splitSvc = svc
    if (svc.type === 'terminal') {
      this.layout()
      return
    }
    this.ensure(svc)
    this.touchLru(svc.id)
    this.touchLru(this.activeId)
    this.evict()
    this.layout()
  }

  clearSplit() {
    this.splitSvc = null
    this.layout()
  }

  setSplitRatio(r) {
    if (!Number.isFinite(r)) return
    this.splitRatio = Math.min(0.7, Math.max(0.3, r))
    this.layout()
  }

  evict() {
    const candidates = []
    for (let i = this.lru.length - 1; i >= 0; i--) {
      const id = this.lru[i]
      if (id === this.activeId || id === this.splitId) continue
      const e = this.views.get(id)
      const audible = e && !e.view.webContents.isDestroyed() && e.view.webContents.isCurrentlyAudible()
      if (e && !e.svc.keepAlive && !e.pending && !e.erroring && !audible) candidates.push(id)
    }
    let evicted = false
    while (candidates.length > MAX_KEEP) {
      const victim = candidates.shift()
      this.destroyView(victim, { relayout: false })
      evicted = true
    }
    if (evicted) this.emitLoaded()
  }

  destroyView(id, { relayout = true } = {}) {
    const e = this.views.get(id)
    const li = this.lru.indexOf(id)
    if (li >= 0) this.lru.splice(li, 1)
    if (!e) return false
    this.views.delete(id)
    try { this.win.contentView.removeChildView(e.view) } catch {}
    try { e.view.webContents.close() } catch {}
    this.onError?.(id, { cleared: true })
    this.onLoading?.(id, false)
    this.onAudio?.(id, { audible: false, muted: false })
    if (relayout) {
      this.layout()
      this.emitLoaded()
    }
    return true
  }

  hibernate(id) {
    if (id === this.activeId || !this.views.has(id)) return false
    if (id === this.splitId) this.splitSvc = null
    return this.destroyView(id)
  }

  hibernateBackground() {
    let count = 0
    for (const id of [...this.views.keys()]) {
      if (id === this.activeId || id === this.splitId) continue
      if (this.destroyView(id, { relayout: false })) count++
    }
    if (count > 0) {
      this.layout()
      this.emitLoaded()
    }
    return count
  }

  destroyUnpinnedViews(serviceAccounts = {}) {
    const pinned = serviceAccounts && typeof serviceAccounts === 'object' ? serviceAccounts : {}
    for (const [id] of [...this.views]) {
      if (pinned[id]) continue
      if (id === this.splitId) this.splitSvc = null
      this.destroyView(id, { relayout: false })
    }
    this.destroyLogin()
    this.layout()
    this.emitLoaded()
  }

  pasteTextToActive(text) {
    if (typeof text !== 'string' || !text) return false
    clipboard.writeText(text)
    const entry = this.activeEntry
    if (!entry || entry.pending || entry.erroring) return false
    const wc = entry.view.webContents
    if (wc.isDestroyed()) return false
    wc.focus()
    wc.paste()
    return true
  }

  effectiveEntryUrl(entry) {
    if (!entry) return ''
    const wc = entry.view?.webContents
    const cur = wc && !wc.isDestroyed() ? wc.getURL() : ''
    if (/^https?:\/\//i.test(cur)) return cur
    return this.getServiceUrl(entry.svc) || ''
  }

  clearError(id, { hard = false } = {}) {
    const entry = this.views.get(id)
    if (!entry) return
    entry.erroring = false
    this.onError?.(id, { cleared: true })
    const wc = entry.view.webContents
    this.layout()
    if (wc.isDestroyed()) return
    const curUrl = wc.getURL()
    if (!curUrl || curUrl === 'about:blank' || curUrl.startsWith('chrome-error://')) {
      wc.loadURL(this.getServiceUrl(entry.svc)).catch(() => {})
    } else if (hard) {
      wc.reloadIgnoringCache()
    } else {
      wc.reload()
    }
  }

  /* ---------- 登录引导视图 ---------- */

  showLogin(targetSvc, nextPartition = this.getPartition(targetSvc.id)) {
    if (this.loginEntry && this.loginEntry.partition !== nextPartition) {
      this.destroyLogin()
    }
    this.loginTargetId = targetSvc.id
    if (!this.loginEntry) {
      const view = makeServiceView({ partition: nextPartition, getLang: this.getLang })
      this.loginEntry = { view, partition: nextPartition, pending: true }
      this.win.contentView.addChildView(view)
      const wc = view.webContents
      wc.on('before-input-event', (e, input) => {
        if (input.type !== 'keyDown') return
        const key = (input.key || '').toLowerCase()
        const mod = process.platform === 'darwin'
          ? (input.meta && !input.control)
          : (input.control && !input.meta)
        if (!mod || input.shift || input.alt) return
        if (key === 'k') {
          e.preventDefault()
          this.onCmdK?.()
        } else if (key === '\\' || input.code === 'Backslash') {
          e.preventDefault()
          this.onToggleSidebar?.()
        } else if (/^[1-9]$/.test(key)) {
          e.preventDefault()
          this.onNumShortcut?.(Number(key))
        }
      })
    }
    const hl = this.getLang() === 'en' ? 'en' : 'zh-CN'
    const continueUrl = isTrustedGoogleUrl(targetSvc?.url) ? targetSvc.url : 'https://myaccount.google.com/'
    const url = `https://accounts.google.com/ServiceLogin?continue=${encodeURIComponent(continueUrl)}&hl=${hl}`
    this.loginEntry.view.webContents.loadURL(url).catch(() => {})
    this.layout()
  }

  destroyLogin() {
    const entry = this.loginEntry
    const target = this.loginTargetId
    this.loginEntry = null
    this.loginTargetId = null
    if (entry) {
      try { this.win.contentView.removeChildView(entry.view) } catch {}
      try { entry.view.webContents.close() } catch {}
    }
    return target
  }

  get loginVisible() {
    return !!this.loginEntry && !this.overlay
  }

  destroyAllViews() {
    for (const [id] of [...this.views]) {
      this.destroyView(id, { relayout: false })
    }
    this.destroyLogin()
    this.lru = []
    this.activeId = null
    this.activeSvc = null
    this.splitSvc = null
    this.layout()
    this.emitLoaded()
  }

  actionOn(id, action) {
    const entry = this.views.get(id)
    if (!entry) return
    const wc = entry.view.webContents
    if (wc.isDestroyed()) return
    switch (action) {
      case 'reload':
      case 'reloadIgnoringCache': {
        const hard = action === 'reloadIgnoringCache'
        if (entry.erroring) {
          this.clearError(id, { hard })
          break
        }
        const curUrl = wc.getURL()
        if (!curUrl || curUrl === 'about:blank' || curUrl.startsWith('chrome-error://')) {
          wc.loadURL(this.getServiceUrl(entry.svc)).catch(() => {})
        } else if (hard) {
          wc.reloadIgnoringCache()
        } else {
          wc.reload()
        }
        break
      }
      case 'back': if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); break
      case 'forward': if (wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward(); break
      case 'copyUrl': {
        const u = this.effectiveEntryUrl(entry)
        if (u) clipboard.writeText(u)
        break
      }
      case 'openExternal':
        safeOpenExternal(this.effectiveEntryUrl(entry))
        break
      case 'devtools': wc.toggleDevTools(); break
      default: break
    }
  }

  action(action) {
    if (this.activeId) this.actionOn(this.activeId, action)
  }

  reloadAll() {
    for (const entry of this.views.values()) {
      if (!entry.pending) entry.view.webContents.reload()
    }
  }

  setOverlay(open) {
    this.overlay = !!open
    this.layout()
  }

  setFindOpen(open) {
    this.findOpen = !!open
    if (!this.findOpen) {
      const wc = this.activeEntry?.view?.webContents
      if (wc && !wc.isDestroyed()) wc.stopFindInPage('clearSelection')
    }
    this.layout()
  }

  findInPage(text, { forward = true, findNext = false } = {}) {
    const wc = this.activeEntry?.view?.webContents
    if (!wc || wc.isDestroyed()) return
    const q = typeof text === 'string' ? text : ''
    if (!q) {
      wc.stopFindInPage('clearSelection')
      this.onFindResult?.({ activeMatchOrdinal: 0, matches: 0, finalUpdate: true })
      return
    }
    wc.findInPage(q, { forward: !!forward, findNext: !!findNext })
  }

  toggleMute(id) {
    const entry = this.views.get(id)
    if (!entry) return null
    const wc = entry.view.webContents
    if (wc.isDestroyed()) return null
    const muted = !wc.isAudioMuted()
    wc.setAudioMuted(muted)
    const info = { audible: wc.isCurrentlyAudible(), muted }
    this.onAudio?.(id, info)
    return info
  }

  setSidebarWidth(w) {
    this.sidebarWidth = w
    this.layout()
  }

  get activeEntry() {
    return this.views.get(this.activeId) || null
  }

  layout() {
    if (!this.win || this.win.isDestroyed()) return
    const [w, h] = this.win.getContentSize()
    const sw = this.sidebarWidth
    const avail = Math.max(0, w - sw)
    const contentY = this.topOffset
    const contentH = Math.max(0, h - contentY)
    const hideViews = this.overlay || this.loginVisible
    const splitActive = !!(this.splitSvc && !hideViews)
    const split = this.splitSvc ? this.views.get(this.splitSvc.id) : null
    const splitVisible = !!(splitActive && split && !split.pending && !split.erroring)
    const r = this.splitRatio

    for (const [id, entry] of this.views) {
      if (entry.view.webContents?.isDestroyed?.()) continue
      const isSplit = splitVisible && id === this.splitSvc.id
      const isPrimary = id === this.activeId && !hideViews && !entry.pending && !entry.erroring
      let b = null
      if (isSplit) {
        b = {
          x: Math.round(sw + avail * r + 3),
          y: contentY,
          width: Math.max(0, Math.round(avail * (1 - r) - 3)),
          height: contentH,
        }
      } else if (isPrimary) {
        b = splitActive
          ? { x: sw, y: contentY, width: Math.max(0, Math.round(avail * r - 3)), height: contentH }
          : { x: sw, y: contentY, width: avail, height: contentH }
      }
      entry.view.setBounds(b || { x: 0, y: 0, width: 0, height: 0 })
    }

    if (this.loginEntry && !this.loginEntry.view.webContents?.isDestroyed?.()) {
      this.loginEntry.view.setBounds(
        this.loginVisible
          ? { x: sw, y: contentY, width: avail, height: contentH }
          : { x: 0, y: 0, width: 0, height: 0 },
      )
    }
  }
}

export function openStandaloneWindow(svc, partition = PARTITION, urlOverride = null, getLang = null, titleName = null) {
  const win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 480,
    minHeight: 400,
    title: `${titleName || svc.name} · GemDeck`,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#131314' : '#f8fafd',
    icon: ICON,
    show: false,
  })
  const view = makeServiceView({ partition, getLang })
  win.contentView.addChildView(view)
  standaloneViews.set(win, view)
  win.on('closed', () => standaloneViews.delete(win))
  const layout = () => {
    if (win.isDestroyed()) return
    const [w, h] = win.getContentSize()
    view.setBounds({ x: 0, y: 0, width: w, height: h })
  }
  win.on('resize', layout)
  let shown = false
  const show = () => { if (!shown && !win.isDestroyed()) { shown = true; win.show() } }
  view.webContents.once('did-stop-loading', show)
  setTimeout(show, 3500)
  view.webContents.loadURL(urlOverride || svc.url).catch((err) => console.warn(err?.message))
  layout()
}
