import { randomUUID } from 'node:crypto'
import { session, dialog, BrowserWindow } from 'electron'
import { getStore, scheduleSave } from './store.js'
import { t } from '../renderer/i18n.js'

const sessionPool = new Map()
const watched = new WeakSet()
const syncInFlight = new Map()
let downloadHandler = null

export function setDownloadHandler(fn) {
  downloadHandler = typeof fn === 'function' ? fn : null
}

const TRUSTED_GOOGLE_HOST = /(^|\.)(google\.com|googleusercontent\.com|gstatic\.com|labs\.google|withgoogle\.com|google\.dev)$/i
const NON_EMAIL_TLDS = /^(png|jpe?g|gif|webp|svg|ico|avif|bmp|js|mjs|cjs|css|map|json|woff2?|ttf|eot|otf|mp4|webm|mp3|wav|pdf|zip)$/i

export function isPlausibleEmail(s) {
  if (typeof s !== 'string') return false
  const trimmed = s.trim()
  if (!/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,24}$/.test(trimmed)) return false
  const domain = trimmed.split('@')[1]
  if (/^\d+x\./i.test(domain)) return false
  const tld = domain.split('.').pop() || ''
  if (NON_EMAIL_TLDS.test(tld)) return false
  return true
}

const AUTO_ALLOW_PERMISSIONS = new Set([
  'clipboard-sanitized-write',
  'fullscreen',
  'notifications',
  'pointerLock',
])
const INTERACTIVE_PERMISSIONS = new Set([
  'media',
  'mediaKeySystem',
])

function parseTrustedOrigin(rawUrl) {
  if (!rawUrl) return null
  try {
    const u = new URL(rawUrl)
    if (u.protocol !== 'https:' || !TRUSTED_GOOGLE_HOST.test(u.hostname)) return null
    return u
  } catch {
    return null
  }
}

export function isTrustedGoogleUrl(rawUrl) {
  return Boolean(parseTrustedOrigin(rawUrl))
}

export function getSession(partition) {
  let ses = sessionPool.get(partition)
  if (ses) return ses
  ses = session.fromPartition(partition)
  const ua = ses.getUserAgent()
    .replace(/\sElectron\/\S+/g, '')
    .replace(/\sgoogle-ai-hub\/\S+/g, '')
    .replace(/\sGoogleAIHub\/\S+/g, '')
    .replace(/\sGemDeck\/\S+/gi, '')
    .trim()
  ses.setUserAgent(ua)
  const grantedPermissions = new Map()
  const pendingPermissions = new Map()
  const requestOrigin = (rawUrl, details) => {
    const origin = parseTrustedOrigin(rawUrl)
    if (details?.embeddingOrigin && !parseTrustedOrigin(details.embeddingOrigin)) return null
    return origin
  }
  const permissionKeys = (permission, mediaTypes) => {
    if (permission !== 'media') return [permission]
    if (!Array.isArray(mediaTypes) || !mediaTypes.length) return []
    if (mediaTypes.some((type) => type !== 'audio' && type !== 'video')) return []
    return [...new Set(mediaTypes)].sort().map((type) => 'media:' + type)
  }
  const hasGrant = (origin, keys) => {
    const grants = grantedPermissions.get(origin)
    return keys.length > 0 && keys.every((key) => grants?.has(key))
  }
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin, details) => {
    const u = requestOrigin(requestingOrigin, details)
    if (!u) return false
    return AUTO_ALLOW_PERMISSIONS.has(permission)
      || hasGrant(u.origin, permissionKeys(permission, [details?.mediaType]))
  })
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const u = requestOrigin(details?.requestingUrl, details)
    const topOrigin = wc ? parseTrustedOrigin(wc.getURL())?.origin : null
    if (!u || (wc && !topOrigin)) return callback(false)
    if (AUTO_ALLOW_PERMISSIONS.has(permission)) return callback(true)
    if (!INTERACTIVE_PERMISSIONS.has(permission)) return callback(false)
    const keys = permissionKeys(permission, details?.mediaTypes)
    if (keys.length === 0) return callback(false)
    if (hasGrant(u.origin, keys)) return callback(true)
    const key = [u.origin, ...keys].join('|')
    let pending = pendingPermissions.get(key)
    if (!pending) {
      const lang = getStore()?.prefs?.lang || 'zh-CN'
      const label = permission === 'media'
        ? keys.map((key) => t(lang, key === 'media:audio' ? 'perm.microphone' : 'perm.camera')).join(' / ')
        : permission
      pending = dialog.showMessageBox(BrowserWindow.getFocusedWindow() || undefined, {
        type: 'question',
        buttons: [t(lang, 'perm.allow'), t(lang, 'perm.deny')],
        defaultId: 1,
        cancelId: 1,
        title: t(lang, 'perm.title'),
        message: t(lang, 'perm.message', { host: u.hostname, permission: label }),
      }).then(({ response }) => {
        if (response !== 0) return false
        const grants = grantedPermissions.get(u.origin) || new Set()
        for (const permissionKey of keys) grants.add(permissionKey)
        grantedPermissions.set(u.origin, grants)
        return true
      }).catch(() => false).finally(() => pendingPermissions.delete(key))
      pendingPermissions.set(key, pending)
    }
    pending.then((ok) => callback(ok && (!wc || (!wc.isDestroyed()
      && parseTrustedOrigin(wc.getURL())?.origin === topOrigin))))
  })
  ses.on('will-download', (_e, item) => {
    downloadHandler?.(item)
  })
  applyProxyToSession(ses, getStore()?.prefs?.proxy).catch(() => {})
  sessionPool.set(partition, ses)
  return ses
}

export function applyProxyToSession(ses, proxy) {
  if (!ses) return Promise.resolve()
  const mode = proxy?.mode || 'system'
  if (mode === 'direct') {
    return ses.setProxy({ mode: 'direct' }).catch(() => {})
  }
  if (mode === 'custom' && typeof proxy?.rules === 'string' && proxy.rules.trim()) {
    return ses.setProxy({
      mode: 'fixed_servers',
      proxyRules: proxy.rules.trim(),
      proxyBypassRules: proxy.bypass || 'localhost,127.0.0.1,<local>',
    }).catch(() => {})
  }
  return ses.setProxy({ mode: 'system' }).catch(() => {})
}

export async function applyProxyToAllSessions(proxy) {
  await Promise.all([...sessionPool.values()].map((ses) => applyProxyToSession(ses, proxy)))
}

async function probeUrl(ses, url) {
  const start = Date.now()
  try {
    let res = await ses.fetch(url, {
      method: 'HEAD',
      redirect: 'manual',
      signal: AbortSignal.timeout(6000),
    })
    if (res.status === 405) {
      res = await ses.fetch(url, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(6000),
      })
    }
    await res.body?.cancel()
    return { ok: res.status >= 200 && res.status < 400, ms: Date.now() - start, status: res.status }
  } catch (err) {
    return { ok: false, ms: Date.now() - start, status: 0, error: err?.message || t(getStore()?.prefs?.lang, 'acct.probeFail') }
  }
}

export async function testProxyConnectivity(ses) {
  const [gemini, labs] = await Promise.all([
    probeUrl(ses, 'https://gemini.google.com/'),
    probeUrl(ses, 'https://labs.google/'),
  ])
  return { ok: gemini.ok && labs.ok, gemini, labs }
}

export function listAccounts() {
  return getStore().accounts
}

export function activeAccount() {
  const data = getStore()
  return data.accounts.find((a) => a.id === data.prefs.activeAccountId) || data.accounts[0]
}

export function accountById(id) {
  return getStore().accounts.find((a) => a.id === id) || null
}

export function accountForService(serviceId) {
  const boundId = getStore()?.prefs?.serviceAccounts?.[serviceId]
  return (boundId && accountById(boundId)) || activeAccount()
}

export function partitionForService(serviceId) {
  return accountForService(serviceId).partition
}

export function setActiveAccount(id) {
  const acc = accountById(id)
  if (!acc) return null
  getStore().prefs.activeAccountId = id
  scheduleSave()
  return acc
}

export function createAccount() {
  const data = getStore()
  const id = 'p_' + randomUUID()
  const acc = {
    id,
    label: t(data?.prefs?.lang, 'acct.slotLabel', { n: data.accounts.length + 1 }),
    name: null,
    email: null,
    gaiaId: null,
    avatarUrl: null,
    avatarDataUrl: null,
    partition: `persist:google-ai-hub-${id}`,
    authuser: 0,
    signedIn: false,
  }
  data.accounts.push(acc)
  scheduleSave()
  return acc
}

export function removeAccount(id) {
  const data = getStore()
  if (data.accounts.length <= 1) return false
  const i = data.accounts.findIndex((a) => a.id === id)
  if (i < 0) return false
  const [acc] = data.accounts.splice(i, 1)
  if (data.prefs.activeAccountId === id) {
    data.prefs.activeAccountId = data.accounts[0].id
  }
  if (data.prefs.splitSecondaryId) {
    const still = data.services?.some((s) => s.id === data.prefs.splitSecondaryId)
    if (!still) data.prefs.splitSecondaryId = null
  }
  if (data.prefs.serviceAccounts) {
    for (const [sid, aid] of Object.entries(data.prefs.serviceAccounts)) {
      if (aid === id) delete data.prefs.serviceAccounts[sid]
    }
  }
  scheduleSave()
  const shared = data.accounts.some((a) => a.partition === acc.partition)
  if (!shared) {
    getSession(acc.partition).clearStorageData({
      storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers', 'cachestorage'],
    }).catch(() => {})
  }
  return true
}

export function updateAccountEmail(id, email) {
  const acc = accountById(id)
  if (!acc || !email || acc.email === email) return false
  const name = email.split('@')[0]
  if (!acc.label || acc.label === '主账号' || /^(?:账号|Account)\s+\d+$/i.test(acc.label) || acc.label === acc.email) {
    acc.label = acc.name ? '' : name
  }
  acc.email = email
  acc.signedIn = true
  scheduleSave()
  return true
}

export function parseGoogleListAccountsResponse(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) return []
  try {
    const cleaned = rawText.replace(/^\)\]\}'\s*/, '')
    const parsed = JSON.parse(cleaned)
    const rows = Array.isArray(parsed?.[1]) ? parsed[1] : []
    const out = []
    rows.forEach((row, idx) => {
      if (!Array.isArray(row)) return
      const email = typeof row[3] === 'string' && isPlausibleEmail(row[3])
        ? row[3].trim()
        : row.find((v) => typeof v === 'string' && isPlausibleEmail(v))?.trim()
      if (!email) return
      const name = typeof row[2] === 'string' && row[2].trim() && row[2] !== email ? row[2].trim() : ''
      const avatarUrl = typeof row[4] === 'string' && /^https:\/\//i.test(row[4])
        ? row[4]
        : (row.find((v) => typeof v === 'string' && /^https:\/\/[^/]*googleusercontent\.com\//i.test(v)) || null)
      const authuser = Number.isInteger(row[7]) ? row[7] : idx
      const signedIn = row[9] !== 0 && row[9] !== false
      const gaiaId = (typeof row[10] === 'string' || typeof row[10] === 'number') && String(row[10]).trim()
        ? String(row[10]).trim()
        : null
      out.push({ name: name || null, email, avatarUrl, gaiaId, authuser, signedIn })
    })
    return out
  } catch {
    return []
  }
}

export async function fetchGoogleAccountList(ses) {
  try {
    const res = await ses.fetch('https://accounts.google.com/ListAccounts?gpsia=1&source=ogb&json=standard', {
      method: 'POST',
      headers: {
        'User-Agent': ses.getUserAgent(),
        'Content-Type': 'application/x-www-form-urlencoded',
        Origin: 'https://www.google.com',
        'Accept-Language': getStore()?.prefs?.lang === 'en'
          ? 'en-US,en;q=0.9,zh-CN;q=0.8'
          : 'zh-CN,zh;q=0.9,en;q=0.8',
      },
      body: '',
      signal: AbortSignal.timeout(6000),
    })
    if (!res.ok) return []
    return parseGoogleListAccountsResponse(await res.text())
  } catch {
    return []
  }
}

export async function extractProfileFromWebContents(wc) {
  if (!wc || wc.isDestroyed()) return null
  const curUrl = wc.getURL()
  if (!parseTrustedOrigin(curUrl)) return null
  try {
    const res = await wc.executeJavaScript(`(() => {
      try {
        let name = null, email = null, avatarUrl = null;
        const emailRe = /([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,24})/;
        const badTld = /^(png|jpe?g|gif|webp|svg|ico|avif|bmp|js|mjs|cjs|css|map|json|woff2?|ttf|eot|otf|mp4|webm|mp3|wav|pdf|zip)$/i;
        const okEmail = (e) => {
          if (!e) return false;
          const dom = e.split('@')[1] || '';
          if (/^\\d+x\\./i.test(dom)) return false;
          const tld = dom.split('.').pop() || '';
          return !badTld.test(tld);
        };
        const candidates = [...document.querySelectorAll('a[aria-label*="@"], button[aria-label*="@"], [data-email]')];
        for (const el of candidates) {
          const de = el.getAttribute('data-email');
          const lbl = el.getAttribute('aria-label') || '';
          const m = (de && de.match(emailRe)) || lbl.match(emailRe);
          if (m && okEmail(m[1])) {
            email = m[1];
            const lines = lbl.split(/\\n+/).map((s) => s.trim()).filter(Boolean);
            for (const ln of lines) {
              if (ln.includes(email)) {
                const stripped = ln.replace(email, '').replace(/[()（）]/g, '').replace(/^(Google\\s*(?:账号|帳號|Account)\\s*[：:]?\\s*)/i, '').trim();
                if (stripped && !name) name = stripped;
              } else {
                const cleaned = ln.replace(/^(Google\\s*(?:账号|帳號|Account)\\s*[：:]?\\s*)/i, '').trim();
                if (cleaned && !name) name = cleaned;
              }
            }
            const img = el.querySelector('img[src*="googleusercontent.com"]') || el.closest('[role="button"],a,div')?.querySelector('img[src*="googleusercontent.com"]');
            if (img?.src && /^https:\\/\\//i.test(img.src)) avatarUrl = img.src;
            break;
          }
        }
        if (!avatarUrl) {
          const imgs = [...document.querySelectorAll('img[src*="googleusercontent.com/a/"], img[src*="googleusercontent.com/ogw/"]')];
          for (const im of imgs) {
            const r = im.getBoundingClientRect();
            if (r.width >= 20 && r.width <= 96 && im.src) { avatarUrl = im.src; break; }
          }
        }
        if (!name && !email && !avatarUrl) return null;
        return { name, email, avatarUrl };
      } catch { return null; }
    })()`, true)
    return res && typeof res === 'object' ? res : null
  } catch {
    return null
  }
}

export async function fetchAvatarDataUrl(ses, avatarUrl) {
  if (!avatarUrl) return null
  try {
    const u = new URL(avatarUrl)
    if (u.protocol !== 'https:' || !/(^|\.)(googleusercontent\.com|google\.com|gstatic\.com)$/i.test(u.hostname)) {
      return null
    }
    const res = await ses.fetch(u.toString(), { redirect: 'error', signal: AbortSignal.timeout(5000) })
    if (!res.ok) return null
    const ct = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
    if (!/^image\/(?:png|jpeg|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon)$/.test(ct) || !res.body) {
      await res.body?.cancel()
      return null
    }
    const reader = res.body.getReader()
    const chunks = []
    let length = 0
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > 131072) {
        await reader.cancel()
        return null
      }
      chunks.push(value)
    }
    if (length === 0) return null
    return 'data:' + ct + ';base64,' + Buffer.concat(chunks, length).toString('base64')
  } catch {
    return null
  }
}

export function detectUrlAuthUser(rawUrl) {
  if (!rawUrl) return { authuserIndex: null, email: null }
  try {
    const u = new URL(rawUrl)
    if (!TRUSTED_GOOGLE_HOST.test(u.hostname)) return { authuserIndex: null, email: null }
    const q = u.searchParams.get('authuser')
    if (q !== null) {
      if (/^\d+$/.test(q.trim())) return { authuserIndex: Number(q.trim()), email: null }
      if (q.includes('@')) return { authuserIndex: null, email: q.trim() }
    }
    const m = u.pathname.match(/(?:^|\/)u\/(\d+)(?:\/|$)/)
    if (m) return { authuserIndex: Number(m[1]), email: null }
  } catch {}
  return { authuserIndex: null, email: null }
}

export function urlForAccount(rawUrl, acc) {
  if (!rawUrl || !acc) return rawUrl
  const accounts = getStore()?.accounts || []
  const samePartCount = accounts.filter((a) => a.partition === acc.partition).length
  const idx = Number.isInteger(acc.authuser) ? acc.authuser : 0
  if (samePartCount <= 1 && idx === 0) return rawUrl
  try {
    const u = new URL(rawUrl)
    if (u.protocol !== 'https:' || !TRUSTED_GOOGLE_HOST.test(u.hostname)) return rawUrl
    const host = u.hostname.toLowerCase()
    if (host === 'gemini.google.com') {
      const rawStripped = u.pathname.replace(/^\/u\/\d+(?=\/|$)/, '')
      const stripped = (!rawStripped || rawStripped === '/') ? '/app' : rawStripped
      u.pathname = `/u/${idx}${stripped.startsWith('/') ? stripped : `/${stripped}`}`
      return u.toString()
    }
    if (host === 'mail.google.com') {
      if (u.pathname === '/' || /^\/mail(\/u\/\d+)?\/?$/.test(u.pathname)) {
        u.pathname = `/mail/u/${idx}/`
        return u.toString()
      }
    }
    if (host === 'drive.google.com') {
      if (u.pathname === '/' || /^\/drive(\/u\/\d+)?\/?$/.test(u.pathname)) {
        u.pathname = `/drive/u/${idx}/`
        return u.toString()
      }
    }
    u.searchParams.set('authuser', String(idx))
    return u.toString()
  } catch {
    return rawUrl
  }
}

async function hasAuthCookies(ses) {
  try {
    for (const name of ['SAPISID', '__Secure-1PAPISID', '__Secure-3PAPISID']) {
      const list = await ses.cookies.get({ name, domain: '.google.com' })
      if (list.length > 0) return true
    }
  } catch {}
  return false
}

export async function syncPartitionAccounts(partition, { wc = null, forceAvatar = false } = {}) {
  if (!partition) return { changed: false, signedInAny: false }
  if (syncInFlight.has(partition)) return syncInFlight.get(partition)
  const task = (async () => {
    const data = getStore()
    const ses = getSession(partition)
    const [hasCookies, liveList, domProf] = await Promise.all([
      hasAuthCookies(ses),
      fetchGoogleAccountList(ses),
      wc ? extractProfileFromWebContents(wc) : Promise.resolve(null),
    ])

    let changed = false
    const partAccs = data.accounts.filter((a) => a.partition === partition)
    const matchedIds = new Set()

    const applyProfile = (acc, prof) => {
      if (prof.name && acc.name !== prof.name) { acc.name = prof.name; changed = true }
      if (prof.email && acc.email !== prof.email) { acc.email = prof.email; changed = true }
      if (prof.gaiaId && acc.gaiaId !== prof.gaiaId) { acc.gaiaId = prof.gaiaId; changed = true }
      if (prof.avatarUrl && acc.avatarUrl !== prof.avatarUrl) {
        acc.avatarUrl = prof.avatarUrl
        acc.avatarDataUrl = null
        changed = true
      }
      if (Number.isInteger(prof.authuser) && acc.authuser !== prof.authuser) {
        acc.authuser = prof.authuser
        changed = true
      }
      const nextSignedIn = prof.signedIn !== false
      if (acc.signedIn !== nextSignedIn) { acc.signedIn = nextSignedIn; changed = true }
      if (prof.name && (acc.label === '主账号' || /^(?:账号|Account)\s+\d+$/i.test(acc.label) || acc.label === acc.email?.split('@')[0])) {
        acc.label = ''
        changed = true
      }
    }

    if (liveList.length > 0) {
      for (const g of liveList) {
        if (domProf?.email && domProf.email.toLowerCase() === g.email.toLowerCase()) {
          if (!g.name && domProf.name) g.name = domProf.name
          if (!g.avatarUrl && domProf.avatarUrl) g.avatarUrl = domProf.avatarUrl
        }
        let target = (g.gaiaId && partAccs.find((a) => !matchedIds.has(a.id) && a.gaiaId === g.gaiaId))
          || partAccs.find((a) => !matchedIds.has(a.id) && a.email && a.email.toLowerCase() === g.email.toLowerCase())
          || partAccs.find((a) => !matchedIds.has(a.id) && !a.email && (a.authuser || 0) === g.authuser)
          || partAccs.find((a) => !matchedIds.has(a.id) && !a.email)
        if (!target) {
          target = {
            id: `g_${(g.gaiaId || Date.now().toString(36)).replace(/[^a-zA-Z0-9_-]/g, '')}`,
            label: '',
            name: null,
            email: null,
            gaiaId: null,
            avatarUrl: null,
            avatarDataUrl: null,
            partition,
            authuser: g.authuser,
            signedIn: g.signedIn,
          }
          if (data.accounts.some((a) => a.id === target.id)) {
            target.id = `${target.id}_${g.authuser}`
          }
          data.accounts.push(target)
          partAccs.push(target)
          changed = true
        }
        matchedIds.add(target.id)
        applyProfile(target, g)
      }
      for (const acc of partAccs) {
        if (!matchedIds.has(acc.id) && acc.signedIn) {
          acc.signedIn = false
          changed = true
        }
      }
    } else if (hasCookies) {
      const email = domProf?.email || (await fetchAccountEmail(ses))
      const target = (email && partAccs.find((a) => a.email?.toLowerCase() === email.toLowerCase()))
        || partAccs.find((a) => (a.authuser || 0) === 0)
        || partAccs[0]
      if (target) {
        applyProfile(target, {
          name: domProf?.name || target.name,
          email: email || target.email,
          avatarUrl: domProf?.avatarUrl || target.avatarUrl,
          gaiaId: target.gaiaId,
          authuser: target.authuser || 0,
          signedIn: true,
        })
      }
    } else {
      for (const acc of partAccs) {
        if (acc.signedIn) { acc.signedIn = false; changed = true }
      }
    }

    for (const acc of data.accounts.filter((a) => a.partition === partition)) {
      if (acc.signedIn && acc.avatarUrl && (forceAvatar || !acc.avatarDataUrl)) {
        const dataUrl = await fetchAvatarDataUrl(ses, acc.avatarUrl)
        if (dataUrl && acc.avatarDataUrl !== dataUrl) {
          acc.avatarDataUrl = dataUrl
          changed = true
        }
      }
    }

    if (changed) scheduleSave()
    const signedInAny = data.accounts.some((a) => a.partition === partition && a.signedIn) || hasCookies
    return { changed, signedInAny }
  })().finally(() => syncInFlight.delete(partition))

  syncInFlight.set(partition, task)
  return task
}

/* 从 myaccount 页面 HTML 提取当前登录账号邮箱 */
export async function fetchAccountEmail(ses) {
  try {
    const res = await ses.fetch('https://myaccount.google.com/', {
      headers: { 'User-Agent': ses.getUserAgent(), 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8' },
      redirect: 'follow',
      signal: AbortSignal.timeout(6000),
    })
    if (!res.ok) return null
    if (res.url && /^https:\/\/accounts\.google\.com\//i.test(res.url)) return null
    const html = await res.text()
    const attr = html.match(/data-email="([^"]+)"/)
    if (attr && isPlausibleEmail(attr[1])) return attr[1].trim()
    for (const m of html.matchAll(/"([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,24})"/g)) {
      if (isPlausibleEmail(m[1])) return m[1]
    }
    return null
  } catch {
    return null
  }
}

export function watchSession(ses, onChange) {
  if (watched.has(ses)) return
  watched.add(ses)
  let timer = null
  ses.cookies.on('changed', (_e, cookie) => {
    if (!/^(SAPISID|__Secure-1PAPISID|__Secure-3PAPISID|SID|HSID|SSID)$/.test(cookie.name)) return
    clearTimeout(timer)
    timer = setTimeout(() => onChange(ses), 700)
  })
}
