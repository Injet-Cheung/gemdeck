let cliHub = null
let cliTr = (k) => k
let cliEsc = (s) => String(s ?? '')
let cliToast = () => {}
let cliPlatform = 'darwin'

let term = null
let fitAddon = null
let cliStatus = null
let visibleState = false
let starting = false
let awaitingFirstOutput = false
let initialized = false
let replayRestored = false

function isDarkTheme() {
  const dt = document.documentElement.dataset.theme
  if (dt === 'dark') return true
  if (dt === 'light') return false
  return !!window.matchMedia?.('(prefers-color-scheme: dark)').matches
}

function getXtermTheme() {
  if (isDarkTheme()) {
    return {
      background: '#131314',
      foreground: '#e3e3e3',
      cursor: '#a8c7fa',
      cursorAccent: '#131314',
      selectionBackground: 'rgba(168, 199, 250, 0.28)',
      black: '#1e1f20',
      red: '#f28b82',
      green: '#81c995',
      yellow: '#fdd663',
      blue: '#8ab4f8',
      magenta: '#c58af9',
      cyan: '#78d9ec',
      white: '#e3e3e3',
      brightBlack: '#8e918f',
      brightRed: '#f6aea9',
      brightGreen: '#a8dab5',
      brightYellow: '#fde293',
      brightBlue: '#aecbfa',
      brightMagenta: '#d7aefb',
      brightCyan: '#a1e4f2',
      brightWhite: '#ffffff',
    }
  }
  return {
    background: '#ffffff',
    foreground: '#1f1f1f',
    cursor: '#0b57d0',
    cursorAccent: '#ffffff',
    selectionBackground: 'rgba(11, 87, 208, 0.18)',
    black: '#1f1f1f',
    red: '#d93025',
    green: '#188038',
    yellow: '#b06000',
    blue: '#1a73e8',
    magenta: '#9334e6',
    cyan: '#007b83',
    white: '#f1f3f4',
    brightBlack: '#5f6368',
    brightRed: '#ea4335',
    brightGreen: '#1e8e3e',
    brightYellow: '#f9ab00',
    brightBlue: '#4285f4',
    brightMagenta: '#a142f4',
    brightCyan: '#12b5cb',
    brightWhite: '#ffffff',
  }
}

function shortDirName(p) {
  if (!p) return cliTr('cli.pickDir')
  const parts = p.replace(/[\\/]+$/, '').split(/[\\/]/).filter(Boolean)
  if (!parts.length) return '/'
  if (parts.length <= 2) return p
  return `…/${parts.slice(-2).join('/')}`
}

function renderCliScaffold() {
  const layer = document.getElementById('cli-layer')
  if (!layer) return
  layer.innerHTML = `
    <div class="cli-bar">
      <div class="cli-bar-left">
        <span class="cli-status-dot" id="cli-dot"></span>
        <span class="cli-title">Gemini CLI</span>
        <span class="cli-ver" id="cli-ver"></span>
        <button class="cli-pill cli-dir-pill" id="cli-dir-btn" type="button">
          <span class="cli-pill-ico">⌘</span>
          <span class="cli-pill-txt" id="cli-dir-txt"></span>
        </button>
      </div>
      <div class="cli-bar-right">
        <button class="cli-pill" id="cli-getkey-btn" type="button"></button>
        <button class="cli-pill" id="cli-auth-btn" type="button"></button>
        <button class="cli-pill" id="cli-proxy-btn" type="button"></button>
        <button class="cli-pill" id="cli-clear-btn" type="button"></button>
        <button class="cli-pill" id="cli-restart-btn" type="button"></button>
      </div>
    </div>
    <div class="cli-term-wrap">
      <div class="cli-term-host" id="cli-term-host"></div>
      <div class="cli-missing" id="cli-missing">
        <div class="cli-missing-card">
          <div class="cli-missing-title" id="cli-miss-title"></div>
          <div class="cli-missing-hint" id="cli-miss-hint"></div>
          <code class="cli-missing-cmd">npm install -g @google/gemini-cli</code>
          <div class="cli-missing-actions">
            <button class="btn-primary" id="cli-copy-install" type="button"></button>
            <button class="btn-ghost" id="cli-redetect" type="button"></button>
          </div>
        </div>
      </div>
    </div>`

  const dirBtn = document.getElementById('cli-dir-btn')
  const getKeyBtn = document.getElementById('cli-getkey-btn')
  const authBtn = document.getElementById('cli-auth-btn')
  const proxyBtn = document.getElementById('cli-proxy-btn')
  const clearBtn = document.getElementById('cli-clear-btn')
  const restartBtn = document.getElementById('cli-restart-btn')
  const copyInstallBtn = document.getElementById('cli-copy-install')
  const redetectBtn = document.getElementById('cli-redetect')

  dirBtn?.addEventListener('click', async () => {
    const st = await cliHub?.cliPickDir?.()
    if (st) {
      cliStatus = st
      updateCliUi()
    }
    focusCliPanel()
  })

  getKeyBtn?.addEventListener('click', () => {
    cliHub?.openRoute?.('aistudio', 'https://aistudio.google.com/app/apikey')
  })

  authBtn?.addEventListener('click', async () => {
    const nextType = cliStatus?.authType === 'vertex-ai' ? 'gemini-api-key' : 'vertex-ai'
    const wasRunning = !!cliStatus?.running
    if (wasRunning && term) {
      awaitingFirstOutput = true
      term.clear()
      term.write(`\x1b[2m⏳ ${cliTr('cli.bootingLine', { cwd: cliStatus?.cwd || '' })}\x1b[0m\r\n`)
    }
    const st = await cliHub?.cliSetAuthType?.(nextType)
    if (st) cliStatus = st
    if (!st?.running) awaitingFirstOutput = false
    updateCliUi()
    cliToast(cliTr('cli.authSwitched', { mode: nextType === 'vertex-ai' ? 'Vertex AI' : 'API Key' }))
    focusCliPanel()
  })

  proxyBtn?.addEventListener('click', async () => {
    const nextInherit = !(cliStatus?.inheritProxy !== false)
    const st = await cliHub?.cliSetInheritProxy?.(nextInherit)
    if (st) {
      cliStatus = st
      updateCliUi()
    }
    focusCliPanel()
  })

  clearBtn?.addEventListener('click', () => {
    term?.clear()
    focusCliPanel()
  })

  restartBtn?.addEventListener('click', async () => {
    await startCli({ forceRestart: true })
    cliToast(cliTr('cli.restarted'))
    focusCliPanel()
  })

  copyInstallBtn?.addEventListener('click', async () => {
    const cmd = 'npm install -g @google/gemini-cli'
    try {
      if (cliHub?.writeClipboard) await cliHub.writeClipboard(cmd)
      else await navigator.clipboard.writeText(cmd)
      cliToast(cliTr('cli.installCmdCopied'))
    } catch {}
  })

  redetectBtn?.addEventListener('click', async () => {
    await startCli({ detect: true })
    focusCliPanel()
  })
}

function updateCliUi() {
  const dot = document.getElementById('cli-dot')
  const ver = document.getElementById('cli-ver')
  const dirBtn = document.getElementById('cli-dir-btn')
  const dirTxt = document.getElementById('cli-dir-txt')
  const getKeyBtn = document.getElementById('cli-getkey-btn')
  const authBtn = document.getElementById('cli-auth-btn')
  const proxyBtn = document.getElementById('cli-proxy-btn')
  const clearBtn = document.getElementById('cli-clear-btn')
  const restartBtn = document.getElementById('cli-restart-btn')
  const missing = document.getElementById('cli-missing')
  const missTitle = document.getElementById('cli-miss-title')
  const missHint = document.getElementById('cli-miss-hint')
  const copyBtn = document.getElementById('cli-copy-install')
  const redetectBtn = document.getElementById('cli-redetect')
  if (!dot) return

  const st = cliStatus
  const running = !!st?.running
  const installed = st ? st.installed !== false : true
  dot.className = `cli-status-dot ${starting || awaitingFirstOutput ? 'starting' : (running ? 'on' : 'off')}`
  dot.title = starting || awaitingFirstOutput
    ? cliTr('cli.starting')
    : (running ? cliTr('cli.running') : cliTr('cli.exited', { code: st?.lastExitCode ?? 0 }))

  ver.textContent = st?.version ? `v${st.version}` : ''

  if (dirTxt && dirBtn) {
    dirTxt.textContent = st?.cwd ? shortDirName(st.cwd) : cliTr('cli.pickDir')
    dirBtn.title = st?.cwd ? `${st.cwd}\n${cliTr('cli.pickDirTitle')}` : cliTr('cli.pickDirTitle')
  }

  const authType = st?.authType === 'vertex-ai' ? 'vertex-ai' : 'gemini-api-key'
  if (getKeyBtn) {
    getKeyBtn.textContent = cliTr('cli.getApiKey')
    getKeyBtn.title = cliTr('cli.getApiKeyTitle')
    getKeyBtn.style.display = authType === 'vertex-ai' ? 'none' : ''
  }
  if (authBtn) {
    authBtn.textContent = cliTr(authType === 'vertex-ai' ? 'cli.authVertex' : 'cli.authApiKey')
    authBtn.title = cliTr('cli.authToggleTitle')
  }

  if (proxyBtn) {
    let proxyLabel = cliTr('cli.proxyOff')
    if (st?.inheritProxy !== false) {
      if (st?.proxySummary && st.proxySummary !== 'direct' && st.proxySummary !== 'off') {
        proxyLabel = cliTr('cli.proxyOn', { url: st.proxySummary.replace(/^https?:\/\//i, '') })
      } else {
        proxyLabel = cliTr('cli.proxyDirect')
      }
    }
    proxyBtn.textContent = proxyLabel
    proxyBtn.classList.toggle('on', st?.inheritProxy !== false && st?.proxySummary && st.proxySummary !== 'direct' && st.proxySummary !== 'off')
    proxyBtn.title = cliTr('cli.proxyToggleTitle')
  }

  if (clearBtn) clearBtn.textContent = cliTr('cli.clear')
  if (restartBtn) restartBtn.textContent = cliTr('cli.restart')

  if (missing) missing.classList.toggle('show', !installed)
  if (missTitle) missTitle.textContent = cliTr('cli.notInstalledTitle')
  if (missHint) missHint.textContent = cliTr('cli.notInstalledHint')
  if (copyBtn) copyBtn.textContent = cliTr('cli.copyInstallCmd')
  if (redetectBtn) redetectBtn.textContent = cliTr('cli.redetect')
}

async function startCli({ forceRestart = false, detect = false } = {}) {
  if (!cliHub || starting) return
  starting = true
  updateCliUi()
  try {
    const st = await cliHub.cliStatus?.({ detect })
    cliStatus = st || null
    updateCliUi()
    if (!st || st.installed === false) return
    if (!replayRestored && st.running) {
      const buf = await cliHub.cliReplay?.()
      replayRestored = true
      if (buf && term) term.write(buf)
      return
    }
    if (!st.running || forceRestart) {
      replayRestored = true
      awaitingFirstOutput = true
      if (term) {
        term.clear()
        term.write(`\x1b[2m⏳ ${cliTr('cli.bootingLine', { cwd: st.cwd })}\x1b[0m\r\n`)
      }
      try { fitAddon?.fit() } catch {}
      const cols = term?.cols || 100
      const rows = term?.rows || 28
      const nextSt = await cliHub.cliStart?.({ cols, rows, forceRestart })
      if (nextSt) cliStatus = nextSt
      updateCliUi()
    }
  } finally {
    starting = false
    updateCliUi()
  }
}

export function initCliPanel({ hub, tr, esc, toast, platform = 'darwin' }) {
  if (initialized) return
  initialized = true
  cliHub = hub
  cliTr = tr
  cliEsc = esc
  cliToast = toast
  cliPlatform = platform

  renderCliScaffold()

  const host = document.getElementById('cli-term-host')
  if (host && window.Terminal && window.FitAddon?.FitAddon) {
    term = new window.Terminal({
      cursorBlink: true,
      fontSize: 13,
      lineHeight: 1.35,
      scrollback: 5000,
      fontFamily: '"JetBrains Mono", "SF Mono", Menlo, Monaco, "PingFang SC", monospace',
      theme: getXtermTheme(),
      allowProposedApi: false,
    })
    fitAddon = new window.FitAddon.FitAddon()
    term.loadAddon(fitAddon)
    term.open(host)

    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown') return true
      const isMac = cliPlatform === 'darwin'
      const mod = isMac ? (e.metaKey && !e.ctrlKey) : (e.ctrlKey && !e.metaKey)
      if (mod && !e.altKey) {
        const k = (e.key || '').toLowerCase()
        if (!e.shiftKey && (k === 'k' || k === ',' || k === '\\' || e.code === 'Backslash' || (k >= '1' && k <= '9'))) {
          return false
        }
        if (k === 'c' && term.hasSelection()) {
          e.preventDefault()
          const sel = term.getSelection()
          if (cliHub?.writeClipboard) cliHub.writeClipboard(sel).catch(() => {})
          else navigator.clipboard?.writeText(sel).catch(() => {})
          term.clearSelection()
          return false
        }
        if (k === 'v') {
          if (!isMac || !cliHub?.readClipboard) {
            e.preventDefault()
            const read = cliHub?.readClipboard
              ? cliHub.readClipboard()
              : navigator.clipboard?.readText()
            read?.then((txt) => {
              if (txt) term.paste(txt)
            }).catch(() => {})
            return false
          }
          return true
        }
      }
      return true
    })

    term.onData((data) => {
      cliHub?.cliInput?.(data)
    })

    term.onResize(({ cols, rows }) => {
      cliHub?.cliResize?.(cols, rows)
    })

    const wrap = document.querySelector('.cli-term-wrap')
    wrap?.addEventListener('mousedown', () => {
      setTimeout(() => focusCliPanel(), 0)
    })
  }

  cliHub?.on?.('cli-data', (chunk) => {
    if (!chunk || !term) return
    if (awaitingFirstOutput) {
      awaitingFirstOutput = false
      term.write('\r\x1b[2K\x1b[1A\x1b[2K\r')
      updateCliUi()
      if (visibleState) focusCliPanel()
    }
    term.write(chunk)
  })

  cliHub?.on?.('cli-status', (st) => {
    cliStatus = st
    updateCliUi()
  })

  cliHub?.on?.('cli-exit', ({ code }) => {
    awaitingFirstOutput = false
    if (cliStatus) {
      cliStatus = { ...cliStatus, running: false, lastExitCode: code }
    }
    updateCliUi()
  })

  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    syncCliTheme()
  })

  updateCliUi()
}

export function layoutCliPanel(rect) {
  const layer = document.getElementById('cli-layer')
  if (!layer) return
  if (!rect || !rect.visible || rect.width <= 0 || rect.height <= 0) {
    if (visibleState) {
      visibleState = false
      layer.classList.remove('show')
      layer.setAttribute('aria-hidden', 'true')
      term?.blur()
    }
    return
  }

  layer.style.left = `${Math.round(rect.left)}px`
  layer.style.top = `${Math.round(rect.top)}px`
  layer.style.width = `${Math.round(rect.width)}px`
  layer.style.height = `${Math.round(rect.height)}px`

  const becameVisible = !visibleState
  visibleState = true
  layer.classList.add('show')
  layer.setAttribute('aria-hidden', 'false')

  requestAnimationFrame(() => {
    if (!visibleState) return
    try { fitAddon?.fit() } catch {}
    if (term) cliHub?.cliResize?.(term.cols, term.rows)
    if (becameVisible) {
      startCli()
    }
    if (rect.focus) focusCliPanel()
  })
}

export function focusCliPanel() {
  if (visibleState && cliStatus?.installed !== false) {
    term?.focus()
  }
}

export function blurCliPanel() {
  term?.blur()
}

export function syncCliTheme() {
  if (term) {
    term.options.theme = getXtermTheme()
  }
}

export function syncCliLocale(nextTr) {
  if (typeof nextTr === 'function') cliTr = nextTr
  updateCliUi()
}
