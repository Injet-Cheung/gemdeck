import { SUPPORTED_LANGS, t, trGroup, trServiceName, trServiceDesc, trServiceFullDesc, trWorkflow, trErrCode } from './i18n.js'
import { initCliPanel, layoutCliPanel, blurCliPanel, syncCliTheme, syncCliLocale } from './cli-panel.js'

const QUICK = new URLSearchParams(location.search).has('quick')
const hub = window.hub || makeMock()

const L = () => state.prefs?.lang || 'zh-CN'
const tr = (key, vars) => t(L(), key, vars)
const svcName = (s) => trServiceName(L(), s)
const svcDesc = (s) => trServiceDesc(L(), s)
const svcFullDesc = (s) => trServiceFullDesc(L(), s)

let hoverTimer = null
let hoverSvcId = null

const state = {
  prefs: null,
  services: [],
  auth: false,
  activeId: null,
  loadingIds: new Set(),
  overlay: null,
  paletteQ: '',
  paletteSel: 0,
  quickSel: 0,
  ctx: null,
  confirmClear: false,
  versions: null,
  q: '',
  nav: { canBack: false, canFwd: false, loading: false, url: '', title: '', zoom: 1 },
  find: { open: false, q: '', active: 0, total: 0 },
  audio: {},
  download: null,
  shortcutStatus: { ok: true, error: null },
  recordingShortcut: false,
  prompts: [],
  workflowPresets: [],
  loadedIds: new Set(),
  activityIds: new Set(),
  proxyTest: null,
  errors: {},
  split: { id: null, ratio: 0.52 },
  draggingSplit: false,
  accounts: [],
  activeAccountId: 'default',
  accountMenu: null,
}

function activeAccount() {
  return state.accounts.find((a) => a.id === state.activeAccountId) || state.accounts[0] || null
}

function accountDisplayName(a) {
  if (!a) return tr('ipc.googleAccountFallback')
  if (a.label && a.label !== '主账号' && !/^账号 \d+$/.test(a.label) && !/^Account \d+$/.test(a.label)) return a.label
  if (a.name) return a.name
  if (a.email) return a.email.split('@')[0]
  return a.label || tr('ipc.googleAccountFallback')
}

function accountInitial(a) {
  const s = accountDisplayName(a)
  return (s.trim()[0] || '?').toUpperCase()
}

function isSafeAvatarDataUrl(url) {
  return typeof url === 'string' && /^data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/i.test(url)
}

function accountAvatarHtml(a, extraCls = '', attrs = '') {
  if (isSafeAvatarDataUrl(a?.avatarDataUrl)) {
    return `<span class="acct-avatar has-img ${extraCls}" ${attrs}><img src="${a.avatarDataUrl}" alt=""></span>`
  }
  return `<span class="acct-avatar ${extraCls}" ${attrs}>${esc(accountInitial(a))}</span>`
}

function accountLabel(a) {
  return accountDisplayName(a)
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]))

const $ = (sel, root = document) => root.querySelector(sel)

/* ============ Icons (lucide-style, stroke=currentColor) ============ */

const ICONS = {
  sparkles: '<path d="M12 3c.4 4.6 3 7.2 7.6 7.6-4.6.4-7.2 3-7.6 7.6-.4-4.6-3-7.2-7.6-7.6C9 10.2 11.6 7.6 12 3Z"/><path d="M19 3v2M20 4h-2"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5 13.2 13.2 8.5 15.5l2.3-4.7z"/>',
  'calendar-clock': '<path d="M5 4h12a2 2 0 0 1 2 2v3M5 4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8M9 2v4M15 2v3M3 10h10"/><circle cx="17" cy="17" r="5"/><path d="M17 15v2l1.5 1"/>',
  'book-open': '<path d="M12 7c-1.5-1.6-4-2-7-2v12c3 0 5.5.4 7 2 1.5-1.6 4-2 7-2V5c-3 0-5.5.4-7 2v12"/>',
  cpu: '<rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>',
  terminal: '<path d="m4 17 6-5-6-5"/><path d="M12 19h8"/>',
  'terminal-square': '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="m7 15 4-3-4-3"/><path d="M13 15h4"/>',
  clapperboard: '<path d="M4 9h16v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V9Z"/><path d="m4 9 1.4-4.4A1 1 0 0 1 6.4 3h11.2a1 1 0 0 1 1 1.3L18.5 9"/><path d="m8 3 1 6M12 3l1 6M16 3l1 6"/>',
  flask: '<path d="M10 2v6L4.6 18a2 2 0 0 0 1.8 3h11.2a2 2 0 0 0 1.8-3L14 8V2"/><path d="M8.5 2h7M7 15h10"/>',
  'hard-drive': '<path d="M3 13h18"/><path d="M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z"/><path d="M7 16.5h.01M11 16.5h.01"/>',
  'file-text': '<path d="M14 2H7a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7z"/><path d="M14 2v5h5M9 13h6M9 17h4"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9.5h18M9 9.5V20M15 9.5V20"/>',
  presentation: '<path d="M2 3h20"/><path d="M4 3v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V3"/><path d="M12 15v6M8 21l4-2 4 2"/>',
  wand: '<path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72Z"/><path d="m14.5 5.5 4 4M10 2v2M7 8H3M19 17v4M21 16h-4"/>',
  'git-branch': '<path d="M6 3v12"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>',
  flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5Z"/>',
  cloud: '<path d="M17.5 19a4.5 4.5 0 1 0-.42-8.98 6 6 0 1 0-10.3 5.48A3.5 3.5 0 0 0 8.5 19z"/>',
  video: '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="m16 10.5 5.2-3.1a.5.5 0 0 1 .8.4v8.4a.5.5 0 0 1-.8.4L16 13.5"/>',
  calendar: '<path d="M8 2v4M16 2v4"/><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M3 10h18"/>',
  gem: '<path d="M6 3h12l4 6-10 13L2 9Z"/><path d="M11 3 8 9l4 13 4-13-3-6M2 9h20"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  key: '<path d="M2.59 17.41A2 2 0 0 0 2 18.83V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.17a2 2 0 0 0 1.41-.59l.82-.82a6.5 6.5 0 1 0-4-4z"/><circle cx="16.5" cy="7.5" r=".5" fill="currentColor"/>',
  'refresh-cw': '<path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M3 21v-5h5"/>',
  'rotate-cw': '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  'arrow-left': '<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/>',
  'arrow-right': '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  'external-link': '<path d="M15 3h6v6M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  window: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M2 9h20"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  'panel-left': '<rect x="2" y="3" width="20" height="18" rx="2"/><path d="M9 3v18"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  power: '<path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.77.04"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  'wifi-off': '<path d="M12 20h.01"/><path d="M8.5 16.4a5 5 0 0 1 7 0"/><path d="m2 2 20 20"/><path d="M5 12.9a10 10 0 0 1 5.3-2.8m5.6.3a10 10 0 0 1 3.1 2.5"/><path d="M2 8.8a15 15 0 0 1 5-3.2m7-1a15 15 0 0 1 8 4.2"/>',
  more: '<circle cx="12" cy="5" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="19" r="1.6" fill="currentColor" stroke="none"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  columns: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 3v18"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  'eye-off': '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c6.5 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3.5 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/>',
  'volume-2': '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>',
  'volume-x': '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" x2="16" y1="9" y2="15"/><line x1="16" x2="22" y1="9" y2="15"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
  'chevron-up': '<path d="m18 15-6-6-6 6"/>',
  layout: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/>',
}

function svgIcon(key, cls = '') {
  const body = ICONS[key] || ICONS.globe
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`
}

function logoMark(size = 22) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <rect x="1" y="1" width="22" height="22" rx="6" fill="#F5F8FD" stroke="#CBD5E1" stroke-width="0.9"/>
    <rect x="4.5" y="4.5" width="15" height="15" rx="3.8" fill="#141B2D"/>
    <polygon points="12,7.3 7.3,12 12,12" fill="#4285F4"/>
    <polygon points="12,7.3 16.7,12 12,12" fill="#34D5EB"/>
    <polygon points="7.3,12 12,16.7 12,12" fill="#8B5CF6"/>
    <polygon points="16.7,12 12,16.7 12,12" fill="#EC6A7C"/>
    <path d="M11.1 9.8 L13.4 12 L11.1 14.2" stroke="#141B2D" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="14.2" y="15.8" width="2.8" height="1.05" rx="0.52" fill="#7CE8FF"/>
  </svg>`
}

function svcIco(s, cls = 'svc-ico') {
  return `<span class="${cls}" style="--c:${esc(s.color || 'var(--muted)')}">${svgIcon(s.iconKey || 'globe')}</span>`
}

const SERVICE_GROUPS = [
  { id: 'research', label: '思考与研究', short: '研究' },
  { id: 'build', label: '研发与构建', short: '研发' },
  { id: 'creative', label: '创意与设计', short: '创作' },
  { id: 'workspace', label: 'Workspace AI', short: '办公' },
]

const isGroupCollapsed = (gid) => (state.prefs?.collapsedGroups || []).includes(gid)

function toggleGroup(gid) {
  const list = state.prefs?.collapsedGroups || []
  const next = list.includes(gid) ? list.filter((g) => g !== gid) : [...list, gid]
  setPrefs({ collapsedGroups: next })
}

/* 搜索别名：拼音全拼/首字母/中文关键词/常见缩写（含已合并入口的检索兼容） */
const SEARCH_ALIASES = {
  gemini: ['gemini gem dh duihua deep research dr tasks gems 深度研究 定时 任务 角色 双子 live chat', 'gm'],
  notebooklm: ['nlm nbm bjb bijib 笔记本 notebooklm podcast boke 播客', 'nb'],
  aimode: ['ai mode search sousuo ss 搜索 检索 udm50 google search', 'am'],
  geminicli: ['geminicli gemini cli terminal shell agent 本地 终端 代理 代码 文件夹', 'gc'],
  aistudio: ['ais aistudio studio api playground prompt 调试', 'as'],
  colab: ['colab klb gpu notebook python 算力 内核', 'kl'],
  jules: ['jules jl github 代码代理 agent', 'jl'],
  firebasestudio: ['firebase fbs studio quanzhan 全栈 开发 idx', 'fb'],
  vertexai: ['vertex vx gcp cloud 企业 console', 'vx'],
  flow: ['flow veo shipin dianying whisk imagefx 电影 视频 混音 图像 生成', 'fl'],
  stitch: ['stitch st ui sheji 设计 原型 prototype design', 'st2'],
  labs: ['labs sy shiyan 实验 前沿', 'lb'],
  drive: ['drive pan yunpan 云盘 硬盘 yp 文件', 'dr2'],
  docs: ['docs wd wendang 文档 写作 dang', 'dc'],
  gmail: ['gmail yx youxiang 邮箱 邮件 润色', 'gm3'],
  sheets: ['sheets bg biaoge 表格 公式 excel', 'st'],
  slides: ['slides ppt hb huandeng 幻灯 演示', 'sl'],
  vids: ['vids sp2 shipin2 视频 策划', 'vd'],
  calendar: ['calendar rl rili 日程 日历 时间', 'cr'],
}

function fuzzyMatch(s, query) {
  const q = (query || '').trim().toLowerCase()
  if (!q) return true
  const aliases = SEARCH_ALIASES[s.id] || []
  const locName = svcName(s)
  const locDesc = svcDesc(s)
  const locFull = svcFullDesc(s)
  const inc = [s.name, s.desc, locName, locDesc, locFull, s.url, ...aliases]
  if (inc.some((v) => v && v.toLowerCase().includes(q))) return true
  const words = [s.name, locName, ...aliases].join(' ').toLowerCase().split(/\s+/)
  return words.some((w) => {
    if (w.length > q.length + 5) return false
    let i = 0
    for (const c of w) {
      if (c === q[i]) i++
      if (i === q.length) return true
    }
    return false
  })
}

/* ---------------- boot ---------------- */

init()

async function init() {
  const s = await hub.getState()
  Object.assign(state, {
    prefs: s.prefs,
    services: s.services,
    auth: s.auth,
    activeId: s.activeId,
    versions: s.versions,
    split: s.split || { id: null, ratio: 0.52 },
    accounts: s.accounts || [],
    activeAccountId: s.activeAccountId || 'default',
    shortcutStatus: s.shortcutStatus || { ok: true, error: null },
    prompts: s.prompts || [],
    workflowPresets: s.workflowPresets || [],
    loadedIds: new Set(s.loadedIds || []),
  })
  applyTheme()
  wireEvents()
  if (QUICK) {
    renderQuick()
    $('#q-input')?.focus()
  } else {
    initCliPanel({ hub, tr, esc, toast, platform: state.versions?.platform || 'darwin' })
    render()
    if (!state.auth && !state.activeId) showWelcome()
  }
  hub.on('auth-changed', (auth) => {
    state.prevAuth = state.auth
    state.auth = auth
    if (auth && !QUICK) hideWelcome()
    if (!QUICK) render()
    else renderQuick()
  })
  hub.on('auth-lost', () => {
    if (!QUICK) toast(tr('toast.authLost'))
  })
  hub.on('login-opened', () => {
    if (!QUICK) {
      hideWelcome()
      closeOverlay()
    }
  })
  hub.on('accounts-changed', async () => {
    if (!hub.getAccounts) return
    const { accounts, activeAccountId } = await hub.getAccounts()
    state.accounts = accounts
    state.activeAccountId = activeAccountId
    if (!QUICK) render()
    else renderQuick()
  })
  hub.on('active-nav', ({ id, canBack, canFwd, loading, url = '', title = '', zoom = 1 }) => {
    if (id !== state.activeId) return
    const changed = state.nav.canBack !== canBack || state.nav.canFwd !== canFwd
      || state.nav.loading !== loading || state.nav.url !== url
      || state.nav.title !== title || state.nav.zoom !== zoom
    state.nav = { canBack, canFwd, loading, url, title, zoom }
    if (changed && state.overlay !== 'palette') renderToolbarOnly()
  })
  hub.on('active-zoom', ({ id, zoom }) => {
    if (id !== state.activeId) return
    state.nav.zoom = zoom
    if (state.overlay !== 'palette') renderToolbarOnly()
  })
  hub.on('open-find', () => {
    if (!QUICK) openFind()
  })
  hub.on('find-result', ({ activeMatchOrdinal = 0, matches = 0 } = {}) => {
    state.find.active = activeMatchOrdinal
    state.find.total = matches
    updateFindCount()
  })
  hub.on('view-audio', ({ id, audible, muted }) => {
    state.audio[id] = { audible: !!audible, muted: !!muted }
    if (!QUICK) updateServiceAudioDom(id)
  })
  let dlTimer = null
  hub.on('download-event', (dl) => {
    if (QUICK || !dl) return
    clearTimeout(dlTimer)
    state.download = dl
    renderToolbarOnly()
    if (dl.state !== 'progressing') {
      dlTimer = setTimeout(() => {
        if (state.download?.id === dl.id) {
          state.download = null
          renderToolbarOnly()
        }
      }, 12000)
    }
  })
  hub.on('shortcut-status', (st) => {
    if (QUICK || !st) return
    state.shortcutStatus = st
    const errEl = $('#gsc-err')
    if (errEl) errEl.textContent = st.ok ? '' : (st.error || '')
  })
  hub.on('view-error', ({ id, cleared, code, desc, url }) => {
    if (cleared) delete state.errors[id]
    else state.errors[id] = { code, desc, url }
    if (!QUICK) render()
  })
  hub.on('split-changed', ({ id, ratio }) => {
    state.split = { id, ratio: ratio ?? state.split.ratio }
    if (id) state.activityIds.delete(id)
    if (!QUICK) render()
  })
  hub.on('active-changed', (id) => {
    state.activeId = id
    if (id) state.activityIds.delete(id)
    if (state.find.open) {
      state.find.active = 0
      state.find.total = 0
      const nextSvc = activeService()
      if (!id || nextSvc?.type === 'terminal') {
        closeFind()
      } else if (state.find.q) {
        hub.findQuery?.(state.find.q, { forward: true, findNext: false })
      }
    }
    if (!QUICK) {
      if (!id && !state.auth) showWelcome()
      else hideWelcome()
      render()
    }
  })
  hub.on('view-activity', ({ id }) => {
    if (!id || id === state.activeId || id === state.split.id) return
    state.activityIds.add(id)
    if (!QUICK) {
      const btn = document.querySelector(`[data-svc="${CSS.escape(id)}"]`)
      if (btn) btn.outerHTML = svcHtml(state.services.find((s) => s.id === id) || { id })
    }
  })
  hub.on('views-loaded', (ids) => {
    state.loadedIds = new Set(ids || [])
    if (!QUICK && state.overlay === 'settings') {
      const el = $('#bg-loaded-hint')
      if (el) el.textContent = tr('set.data.hibernateHint', { count: state.loadedIds.size })
    }
  })
  hub.on('view-loading', ({ id, loading }) => {
    if (loading) state.loadingIds.add(id)
    else state.loadingIds.delete(id)
    if (!QUICK) {
      for (const sk of document.querySelectorAll('.skeleton[data-sk-id]')) {
        sk.classList.toggle('show', state.loadingIds.has(sk.dataset.skId))
      }
      const row = document.querySelector(`[data-svc="${CSS.escape(id)}"]`)
      if (row) row.classList.toggle('loading', loading)
    }
  })
  hub.on('settings-changed', (snap) => {
    Object.assign(state, {
      prefs: snap.prefs,
      services: snap.services,
      activeId: snap.activeId,
      accounts: snap.accounts || state.accounts,
      activeAccountId: snap.activeAccountId || state.activeAccountId,
      split: snap.split || state.split,
      auth: snap.auth ?? state.auth,
      shortcutStatus: snap.shortcutStatus || state.shortcutStatus,
      prompts: snap.prompts || state.prompts,
      workflowPresets: snap.workflowPresets || state.workflowPresets,
      loadedIds: snap.loadedIds ? new Set(snap.loadedIds) : state.loadedIds,
    })
    applyTheme()
    if (QUICK) renderQuick()
    else render()
  })
  hub.on('toast', (msg) => {
    if (!QUICK && msg) toast(msg)
  })
  hub.on('open-settings', () => { if (!QUICK) openOverlay('settings') })
  hub.on('open-palette', () => { if (!QUICK) togglePalette() })
  hub.on('quick-reset', async () => {
    if (!QUICK) return
    state.q = ''
    state.quickSel = 0
    renderQuick()
    $('#q-input')?.focus()
    const s = await hub.getState()
    Object.assign(state, { prefs: s.prefs, services: s.services, auth: s.auth, activeId: s.activeId })
    applyTheme()
    renderQuickList()
  })
}

function applyTheme() {
  const theme = state.prefs?.theme || 'system'
  if (theme === 'system') delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = theme
  document.documentElement.dataset.sidebar = state.prefs?.sidebarMode === 'compact' ? 'compact' : 'cozy'
  document.documentElement.lang = L()
  syncCliTheme()
}

function groupOf(s) {
  return s.group || 'research'
}

function groupLabel(gid, short = false) {
  const g = SERVICE_GROUPS.find((x) => x.id === gid)
  return trGroup(L(), gid, short ? (g?.short || '') : (g?.label || gid), short)
}

function shortGroup(gid) {
  return groupLabel(gid, true)
}

/* ---------------- render: main shell ---------------- */

function captureFocusedField() {
  const el = document.activeElement
  if (!el || !$('#app')?.contains(el)) return null
  if (!/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return null
  let selector = null
  if (el.id) {
    selector = `#${CSS.escape(el.id)}`
  } else if (el.dataset?.id && el.classList.contains('f-name')) {
    selector = `.f-name[data-id="${CSS.escape(el.dataset.id)}"]`
  } else if (el.dataset?.id && el.classList.contains('f-url')) {
    selector = `.f-url[data-id="${CSS.escape(el.dataset.id)}"]`
  } else if (el.dataset?.acctId && el.classList.contains('f-acct-label')) {
    selector = `.f-acct-label[data-acct-id="${CSS.escape(el.dataset.acctId)}"]`
  } else if (el.dataset?.promptId && el.classList.contains('f-prompt-title')) {
    selector = `.f-prompt-title[data-prompt-id="${CSS.escape(el.dataset.promptId)}"]`
  } else if (el.dataset?.promptId && el.classList.contains('f-prompt-body')) {
    selector = `.f-prompt-body[data-prompt-id="${CSS.escape(el.dataset.promptId)}"]`
  }
  if (!selector) return null
  return {
    selector,
    value: el.value,
    selStart: typeof el.selectionStart === 'number' ? el.selectionStart : null,
    selEnd: typeof el.selectionEnd === 'number' ? el.selectionEnd : null,
  }
}

function restoreFocusedField(snap) {
  if (!snap) return
  const next = $(snap.selector)
  if (!next) return
  if (typeof snap.value === 'string' && next.value !== snap.value && next.id !== 'find-q') {
    next.value = snap.value
  }
  next.focus()
  if (snap.selStart !== null && typeof next.setSelectionRange === 'function') {
    try { next.setSelectionRange(snap.selStart, snap.selEnd ?? snap.selStart) } catch {}
  }
}

function paneSlotHtml(svc, slotStyle, slotRole) {
  if (!svc) return ''
  const err = state.errors[svc.id]
  const loading = state.loadingIds.has(svc.id)
  return `
  <div class="pane-slot ${err ? 'has-error' : ''}" data-pane-slot="${slotRole}" style="${slotStyle}">
    <div class="skeleton ${loading ? 'show' : ''}" data-sk-id="${esc(svc.id)}">
      <div class="spinner"></div>
      <div class="sk-hint">${esc(tr('sb.loadingHint', { name: svcName(svc) }))}</div>
    </div>
    ${errorCardHtmlFor(svc)}
  </div>`
}

function render() {
  clearTimeout(hoverTimer)
  hoverTimer = null
  hoverSvcId = null
  const focusedSnap = captureFocusedField()
  const svcScroll = $('#svc-list')?.scrollTop || 0
  const sheetScroll = $('.sheet-body')?.scrollTop || 0
  const compact = state.prefs?.sidebarMode === 'compact'
  document.documentElement.dataset.sidebar = compact ? 'compact' : 'cozy'
  const curAcc = activeAccount()
  const accTitle = curAcc
    ? `${accountDisplayName(curAcc)}${curAcc.email ? ` · ${curAcc.email}` : ''}`
    : tr('sb.authUnauthTitle')
  const primSvc = activeService()
  const splitSvc = state.split.id && state.split.id !== state.activeId
    ? state.services.find((s) => s.id === state.split.id)
    : null
  const pct = ((state.split.ratio ?? 0.52) * 100).toFixed(2)
  const primStyle = splitSvc ? `left:0;width:calc(${pct}% - 3px);` : 'left:0;right:0;'
  const splitStyle = splitSvc ? `left:calc(${pct}% + 3px);right:0;` : ''
  $('#app').innerHTML = `
  <div class="shell ${compact ? 'compact' : ''}">
    <aside class="sidebar ${compact ? 'compact' : ''} ${isDarwin() ? 'sb-mac' : ''}">
      <div class="brand"><div class="brand-mark">${logoMark(22)}</div><div class="brand-name">GemDeck</div></div>
      <button class="palette-open" id="palette-open" title="${esc(tr('sb.paletteTitle', { mod: modKey() }))}">
        ${svgIcon('search')}<span class="palette-open-label">${esc(tr('sb.palettePlaceholder'))}</span><kbd>K</kbd>
      </button>
      <nav class="svc-list" id="svc-list">${renderSidebarGroups()}</nav>
      <div class="side-footer">
        <button class="auth-chip ${state.auth ? 'on' : ''}" id="auth-chip" title="${state.auth ? esc(accTitle) : esc(tr('sb.authUnauthTitle'))}">
          ${accountAvatarHtml(curAcc, state.auth ? 'on' : '', 'data-acct="avatar"')}
          <span class="acct-text">
            <span class="acct-name">${state.auth ? esc(accountDisplayName(curAcc)) : esc(tr('sb.authClickLogin'))}</span>
            <span class="acct-status">${state.auth ? esc(curAcc?.email || tr('sb.authSubSignedIn')) : esc(tr('sb.authSubClick'))}</span>
          </span>
          <span class="acct-switch-ico">${svgIcon('chevron-down')}</span>
        </button>
        <button class="icon-btn" id="settings-open" title="${esc(tr('sb.settingsTitle', { mod: modKey() }))}">${svgIcon('sliders')}</button>
      </div>
      <div class="svc-hover-card" id="svc-hover-card" role="tooltip" aria-hidden="true"></div>
    </aside>
    <main class="stage ${state.find.open ? 'has-find' : ''}">
      ${toolbarHtml()}
      ${findBarHtml()}
      ${paneSlotHtml(primSvc, primStyle, 'primary')}
      ${splitSvc ? paneSlotHtml(splitSvc, splitStyle, 'split') : ''}
      <div class="split-preview" id="split-preview"></div>
      ${splitSvc
        ? `<div class="split-divider" id="split-divider" title="${esc(tr('sb.splitDragTitle'))}"></div>` : ''}
      ${welcomeHtml()}
      ${settingsHtml()}
      ${paletteHtml()}
    </main>
  </div>`
  const sl = $('#svc-list')
  if (sl) sl.scrollTop = svcScroll
  const sb = $('.sheet-body')
  if (sb) sb.scrollTop = sheetScroll
  positionDivider()
  if (state.find.open) {
    $('#findbar')?.classList.add('show')
    const fq = $('#find-q')
    if (fq && fq.value !== state.find.q) fq.value = state.find.q
    updateFindCount()
  }
  if (state.overlay === 'palette') {
    $('#palette')?.classList.add('show')
    renderPaletteList()
    $('#pal-q')?.focus()
  }
  if (state.overlay === 'settings') $('#settings')?.classList.add('show')
  if (welcomeOpen) $('#welcome')?.classList.add('show')
  restoreFocusedField(focusedSnap)
  renderCtxMenu()
  syncCliLocale(tr)
  syncCliLayer()
}

function audioBadgeHtml(id) {
  const aud = state.audio[id]
  if (!aud || (!aud.audible && !aud.muted)) return ''
  return `<span class="svc-audio ${aud.muted ? 'muted' : ''}" role="button" tabindex="0" data-mute="${esc(id)}" title="${esc(aud.muted ? tr('ipc.unmute') : tr('ipc.mute'))}">${svgIcon(aud.muted ? 'volume-x' : 'volume-2')}</span>`
}

function updateServiceAudioDom(id) {
  const btn = document.querySelector(`[data-svc="${CSS.escape(id)}"]`)
  if (!btn) return
  btn.outerHTML = svcHtml(state.services.find((s) => s.id === id) || { id })
}

function pinnedAccountFor(id) {
  const aid = state.prefs?.serviceAccounts?.[id]
  if (!aid) return null
  return state.accounts.find((a) => a.id === aid) || null
}

function svcHtml(s) {
  const loading = state.loadingIds.has(s.id)
  const isSplit = state.split.id && s.id === state.split.id && s.id !== state.activeId
  const hasAct = state.activityIds.has(s.id) && s.id !== state.activeId && !isSplit
  const pinAcc = pinnedAccountFor(s.id)
  const name = svcName(s)
  const desc = svcDesc(s)
  const fullDesc = svcFullDesc(s)
  const compact = state.prefs?.sidebarMode === 'compact'
  const compactTitle = compact ? ` title="${esc(fullDesc ? `${name} — ${fullDesc}` : name)}"` : ''
  const pinTitle = pinAcc ? tr('sb.pinnedAccount', { name: accountDisplayName(pinAcc) }) : ''
  return `<button class="svc ${s.id === state.activeId ? 'active' : ''} ${loading ? 'loading' : ''} ${isSplit ? 'in-split' : ''}" data-svc="${esc(s.id)}"${compactTitle}>
    ${svcIco(s)}
    <span class="svc-text">
      <span class="svc-name">${esc(name)}</span>
      <span class="svc-desc">${esc(desc)}</span>
    </span>
    ${hasAct ? `<span class="svc-activity-dot" title="${esc(tr('sb.activityDot'))}"></span>` : ''}
    ${pinAcc
      ? (isSafeAvatarDataUrl(pinAcc.avatarDataUrl)
          ? `<span class="svc-acct-pin has-img" title="${esc(pinTitle)}${pinAcc.email ? ` (${esc(pinAcc.email)})` : ''}"><img src="${pinAcc.avatarDataUrl}" alt=""></span>`
          : `<span class="svc-acct-pin" title="${esc(pinTitle)}">${esc(accountInitial(pinAcc))}</span>`)
      : ''}
    ${audioBadgeHtml(s.id)}
    ${isSplit ? `<span class="svc-split-badge" title="${esc(tr('sb.splitBadgeTitle'))}">${esc(tr('sb.splitBadge'))}</span>` : ''}
    <span class="svc-load"><span class="mini-spin"></span></span>
  </button>`
}

function renderSidebarGroups() {
  const visible = state.services.filter((s) => !s.hidden)
  return SERVICE_GROUPS.map((g) => {
    const items = visible.filter((s) => groupOf(s) === g.id)
    if (!items.length) return ''
    const collapsed = isGroupCollapsed(g.id)
    const label = groupLabel(g.id)
    const action = collapsed ? tr('sb.expand') : tr('sb.collapse')
    return `
    <div class="svc-group">
      <button class="svc-group-head ${collapsed ? 'collapsed' : ''}" data-group="${esc(g.id)}" title="${esc(tr('sb.groupToggleTitle', { label, action }))}">
        <span class="g-fold">${svgIcon('chevron-down', 'g-fold-ico')}</span>
        <span class="g-label">${esc(label)}</span>
        <span class="g-count">${items.length}</span>
      </button>
      <div class="svc-group-body">${items.map(svcHtml).join('')}</div>
    </div>`
  }).join('')
}

function activeServiceName() {
  const s = state.services.find((x) => x.id === state.activeId)
  return s ? svcName(s) : ''
}

function activeService() {
  return state.services.find((s) => s.id === state.activeId) || null
}

const isDarwin = () => state.versions?.platform === 'darwin'
const modKey = () => (isDarwin() ? '⌘' : 'Ctrl+')

const sidebarW = () => (state.prefs?.sidebarMode === 'compact' ? 80 : 224)

function syncCliLayer() {
  if (QUICK) return
  const isActiveCli = state.activeId === 'geminicli'
  const isSplitCli = !!(state.split.id && state.split.id === 'geminicli' && state.split.id !== state.activeId)
  if ((!isActiveCli && !isSplitCli) || state.overlay || welcomeOpen) {
    layoutCliPanel({ visible: false })
    return
  }
  const sw = sidebarW()
  const avail = Math.max(0, window.innerWidth - sw)
  const top = 44 + (state.find.open ? 40 : 0)
  const height = Math.max(0, window.innerHeight - top)
  const splitActive = !!(state.split.id && state.split.id !== state.activeId)
  const r = state.split.ratio ?? 0.52
  if (isSplitCli) {
    layoutCliPanel({
      visible: true,
      left: Math.round(sw + avail * r + 3),
      top,
      width: Math.max(0, Math.round(avail * (1 - r) - 3)),
      height,
      focus: false,
    })
  } else {
    layoutCliPanel({
      visible: true,
      left: sw,
      top,
      width: splitActive ? Math.max(0, Math.round(avail * r - 3)) : avail,
      height,
      focus: true,
    })
  }
}

function positionDivider() {
  const d = $('#split-divider')
  if (d) {
    const sw = sidebarW()
    const avail = Math.max(0, window.innerWidth - sw)
    d.style.left = `${Math.round(avail * state.split.ratio - 3)}px`
    const pct = ((state.split.ratio ?? 0.52) * 100).toFixed(2)
    const prim = $('[data-pane-slot="primary"]')
    const sec = $('[data-pane-slot="split"]')
    if (prim) prim.style.width = `calc(${pct}% - 3px)`
    if (sec) sec.style.left = `calc(${pct}% + 3px)`
  }
  syncCliLayer()
}

function formatPageSubtitle(svc, nav) {
  if (!svc || !nav) return ''
  const title = (nav.title || '').trim()
  const sLabel = svcName(svc)
  if (title && title.toLowerCase() !== svc.name.toLowerCase() && title.toLowerCase() !== sLabel.toLowerCase() && title !== 'Google') return title
  if (nav.url) {
    try {
      const u = new URL(nav.url)
      if (u.pathname && u.pathname !== '/' && u.pathname !== '/app') {
        return u.pathname.replace(/\/$/, '')
      }
    } catch {}
  }
  return ''
}

function downloadPillHtml() {
  const dl = state.download
  if (!dl) return ''
  if (dl.state === 'progressing') {
    const pct = dl.totalBytes > 0 ? `${Math.min(100, Math.round((dl.receivedBytes / dl.totalBytes) * 100))}%` : tr('tb.downloadProgress')
    return `<button class="tb-pill" data-tb="download" title="${esc(tr('tb.downloadTitleProgress', { filename: dl.filename }))}">${svgIcon('download')}<span>${esc(pct)}</span></button>`
  }
  if (dl.state === 'completed') {
    return `<button class="tb-pill done" data-tb="download" title="${esc(tr('tb.downloadTitleDone', { filename: dl.filename }))}">${svgIcon('download')}<span>${esc(tr('tb.downloadDone'))}</span></button>`
  }
  return ''
}

/* ---------------- toolbar ---------------- */

function toolbarHtml() {
  const svc = activeService()
  const isTerm = svc?.type === 'terminal'
  const splitSvc = state.split.id && state.split.id !== state.activeId
    ? state.services.find((s) => s.id === state.split.id)
    : null
  const n = state.nav
  const m = modKey()
  const sub = isTerm ? '' : formatPageSubtitle(svc, n)
  const zoomPct = Math.round((n.zoom || 1) * 100)
  return `
  <div class="toolbar" id="toolbar">
    <div class="tb-group">
      <button class="tb-btn" data-tb="sidebar" title="${esc(tr('tb.sidebarToggle', { mod: m }))}">${svgIcon('panel-left')}</button>
      <button class="tb-btn" data-nav="back" title="${esc(tr('tb.back', { mod: m }))}" ${(!svc || isTerm || !n.canBack) ? 'disabled' : ''}>${svgIcon('arrow-left')}</button>
      <button class="tb-btn" data-nav="forward" title="${esc(tr('tb.forward', { mod: m }))}" ${(!svc || isTerm || !n.canFwd) ? 'disabled' : ''}>${svgIcon('arrow-right')}</button>
      <button class="tb-btn" data-nav="reload" title="${esc(tr('tb.reload', { mod: m }))}" ${!svc ? 'disabled' : ''}>${svgIcon('refresh-cw')}</button>
    </div>
    <div class="tb-title" title="${esc(isTerm ? svcName(svc) : (n.url || svc?.url || ''))}">
      ${svc ? svcIco(svc) : ''}
      <span class="tb-name">${svc ? esc(svcName(svc)) : 'GemDeck'}</span>
      ${sub ? `<span class="tb-sub">· ${esc(sub)}</span>` : ''}
      ${splitSvc ? `<span class="tb-split-sep">│</span><span class="tb-split-name" title="${esc(tr('tb.rightPane'))}">${esc(svcName(splitSvc))}</span>` : ''}
      <span class="tb-loading ${(!isTerm && n.loading) ? 'show' : ''}"><span class="mini-spin"></span>${esc(tr('common.loading'))}</span>
    </div>
    <div class="tb-group">
      ${downloadPillHtml()}
      ${zoomPct !== 100 ? `<button class="tb-pill" data-tb="zoom-reset" title="${esc(tr('tb.zoomReset', { mod: m }))}">${zoomPct}%</button>` : ''}
      <button class="tb-btn ${splitSvc ? 'on' : ''}" data-tb="split" title="${esc(splitSvc ? tr('tb.splitActive', { name: svcName(splitSvc) }) : tr('tb.splitOpen'))}">${svgIcon('columns')}</button>
      <button class="tb-btn" data-tb="copy" title="${esc(tr('tb.copyLink'))}" ${(!svc || isTerm) ? 'disabled' : ''}>${svgIcon('copy')}</button>
      <button class="tb-btn" data-tb="standalone" title="${esc(tr('tb.standalone'))}" ${(!svc || isTerm) ? 'disabled' : ''}>${svgIcon('window')}</button>
      <button class="tb-btn more" data-tb="more" title="${esc(tr('tb.more'))}">${svgIcon('more')}</button>
    </div>
  </div>`
}

function findBarHtml() {
  return `
  <div class="findbar ${state.find.open ? 'show' : ''}" id="findbar">
    <span class="find-ico">${svgIcon('search')}</span>
    <input id="find-q" value="${esc(state.find.q)}" placeholder="${esc(tr('find.inputPlaceholder', { mod: modKey() }))}" autocomplete="off" spellcheck="false">
    <span class="find-count" id="find-count"></span>
    <button class="tb-btn" data-find="prev" title="${esc(tr('find.prev'))}">${svgIcon('chevron-up')}</button>
    <button class="tb-btn" data-find="next" title="${esc(tr('find.next'))}">${svgIcon('chevron-down')}</button>
    <button class="tb-btn" data-find="close" title="${esc(tr('find.close'))}">${svgIcon('x')}</button>
  </div>`
}

function updateFindCount() {
  const el = $('#find-count')
  if (!el) return
  el.textContent = state.find.q ? `${state.find.active} / ${state.find.total}` : ''
}

function openFind() {
  if (!state.activeId || activeService()?.type === 'terminal') return
  state.find.open = true
  hub.setFindOpen?.(true)
  $('.stage')?.classList.add('has-find')
  $('#findbar')?.classList.add('show')
  syncCliLayer()
  const inp = $('#find-q')
  if (inp) {
    inp.focus()
    inp.select()
    if (inp.value) hub.findQuery?.(inp.value, { forward: true, findNext: false })
  }
}

function closeFind() {
  if (!state.find.open) return
  state.find.open = false
  state.find.active = 0
  state.find.total = 0
  hub.setFindOpen?.(false)
  $('.stage')?.classList.remove('has-find')
  $('#findbar')?.classList.remove('show')
  updateFindCount()
  syncCliLayer()
}

function renderToolbarOnly() {
  const el = $('#toolbar')
  if (el) el.outerHTML = toolbarHtml()
}

function errorCardHtmlFor(svc) {
  if (!svc || !state.errors[svc.id]) return ''
  const err = state.errors[svc.id]
  const text = trErrCode(L(), err.code) || tr('err.unknownNetwork')
  const sid = esc(svc.id)
  return `
  <div class="overlay show">
    <div class="error-card">
      <div class="error-ico">${svgIcon('wifi-off')}</div>
      <h2>${esc(tr('err.loadFailed', { name: svcName(svc) }))}</h2>
      <div class="err-desc">${esc(text)}</div>
      <div class="err-code">${esc(err.desc || '')} (${err.code})</div>
      <div class="error-actions">
        <button class="btn-primary" data-err="retry" data-err-id="${sid}">${svgIcon('refresh-cw')}${esc(tr('err.retryBtn'))}</button>
        <button class="btn-ghost" data-err="hard" data-err-id="${sid}">${esc(tr('err.hardBtn'))}</button>
        <button class="btn-ghost" data-err="proxy" data-err-id="${sid}">${esc(tr('err.proxyBtn'))}</button>
        <button class="btn-ghost" data-err="external" data-err-id="${sid}">${esc(tr('err.externalBtn'))}</button>
      </div>
      <div class="error-hint">${esc(tr('err.hint'))}</div>
    </div>
  </div>`
}

function welcomeHtml() {
  const names = state.services.filter((s) => !s.hidden).slice(0, 9)
    .map((s) => `<span>${esc(svcName(s))}</span>`).join('')
  return `
  <div class="overlay welcome" id="welcome">
    <div class="welcome-card">
      <div class="welcome-star">${logoMark(72)}</div>
      <h1>GemDeck</h1>
      <div class="sub">${tr('welcome.subHtml')}</div>
      <div class="services-hint">${names}</div>
      <button class="btn-primary" id="welcome-login">${svgIcon('key')}${esc(tr('welcome.loginBtn'))}</button>
      <div class="welcome-note">${esc(tr('welcome.note'))}</div>
    </div>
  </div>`
}

function settingsRowHtml(s) {
  const grp = groupOf(s)
  const grpItems = state.services.filter((x) => groupOf(x) === grp)
  const gi = grpItems.findIndex((x) => x.id === s.id)
  const isTerm = s.type === 'terminal'
  return `
  <div class="svc-row ${s.hidden ? 'off' : ''}" data-row="${esc(s.id)}">
    ${svcIco(s)}
    <div class="row-main">
      <input class="f-name" data-id="${esc(s.id)}" value="${esc(svcName(s))}" placeholder="${esc(tr('set.svcNamePh'))}">
      <input class="f-url" data-id="${esc(s.id)}" value="${esc(s.url)}" placeholder="https://…" ${isTerm ? 'readonly' : ''}>
    </div>
    <span class="row-tag">${esc(shortGroup(grp))}</span>
    <div class="row-ops">
      <button class="op-btn" data-op="up" data-id="${esc(s.id)}" title="${esc(tr('set.svc.moveUpTitle'))}" ${gi <= 0 ? 'disabled' : ''}>↑</button>
      <button class="op-btn" data-op="down" data-id="${esc(s.id)}" title="${esc(tr('set.svc.moveDownTitle'))}" ${gi >= grpItems.length - 1 ? 'disabled' : ''}>↓</button>
      <button class="op-btn" data-op="hide" data-id="${esc(s.id)}" title="${esc(s.hidden ? tr('set.svc.show') : tr('set.svc.hide'))}">${svgIcon(s.hidden ? 'eye-off' : 'eye')}</button>
      ${isTerm ? '' : `<button class="op-btn" data-op="win" data-id="${esc(s.id)}" title="${esc(tr('ipc.openStandalone'))}">${svgIcon('window')}</button>`}
      <button class="op-btn del" data-op="del" data-id="${esc(s.id)}" title="${esc(tr('common.delete'))}">×</button>
    </div>
  </div>`
}

function settingsServicesHtml() {
  return SERVICE_GROUPS.map((g) => {
    const items = state.services.filter((s) => groupOf(s) === g.id)
    if (!items.length) return ''
    return `
    <div class="svc-group-block">
      <div class="row-group-head">
        <span class="rg-label">${esc(groupLabel(g.id))}</span>
        <span class="rg-count">${items.length}</span>
        <button class="op-btn" data-act="add-in" data-group="${g.id}" title="${esc(tr('set.svcAddInGroup'))}">＋</button>
      </div>
      ${items.map(settingsRowHtml).join('')}
    </div>`
  }).join('')
}

function proxyTestHtml() {
  const pt = state.proxyTest
  if (!pt) return ''
  if (pt.testing) return `<div class="proxy-test-res">${esc(tr('set.net.testingBody'))}</div>`
  const fmt = (name, r) => `${name} ${r?.ok ? tr('set.net.reachOk', { ms: r.ms }) : tr('set.net.reachFail', { err: r?.error || r?.status || tr('set.net.timeout') })}`
  return `<div class="proxy-test-res ${pt.ok ? 'ok' : 'err'}">${esc(fmt('Gemini', pt.gemini))} · ${esc(fmt('Labs', pt.labs))}</div>`
}

function promptRowHtml(p) {
  return `
  <div class="svc-row prompt-row" data-prompt-row="${esc(p.id)}">
    <div class="row-main">
      <input class="f-prompt-title" data-prompt-id="${esc(p.id)}" value="${esc(p.title)}" placeholder="${esc(tr('set.pmt.titlePh'))}">
      <textarea class="f-prompt-body" data-prompt-id="${esc(p.id)}" rows="2" placeholder="${esc(tr('set.pmt.bodyPh'))}">${esc(p.body)}</textarea>
    </div>
    <div class="row-ops">
      <button class="op-btn del" data-prompt-del="${esc(p.id)}" title="${esc(tr('set.pmt.delTitle'))}">×</button>
    </div>
  </div>`
}

function settingsHtml() {
  const p = state.prefs
  const proxy = p.proxy || { mode: 'system', rules: '' }
  return `
  <div class="overlay dim" id="settings">
    <div class="sheet">
      <header><h2>${esc(tr('set.title'))}</h2><button class="x" data-close="settings">×</button></header>
      <div class="sheet-body">
        <section>
          <h3>${esc(tr('set.servicesTitle', { count: state.services.length }))}</h3>
          <div class="svc-rows" id="svc-rows">${settingsServicesHtml()}</div>
          <div class="row-actions">
            <button class="btn-ghost" data-act="reset">${esc(tr('set.svcResetBtn'))}</button>
          </div>
        </section>
        <section>
          <h3>${esc(tr('set.app.heading'))}</h3>
          <div class="pref-row">
            <div class="pref-label">${esc(tr('set.app.lang'))}
              <div class="pref-hint">${esc(tr('set.app.langHint'))}</div>
            </div>
            <select class="pref-select" id="sel-lang" aria-label="${esc(tr('set.app.lang'))}">
              ${SUPPORTED_LANGS.map((opt) => `<option value="${opt.id}" ${L() === opt.id ? 'selected' : ''}>${esc(opt.label)}</option>`).join('')}
            </select>
          </div>
          <div class="pref-row">
            <div class="pref-label">${esc(tr('set.app.theme'))}
              <div class="pref-hint">${esc(tr('set.app.themeHint'))}</div>
            </div>
            <div class="seg" id="seg-theme">
              <button data-theme="system" class="${p.theme === 'system' ? 'on' : ''}">${esc(tr('set.app.themeSystem'))}</button>
              <button data-theme="light" class="${p.theme === 'light' ? 'on' : ''}">${esc(tr('set.app.themeLight'))}</button>
              <button data-theme="dark" class="${p.theme === 'dark' ? 'on' : ''}">${esc(tr('set.app.themeDark'))}</button>
            </div>
          </div>
          <div class="pref-row">
            <div class="pref-label">${esc(tr('set.app.sidebar'))}
              <div class="pref-hint">${esc(tr('set.app.sidebarHint'))}</div>
            </div>
            <div class="seg" id="seg-sidebar">
              <button data-sb="cozy" class="${p.sidebarMode !== 'compact' ? 'on' : ''}">${esc(tr('set.app.sidebarCozy'))}</button>
              <button data-sb="compact" class="${p.sidebarMode === 'compact' ? 'on' : ''}">${esc(tr('set.app.sidebarCompact'))}</button>
            </div>
          </div>
        </section>
        <section>
          <h3>${esc(tr('set.beh.heading'))}</h3>
          <div class="pref-row">
            <div class="pref-label">${esc(tr('set.beh.tray'))}
              <div class="pref-hint">${esc(tr('set.beh.trayHint'))}</div>
            </div>
            <button class="toggle ${p.closeToTray ? 'on' : ''}" data-pref="closeToTray"></button>
          </div>
          <div class="pref-row">
            <div class="pref-label">${esc(tr('set.beh.restore'))}</div>
            <button class="toggle ${p.restoreSession ? 'on' : ''}" data-pref="restoreSession"></button>
          </div>
          <div class="pref-row">
            <div class="pref-label">${esc(tr('set.beh.shortcut'))}
              <div class="pref-hint">${esc(tr('set.beh.shortcutHint'))}</div>
              <div class="pref-err" id="gsc-err">${state.shortcutStatus && !state.shortcutStatus.ok ? esc(state.shortcutStatus.error) : ''}</div>
            </div>
            <button class="shortcut-rec ${state.recordingShortcut ? 'recording' : ''}" id="gsc-rec" title="${esc(tr('set.beh.shortcutTitle'))}">
              ${state.recordingShortcut ? esc(tr('set.beh.shortcutRecording')) : esc(p.globalShortcut || tr('set.beh.shortcutEmpty'))}
            </button>
          </div>
        </section>
        <section>
          <h3>${esc(tr('set.acct.sectionTitle', { count: state.accounts.length }))}</h3>
          <div class="svc-rows acct-rows">
            ${state.accounts.map((a) => {
              const isCur = a.id === state.activeAccountId
              const isOn = isCur ? state.auth : (a.signedIn || !!a.email)
              const metaParts = [a.email || tr('set.acct.notLoggedHint')]
              if (a.gaiaId) metaParts.push(`ID:${a.gaiaId.slice(-6)}`)
              if (a.authuser > 0) metaParts.push(`u/${a.authuser}`)
              return `
            <div class="svc-row ${isCur ? 'is-cur' : ''}" data-acct-row="${esc(a.id)}">
              ${accountAvatarHtml(a, isOn ? 'on' : '')}
              <div class="row-main">
                <div class="acct-head-line">
                  <span class="acct-real-name">${esc(accountDisplayName(a))}</span>
                  <span class="acct-sync-tag ${isOn ? 'ok' : ''}">${esc(isOn ? tr('set.acct.syncedTag') : tr('set.acct.signedOutTag'))}</span>
                </div>
                <input class="f-acct-label" data-acct-id="${esc(a.id)}" value="${esc(a.label || '')}" placeholder="${esc(a.name ? tr('set.acct.labelPhWithName', { name: a.name }) : tr('set.acct.labelPhCustom'))}">
                <span class="f-acct-email">${esc(metaParts.join(' · '))}</span>
              </div>
              <span class="row-tag">${isCur ? esc(tr('set.acct.currentBadge')) : `<button class="btn-mini" data-acct-switch="${esc(a.id)}">${esc(tr('set.acct.switchBtn'))}</button>`}</span>
              <div class="row-ops">
                ${a.id === 'default' ? '' : `<button class="op-btn del" data-acct-op="del" data-acct-id="${esc(a.id)}" title="${esc(tr('set.acct.deleteTitle'))}">×</button>`}
              </div>
            </div>`
            }).join('')}
          </div>
          <div class="row-actions">
            <button class="btn-ghost" data-act="sync-accounts">${esc(tr('set.acct.syncBtnShort'))}</button>
            <button class="btn-ghost" data-act="add-account">${esc(tr('set.acct.addBtnShort'))}</button>
          </div>
        </section>
        <section>
          <h3>${esc(tr('set.net.heading'))}</h3>
          <div class="pref-row">
            <div class="pref-label">${esc(tr('set.net.mode'))}
              <div class="pref-hint">${esc(tr('set.net.modeHintNew'))}</div>
            </div>
            <div class="seg" id="seg-proxy">
              <button data-proxy-mode="system" class="${proxy.mode === 'system' ? 'on' : ''}">${esc(tr('set.net.modeSystem'))}</button>
              <button data-proxy-mode="direct" class="${proxy.mode === 'direct' ? 'on' : ''}">${esc(tr('set.net.modeDirect'))}</button>
              <button data-proxy-mode="custom" class="${proxy.mode === 'custom' ? 'on' : ''}">${esc(tr('set.net.modeFixed'))}</button>
            </div>
          </div>
          ${proxy.mode === 'custom'
            ? `<div class="pref-row">
                <div class="pref-label">${esc(tr('set.net.rulesTitle'))}
                  <div class="pref-hint">${esc(tr('set.net.rulesHintNew'))}</div>
                </div>
                <input class="proxy-input" id="proxy-rules" value="${esc(proxy.rules || '')}" placeholder="http://127.0.0.1:7890">
              </div>`
            : ''}
          <div class="pref-row">
            <div class="pref-label">${esc(tr('set.net.diagTitle'))}
              <div class="pref-hint">${esc(tr('set.net.diagHint'))}</div>
              ${proxyTestHtml()}
            </div>
            <button class="btn-ghost" data-act="test-proxy" ${state.proxyTest?.testing ? 'disabled' : ''}>${esc(state.proxyTest?.testing ? tr('set.net.testing') : tr('set.net.testBtn'))}</button>
          </div>
        </section>
        <section>
          <h3>${esc(tr('set.pmt.sectionTitle', { count: state.prompts.length }))}</h3>
          <div class="svc-rows" id="prompt-rows">
            ${state.prompts.map(promptRowHtml).join('')}
          </div>
          <div class="row-actions">
            <button class="btn-ghost" data-act="add-prompt">${esc(tr('set.pmt.addBtnNew'))}</button>
          </div>
        </section>
        <section>
          <h3>${esc(tr('set.data.heading'))}</h3>
          <div class="pref-row">
            <div class="pref-label">${esc(tr('set.data.hibernateTitle'))}
              <div class="pref-hint" id="bg-loaded-hint">${esc(tr('set.data.hibernateHint', { count: state.loadedIds.size }))}</div>
            </div>
            <button class="btn-ghost" data-act="hibernate-bg">${esc(tr('set.data.hibernateBtn'))}</button>
          </div>
          <div class="pref-row">
            <div class="pref-label">${esc(tr('set.data.clearTitle'))}
              <div class="pref-hint">${esc(tr('set.data.clearHint'))}</div>
            </div>
            <button class="btn-ghost ${state.confirmClear ? 'danger' : ''}" data-act="clear">${esc(state.confirmClear ? tr('set.data.clearConfirmBtn') : tr('set.data.clearBtn'))}</button>
          </div>
        </section>
        <section>
          <h3>${esc(tr('set.about.heading'))}</h3>
          <div class="about-block">
            GemDeck <code>${esc(state.versions?.app || '')}</code> · Electron <code>${esc(state.versions?.electron || '')}</code> · Chromium <code>${esc(state.versions?.chrome || '')}</code><br>
            ${esc(tr('set.about.line2'))}<br>
            ${esc(tr('set.about.line3'))}
          </div>
        </section>
      </div>
    </div>
  </div>`
}

function paletteHtml() {
  return `
  <div class="overlay dim" id="palette">
    <div class="pal-card">
      <div class="pal-row">
        <span class="pal-ico">${svgIcon('search')}</span>
        <input id="pal-q" value="${esc(state.paletteQ)}" placeholder="${esc(tr('pal.inputPh'))}" autocomplete="off" spellcheck="false">
        <kbd>esc</kbd>
      </div>
      <div class="pal-list" id="pal-list"></div>
      <div class="pal-foot">
        <span>${esc(tr('pal.footOpen'))}</span><span>${esc(tr('pal.footWindow'))}</span><span>${esc(tr('pal.footNav'))}</span>
      </div>
    </div>
  </div>`
}

/* ---------------- render: quick launcher ---------------- */

function renderQuick() {
  $('#app').innerHTML = `
  <div class="quick">
    <div class="quick-row">
      <span class="pal-ico">${svgIcon('search')}</span>
      <input id="q-input" placeholder="${esc(tr('quick.inputPh'))}" autocomplete="off" spellcheck="false">
    </div>
    <div class="quick-list" id="q-list"></div>
    <div class="quick-foot"><span>${esc(tr('quick.footOpen'))}</span><span>${esc(tr('quick.footWin'))}</span><span>${esc(tr('quick.footClose'))}</span></div>
  </div>`
  renderQuickList()
}

function quickMatches() {
  return state.services.filter((s) => !s.hidden && fuzzyMatch(s, state.q))
}

function quickItems() {
  const items = []
  if (!state.auth) {
    items.push({ kind: 'cmd', id: 'login', ico: 'key', name: tr('quick.loginName'), desc: tr('quick.loginDesc'), extraCls: 'quick-login' })
  }
  if (state.activeId) {
    items.push({ kind: 'cmd', id: 'refresh', ico: 'refresh-cw', name: tr('quick.refreshName'), desc: activeServiceName() })
  }
  for (const s of quickMatches()) {
    items.push({ kind: 'svc', s })
  }
  return items
}

function runQuickItem(item, shift) {
  if (!item) return
  if (item.kind === 'cmd') {
    if (item.id === 'login') { hub.login(state.activeId); hub.quickHide() }
    else if (item.id === 'refresh') { hub.serviceAction(state.activeId, 'reload'); hub.quickHide() }
    return
  }
  hub.quickSelect(item.s.id, shift)
}

function renderQuickList() {
  const items = quickItems()
  if (state.quickSel >= items.length) state.quickSel = Math.max(0, items.length - 1)
  if (state.quickSel < 0) state.quickSel = 0
  const root = $('#q-list')
  if (!root) return
  root.innerHTML = items.length
    ? items.map((it, i) => {
        const sel = i === state.quickSel ? 'sel' : ''
        if (it.kind === 'cmd') {
          return `<button class="pal-item ${it.extraCls || ''} ${sel}" data-quick-idx="${i}">
            <span class="cmd-ico">${svgIcon(it.ico)}</span>
            <span class="svc-text">
              <span class="pal-item-name">${esc(it.name)}</span>
              <span class="pal-item-desc">${esc(it.desc || '')}</span>
            </span>
          </button>`
        }
        return `<button class="pal-item ${sel}" data-quick-idx="${i}">
          ${svcIco(it.s)}
          <span class="svc-text">
            <span class="pal-item-name">${esc(svcName(it.s))}</span>
            <span class="pal-item-desc">${esc(svcFullDesc(it.s) || it.s.url)}</span>
          </span>
        </button>`
      }).join('')
    : `<div class="pal-empty">${esc(tr('quick.empty'))}</div>`
  const h = 56 + Math.min(Math.max(items.length, 1), 8) * 46 + 34
  hub.quickSize(h)
}

/* ---------------- palette logic ---------------- */

const PALETTE_COMMANDS = [
  { id: 'login', ico: 'key', labelKey: 'pal.c.login', hintKey: 'pal.c.loginHint' },
  { id: 'gemini-tasks', ico: 'calendar-clock', labelKey: 'pal.c.tasks', hintKey: 'pal.c.tasksHint' },
  { id: 'gemini-gems', ico: 'gem', labelKey: 'pal.c.gems', hintKey: 'pal.c.gemsHint' },
  { id: 'find', ico: 'search', labelKey: 'pal.c.find', hint: () => `${modKey()}F` },
  { id: 'split', ico: 'columns', labelKey: 'pal.c.split', hintKey: 'pal.c.splitHint' },
  { id: 'refresh', ico: 'refresh-cw', labelKey: 'pal.c.refresh', hint: () => `${modKey()}R` },
  { id: 'hard-refresh', ico: 'rotate-cw', labelKey: 'pal.c.hardRefresh', hint: () => `⇧${modKey()}R` },
  { id: 'back', ico: 'arrow-left', labelKey: 'pal.c.back', hint: () => `${modKey()}[` },
  { id: 'forward', ico: 'arrow-right', labelKey: 'pal.c.forward', hint: () => `${modKey()}]` },
  { id: 'zoom-in', ico: 'search', labelKey: 'pal.c.zoomIn', hint: () => `${modKey()}+` },
  { id: 'zoom-out', ico: 'search', labelKey: 'pal.c.zoomOut', hint: () => `${modKey()}-` },
  { id: 'zoom-reset', ico: 'rotate-cw', labelKey: 'pal.c.zoomReset', hint: () => `${modKey()}0` },
  { id: 'copy', ico: 'copy', labelKey: 'pal.c.copy' },
  { id: 'external', ico: 'external-link', labelKey: 'pal.c.external' },
  { id: 'standalone', ico: 'window', labelKey: 'pal.c.standalone' },
  { id: 'settings', ico: 'sliders', labelKey: 'pal.c.settings', hint: () => `${modKey()},` },
  { id: 'sidebar', ico: 'panel-left', labelKey: 'pal.c.sidebar', hint: () => `${modKey()}\\` },
  { id: 'hibernate-bg', ico: 'power', labelKey: 'pal.c.hibernateBg', hintKey: 'pal.c.hibernateBgHint' },
  { id: 'theme', ico: 'moon', labelKey: 'pal.c.theme' },
  { id: 'quit', ico: 'power', labelKey: 'pal.c.quit' },
]

const cmdLabel = (c) => tr(c.labelKey)
const cmdHint = (c) => (typeof c.hint === 'function' ? c.hint() : (c.hintKey ? tr(c.hintKey) : (c.hint || '')))

function paletteItems() {
  const raw = state.paletteQ.trim()
  const q = raw.toLowerCase()
  if (raw.startsWith('/')) {
    const pq = raw.slice(1).trim().toLowerCase()
    return (state.prompts || [])
      .filter((p) => !pq || p.title.toLowerCase().includes(pq) || p.body.toLowerCase().includes(pq))
      .map((p) => ({ kind: 'prompt', p }))
  }
  const svc = state.services
    .filter((s) => !s.hidden && fuzzyMatch(s, q))
    .map((s) => ({ kind: 'svc', s }))
  const wfs = (state.workflowPresets || [])
    .map((w) => trWorkflow(L(), w))
    .filter((w) => !q || `${w.name} ${w.desc} workflow 工作流`.toLowerCase().includes(q))
    .map((w) => ({ kind: 'wf', w }))
  const prompts = q
    ? (state.prompts || [])
        .filter((p) => `${p.title} ${p.body} prompt 片段`.toLowerCase().includes(q))
        .map((p) => ({ kind: 'prompt', p }))
    : []
  const cmds = PALETTE_COMMANDS
    .filter((c) => !q || [cmdLabel(c), cmdHint(c)].some((v) => v && v.toLowerCase().includes(q)))
    .map((c) => ({ kind: 'cmd', c }))
  return [...svc, ...wfs, ...prompts, ...cmds]
}

function renderPaletteList() {
  const items = paletteItems()
  if (state.paletteSel >= items.length) state.paletteSel = Math.max(0, items.length - 1)
  const root = $('#pal-list')
  if (!root) return
  root.innerHTML = items.length
    ? items.map((it, i) => {
        if (it.kind === 'svc') {
          return `<button class="pal-item ${i === state.paletteSel ? 'sel' : ''}" data-pal="${i}">
            ${svcIco(it.s)}
            <span class="svc-text">
              <span class="pal-item-name">${esc(svcName(it.s))}</span>
              <span class="pal-item-desc">${esc(svcFullDesc(it.s))}</span>
            </span>
          </button>`
        }
        if (it.kind === 'wf') {
          return `<button class="pal-item ${i === state.paletteSel ? 'sel' : ''}" data-pal="${i}">
            <span class="cmd-ico">${svgIcon('columns')}</span>
            <span class="svc-text">
              <span class="pal-item-name">${esc(it.w.name)}</span>
              <span class="pal-item-desc">${esc(it.w.desc)}</span>
            </span>
            <span class="pal-tag">${esc(tr('pal.tagWf'))}</span>
          </button>`
        }
        if (it.kind === 'prompt') {
          return `<button class="pal-item ${i === state.paletteSel ? 'sel' : ''}" data-pal="${i}">
            <span class="cmd-ico">${svgIcon('file-text')}</span>
            <span class="svc-text">
              <span class="pal-item-name">${esc(it.p.title)}</span>
              <span class="pal-item-desc">${esc(it.p.body.replace(/\s+/g, ' ').slice(0, 60))}</span>
            </span>
            <span class="pal-tag">${esc(tr('pal.tagSnippet'))}</span>
          </button>`
        }
        return `<button class="pal-item ${i === state.paletteSel ? 'sel' : ''}" data-pal="${i}">
          <span class="cmd-ico">${svgIcon(it.c.ico)}</span>
          <span class="svc-text">
            <span class="pal-item-name">${esc(cmdLabel(it.c))}</span>
            <span class="pal-item-desc">${esc(cmdHint(it.c))}</span>
          </span>
        </button>`
      }).join('')
    : `<div class="pal-empty">${esc(tr('pal.noMatch'))}</div>`
}

async function runPalette(index, shift) {
  const items = paletteItems()
  const it = items[index]
  if (!it) return
  closeOverlay()
  if (it.kind === 'svc') {
    if (shift && it.s.type !== 'terminal') hub.standalone(it.s.id)
    else hub.activate(it.s.id)
    return
  }
  if (it.kind === 'wf') {
    hub.runWorkflow?.(it.w.id)
    return
  }
  if (it.kind === 'prompt') {
    hub.insertPrompt?.(it.p.id)
    return
  }
  const aid = state.activeId
  switch (it.c.id) {
    case 'login': hub.login(aid); break
    case 'gemini-tasks': hub.openRoute?.('gemini', 'https://gemini.google.com/scheduled'); break
    case 'gemini-gems': hub.openRoute?.('gemini', 'https://gemini.google.com/gems/view'); break
    case 'find': openFind(); break
    case 'split': hub.popupSplitMenu?.(); break
    case 'refresh': hub.serviceAction(aid, 'reload'); break
    case 'hard-refresh': hub.serviceAction(aid, 'reloadIgnoringCache'); break
    case 'back': hub.serviceAction(aid, 'back'); break
    case 'forward': hub.serviceAction(aid, 'forward'); break
    case 'zoom-in': hub.zoom?.('in'); break
    case 'zoom-out': hub.zoom?.('out'); break
    case 'zoom-reset': hub.zoom?.('reset'); break
    case 'copy':
      if (!aid || activeService()?.type === 'terminal') toast(tr('tb.noUrlCopy'))
      else { hub.serviceAction(aid, 'copyUrl'); toast(tr('toast.copiedPageUrl')) }
      break
    case 'external': hub.serviceAction(aid, 'openExternal'); break
    case 'standalone': if (aid && activeService()?.type !== 'terminal') hub.standalone(aid); break
    case 'settings': openOverlay('settings'); break
    case 'sidebar':
      hub.toggleSidebar ? hub.toggleSidebar() : setPrefs({ sidebarMode: state.prefs.sidebarMode === 'compact' ? 'cozy' : 'compact' })
      break
    case 'hibernate-bg': hub.hibernateBackground?.(); break
    case 'theme': {
      const isDark = state.prefs.theme === 'dark'
        || (state.prefs.theme === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches)
      setPrefs({ theme: isDark ? 'light' : 'dark' })
      break
    }
    case 'quit': hub.quit(); break
    default: break
  }
}

function togglePalette() {
  if (state.overlay === 'palette') closeOverlay()
  else openOverlay('palette')
}

function openOverlay(kind) {
  hideSvcHoverCard()
  blurCliPanel()
  state.overlay = kind
  if (kind === 'palette') { state.paletteQ = ''; state.paletteSel = 0 }
  hub.setOverlay(true)
  syncCliLayer()
  const el = $(`#${kind}`)
  if (el) el.classList.add('show')
  if (kind === 'palette') { renderPaletteList(); $('#pal-q')?.focus() }
}

function closeOverlay() {
  if (!state.overlay) return
  const el = $(`#${state.overlay}`)
  el?.classList.remove('show')
  state.overlay = null
  state.confirmClear = false
  state.recordingShortcut = false
  hub.setOverlay(false)
  syncCliLayer()
}

/* ---------------- welcome ---------------- */

let welcomeOpen = false
function showWelcome() {
  welcomeOpen = true
  blurCliPanel()
  $('#welcome')?.classList.add('show')
  hub.setOverlay(true)
  syncCliLayer()
}
function hideWelcome() {
  welcomeOpen = false
  $('#welcome')?.classList.remove('show')
  if (!state.overlay) hub.setOverlay(false)
  syncCliLayer()
}

/* ---------------- settings helpers ---------------- */

async function setPrefs(patch) {
  const snap = await hub.setSettings({ prefs: { ...patch } })
  Object.assign(state, { prefs: snap.prefs, services: snap.services, activeId: snap.activeId })
  applyTheme()
  render()
}

async function saveServices(next) {
  const snap = await hub.setSettings({ services: next })
  Object.assign(state, { prefs: snap.prefs, services: snap.services, activeId: snap.activeId })
  render()
}

function rowOp(id, op) {
  const list = state.services.map((s) => ({ ...s }))
  const i = list.findIndex((s) => s.id === id)
  if (i < 0) return
  const grp = groupOf(list[i])
  if (op === 'up') {
    let j = i - 1
    while (j >= 0 && groupOf(list[j]) !== grp) j--
    if (j >= 0) { const t = list[j]; list[j] = list[i]; list[i] = t }
  } else if (op === 'down') {
    let j = i + 1
    while (j < list.length && groupOf(list[j]) !== grp) j++
    if (j < list.length) { const t = list[j]; list[j] = list[i]; list[i] = t }
  } else if (op === 'hide') list[i].hidden = !list[i].hidden
  else if (op === 'del') {
    if (!confirmDelete(id)) return
    list.splice(i, 1)
  } else if (op === 'win') { hub.standalone(id); return }
  else return
  saveServices(list)
}

function confirmDelete(id) {
  const s = state.services.find((x) => x.id === id)
  return window.confirm(tr('set.svcDeleteConfirm', { name: s ? svcName(s) : '' }))
}

/* ---------------- context menu ---------------- */

function renderCtxMenu() {
  const root = $('#ctxmenu-root')
  if (!root) return
  if (!state.ctx) { root.innerHTML = ''; return }
  hideSvcHoverCard()
  const { x, y, kind, id } = state.ctx
  if (kind === 'toolbar') {
    root.innerHTML = `
    <div class="ctxmenu" style="left:${Math.min(x, window.innerWidth - 210)}px;top:${Math.min(y + 6, window.innerHeight - 260)}px">
      <button data-ctx="hard-refresh">${esc(tr('ipc.forceReload'))}</button>
      <button data-ctx="external">${esc(tr('ipc.openExternal'))}</button>
      <button data-ctx="devtools">${esc(tr('ipc.devtools'))}</button>
      ${state.split.id ? `<button data-ctx="unsplit">${esc(tr('split.close'))}</button>` : ''}
      <button data-ctx="settings">${esc(tr('pal.c.settings'))}</button>
    </div>`
    return
  }
  if (kind === 'account') {
    const accs = state.accounts
    root.innerHTML = `
    <div class="ctxmenu acct-menu" style="left:${Math.min(x, window.innerWidth - 240)}px;bottom:${Math.max(12, window.innerHeight - y)}px;top:auto">
      <div class="acct-menu-title">${esc(tr('ipc.googleAccountFallback'))}</div>
      ${accs.map((a) => `
        <button class="acct-item ${a.id === state.activeAccountId ? 'current' : ''}" data-acct-item="${esc(a.id)}">
          ${accountAvatarHtml(a, a.id === state.activeAccountId && state.auth ? 'on' : '')}
          <span class="acct-item-text">
            <span class="acct-item-name">${esc(accountDisplayName(a))}</span>
            <span class="acct-item-email">${esc(a.email || tr('ipc.notSignedInTag'))}</span>
          </span>
          ${a.id === state.activeAccountId ? '<span class="acct-check">✓</span>' : ''}
        </button>`).join('')}
      <div class="acct-sep"></div>
      <button class="acct-action" data-acct-act="add">${esc(tr('ipc.acctAddBtn'))}</button>
      ${state.auth ? `<button class="acct-action" data-acct-act="signout">${esc(tr('ipc.acctLogoutBtn'))}</button>` : ''}
    </div>`
    return
  }
  const s = state.services.find((v) => v.id === id)
  if (!s) { state.ctx = null; root.innerHTML = ''; return }
  const sName = svcName(s)
  const splitItem = s.id === state.split.id
    ? `<button data-ctx="unsplit">${esc(tr('ipc.exitSplit'))}</button>`
    : (s.id === state.activeId ? '' : `<button data-ctx="split">${esc(tr('ipc.splitOpenRight'))}</button>`)
  root.innerHTML = `
  <div class="ctxmenu" style="left:${Math.min(x, window.innerWidth - 200)}px;top:${Math.min(y, window.innerHeight - 280)}px">
    <button data-ctx="open">${esc(tr('ipc.openService', { name: sName }))}</button>
    ${splitItem}
    <button data-ctx="standalone">${esc(tr('ipc.openStandalone'))}</button>
    <button data-ctx="reload">${esc(tr('common.reload'))}</button>
    <button data-ctx="copy">${esc(tr('ipc.copyLink'))}</button>
    <button data-ctx="hide">${esc(s.hidden ? tr('ipc.unhide') : tr('ipc.hide'))}</button>
  </div>`
}

function closeCtxMenu() {
  if (!state.ctx) return
  state.ctx = null
  $('#ctxmenu-root').innerHTML = ''
}

async function runCtx(action) {
  const { kind, id } = state.ctx || {}
  closeCtxMenu()
  if (kind === 'toolbar') {
    if (action === 'settings') openOverlay('settings')
    else if (action === 'unsplit') { hub.clearSplit(); toast(tr('ipc.exitSplitToast')) }
    else if (action !== 'hard-refresh' && action !== 'external' && action !== 'devtools') return
    else hub.serviceAction(state.activeId, action === 'hard-refresh' ? 'reloadIgnoringCache' : action)
    return
  }
  if (!id) return
  if (action === 'open') hub.activate(id)
  else if (action === 'split') {
    const svc = state.services.find((s) => s.id === id)
    hub.setSplit(id)
    toast(tr('ipc.splitToast', { name: svc ? svcName(svc) : '' }))
  }
  else if (action === 'unsplit') { hub.clearSplit(); toast(tr('ipc.exitSplitToast')) }
  else if (action === 'standalone') hub.standalone(id)
  else if (action === 'reload') hub.serviceAction(id, 'reload')
  else if (action === 'copy') { hub.serviceAction(id, 'copyServiceUrl'); toast(tr('toast.linkCopied')) }
  else if (action === 'hide') {
    const list = state.services.map((s) => (s.id === id ? { ...s, hidden: !s.hidden } : { ...s }))
    saveServices(list)
  }
}

/* ---------------- toast ---------------- */

function toast(msg) {
  const root = $('#toast-root')
  if (!root) return
  const el = document.createElement('div')
  el.className = 'toast'
  el.textContent = msg
  root.appendChild(el)
  setTimeout(() => el.remove(), 2200)
}

function openAccountMenu() {
  const chip = $('#auth-chip')
  if (!chip) return
  const r = chip.getBoundingClientRect()
  state.accountMenu = true
  state.ctx = { kind: 'account', id: null, x: r.left, y: r.top }
  renderCtxMenu()
}

function closeAccountMenu() {
  if (!state.accountMenu) return false
  state.accountMenu = null
  if (state.ctx?.kind === 'account') state.ctx = null
  $('#ctxmenu-root').innerHTML = ''
  return true
}

async function runAccountAction(action, id) {
  closeAccountMenu()
  if (action === 'add') {
    toast(tr('ipc.acctCreatingToast'))
    const snap = await hub.addAccount()
    applySnap(snap)
    toast(tr('ipc.acctLoginPromptToast'))
  } else if (action === 'switch') {
    if (id === state.activeAccountId) return
    const snap = await hub.switchAccount(id)
    applySnap(snap)
    toast(tr('ipc.acctSwitched', { name: accountLabel(activeAccount()) }))
  } else if (action === 'signout') {
    await hub.clearBrowsingData()
    state.auth = false
    render()
    toast(tr('ipc.acctLogoutToast'))
  }
}

function applySnap(snap, { resetViews = true } = {}) {
  if (!snap) return
  Object.assign(state, {
    prefs: snap.prefs,
    services: snap.services,
    activeId: snap.activeId,
    accounts: snap.accounts || state.accounts,
    activeAccountId: snap.activeAccountId || state.activeAccountId,
    split: snap.split || state.split,
    auth: snap.auth ?? state.auth,
    shortcutStatus: snap.shortcutStatus || state.shortcutStatus,
    prompts: snap.prompts || state.prompts,
    loadedIds: snap.loadedIds ? new Set(snap.loadedIds) : state.loadedIds,
  })
  if (resetViews) {
    state.errors = {}
    state.nav = { canBack: false, canFwd: false, loading: false, url: '', title: '', zoom: 1 }
    const nextLoading = new Set()
    if (snap.activeId && state.loadingIds.has(snap.activeId)) nextLoading.add(snap.activeId)
    state.loadingIds = nextLoading
  }
  applyTheme()
  render()
}

function updateSplitPreview(ratio) {
  const pv = $('#split-preview')
  if (!pv) return
  const leftPct = Math.round(ratio * 100)
  const rightPct = 100 - leftPct
  const leftName = activeServiceName() || tr('split.mainFallback')
  const rightSvc = state.services.find((s) => s.id === state.split.id)
  const rightName = rightSvc ? svcName(rightSvc) : tr('split.rightFallback')
  pv.innerHTML = `
    <div class="sp-pane" style="width:${ratio * 100}%">
      <div class="sp-badge">${esc(leftName)} · ${leftPct}%</div>
    </div>
    <div class="sp-pane" style="width:${(1 - ratio) * 100}%">
      <div class="sp-badge">${esc(rightName)} · ${rightPct}%</div>
    </div>`
}

function formatShortUrl(rawUrl) {
  if (!rawUrl) return ''
  try {
    const u = new URL(rawUrl)
    const p = u.pathname && u.pathname !== '/' ? u.pathname.replace(/\/$/, '') : ''
    return `${u.hostname}${p}`
  } catch {
    return rawUrl
  }
}

function hideSvcHoverCard() {
  clearTimeout(hoverTimer)
  hoverTimer = null
  hoverSvcId = null
  const card = $('#svc-hover-card')
  if (card) {
    card.classList.remove('show')
    card.setAttribute('aria-hidden', 'true')
  }
}

function showSvcHoverCard(btn) {
  const card = $('#svc-hover-card')
  const sb = $('.sidebar')
  if (!card || !sb || !btn || QUICK || state.prefs?.sidebarMode === 'compact' || state.overlay || state.ctx) {
    hideSvcHoverCard()
    return
  }
  const s = state.services.find((x) => x.id === btn.dataset.svc)
  if (!s) {
    hideSvcHoverCard()
    return
  }
  const name = svcName(s)
  const fullDesc = svcFullDesc(s)
  const isSplit = state.split.id && s.id === state.split.id && s.id !== state.activeId
  const pinAcc = pinnedAccountFor(s.id)
  const shortUrl = formatShortUrl(s.url)
  card.innerHTML = `
    <div class="shc-head">
      ${svcIco(s)}
      <span class="shc-name">${esc(name)}</span>
      ${isSplit ? `<span class="svc-split-badge">${esc(tr('sb.splitBadge'))}</span>` : ''}
    </div>
    ${fullDesc ? `<div class="shc-desc">${esc(fullDesc)}</div>` : ''}
    ${pinAcc ? `<div class="shc-pin">${esc(tr('sb.pinnedAccount', { name: accountDisplayName(pinAcc) }))}${pinAcc.email ? ` (${esc(pinAcc.email)})` : ''}</div>` : ''}
    ${shortUrl ? `<div class="shc-meta">${esc(shortUrl)}</div>` : ''}
  `
  const sbRect = sb.getBoundingClientRect()
  const btnRect = btn.getBoundingClientRect()
  const cardH = card.offsetHeight || 88
  let top = btnRect.bottom - sbRect.top + 6
  if (top + cardH > sbRect.height - 10) {
    top = Math.max(8, btnRect.top - sbRect.top - cardH - 6)
  }
  card.style.top = `${Math.round(top)}px`
  card.setAttribute('aria-hidden', 'false')
  card.classList.add('show')
  hoverSvcId = s.id
}

/* ---------------- events ---------------- */

function wireEvents() {
  document.addEventListener('mouseover', (e) => {
    if (QUICK || state.prefs?.sidebarMode === 'compact' || state.overlay || state.ctx) {
      if (hoverTimer || hoverSvcId) hideSvcHoverCard()
      return
    }
    const btn = e.target?.closest?.('#svc-list .svc[data-svc]')
    if (!btn) {
      if (hoverTimer || hoverSvcId) hideSvcHoverCard()
      return
    }
    const sid = btn.dataset.svc
    if (sid === hoverSvcId && $('#svc-hover-card')?.classList.contains('show')) return
    clearTimeout(hoverTimer)
    const delay = hoverSvcId ? 0 : 160
    hoverTimer = setTimeout(() => {
      hoverTimer = null
      if (btn.isConnected) showSvcHoverCard(btn)
    }, delay)
  })

  document.addEventListener('mouseleave', () => hideSvcHoverCard())

  document.addEventListener('focusin', (e) => {
    const btn = e.target?.closest?.('#svc-list .svc[data-svc]')
    if (btn && btn.matches(':focus-visible')) showSvcHoverCard(btn)
  })

  document.addEventListener('focusout', (e) => {
    if (e.target?.closest?.('#svc-list .svc[data-svc]')) hideSvcHoverCard()
  })

  document.addEventListener('scroll', (e) => {
    if (e.target?.id === 'svc-list') hideSvcHoverCard()
  }, true)
  document.addEventListener('click', async (e) => {
    const t = e.target
    if (state.accountMenu && !t.closest('.acct-menu') && !t.closest('#auth-chip')) {
      closeAccountMenu()
    }
    if (state.ctx && !t.closest('.ctxmenu') && state.ctx.kind !== 'account') closeCtxMenu()

    const acctItem = t.closest('[data-acct-item]')
    if (acctItem) { runAccountAction('switch', acctItem.dataset.acctItem); return }

    const acctAct = t.closest('[data-acct-act]')
    if (acctAct) { runAccountAction(acctAct.dataset.acctAct); return }

    const pal = t.closest('[data-pal]')
    if (pal) { runPalette(Number(pal.dataset.pal), e.shiftKey); return }

    const quickItem = t.closest('[data-quick-idx]')
    if (quickItem) {
      const idx = Number(quickItem.dataset.quickIdx)
      runQuickItem(quickItems()[idx], e.shiftKey)
      return
    }

    const ctxBtn = t.closest('[data-ctx]')
    if (ctxBtn) { runCtx(ctxBtn.dataset.ctx); return }

    const navBtn = t.closest('[data-nav]')
    if (navBtn) {
      const a = navBtn.dataset.nav
      hub.serviceAction(state.activeId, a === 'reload' ? 'reload' : a)
      return
    }
    const findBtn = t.closest('[data-find]')
    if (findBtn) {
      const a = findBtn.dataset.find
      if (a === 'close') closeFind()
      else if (a === 'prev') hub.findQuery?.(state.find.q, { forward: false, findNext: true })
      else if (a === 'next') hub.findQuery?.(state.find.q, { forward: true, findNext: true })
      return
    }
    const tbBtn = t.closest('[data-tb]')
    if (tbBtn) {
      const a = tbBtn.dataset.tb
      if (a === 'sidebar') { hub.toggleSidebar ? hub.toggleSidebar() : setPrefs({ sidebarMode: state.prefs.sidebarMode === 'compact' ? 'cozy' : 'compact' }) }
      else if (a === 'download') { if (state.download?.state === 'completed') hub.showDownload?.(state.download.id) }
      else if (a === 'zoom-reset') { hub.zoom?.('reset') }
      else if (a === 'split') {
        const r = tbBtn.getBoundingClientRect()
        hub.popupSplitMenu?.({ x: r.left, y: r.bottom + 4 })
      }
      else if (a === 'unsplit') { hub.clearSplit(); toast(tr('ipc.exitSplitToast')) }
      else if (a === 'copy') {
        if (!state.activeId || activeService()?.type === 'terminal') toast(tr('tb.noUrlCopy'))
        else { hub.serviceAction(state.activeId, 'copyUrl'); toast(tr('toast.copiedPageUrl')) }
      }
      else if (a === 'standalone') { if (state.activeId && activeService()?.type !== 'terminal') hub.standalone(state.activeId) }
      else if (a === 'more') {
        const r = tbBtn.getBoundingClientRect()
        if (hub.popupToolbarMenu) {
          hub.popupToolbarMenu({ x: r.left, y: r.bottom + 4 })
        } else {
          state.ctx = { kind: 'toolbar', x: r.right - 190, y: r.bottom + 4 }
          renderCtxMenu()
        }
      }
      return
    }
    const errBtn = t.closest('[data-err]')
    if (errBtn) {
      const a = errBtn.dataset.err
      const targetId = errBtn.dataset.errId || state.activeId
      const svc = state.services.find((s) => s.id === targetId)
      if (!svc) return
      if (a === 'retry') { delete state.errors[svc.id]; hub.retryError(svc.id); render() }
      else if (a === 'hard') { delete state.errors[svc.id]; hub.retryError(svc.id, { hard: true }); render() }
      else if (a === 'proxy') { openOverlay('settings') }
      else if (a === 'external') { hub.serviceAction(svc.id, 'openExternal') }
      return
    }

    const groupHead = t.closest('[data-group]')
    if (groupHead) {
      toggleGroup(groupHead.dataset.group)
      return
    }

    const muteBtn = t.closest('[data-mute]')
    if (muteBtn) {
      e.stopPropagation()
      hub.toggleMute?.(muteBtn.dataset.mute)
      return
    }

    const svc = t.closest('[data-svc]')
    if (svc) {
      closeOverlay()
      hideWelcome()
      hub.activate(svc.dataset.svc)
      return
    }

    const row = t.closest('[data-op]')
    if (row) { rowOp(row.dataset.id, row.dataset.op); return }

    const acctSwitch = t.closest('[data-acct-switch]')
    if (acctSwitch) {
      const id = acctSwitch.dataset.acctSwitch
      if (id && id !== state.activeAccountId) {
        const snap = await hub.switchAccount(id)
        applySnap(snap)
        toast(tr('ipc.acctSwitched', { name: accountDisplayName(activeAccount()) }))
      }
      return
    }

    const acctDel = t.closest('[data-acct-op]')
    if (acctDel) {
      const id = acctDel.dataset.acctId
      const acc = state.accounts.find((a) => a.id === id)
      const fullName = `${accountDisplayName(acc)}${acc?.email ? ` (${acc.email})` : ''}`
      if (acc && window.confirm(tr('set.acct.deleteConfirmFull', { name: fullName }))) {
        const snap = await hub.removeAccount(id)
        applySnap(snap)
        toast(tr('set.acct.deletedToast'))
      }
      return
    }

    const promptDel = t.closest('[data-prompt-del]')
    if (promptDel) {
      const pid = promptDel.dataset.promptDel
      const next = state.prompts.filter((p) => p.id !== pid)
      const snap = await hub.setSettings({ prompts: next })
      state.prompts = snap.prompts || next
      render()
      return
    }

    const act = t.closest('[data-act]')
    if (act) {
      const a = act.dataset.act
      if (a === 'add' || a === 'add-in') {
        const group = a === 'add-in' ? act.dataset.group : 'research'
        const list = [...state.services.map((s) => ({ ...s })),
          { id: `c_${Date.now()}`, name: tr('set.svcNewDefault'), desc: tr('common.custom'), url: 'https://www.google.com/', group, iconKey: 'globe', color: '#5F6368', hidden: false }]
        saveServices(list)
      } else if (a === 'reset') {
        if (window.confirm(tr('set.svcResetConfirm'))) hub.resetServices()
      } else if (a === 'sync-accounts') {
        const snap = await hub.syncAccounts?.()
        if (snap) applySnap(snap, { resetViews: false })
        toast(tr('ipc.acctSyncToast'))
      } else if (a === 'add-account') {
        const snap = await hub.addAccount()
        applySnap(snap)
        toast(tr('set.acct.createdToast'))
      } else if (a === 'test-proxy') {
        state.proxyTest = { testing: true }
        render()
        const res = await hub.testProxy?.()
        const unavail = tr('set.net.unavailable')
        state.proxyTest = res || { ok: false, gemini: { ok: false, error: unavail }, labs: { ok: false, error: unavail } }
        render()
      } else if (a === 'add-prompt') {
        const next = [...state.prompts, { id: `p_${Date.now().toString(36)}`, title: tr('set.pmt.defaultTitle'), body: '' }]
        const snap = await hub.setSettings({ prompts: next })
        state.prompts = snap.prompts || next
        render()
      } else if (a === 'hibernate-bg') {
        await hub.hibernateBackground?.()
      } else if (a === 'clear') {
        if (!state.confirmClear) {
          state.confirmClear = true
          render()
          setTimeout(() => { if (state.confirmClear) { state.confirmClear = false; render() } }, 3000)
        } else {
          state.confirmClear = false
          hub.clearBrowsingData()
          toast(tr('set.data.clearedToast'))
          render()
        }
      }
      return
    }

    if (t.closest('#gsc-rec')) {
      state.recordingShortcut = !state.recordingShortcut
      render()
      return
    }
    if (state.recordingShortcut) {
      state.recordingShortcut = false
      render()
    }
    if (t.closest('#palette-open')) { openOverlay('palette'); return }
    if (t.closest('#settings-open')) { openOverlay('settings'); return }
    if (t.closest('#auth-chip')) {
      if (state.accountMenu) { closeAccountMenu(); return }
      if (!state.auth && state.accounts.length <= 1) {
        hideWelcome()
        closeOverlay()
        hub.login(state.activeId)
      }
      else if (hub.popupAccountMenu) {
        const r = t.closest('#auth-chip').getBoundingClientRect()
        hub.popupAccountMenu({ x: r.left, y: Math.max(0, r.top - 10) })
      } else openAccountMenu()
      return
    }
    if (t.closest('#welcome-login')) {
      hideWelcome()
      hub.login(state.activeId)
      return
    }
    if (t.closest('[data-close]')) { closeOverlay(); return }

    if (state.overlay && t.classList?.contains('overlay')) closeOverlay()

    const themeBtn = t.closest('[data-theme]')
    if (themeBtn) { setPrefs({ theme: themeBtn.dataset.theme }); return }
    const sbBtn = t.closest('[data-sb]')
    if (sbBtn) { setPrefs({ sidebarMode: sbBtn.dataset.sb }); return }
    const proxyModeBtn = t.closest('[data-proxy-mode]')
    if (proxyModeBtn) {
      setPrefs({ proxy: { ...(state.prefs.proxy || {}), mode: proxyModeBtn.dataset.proxyMode } })
      toast(tr('set.net.modeUpdated'))
      return
    }
    const prefTg = t.closest('[data-pref]')
    if (prefTg) {
      const key = prefTg.dataset.pref
      setPrefs({ [key]: !state.prefs[key] })
      return
    }
  })

  document.addEventListener('change', async (e) => {
    const t = e.target
    if (t.id === 'sel-lang') {
      await setPrefs({ lang: t.value })
      toast(tr('set.app.langChanged'))
      return
    }
    if (t.classList?.contains('f-acct-label')) {
      hub.renameAccount(t.dataset.acctId, t.value)
      toast(tr('set.acct.renamedToast'))
      return
    }
    if (t.id === 'proxy-rules') {
      await setPrefs({ proxy: { ...(state.prefs.proxy || {}), mode: 'custom', rules: t.value.trim() } })
      toast(tr('set.net.rulesSaved'))
      return
    }
    if (t.classList?.contains('f-prompt-title') || t.classList?.contains('f-prompt-body')) {
      const pid = t.dataset.promptId
      const field = t.classList.contains('f-prompt-title') ? 'title' : 'body'
      const next = state.prompts.map((p) => (p.id === pid ? { ...p, [field]: t.value } : { ...p }))
      const snap = await hub.setSettings({ prompts: next })
      state.prompts = snap.prompts || next
      toast(tr('set.pmt.savedToast'))
      return
    }
    if (t.classList?.contains('f-name') || t.classList?.contains('f-url')) {
      const id = t.dataset.id
      const cur = state.services.find((s) => s.id === id)
      if (!cur) return
      if (t.classList.contains('f-name')) {
        const val = t.value.trim()
        if (!val) {
          t.value = svcName(cur)
          toast(tr('set.svc.nameRequired'))
          return
        }
        const list = state.services.map((s) => (s.id === id ? { ...s, name: val } : { ...s }))
        saveServices(list)
        toast(tr('toast.settingsSaved'))
        return
      }
      if (cur.type === 'terminal') {
        t.value = cur.url
        return
      }
      const raw = t.value.trim()
      const candidate = raw && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw) ? `https://${raw}` : raw
      let validUrl = null
      try {
        const u = new URL(candidate)
        if ((u.protocol === 'http:' || u.protocol === 'https:') && u.hostname) {
          validUrl = u.toString()
        }
      } catch {}
      if (!validUrl) {
        t.value = cur.url
        toast(tr('set.svc.urlInvalid'))
        return
      }
      t.value = validUrl
      const list = state.services.map((s) => (s.id === id ? { ...s, url: validUrl } : { ...s }))
      saveServices(list)
      toast(tr('toast.settingsSaved'))
    }
  })

  document.addEventListener('input', (e) => {
    const t = e.target
    if (t.id === 'pal-q') {
      state.paletteQ = t.value
      state.paletteSel = 0
      renderPaletteList()
    }
    if (t.id === 'q-input') {
      state.q = t.value
      state.quickSel = 0
      renderQuickList()
    }
    if (t.id === 'find-q') {
      state.find.q = t.value
      hub.findQuery?.(t.value, { forward: true, findNext: false })
      updateFindCount()
    }
  })

  const CODE_KEY_MAP = {
    Space: 'Space',
    Minus: '-',
    Equal: '=',
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    Semicolon: ';',
    Quote: "'",
    Backquote: '`',
    Comma: ',',
    Period: '.',
    Slash: '/',
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    Enter: 'Return',
    Tab: 'Tab',
    Backspace: 'Backspace',
    Delete: 'Delete',
  }

  const eventToAccelerator = (e) => {
    const mods = []
    if (e.ctrlKey) mods.push('Control')
    if (e.altKey) mods.push('Alt')
    if (e.shiftKey) mods.push('Shift')
    if (e.metaKey) mods.push(isDarwin() ? 'Command' : 'Super')
    const raw = e.key || ''
    if (!mods.length || ['Control', 'Alt', 'Shift', 'Meta', 'OS'].includes(raw)) return null
    const code = e.code || ''
    let key = null
    if (/^Key([A-Z])$/.test(code)) key = code.slice(3)
    else if (/^Digit([0-9])$/.test(code)) key = code.slice(5)
    else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) key = code
    else if (CODE_KEY_MAP[code]) key = CODE_KEY_MAP[code]
    else if (raw && !['Dead', 'Unidentified', 'Process'].includes(raw)) {
      if (raw === '+') key = 'Plus'
      else if (raw.length === 1) key = raw.toUpperCase()
      else key = raw
    }
    if (!key) return null
    return [...mods, key].join('+')
  }

  document.addEventListener('keydown', (e) => {
    if (state.recordingShortcut) {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') {
        state.recordingShortcut = false
        render()
        return
      }
      if ((e.key === 'Backspace' || e.key === 'Delete') && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
        state.recordingShortcut = false
        setPrefs({ globalShortcut: '' })
        return
      }
      const acc = eventToAccelerator(e)
      if (!acc) return
      state.recordingShortcut = false
      setPrefs({ globalShortcut: acc })
      return
    }

    if ((e.key === 'Enter' || e.key === ' ') && e.target?.matches?.('[data-mute]')) {
      e.preventDefault()
      e.stopPropagation()
      hub.toggleMute?.(e.target.dataset.mute)
      return
    }

    if (QUICK) {
      const items = quickItems()
      if (e.key === 'Escape') { e.preventDefault(); hub.quickHide() }
      else if (e.key === 'Enter') {
        e.preventDefault()
        runQuickItem(items[state.quickSel], e.shiftKey)
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        if (items.length) {
          state.quickSel = Math.min(state.quickSel + 1, items.length - 1)
          renderQuickList()
          document.querySelector('.pal-item.sel')?.scrollIntoView({ block: 'nearest' })
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        if (items.length) {
          state.quickSel = Math.max(state.quickSel - 1, 0)
          renderQuickList()
          document.querySelector('.pal-item.sel')?.scrollIntoView({ block: 'nearest' })
        }
      }
      return
    }

    if (e.target?.id === 'find-q') {
      if (e.key === 'Escape') { e.preventDefault(); closeFind(); return }
      if (e.key === 'Enter') {
        e.preventDefault()
        hub.findQuery?.(state.find.q, { forward: !e.shiftKey, findNext: true })
        return
      }
    }

    const mod = isDarwin() ? (e.metaKey && !e.ctrlKey) : (e.ctrlKey && !e.metaKey)
    if (mod && !e.shiftKey && !e.altKey) {
      const k = (e.key || '').toLowerCase()
      if (k === 'k') { e.preventDefault(); togglePalette(); return }
      if (k === 'f') { e.preventDefault(); openFind(); return }
      if (k === ',') { e.preventDefault(); openOverlay('settings'); return }
      if (k === '\\' || e.code === 'Backslash') {
        e.preventDefault()
        hub.toggleSidebar ? hub.toggleSidebar() : setPrefs({ sidebarMode: state.prefs.sidebarMode === 'compact' ? 'cozy' : 'compact' })
        return
      }
      if (/^[1-9]$/.test(k)) {
        const collapsed = new Set(state.prefs?.collapsedGroups || [])
        const visible = state.services.filter((s) => !s.hidden)
        const ordered = []
        for (const g of SERVICE_GROUPS) {
          if (collapsed.has(g.id)) continue
          for (const s of visible) {
            if (groupOf(s) === g.id) ordered.push(s)
          }
        }
        const target = ordered[Number(k) - 1]
        if (target) {
          e.preventDefault()
          closeOverlay()
          hideWelcome()
          hub.activate(target.id)
          return
        }
      }
    }
    if (e.key === 'Escape') {
      if (state.accountMenu) { closeAccountMenu(); return }
      if (state.ctx) { closeCtxMenu(); return }
      if (state.overlay) { closeOverlay(); return }
      if (state.find.open) { closeFind(); return }
      if (welcomeOpen) { hideWelcome(); return }
    }
    if (state.overlay === 'palette') {
      const items = paletteItems()
      if (e.key === 'ArrowDown') { e.preventDefault(); state.paletteSel = Math.min(state.paletteSel + 1, items.length - 1); renderPaletteList() }
      else if (e.key === 'ArrowUp') { e.preventDefault(); state.paletteSel = Math.max(state.paletteSel - 1, 0); renderPaletteList() }
      else if (e.key === 'Enter') { e.preventDefault(); runPalette(state.paletteSel, e.shiftKey) }
      const sel = document.querySelector('.pal-item.sel')
      sel?.scrollIntoView({ block: 'nearest' })
    }
  })

  document.addEventListener('mousedown', (e) => {
    hideSvcHoverCard()
    const d = e.target.closest('#split-divider')
    if (!d || QUICK || state.draggingSplit) return
    e.preventDefault()
    state.draggingSplit = true
    const sw = sidebarW()
    let lastRatio = state.split.ratio
    const pv = $('#split-preview')
    if (pv) {
      updateSplitPreview(lastRatio)
      pv.classList.add('show')
    }
    hub.setOverlay(true)
    const move = (ev) => {
      const avail = Math.max(1, window.innerWidth - sw)
      lastRatio = Math.min(0.7, Math.max(0.3, (ev.clientX - sw) / avail))
      state.split.ratio = lastRatio
      positionDivider()
      updateSplitPreview(lastRatio)
    }
    const finish = () => {
      if (!state.draggingSplit) return
      state.draggingSplit = false
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', finish)
      window.removeEventListener('blur', finish)
      window.removeEventListener('keydown', onKey)
      document.body.classList.remove('dragging')
      $('#split-preview')?.classList.remove('show')
      hub.setSplitRatio(lastRatio)
      if (!state.overlay && !welcomeOpen) hub.setOverlay(false)
      syncCliLayer()
    }
    const onKey = (ev) => {
      if (ev.key === 'Escape') finish()
    }
    document.body.classList.add('dragging')
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', finish)
    window.addEventListener('blur', finish)
    window.addEventListener('keydown', onKey)
  })

  window.addEventListener('resize', () => { if (!QUICK) positionDivider() })

  document.addEventListener('contextmenu', (e) => {
    hideSvcHoverCard()
    const svc = e.target.closest('[data-svc]')
    if (!svc) return
    e.preventDefault()
    if (hub.popupServiceMenu) {
      hub.popupServiceMenu({ id: svc.dataset.svc, x: e.clientX, y: e.clientY })
      return
    }
    state.ctx = { x: e.clientX, y: e.clientY, id: svc.dataset.svc }
    renderCtxMenu()
  })
}

/* ---------------- browser preview mock ---------------- */

function makeMock() {
  const services = [
    { id: 'gemini', name: 'Gemini', desc: '对话 · 研究 · 任务', url: 'https://gemini.google.com/app', group: 'research', iconKey: 'sparkles', color: '#4285F4', hidden: false },
    { id: 'notebooklm', name: 'NotebookLM', desc: '资料库 · 音频播客', url: 'https://notebooklm.google.com/', group: 'research', iconKey: 'book-open', color: '#0F9D58', hidden: false },
    { id: 'aimode', name: 'AI 搜索', desc: 'AI 实时检索对比', url: 'https://www.google.com/search?udm=50', group: 'research', iconKey: 'search', color: '#4285F4', hidden: false },
    { id: 'aistudio', name: 'AI Studio', desc: '模型调试 · API', url: 'https://aistudio.google.com/', group: 'build', iconKey: 'cpu', color: '#1A73E8', hidden: false },
    { id: 'colab', name: 'Colab', desc: '云端 GPU 笔记本', url: 'https://colab.research.google.com/', group: 'build', iconKey: 'terminal', color: '#F9AB00', hidden: false },
    { id: 'jules', name: 'Jules', desc: '异步代码代理', url: 'https://jules.google.com/', group: 'build', iconKey: 'git-branch', color: '#8E24AA', hidden: false },
    { id: 'flow', name: 'Flow', desc: '图像与 Veo 视频', url: 'https://labs.google/fx/tools/flow', group: 'creative', iconKey: 'clapperboard', color: '#E94235', hidden: false },
    { id: 'stitch', name: 'Stitch', desc: 'AI 界面原型设计', url: 'https://stitch.withgoogle.com/', group: 'creative', iconKey: 'layout', color: '#7E57C2', hidden: false },
    { id: 'labs', name: 'Google Labs', desc: '前沿 AI 实验工具', url: 'https://labs.google/', group: 'creative', iconKey: 'flask', color: '#9B72CB', hidden: false },
    { id: 'drive', name: 'Drive', desc: '云端硬盘与检索', url: 'https://drive.google.com/', group: 'workspace', iconKey: 'hard-drive', color: '#0F9D58', hidden: false },
    { id: 'docs', name: 'Docs', desc: 'AI 文档写作', url: 'https://docs.google.com/', group: 'workspace', iconKey: 'file-text', color: '#4285F4', hidden: false },
    { id: 'gmail', name: 'Gmail', desc: '智能收件箱润色', url: 'https://mail.google.com/', group: 'workspace', iconKey: 'mail', color: '#EA4335', hidden: false },
    { id: 'sheets', name: 'Sheets', desc: '智能表格与公式', url: 'https://sheets.google.com/', group: 'workspace', iconKey: 'table', color: '#34A853', hidden: false },
  ]
  const s = {
    prefs: { lang: 'zh-CN', theme: 'system', sidebarMode: 'cozy', closeToTray: true, restoreSession: true, globalShortcut: 'Control+Command+G', activeServiceId: null, collapsedGroups: ['workspace'] },
    services,
    activeId: null,
    auth: false,
    accounts: [
      { id: 'default', label: '主账号', email: null, partition: 'persist:google-ai-hub' },
    ],
    activeAccountId: 'default',
    split: { id: null, ratio: 0.52 },
    versions: { app: '0.3.0 (browser preview)', electron: '—', chrome: '—', node: '—', platform: 'darwin' },
  }
  let mockEmail = null
  const snap = () => ({
    ...s, prefs: { ...s.prefs }, services: s.services.map((x) => ({ ...x })),
    accounts: s.accounts.map((a) => ({ ...a })),
  })
  return {
    getState: async () => snap(),
    setSettings: async (patch) => {
      if (patch?.prefs) Object.assign(s.prefs, patch.prefs)
      if (Array.isArray(patch?.services)) s.services = patch.services
      applyTheme()
      if (!QUICK) render()
      else renderQuick()
      return snap()
    },
    resetServices: async () => { s.services = services.map((x) => ({ ...x })); render(); return snap() },
    activate: async (id) => { s.activeId = id; state.activeId = id; hideWelcome(); render() },
    serviceAction: async (id, action) => {
      if (action === 'reloadIgnoringCache' && id && !state.errors[id]) {
        state.errors[id] = { code: -106, desc: 'net::ERR_INTERNET_DISCONNECTED', url: 'https://gemini.google.com/app' }
        render()
      }
    },
    standalone: async () => {},
    setOverlay: async () => {},
    checkAuth: async () => s.auth,
    clearBrowsingData: async () => {
      s.auth = false
      const acc = s.accounts.find((a) => a.id === s.activeAccountId)
      if (acc) acc.email = null
      mockEmail = null
    },
    login: async (id) => {
      const target = s.services.find((x) => x.id === id && !x.hidden) || s.services.find((x) => !x.hidden)
      if (target) {
        s.activeId = target.id; state.activeId = target.id; state.auth = true
        mockEmail = 'alex@example.com'
        s.accounts[0].email = mockEmail
        state.accounts = s.accounts.map((a) => ({ ...a }))
        hideWelcome(); render()
      }
    },
    getAccounts: async () => ({ accounts: s.accounts.map((a) => ({ ...a })), activeAccountId: s.activeAccountId }),
    switchAccount: async (id) => {
      s.activeAccountId = id
      state.activeAccountId = id
      state.auth = id === 'default'
      state.errors = {}
      state.nav = { canBack: false, canFwd: false, loading: false }
      render()
      const out = snap()
      out.auth = state.auth
      return out
    },
    addAccount: async () => {
      const id = `p_${Date.now().toString(36)}`
      s.accounts.push({ id, label: `账号 ${s.accounts.length + 1}`, email: null, partition: `persist:${id}` })
      s.activeAccountId = id
      state.activeAccountId = id
      state.auth = false
      state.errors = {}
      render()
      const out = snap()
      out.auth = false
      return out
    },
    removeAccount: async (id) => {
      s.accounts = s.accounts.filter((a) => a.id !== id)
      if (s.activeAccountId === id) { s.activeAccountId = s.accounts[0].id; state.activeAccountId = s.accounts[0].id }
      state.auth = true
      render()
      const out = snap()
      out.auth = true
      return out
    },
    renameAccount: async (id, label) => {
      const acc = s.accounts.find((a) => a.id === id)
      if (acc) acc.label = label
      render()
      return acc ? { ...acc } : null
    },
    retryError: async (id) => { delete state.errors[id] },
    setSplit: async (id) => { s.split.id = id; state.split = { ...s.split }; render(); return s.split },
    clearSplit: async () => { s.split.id = null; state.split = { ...s.split }; render(); return s.split },
    setSplitRatio: async (r) => { s.split.ratio = Math.min(0.7, Math.max(0.3, r)); state.split = { ...s.split }; positionDivider(); return s.split.ratio },
    quickSelect: () => {},
    quickSize: () => {},
    quickHide: () => {},
    quit: () => {},
    on: () => () => {},
  }
}
