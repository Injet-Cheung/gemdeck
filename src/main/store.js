import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import { DEFAULT_SERVICES, DEFAULT_PROMPTS, SERVICE_GROUPS, CATALOG_VERSION, DEPRECATED_SERVICE_REMAP, LEGACY_SERVICE_DESCS } from './services.js'

const VALID_GROUPS = new Set(SERVICE_GROUPS.map((g) => g.id))

export function normalizeServiceRecord(s) {
  if (!s || typeof s !== 'object' || typeof s.id !== 'string') return null
  const id = s.id.trim()
  if (!id) return null
  const isTerm = s.type === 'terminal'
  let url = ''
  if (isTerm) {
    if (id !== 'geminicli') return null
    url = 'hub://geminicli'
  } else {
    if (typeof s.url !== 'string') return null
    try {
      const u = new URL(s.url.trim())
      if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !u.hostname) return null
      url = u.toString()
    } catch {
      return null
    }
  }
  const group = VALID_GROUPS.has(s.group) ? s.group : 'research'
  const color = typeof s.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(s.color.trim()) ? s.color.trim() : '#5F6368'
  const iconKey = typeof s.iconKey === 'string' && /^[a-z0-9-]+$/i.test(s.iconKey) ? s.iconKey : 'globe'
  const name = typeof s.name === 'string' && s.name.trim() ? s.name.trim() : id
  const desc = typeof s.desc === 'string' ? s.desc : ''
  return {
    ...s,
    id,
    name,
    desc,
    url,
    group,
    iconKey,
    color,
    hidden: !!s.hidden,
    keepAlive: !!s.keepAlive,
  }
}

const DEFAULT_PREFS = {
  lang: 'zh-CN',
  theme: 'system',
  sidebarMode: 'cozy',
  closeToTray: true,
  restoreSession: true,
  globalShortcut: process.platform === 'darwin' ? 'Control+Command+G' : 'Control+Alt+G',
  activeServiceId: null,
  lastWindowState: null,
  collapsedGroups: ['workspace'],
  trayNoticeShown: false,
  splitSecondaryId: null,
  splitRatio: 0.52,
  activeAccountId: 'default',
  proxy: { mode: 'system', rules: '', bypass: 'localhost,127.0.0.1,<local>' },
  serviceAccounts: {},
  cli: { cwd: '', inheritProxy: true, recentDirs: [], authType: 'gemini-api-key' },
}

export const DEFAULT_ACCOUNTS = [
  {
    id: 'default',
    label: '',
    name: null,
    email: null,
    gaiaId: null,
    avatarUrl: null,
    avatarDataUrl: null,
    partition: 'persist:google-ai-hub',
    authuser: 0,
    signedIn: false,
  },
]

let data = null
let saveTimer = null

function filePath() {
  return path.join(app.getPath('userData'), 'settings.json')
}

export function initStore() {
  try {
    data = JSON.parse(fs.readFileSync(filePath(), 'utf8'))
  } catch {
    data = {}
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    data = {}
  }
  const prevCatalogVersion = Number(data.catalogVersion) || 1
  let migrated = false
  data.removedServiceIds = Array.isArray(data.removedServiceIds)
    ? data.removedServiceIds.filter((id) => typeof id === 'string')
    : []
  if (!Array.isArray(data.services) || data.services.length === 0) {
    data.services = structuredClone(DEFAULT_SERVICES)
    data.catalogVersion = CATALOG_VERSION
  } else if (prevCatalogVersion < CATALOG_VERSION) {
    const knownBuiltinIds = new Set([
      ...DEFAULT_SERVICES.map((s) => s.id),
      ...Object.keys(DEPRECATED_SERVICE_REMAP),
    ])
    const customServices = data.services.filter((s) => s && s.id && !knownBuiltinIds.has(s.id))
    data.services = [...structuredClone(DEFAULT_SERVICES), ...customServices]
    data.removedServiceIds = []
    data.catalogVersion = CATALOG_VERSION
    if (data.prefs && typeof data.prefs === 'object' && !Array.isArray(data.prefs)) {
      if (data.prefs.activeServiceId && DEPRECATED_SERVICE_REMAP[data.prefs.activeServiceId]) {
        data.prefs.activeServiceId = DEPRECATED_SERVICE_REMAP[data.prefs.activeServiceId]
      }
      if (data.prefs.splitSecondaryId && DEPRECATED_SERVICE_REMAP[data.prefs.splitSecondaryId]) {
        data.prefs.splitSecondaryId = DEPRECATED_SERVICE_REMAP[data.prefs.splitSecondaryId]
      }
      if (data.prefs.splitSecondaryId && data.prefs.splitSecondaryId === data.prefs.activeServiceId) {
        data.prefs.splitSecondaryId = null
      }
      if (data.prefs.serviceAccounts && typeof data.prefs.serviceAccounts === 'object') {
        for (const depId of Object.keys(DEPRECATED_SERVICE_REMAP)) {
          delete data.prefs.serviceAccounts[depId]
        }
      }
    }
    migrated = true
  } else {
    data.catalogVersion = CATALOG_VERSION
    const existingIds = new Set(data.services.map((s) => s?.id).filter(Boolean))
    const removedSet = new Set(data.removedServiceIds)
    for (const def of DEFAULT_SERVICES) {
      if (!existingIds.has(def.id) && !removedSet.has(def.id)) {
        if (def.id === 'geminicli') {
          const aiStudioIdx = data.services.findIndex((s) => s?.id === 'aistudio')
          if (aiStudioIdx >= 0) {
            data.services.splice(aiStudioIdx, 0, structuredClone(def))
            continue
          }
        }
        data.services.push(structuredClone(def))
      }
    }
  }
  data.services = data.services.map(normalizeServiceRecord).filter(Boolean)
  if (data.services.length === 0) {
    data.services = structuredClone(DEFAULT_SERVICES)
    migrated = true
  }
  const conciseById = new Map(DEFAULT_SERVICES.map((d) => [d.id, d.desc]))
  for (const s of data.services) {
    if (LEGACY_SERVICE_DESCS[s.id] && s.desc === LEGACY_SERVICE_DESCS[s.id]) {
      s.desc = conciseById.get(s.id) || s.desc
      migrated = true
    }
  }
  const rawPrefs = data.prefs && typeof data.prefs === 'object' && !Array.isArray(data.prefs) ? data.prefs : {}
  data.prefs = { ...DEFAULT_PREFS, ...rawPrefs }
  data.prefs.lang = data.prefs.lang === 'en' ? 'en' : 'zh-CN'
  data.prefs.splitRatio = Number.isFinite(data.prefs.splitRatio)
    ? Math.min(0.7, Math.max(0.3, data.prefs.splitRatio))
    : 0.52
  data.prefs.proxy = {
    ...DEFAULT_PREFS.proxy,
    ...(data.prefs.proxy && typeof data.prefs.proxy === 'object' ? data.prefs.proxy : {}),
  }
  data.prefs.cli = {
    ...DEFAULT_PREFS.cli,
    ...(data.prefs.cli && typeof data.prefs.cli === 'object' ? data.prefs.cli : {}),
    authType: data.prefs.cli?.authType === 'vertex-ai' ? 'vertex-ai' : 'gemini-api-key',
    recentDirs: Array.isArray(data.prefs.cli?.recentDirs)
      ? data.prefs.cli.recentDirs.filter((d) => typeof d === 'string' && d.trim())
      : [],
  }
  if (!Array.isArray(data.accounts) || data.accounts.length === 0) {
    data.accounts = structuredClone(DEFAULT_ACCOUNTS)
  }
  // 迁移：workspaceGroupExpanded(单布尔) → collapsedGroups(每组独立)
  if (data.prefs.workspaceGroupExpanded !== null && data.prefs.workspaceGroupExpanded !== undefined) {
    data.prefs.collapsedGroups = data.prefs.workspaceGroupExpanded ? [] : ['workspace']
    delete data.prefs.workspaceGroupExpanded
    migrated = true
  }
  if (!Array.isArray(data.prefs.collapsedGroups)) data.prefs.collapsedGroups = ['workspace']
  data.prefs.collapsedGroups = data.prefs.collapsedGroups.filter((g) => typeof g === 'string')
  data.accounts = data.accounts.filter((a) => a && a.id && a.partition).map((a) => ({
    label: '',
    name: null,
    email: null,
    gaiaId: null,
    avatarUrl: null,
    avatarDataUrl: null,
    ...a,
    authuser: Number.isInteger(a.authuser) ? a.authuser : 0,
    signedIn: a.signedIn === undefined ? !!a.email : !!a.signedIn,
  }))
  if (data.accounts.length === 0) {
    data.accounts = structuredClone(DEFAULT_ACCOUNTS)
    migrated = true
  }
  if (!data.accounts.some((a) => a.id === data.prefs.activeAccountId)) {
    const defAcc = data.accounts.find((a) => a.id === 'default') || data.accounts[0]
    data.prefs.activeAccountId = defAcc.id
  }
  const accountIds = new Set(data.accounts.map((a) => a.id))
  const rawBindings = data.prefs.serviceAccounts && typeof data.prefs.serviceAccounts === 'object'
    ? data.prefs.serviceAccounts
    : {}
  const cleanBindings = Object.create(null)
  for (const [sid, aid] of Object.entries(rawBindings)) {
    if (typeof sid === 'string' && typeof aid === 'string' && accountIds.has(aid)) {
      cleanBindings[sid] = aid
    }
  }
  data.prefs.serviceAccounts = cleanBindings
  if (!Array.isArray(data.prompts)) {
    data.prompts = structuredClone(DEFAULT_PROMPTS)
  } else {
    data.prompts = data.prompts
      .filter((p) => p && p.id && typeof p.title === 'string')
      .map((p) => ({ id: String(p.id), title: p.title, body: typeof p.body === 'string' ? p.body : '' }))
  }
  if (migrated) scheduleSave()
  return data
}

export function getStore() {
  return data
}

export function saveNow() {
  if (!data) return
  clearTimeout(saveTimer)
  saveTimer = null
  const target = filePath()
  const tmp = `${target}.${randomUUID()}.tmp`
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600, flag: 'wx' })
    fs.renameSync(tmp, target)
  } catch (err) {
    try { fs.unlinkSync(tmp) } catch {}
    console.warn('save settings failed:', err?.message)
  }
}

export function scheduleSave() {
  if (!saveTimer) saveTimer = setTimeout(saveNow, 400)
}
