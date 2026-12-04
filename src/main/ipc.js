import { ipcMain, app, Menu, clipboard, shell } from 'electron'
import { pathToFileURL } from 'node:url'
import { getStore, scheduleSave, saveNow, normalizeServiceRecord } from './store.js'
import { checkAuth, openStandaloneWindow, safeOpenExternal } from './views.js'
import {
  listAccounts, activeAccount, accountById, setActiveAccount,
  createAccount, removeAccount, getSession, syncPartitionAccounts,
  partitionForService, accountForService, urlForAccount, testProxyConnectivity,
} from './accounts.js'
import { DEFAULT_SERVICES, WORKFLOW_PRESETS, VERSION } from './services.js'
import { t, trServiceName, trWorkflow } from '../renderer/i18n.js'

export function snapshot(ctx) {
  const data = getStore()
  return {
    prefs: { ...data.prefs },
    services: data.services.map((s) => ({ ...s })),
    activeId: ctx?.vm?.activeId ?? null,
    auth: false,
    accounts: data.accounts.map((a) => ({ ...a })),
    activeAccountId: data.prefs.activeAccountId,
    split: {
      id: ctx?.vm?.splitId ?? null,
      ratio: ctx?.vm?.splitRatio ?? data.prefs.splitRatio ?? 0.52,
    },
    prompts: (data.prompts || []).map((p) => ({ ...p })),
    workflowPresets: WORKFLOW_PRESETS,
    loadedIds: ctx?.vm?.getLoadedIds?.() || [],
    shortcutStatus: ctx?.shortcutStatus || { ok: true, error: null },
    versions: {
      app: VERSION,
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      platform: process.platform,
    },
  }
}

export function activateService(ctx, id) {
  const svc = getStore().services.find((s) => s.id === id && !s.hidden)
    || getStore().services.find((s) => s.id === id)
  if (!svc) return
  ctx.vm.activate(svc)
  const prefs = getStore().prefs
  prefs.activeServiceId = id
  const nextSplit = ctx.vm.splitId
  const splitChanged = prefs.splitSecondaryId !== nextSplit
  if (splitChanged) prefs.splitSecondaryId = nextSplit
  scheduleSave()
  ctx.broadcast('active-changed', id)
  if (splitChanged) {
    ctx.broadcast('split-changed', { id: nextSplit, ratio: ctx.vm.splitRatio })
  }
  const win = ctx.win
  const lang = getStore().prefs.lang || 'zh-CN'
  win.setTitle(`${trServiceName(lang, svc)} · GemDeck`)
  if (win.isMinimized()) win.restore()
  if (!win.isVisible()) win.show()
}

export function loginTo(ctx, targetId, partition) {
  const data = getStore()
  const svc = data.services.find((s) => s.id === targetId && !s.hidden && s.type !== 'terminal')
    || data.services.find((s) => s.id === data.prefs.activeServiceId && !s.hidden && s.type !== 'terminal')
    || data.services.find((s) => !s.hidden && s.type !== 'terminal')
  if (!svc) return
  ctx.vm.showLogin(svc, partition)
  data.prefs.activeServiceId = svc.id
  scheduleSave()
  ctx.broadcast('login-opened')
  const win = ctx.win
  if (win.isMinimized()) win.restore()
  if (!win.isVisible()) win.show()
  win.focus()
}

export async function clearData(ctx) {
  const curAcc = activeAccount()
  const part = curAcc.partition
  await getSession(part).clearStorageData({
    storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers', 'cachestorage'],
  })
  await getSession(part).clearCache()
  const data = getStore()
  const kept = []
  let primaryCleared = null
  for (const a of data.accounts) {
    if (a.partition !== part) {
      kept.push(a)
      continue
    }
    if (!primaryCleared && (a.id === 'default' || (a.authuser || 0) === 0 || a.id === curAcc.id)) {
      Object.assign(a, {
        name: null,
        email: null,
        gaiaId: null,
        avatarUrl: null,
        avatarDataUrl: null,
        authuser: 0,
        signedIn: false,
      })
      primaryCleared = a
      kept.push(a)
    } else if (a.id === 'default') {
      Object.assign(a, {
        name: null,
        email: null,
        gaiaId: null,
        avatarUrl: null,
        avatarDataUrl: null,
        authuser: 0,
        signedIn: false,
      })
      kept.push(a)
    }
  }
  data.accounts = kept
  const remainingIds = new Set(data.accounts.map((a) => a.id))
  if (!remainingIds.has(data.prefs.activeAccountId)) {
    data.prefs.activeAccountId = primaryCleared?.id || data.accounts[0].id
  }
  if (data.prefs.serviceAccounts && typeof data.prefs.serviceAccounts === 'object') {
    for (const [sid, aid] of Object.entries(data.prefs.serviceAccounts)) {
      if (!remainingIds.has(aid)) delete data.prefs.serviceAccounts[sid]
    }
  }
  data.prefs.activeServiceId = null
  data.prefs.splitSecondaryId = null
  scheduleSave()
  ctx.vm.destroyAllViews()
  if (ctx.win && !ctx.win.isDestroyed()) ctx.win.setTitle('GemDeck')
  ctx.lastAuth = false
  ctx.broadcast('active-changed', null)
  ctx.broadcast('split-changed', { id: null, ratio: ctx.vm.splitRatio })
  ctx.broadcast('auth-changed', false)
  ctx.broadcast('accounts-changed')
}

let accountSwitchRevision = 0

async function switchAccount(ctx, id) {
  const revision = ++accountSwitchRevision
  const acc = setActiveAccount(id)
  if (!acc) return null
  const ses = getSession(acc.partition)
  ctx.watchNewSession?.(acc.partition)
  ctx.vm.destroyUnpinnedViews(getStore().prefs.serviceAccounts)
  const [auth, syncRes] = await Promise.all([
    checkAuth(ses),
    syncPartitionAccounts(acc.partition, { forceAvatar: !acc.avatarDataUrl }),
  ])
  if (revision !== accountSwitchRevision || activeAccount().id !== acc.id) return acc
  const effectiveAuth = acc.signedIn || auth || syncRes.signedInAny
  ctx.lastAuth = effectiveAuth
  ctx.broadcast('accounts-changed')
  ctx.broadcast('auth-changed', effectiveAuth)
  const data = getStore()
  const { activeServiceId: target, splitSecondaryId } = data.prefs
  const svc = data.services.find((s) => s.id === target && !s.hidden)
    || data.services.find((s) => !s.hidden)
  if (svc) activateService(ctx, svc.id)
  let splitRestored = false
  if (effectiveAuth && data.prefs.restoreSession && splitSecondaryId) {
    const ssvc = data.services.find((s) => s.id === splitSecondaryId && !s.hidden)
    if (ssvc && ssvc.id !== svc?.id) {
      ctx.vm.setSplitRatio(data.prefs.splitRatio)
      ctx.vm.setSplit(ssvc)
      data.prefs.splitSecondaryId = ssvc.id
      scheduleSave()
      splitRestored = true
    }
  }
  if (!splitRestored && data.prefs.splitSecondaryId) {
    data.prefs.splitSecondaryId = null
    scheduleSave()
  }
  ctx.broadcast('split-changed', { id: ctx.vm.splitId, ratio: ctx.vm.splitRatio })
  return acc
}

async function syncAllAccountsFlow(ctx) {
  const active = activeAccount()
  const activeWc = ctx.vm?.activeEntry?.view?.webContents
  const parts = [...new Set(listAccounts().map((a) => a.partition))]
  await Promise.all(parts.map((p) => syncPartitionAccounts(p, {
    wc: p === active.partition ? activeWc : null,
    forceAvatar: true,
  })))
  const [auth] = await Promise.all([checkAuth(ctx.ses)])
  const curActive = activeAccount()
  ctx.lastAuth = curActive.signedIn || auth
  ctx.broadcast('accounts-changed')
  ctx.broadcast('auth-changed', ctx.lastAuth)
  const snap = snapshot(ctx)
  snap.auth = ctx.lastAuth
  return snap
}

async function addAccountFlow(ctx) {
  const acc = createAccount()
  setActiveAccount(acc.id)
  ctx.watchNewSession?.(acc.partition)
  const data = getStore()
  ctx.vm.destroyUnpinnedViews(data.prefs.serviceAccounts)
  data.prefs.splitSecondaryId = null
  ctx.lastAuth = false
  scheduleSave()
  ctx.broadcast('accounts-changed')
  ctx.broadcast('auth-changed', false)
  ctx.broadcast('split-changed', { id: ctx.vm.splitId, ratio: ctx.vm.splitRatio })
  loginTo(ctx, data.prefs.activeServiceId, acc.partition)
  const snap = snapshot(ctx)
  snap.auth = false
  return snap
}

function setSplitById(ctx, id) {
  const svc = getStore().services.find((s) => s.id === id && !s.hidden)
  if (!svc) return { id: ctx.vm.splitId, ratio: ctx.vm.splitRatio }
  if (!ctx.vm.activeId) {
    activateService(ctx, id)
    return { id: null, ratio: ctx.vm.splitRatio }
  }
  if (svc.id === ctx.vm.activeId) return { id: ctx.vm.splitId, ratio: ctx.vm.splitRatio }
  ctx.vm.setSplit(svc)
  getStore().prefs.splitSecondaryId = svc.id
  getStore().prefs.splitRatio = ctx.vm.splitRatio
  scheduleSave()
  const snap = { id: ctx.vm.splitId, ratio: ctx.vm.splitRatio }
  ctx.broadcast('split-changed', snap)
  return snap
}

function exitSplit(ctx) {
  ctx.vm.clearSplit()
  getStore().prefs.splitSecondaryId = null
  scheduleSave()
  const snap = { id: null, ratio: ctx.vm.splitRatio }
  ctx.broadcast('split-changed', snap)
  return snap
}

function copyUrlForService(ctx, id) {
  const svc = getStore().services.find((s) => s.id === id)
  const entry = ctx.vm.views.get(id)
  const entryUrl = entry && !entry.view.webContents.isDestroyed() ? entry.view.webContents.getURL() : ''
  const url = /^https?:\/\//i.test(entryUrl) ? entryUrl : svc?.url
  if (url && /^https?:\/\//i.test(url)) clipboard.writeText(url)
}

function setServiceAccountFlow(ctx, serviceId, accountId) {
  const data = getStore()
  if (!data.prefs.serviceAccounts || typeof data.prefs.serviceAccounts !== 'object') {
    data.prefs.serviceAccounts = {}
  }
  const acc = accountId ? accountById(accountId) : null
  if (acc) data.prefs.serviceAccounts[serviceId] = acc.id
  else delete data.prefs.serviceAccounts[serviceId]
  ctx.watchNewSession?.(partitionForService(serviceId))
  const wasPrimary = ctx.vm.activeId === serviceId
  const wasSplit = ctx.vm.splitId === serviceId
  if (wasSplit) ctx.vm.clearSplit()
  ctx.vm.destroyView(serviceId)
  scheduleSave()
  if (wasPrimary) activateService(ctx, serviceId)
  else if (wasSplit) setSplitById(ctx, serviceId)
  const snap = snapshot(ctx)
  snap.auth = ctx.lastAuth ?? false
  ctx.broadcast('settings-changed', snap)
  const targetAcc = accountForService(serviceId)
  const svc = data.services.find((s) => s.id === serviceId)
  const lang = data.prefs.lang || 'zh-CN'
  ctx.broadcast('toast', t(lang, 'ipc.serviceSwitchedAccount', {
    service: trServiceName(lang, svc) || serviceId,
    account: targetAcc.email || targetAcc.label || t(lang, 'ipc.currentAccountFallback'),
  }))
}

export function registerIpc(ctx) {
  const entryUrl = pathToFileURL(ctx.INDEX_HTML).href
  const isShellSender = (event) => {
    const { sender, senderFrame } = event
    return (sender === ctx.win?.webContents || sender === ctx.quick?.webContents)
      && senderFrame != null && senderFrame === sender.mainFrame
      && senderFrame.url.split(/[?#]/, 1)[0] === entryUrl
  }
  const handle = (channel, listener) => ipcMain.handle(channel, (event, ...args) => {
    if (!isShellSender(event)) throw new Error('Unauthorized IPC sender')
    return listener(event, ...args)
  })
  const on = (channel, listener) => ipcMain.on(channel, (event, ...args) => {
    if (isShellSender(event)) listener(event, ...args)
  })
  handle('hub:get-state', async () => {
    const snap = snapshot(ctx)
    snap.auth = await checkAuth(ctx.ses)
    return snap
  })

  handle('hub:set-settings', (_e, patch) => {
    const data = getStore()
    let langChanged = false
    let shortcutChanged = false
    if (patch?.prefs) {
      const nextPrefs = {}
      const { theme, sidebarMode, closeToTray, restoreSession, collapsedGroups, globalShortcut, proxy, lang } = patch.prefs
      if (['system', 'light', 'dark'].includes(theme)) nextPrefs.theme = theme
      if (['cozy', 'compact'].includes(sidebarMode)) nextPrefs.sidebarMode = sidebarMode
      if (typeof closeToTray === 'boolean') nextPrefs.closeToTray = closeToTray
      if (typeof restoreSession === 'boolean') nextPrefs.restoreSession = restoreSession
      if (Array.isArray(collapsedGroups)) nextPrefs.collapsedGroups = collapsedGroups.filter((g) => typeof g === 'string')
      if (typeof globalShortcut === 'string') nextPrefs.globalShortcut = globalShortcut
      if (typeof lang === 'string') nextPrefs.lang = lang
      if (proxy && typeof proxy === 'object') {
        nextPrefs.proxy = { ...data.prefs.proxy }
        if (['system', 'direct', 'custom'].includes(proxy.mode)) nextPrefs.proxy.mode = proxy.mode
        if (typeof proxy.rules === 'string') nextPrefs.proxy.rules = proxy.rules
        if (typeof proxy.bypass === 'string') nextPrefs.proxy.bypass = proxy.bypass
      }
      if (nextPrefs.lang !== undefined) {
        const normalized = nextPrefs.lang === 'en' ? 'en' : 'zh-CN'
        langChanged = normalized !== data.prefs.lang
        nextPrefs.lang = normalized
      }
      if (nextPrefs.globalShortcut !== undefined) {
        shortcutChanged = nextPrefs.globalShortcut !== data.prefs.globalShortcut
      }
      Object.assign(data.prefs, nextPrefs)
    }
    if (Array.isArray(patch?.services)) {
      const prevIds = new Set(data.services.map((s) => s.id))
      const prevUrlById = new Map(data.services.map((s) => [s.id, s.url]))
      const builtinIds = new Set(DEFAULT_SERVICES.map((s) => s.id))
      const normalizedServices = patch.services.map(normalizeServiceRecord).filter(Boolean)
      if (normalizedServices.length > 0) {
        data.services = normalizedServices
      }
      const nextIds = new Set(data.services.map((s) => s.id))
      const removed = new Set(data.removedServiceIds || [])
      for (const oldId of prevIds) {
        if (builtinIds.has(oldId) && !nextIds.has(oldId)) removed.add(oldId)
        if (!nextIds.has(oldId)) {
          ctx.vm.destroyView(oldId)
          if (oldId === 'geminicli') ctx.cli?.stop()
          if (data.prefs.serviceAccounts) delete data.prefs.serviceAccounts[oldId]
        }
      }
      for (const s of data.services) {
        removed.delete(s.id)
        const prevUrl = prevUrlById.get(s.id)
        if (prevUrl && prevUrl !== s.url && s.type !== 'terminal' && ctx.vm.views.has(s.id)) {
          const entry = ctx.vm.views.get(s.id)
          if (entry && !entry.view.webContents.isDestroyed()) {
            entry.svc = s
            entry.view.webContents.loadURL(urlForAccount(s.url, accountForService(s.id))).catch(() => {})
          }
        }
      }
      data.removedServiceIds = [...removed]
      if (ctx.vm.splitId && !data.services.some((s) => s.id === ctx.vm.splitId && !s.hidden)) {
        exitSplit(ctx)
      }
      if (ctx.vm.activeId && !data.services.some((s) => s.id === ctx.vm.activeId && !s.hidden)) {
        const nextActive = data.services.find((s) => !s.hidden)
        if (nextActive) {
          activateService(ctx, nextActive.id)
        } else {
          ctx.vm.activeId = null
          ctx.vm.activeSvc = null
          ctx.vm.layout()
          data.prefs.activeServiceId = null
          ctx.broadcast('active-changed', null)
        }
      }
      ctx.rebuildMenus()
    } else if (langChanged || shortcutChanged) {
      ctx.rebuildMenus()
      if (langChanged) {
        const activeSvc = data.services.find((s) => s.id === data.prefs.activeServiceId)
        if (activeSvc && ctx.win && !ctx.win.isDestroyed()) {
          ctx.win.setTitle(`${trServiceName(data.prefs.lang, activeSvc)} · GemDeck`)
        }
      }
    }
    if (Array.isArray(patch?.prompts)) {
      data.prompts = patch.prompts
        .filter((p) => p && p.id && typeof p.title === 'string')
        .map((p) => ({ id: String(p.id), title: p.title, body: typeof p.body === 'string' ? p.body : '' }))
    }
    scheduleSave()
    ctx.applyPrefs()
    if (patch?.prefs?.proxy) {
      ctx.cli?.emitStatus()
    }
    const snap = snapshot(ctx)
    snap.auth = ctx.lastAuth ?? false
    ctx.broadcast('settings-changed', snap)
    return snap
  })

  handle('hub:reset-services', () => {
    const data = getStore()
    const defIds = new Set(DEFAULT_SERVICES.map((s) => s.id))
    for (const s of data.services) {
      if (!defIds.has(s.id)) {
        ctx.vm.destroyView(s.id)
        if (data.prefs.serviceAccounts) delete data.prefs.serviceAccounts[s.id]
      }
    }
    data.services = structuredClone(DEFAULT_SERVICES)
    data.removedServiceIds = []
    if (ctx.vm.splitId) exitSplit(ctx)
    if (ctx.vm.activeId && !data.services.some((s) => s.id === ctx.vm.activeId && !s.hidden)) {
      activateService(ctx, DEFAULT_SERVICES[0].id)
    }
    scheduleSave()
    const snap = snapshot(ctx)
    snap.auth = ctx.lastAuth ?? false
    ctx.broadcast('settings-changed', snap)
    ctx.rebuildMenus()
    return snap
  })

  handle('hub:activate', (_e, id) => {
    activateService(ctx, id)
  })

  handle('hub:open-route', (_e, serviceId, url) => {
    if (typeof url !== 'string' || !/^https:\/\//i.test(url)) return
    const data = getStore()
    const svc = data.services.find((s) => s.id === serviceId)
    if (!svc) return
    const routedUrl = urlForAccount(url, accountForService(svc.id))
    ctx.vm.navigateService(svc, routedUrl)
    data.prefs.activeServiceId = svc.id
    const nextSplit = ctx.vm.splitId
    if (data.prefs.splitSecondaryId !== nextSplit) {
      data.prefs.splitSecondaryId = nextSplit
      ctx.broadcast('split-changed', { id: nextSplit, ratio: ctx.vm.splitRatio })
    }
    scheduleSave()
    ctx.broadcast('active-changed', svc.id)
    const win = ctx.win
    win.setTitle(`${trServiceName(data.prefs.lang, svc)} · GemDeck`)
    if (win.isMinimized()) win.restore()
    if (!win.isVisible()) win.show()
    win.focus()
  })

  handle('hub:service-action', async (_e, id, action) => {
    if (id === 'geminicli') {
      if (action === 'reload' || action === 'reloadIgnoringCache') {
        await ctx.cli?.start({ forceRestart: true })
        const lang = getStore().prefs.lang || 'zh-CN'
        ctx.broadcast('toast', t(lang, 'cli.restarted'))
      }
      return
    }
    if (action === 'copyServiceUrl' || (action === 'copyUrl' && !ctx.vm.views.has(id))) {
      copyUrlForService(ctx, id)
      return
    }
    if (action === 'openExternal' && !ctx.vm.views.has(id)) {
      const svc = getStore().services.find((s) => s.id === id)
      if (svc && svc.type !== 'terminal') {
        safeOpenExternal(urlForAccount(svc.url, accountForService(id)))
      }
      return
    }
    ctx.vm.actionOn(id, action)
  })

  handle('hub:standalone', (_e, id) => {
    const svc = getStore().services.find((s) => s.id === id)
    if (svc && svc.type !== 'terminal') {
      const acc = accountForService(id)
      const lang = getStore().prefs.lang || 'zh-CN'
      openStandaloneWindow(svc, acc.partition, urlForAccount(svc.url, acc), () => getStore()?.prefs?.lang || 'zh-CN', trServiceName(lang, svc))
    }
  })

  handle('hub:set-overlay', (_e, open) => {
    ctx.vm.setOverlay(!!open)
  })

  handle('hub:check-auth', async () => {
    const auth = await checkAuth(ctx.ses)
    ctx.lastAuth = auth
    return auth
  })

  handle('hub:get-accounts', () => {
    const data = getStore()
    return {
      accounts: data.accounts.map((a) => ({ ...a })),
      activeAccountId: data.prefs.activeAccountId,
    }
  })

  handle('hub:switch-account', async (_e, id) => {
    if (id === getStore().prefs.activeAccountId) {
      const snap = snapshot(ctx)
      snap.auth = ctx.lastAuth ?? false
      return snap
    }
    const acc = await switchAccount(ctx, id)
    if (!acc) throw new Error('account not found')
    const snap = snapshot(ctx)
    snap.auth = ctx.lastAuth ?? false
    return snap
  })

  handle('hub:sync-accounts', async () => syncAllAccountsFlow(ctx))

  handle('hub:add-account', async () => addAccountFlow(ctx))

  handle('hub:remove-account', async (_e, id) => {
    if (id === 'default') throw new Error(t(getStore().prefs.lang, 'ipc.cannotDeleteDefault'))
    const data = getStore()
    const wasActive = data.prefs.activeAccountId === id
    const affectedServices = Object.entries(data.prefs.serviceAccounts)
      .filter(([, accountId]) => accountId === id).map(([serviceId]) => serviceId)
    if (!removeAccount(id)) return snapshot(ctx)
    for (const serviceId of affectedServices) ctx.vm.destroyView(serviceId)
    if (!wasActive) {
      const primary = data.services.find((s) => s.id === ctx.vm.activeId && affectedServices.includes(s.id))
      const split = data.services.find((s) => s.id === ctx.vm.splitId && affectedServices.includes(s.id))
      if (primary) ctx.vm.activate(primary)
      if (split) ctx.vm.setSplit(split)
    }
    if (wasActive) await switchAccount(ctx, data.prefs.activeAccountId)
    ctx.broadcast('accounts-changed')
    const snap = snapshot(ctx)
    snap.auth = ctx.lastAuth ?? false
    return snap
  })

  handle('hub:rename-account', (_e, id, label) => {
    const acc = accountById(id)
    if (acc && typeof label === 'string') {
      acc.label = label.trim().slice(0, 24)
      scheduleSave()
    }
    ctx.broadcast('accounts-changed')
    return acc ? { ...acc } : null
  })

  handle('hub:clear-data', async () => {
    await clearData(ctx)
  })

  handle('hub:login', (_e, targetId) => {
    loginTo(ctx, targetId)
  })

  handle('hub:retry-error', (_e, id, opts) => {
    ctx.vm.clearError(id, opts)
  })

  handle('hub:set-split', (_e, id) => setSplitById(ctx, id))

  handle('hub:clear-split', () => exitSplit(ctx))

  handle('hub:set-split-ratio', (_e, r) => {
    ctx.vm.setSplitRatio(r)
    getStore().prefs.splitRatio = ctx.vm.splitRatio
    scheduleSave()
    return ctx.vm.splitRatio
  })

  handle('hub:find-open', (_e, open) => {
    ctx.vm.setFindOpen(!!open)
  })

  handle('hub:find-query', (_e, text, opts) => {
    ctx.vm.findInPage(text, opts)
  })

  handle('hub:zoom', (_e, mode) => ctx.zoomActive?.(mode) ?? 1)

  handle('hub:toggle-sidebar', () => {
    ctx.toggleSidebar?.()
  })

  handle('hub:toggle-mute', (_e, id) => ctx.vm.toggleMute(id))

  handle('hub:show-download', (_e, id) => {
    const savePath = ctx.downloads?.get(id)
    if (savePath) shell.showItemInFolder(savePath)
  })

  handle('hub:set-service-account', (_e, serviceId, accountId) => {
    setServiceAccountFlow(ctx, serviceId, accountId)
  })

  handle('hub:test-proxy', async () => testProxyConnectivity(ctx.ses))

  handle('hub:hibernate', (_e, id) => {
    const wasSplit = ctx.vm.splitId === id
    const ok = ctx.vm.hibernate(id)
    if (wasSplit) {
      getStore().prefs.splitSecondaryId = null
      scheduleSave()
      ctx.broadcast('split-changed', { id: null, ratio: ctx.vm.splitRatio })
    }
    if (ok) {
      const data = getStore()
      const lang = data.prefs.lang || 'zh-CN'
      const svc = data.services.find((s) => s.id === id)
      ctx.broadcast('toast', t(lang, 'ipc.hibernateOneToast', { name: trServiceName(lang, svc) || id }))
    }
    return ok
  })

  handle('hub:hibernate-bg', () => {
    const n = ctx.vm.hibernateBackground()
    const lang = getStore().prefs.lang || 'zh-CN'
    ctx.broadcast('toast', n > 0 ? t(lang, 'ipc.hibernateBgToast', { count: n }) : t(lang, 'ipc.hibernateNoneToast'))
    return n
  })

  handle('hub:run-workflow', (_e, presetId) => {
    ctx.runWorkflow?.(presetId)
  })

  handle('hub:insert-prompt', async (_e, id) => {
    const data = getStore()
    const lang = data.prefs.lang || 'zh-CN'
    const p = data.prompts?.find((x) => x.id === id)
    if (!p || !p.body) return false
    if (ctx.vm.activeId === 'geminicli') {
      const sent = await ctx.cli?.sendText(p.body)
      if (!sent) clipboard.writeText(p.body)
      ctx.broadcast('toast', t(lang, sent ? 'ipc.promptInserted' : 'toast.cliPasteFallback', { title: p.title }))
      return true
    }
    const pasted = ctx.vm.pasteTextToActive(p.body)
    const mod = process.platform === 'darwin' ? '⌘' : 'Ctrl+'
    ctx.broadcast('toast', t(lang, pasted ? 'ipc.promptInserted' : 'ipc.promptCopied', { title: p.title, mod }))
    return true
  })

  handle('hub:popup-split-menu', (_e, pos) => {
    const data = getStore()
    const lang = data.prefs.lang || 'zh-CN'
    const visible = data.services.filter((s) => !s.hidden && s.id !== ctx.vm.activeId)
    const items = [
      { label: t(lang, 'ipc.workflowSection'), enabled: false },
      ...WORKFLOW_PRESETS.map((w) => {
        const tw = trWorkflow(lang, w)
        return {
          label: `${tw.name} (${tw.desc})`,
          click: () => ctx.runWorkflow?.(w.id),
        }
      }),
      { type: 'separator' },
      { label: t(lang, 'ipc.splitSection'), enabled: false },
      ...visible.map((s) => {
        const sName = trServiceName(lang, s)
        return {
          label: sName,
          type: 'radio',
          checked: s.id === ctx.vm.splitId,
          click: () => {
            setSplitById(ctx, s.id)
            ctx.broadcast('toast', t(lang, 'ipc.splitToast', { name: sName }))
          },
        }
      }),
      ...(ctx.vm.splitId
        ? [
            { type: 'separator' },
            { label: t(lang, 'ipc.swapSplit'), click: () => activateService(ctx, ctx.vm.splitId) },
            { label: t(lang, 'ipc.exitSplit'), click: () => { exitSplit(ctx); ctx.broadcast('toast', t(lang, 'ipc.exitSplitToast')) } },
          ]
        : []),
    ]
    Menu.buildFromTemplate(items).popup({
      window: ctx.win,
      ...(Number.isFinite(pos?.x) && Number.isFinite(pos?.y) ? { x: Math.round(pos.x), y: Math.round(pos.y) } : {}),
    })
  })

  handle('hub:popup-toolbar-menu', (_e, pos) => {
    const data = getStore()
    const lang = data.prefs.lang || 'zh-CN'
    const activeId = ctx.vm.activeId
    const activeSvc = data.services.find((s) => s.id === activeId)
    const isTerm = activeSvc?.type === 'terminal'
    const bgCount = Math.max(0, ctx.vm.getLoadedIds().filter((id) => id !== activeId && id !== ctx.vm.splitId).length)
    const items = [
      {
        label: t(lang, 'ipc.forceReload'),
        enabled: !!activeId,
        click: async () => {
          if (!activeId) return
          if (isTerm) {
            await ctx.cli?.start({ forceRestart: true })
            ctx.broadcast('toast', t(lang, 'cli.restarted'))
          } else {
            ctx.vm.actionOn(activeId, 'reloadIgnoringCache')
          }
        },
      },
      {
        label: t(lang, 'ipc.openExternal'),
        enabled: !!activeId && !isTerm,
        click: () => {
          if (!activeId || isTerm) return
          if (ctx.vm.views.has(activeId)) ctx.vm.actionOn(activeId, 'openExternal')
          else if (activeSvc) safeOpenExternal(urlForAccount(activeSvc.url, accountForService(activeId)))
        },
      },
      {
        label: t(lang, 'ipc.devtools'),
        enabled: !!activeId && !isTerm && ctx.vm.views.has(activeId),
        click: () => activeId && ctx.vm.actionOn(activeId, 'devtools'),
      },
      { type: 'separator' },
      {
        label: bgCount > 0 ? t(lang, 'ipc.hibernateBgCount', { count: bgCount }) : t(lang, 'ipc.hibernateBg'),
        enabled: bgCount > 0,
        click: () => {
          const n = ctx.vm.hibernateBackground()
          ctx.broadcast('toast', n > 0 ? t(lang, 'ipc.hibernateBgToast', { count: n }) : t(lang, 'ipc.hibernateNoneToast'))
        },
      },
      ...(ctx.vm.splitId
        ? [
            { label: t(lang, 'ipc.exitSplit'), click: () => { exitSplit(ctx); ctx.broadcast('toast', t(lang, 'ipc.exitSplitToast')) } },
          ]
        : []),
      { type: 'separator' },
      { label: t(lang, 'menu.settings'), click: () => ctx.openSettings() },
    ]
    const menu = Menu.buildFromTemplate(items)
    menu.popup({
      window: ctx.win,
      ...(Number.isFinite(pos?.x) && Number.isFinite(pos?.y) ? { x: Math.round(pos.x), y: Math.round(pos.y) } : {}),
    })
  })

  handle('hub:popup-service-menu', (_e, { id } = {}) => {
    const data = getStore()
    const lang = data.prefs.lang || 'zh-CN'
    const s = data.services.find((v) => v.id === id)
    if (!s) return
    const sName = trServiceName(lang, s)
    const splitItem = s.id === ctx.vm.splitId
      ? { label: t(lang, 'ipc.exitSplit'), click: () => { exitSplit(ctx); ctx.broadcast('toast', t(lang, 'ipc.exitSplitToast')) } }
      : (s.id === ctx.vm.activeId
          ? null
          : { label: t(lang, 'ipc.splitOpenRight'), click: () => { setSplitById(ctx, s.id); ctx.broadcast('toast', t(lang, 'ipc.splitToast', { name: sName })) } })
    const isTerm = s.type === 'terminal'
    const entry = isTerm ? null : ctx.vm.views.get(s.id)
    const wc = entry?.view?.webContents
    const audioItem = wc && !wc.isDestroyed() && (wc.isCurrentlyAudible() || wc.isAudioMuted())
      ? { label: wc.isAudioMuted() ? t(lang, 'ipc.unmute') : t(lang, 'ipc.mute'), click: () => ctx.vm.toggleMute(s.id) }
      : null
    const boundId = data.prefs?.serviceAccounts?.[s.id] || ''
    const accountSubmenu = !isTerm && data.accounts.length > 1
      ? {
          label: t(lang, 'ipc.useAccount'),
          submenu: [
            {
              label: t(lang, 'ipc.followGlobalAccount'),
              type: 'radio',
              checked: !boundId,
              click: () => setServiceAccountFlow(ctx, s.id, null),
            },
            { type: 'separator' },
            ...data.accounts.map((a) => {
              const title = a.name || a.label || (a.email ? a.email.split('@')[0] : t(lang, 'ipc.googleAccountFallback'))
              const labelText = a.email ? `${title} (${a.email})` : `${title} (${t(lang, 'ipc.notSignedInTag')})`
              return {
                label: labelText,
                type: 'radio',
                checked: boundId === a.id,
                click: () => setServiceAccountFlow(ctx, s.id, a.id),
              }
            }),
          ],
        }
      : null
    const hibernateItem = entry && s.id !== ctx.vm.activeId
      ? {
          label: t(lang, 'ipc.hibernateOne'),
          click: () => {
            const wasSplit = ctx.vm.splitId === s.id
            if (ctx.vm.hibernate(s.id)) {
              if (wasSplit) {
                data.prefs.splitSecondaryId = null
                scheduleSave()
                ctx.broadcast('split-changed', { id: null, ratio: ctx.vm.splitRatio })
              }
              ctx.broadcast('toast', t(lang, 'ipc.hibernateOneToast', { name: sName }))
            }
          },
        }
      : null
    const items = isTerm
      ? [
          { label: t(lang, 'ipc.openService', { name: sName }), click: () => activateService(ctx, s.id) },
          ...(splitItem ? [splitItem] : []),
          { type: 'separator' },
          {
            label: t(lang, 'ipc.cliRestart'),
            click: async () => {
              await ctx.cli?.start({ forceRestart: true })
              ctx.broadcast('toast', t(lang, 'cli.restarted'))
            },
          },
          {
            label: t(lang, 'ipc.cliPickDir'),
            click: () => ctx.pickCliDir?.(),
          },
          { type: 'separator' },
          {
            label: s.hidden ? t(lang, 'ipc.unhide') : t(lang, 'ipc.hide'),
            click: () => {
              s.hidden = !s.hidden
              if (s.hidden && ctx.vm.splitId === s.id) exitSplit(ctx)
              scheduleSave()
              ctx.rebuildMenus()
              const snap = snapshot(ctx)
              snap.auth = ctx.lastAuth ?? false
              ctx.broadcast('settings-changed', snap)
            },
          },
        ]
      : [
          { label: t(lang, 'ipc.openService', { name: sName }), click: () => activateService(ctx, s.id) },
          ...(splitItem ? [splitItem] : []),
          {
            label: t(lang, 'ipc.openStandalone'),
            click: () => {
              const acc = accountForService(s.id)
              openStandaloneWindow(s, acc.partition, urlForAccount(s.url, acc), () => getStore()?.prefs?.lang || 'zh-CN', sName)
            },
          },
          ...(accountSubmenu ? [accountSubmenu] : []),
          { type: 'separator' },
          ...(audioItem ? [audioItem] : []),
          ...(hibernateItem ? [hibernateItem] : []),
          { label: t(lang, 'common.reload'), click: () => ctx.vm.actionOn(s.id, 'reload') },
          { label: t(lang, 'ipc.copyLink'), click: () => { copyUrlForService(ctx, s.id); ctx.broadcast('toast', t(lang, 'toast.linkCopied')) } },
          {
            label: s.hidden ? t(lang, 'ipc.unhide') : t(lang, 'ipc.hide'),
            click: () => {
              s.hidden = !s.hidden
              if (s.hidden && ctx.vm.splitId === s.id) exitSplit(ctx)
              scheduleSave()
              ctx.rebuildMenus()
              const snap = snapshot(ctx)
              snap.auth = ctx.lastAuth ?? false
              ctx.broadcast('settings-changed', snap)
            },
          },
        ]
    Menu.buildFromTemplate(items).popup({ window: ctx.win })
  })

  handle('hub:popup-account-menu', (_e, pos) => {
    const data = getStore()
    const lang = data.prefs.lang || 'zh-CN'
    const fmtAcc = (a) => {
      const title = (a.label && a.label !== '主账号' && !/^账号 \d+$/.test(a.label) && !/^Account \d+$/.test(a.label))
        ? a.label
        : (a.name || (a.email ? a.email.split('@')[0] : '') || t(lang, 'ipc.googleAccountFallback'))
      const base = a.email ? `${title} (${a.email})` : title
      return a.signedIn || a.email ? base : `${base} · ${t(lang, 'ipc.notSignedInTag')}`
    }
    const items = [
      { label: t(lang, 'ipc.acctSyncTitle'), enabled: false },
      ...data.accounts.map((a) => ({
        label: fmtAcc(a),
        type: 'radio',
        checked: a.id === data.prefs.activeAccountId,
        click: async () => {
          if (a.id === getStore().prefs.activeAccountId) return
          await switchAccount(ctx, a.id)
          const snap = snapshot(ctx)
          snap.auth = ctx.lastAuth ?? false
          ctx.broadcast('settings-changed', snap)
          const curr = accountById(a.id)
          ctx.broadcast('toast', t(lang, 'ipc.acctSwitched', { name: curr?.name || curr?.email || t(lang, 'ipc.googleAccountFallback') }))
        },
      })),
      { type: 'separator' },
      {
        label: t(lang, 'ipc.acctSyncBtn'),
        click: async () => {
          await syncAllAccountsFlow(ctx)
          ctx.broadcast('toast', t(lang, 'ipc.acctSyncToast'))
        },
      },
      {
        label: t(lang, 'ipc.acctAddBtn'),
        click: async () => {
          ctx.broadcast('toast', t(lang, 'ipc.acctCreatingToast'))
          const snap = await addAccountFlow(ctx)
          ctx.broadcast('settings-changed', snap)
          ctx.broadcast('toast', t(lang, 'ipc.acctLoginPromptToast'))
        },
      },
      ...(ctx.lastAuth
        ? [{
            label: t(lang, 'ipc.acctLogoutBtn'),
            click: async () => {
              await clearData(ctx)
              ctx.broadcast('toast', t(lang, 'ipc.acctLogoutToast'))
            },
          }]
        : []),
    ]
    Menu.buildFromTemplate(items).popup({
      window: ctx.win,
      ...(Number.isFinite(pos?.x) && Number.isFinite(pos?.y) ? { x: Math.round(pos.x), y: Math.round(pos.y) } : {}),
    })
  })

  handle('hub:cli-status', (_e, opts) => ctx.cli?.getStatus(opts))

  handle('hub:cli-start', (_e, opts) => ctx.cli?.start(opts))

  handle('hub:cli-stop', () => ctx.cli?.stop())

  handle('hub:cli-replay', () => ctx.cli?.getReplayBuffer() || '')

  handle('hub:cli-pick-dir', () => ctx.pickCliDir?.())

  handle('hub:cli-set-dir', async (_e, dir) => {
    const valid = ctx.cli?.setCwd(dir)
    if (!valid) return ctx.cli?.getStatus()
    return ctx.cli.running ? ctx.cli.start({ cwd: valid, forceRestart: true }) : ctx.cli.getStatus()
  })

  handle('hub:cli-set-inherit-proxy', async (_e, inherit) => {
    ctx.cli?.setInheritProxy(inherit)
    if (ctx.cli?.running) {
      return ctx.cli.start({ forceRestart: true })
    }
    return ctx.cli?.getStatus()
  })

  handle('hub:cli-set-auth-type', async (_e, authType) => {
    ctx.cli?.setAuthType(authType)
    if (ctx.cli?.running) {
      return ctx.cli.start({ forceRestart: true })
    }
    return ctx.cli?.getStatus()
  })

  on('hub:cli-input', (_e, data) => {
    ctx.cli?.write(data)
  })

  on('hub:cli-resize', (_e, cols, rows) => {
    ctx.cli?.resize(cols, rows)
  })

  on('hub:quit', () => {
    saveNow()
    app.quit()
  })

  handle('hub:clipboard-read', () => clipboard.readText())

  handle('hub:clipboard-write', (_e, text) => {
    if (typeof text === 'string') clipboard.writeText(text)
    return true
  })

  on('hub:quick-select', (_e, id, standalone) => {
    ctx.quick?.hide()
    const svc = getStore().services.find((s) => s.id === id)
    if (standalone && svc && svc.type !== 'terminal') {
      const acc = accountForService(id)
      const lang = getStore().prefs.lang || 'zh-CN'
      openStandaloneWindow(svc, acc.partition, urlForAccount(svc.url, acc), () => getStore()?.prefs?.lang || 'zh-CN', trServiceName(lang, svc))
    } else {
      activateService(ctx, id)
      ctx.win?.focus()
    }
  })

  on('hub:quick-size', (_e, h) => {
    ctx.quick?.resize(h)
  })

  on('hub:quick-hide', () => {
    ctx.quick?.hide()
  })
}
