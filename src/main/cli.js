import { spawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { StringDecoder } from 'node:string_decoder'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { app } from 'electron'
import { getStore, scheduleSave } from './store.js'

const execFileAsync = promisify(execFile)
const MAX_REPLAY_BYTES = 65536
const MAX_RECENT_DIRS = 6

const PROXY_ENV_KEYS = [
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'ALL_PROXY',
  'http_proxy',
  'https_proxy',
  'all_proxy',
  'NO_PROXY',
  'no_proxy',
]

function isExecutableFile(p) {
  try {
    fs.accessSync(p, fs.constants.X_OK)
    return fs.statSync(p).isFile()
  } catch {
    return false
  }
}

function existingDir(p) {
  if (typeof p !== 'string' || !p.trim()) return null
  try {
    const resolved = path.resolve(p)
    if (fs.statSync(resolved).isDirectory()) return resolved
  } catch {}
  return null
}

function collectCandidateBins() {
  const home = os.homedir()
  const dirs = [
    ...(process.env.PATH || '').split(path.delimiter).filter(Boolean),
    path.join(home, '.local/node/bin'),
    path.join(home, '.npm-global/bin'),
    path.join(home, '.local/bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ]
  try {
    const nvmDir = path.join(home, '.nvm/versions/node')
    if (fs.existsSync(nvmDir)) {
      const vers = fs.readdirSync(nvmDir).sort((a, b) => compareSemver(parseSemver(b), parseSemver(a)))
      for (const v of vers) {
        dirs.push(path.join(nvmDir, v, 'bin'))
      }
    }
  } catch {}
  return [...new Set(dirs)]
}

function parseSemver(verStr) {
  const parts = String(verStr || '').trim().replace(/^v/i, '').split('.')
  return [
    parseInt(parts[0], 10) || 0,
    parseInt(parts[1], 10) || 0,
    parseInt(parts[2], 10) || 0,
  ]
}

function compareSemver(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] - b[i]
  }
  return 0
}

function isNodeScript(filePath) {
  if (!filePath) return false
  let target = filePath
  try { target = fs.realpathSync(filePath) } catch {}
  if (/\.(?:m|c)?js$/i.test(target)) return true
  try {
    const fd = fs.openSync(target, 'r')
    const buf = Buffer.alloc(128)
    const n = fs.readSync(fd, buf, 0, 128, 0)
    fs.closeSync(fd)
    const head = buf.slice(0, n).toString('utf8')
    return /^#!.*\bnode\b/i.test(head)
  } catch {
    return false
  }
}

async function detectPreferredNode(geminiBinPath = null) {
  const home = os.homedir()
  const dirs = [
    '/opt/homebrew/bin',
    '/usr/local/bin',
    ...(process.env.PATH || '').split(path.delimiter).filter(Boolean),
    ...(geminiBinPath ? [path.dirname(geminiBinPath)] : []),
    path.join(home, '.local/node/bin'),
  ]
  try {
    const nvmDir = path.join(home, '.nvm/versions/node')
    if (fs.existsSync(nvmDir)) {
      for (const v of fs.readdirSync(nvmDir).sort((a, b) => compareSemver(parseSemver(b), parseSemver(a)))) {
        dirs.push(path.join(nvmDir, v, 'bin'))
      }
    }
  } catch {}

  const seenReal = new Set()
  const candidates = []
  for (const d of dirs) {
    const cand = path.join(d, 'node')
    if (!isExecutableFile(cand)) continue
    let real = cand
    try { real = fs.realpathSync(cand) } catch {}
    if (seenReal.has(real)) continue
    seenReal.add(real)
    candidates.push(cand)
  }

  const probed = await Promise.all(
    candidates.map(async (bin) => {
      try {
        const { stdout } = await execFileAsync(bin, ['-v'], { timeout: 1500 })
        const version = (stdout || '').trim().replace(/^v/i, '')
        return { bin, version, semver: parseSemver(version) }
      } catch {
        return null
      }
    }),
  )

  let best = null
  for (const item of probed) {
    if (!item) continue
    if (!best || compareSemver(item.semver, best.semver) > 0) best = item
  }
  return best || { bin: null, version: null }
}

function resolvePythonBin() {
  const dirs = [
    ...(process.env.PATH || '').split(path.delimiter).filter(Boolean),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
  ]
  for (const d of dirs) {
    const cand = path.join(d, 'python3')
    if (isExecutableFile(cand)) return cand
  }
  return 'python3'
}

function normalizeProxyRule(rule) {
  if (!rule || typeof rule !== 'string') return ''
  const first = rule.split(';')[0].trim()
  if (!first) return ''
  if (first.includes('=')) {
    const idx = first.indexOf('=')
    return normalizeProxyRule(first.slice(idx + 1))
  }
  return /^[a-z0-9+.-]+:\/\//i.test(first) ? first : `http://${first}`
}

function parseSystemPacString(pac) {
  if (!pac || typeof pac !== 'string') return ''
  for (const seg of pac.split(';')) {
    const s = seg.trim()
    if (!s || /^DIRECT$/i.test(s)) continue
    const m = s.match(/^(HTTPS?|PROXY|SOCKS5|SOCKS4?)\s+([^\s]+)$/i)
    if (!m) continue
    const kind = m[1].toUpperCase()
    const hostPort = m[2]
    if (kind === 'SOCKS5' || kind === 'SOCKS4' || kind === 'SOCKS') {
      return `socks5://${hostPort}`
    }
    if (kind === 'HTTPS') return `https://${hostPort}`
    return `http://${hostPort}`
  }
  return ''
}

export class GeminiCliManager {
  constructor(ctx) {
    this.ctx = ctx
    this.proc = null
    this.decoder = null
    this.replayBuf = ''
    this.binPath = null
    this.version = null
    this.nodeBin = null
    this.nodeVersion = null
    this.detectPromise = null
    this.lastExitCode = null
    this.proxySummary = ''
    this.cols = 100
    this.rows = 28
    this.generation = 0
    this.startPromise = null
    this.startRevision = 0
    this.stopPromise = null
    this.bracketedPaste = false
    this.outputTail = ''
  }

  get running() {
    return !!(this.proc && !this.proc.killed && this.proc.exitCode === null)
  }

  get bridgePath() {
    return path.join(this.ctx.ROOT, 'scripts/pty_bridge.py')
  }

  ensureCliPrefs() {
    const data = getStore()
    if (!data.prefs.cli || typeof data.prefs.cli !== 'object') {
      data.prefs.cli = { cwd: '', inheritProxy: true, recentDirs: [], authType: 'gemini-api-key' }
    }
    if (!Array.isArray(data.prefs.cli.recentDirs)) data.prefs.cli.recentDirs = []
    if (typeof data.prefs.cli.inheritProxy !== 'boolean') data.prefs.cli.inheritProxy = true
    data.prefs.cli.authType = data.prefs.cli.authType === 'vertex-ai' ? 'vertex-ai' : 'gemini-api-key'
    return data.prefs.cli
  }

  effectiveCwd(override = null) {
    const cli = this.ensureCliPrefs()
    return existingDir(override) || existingDir(cli.cwd) || os.homedir()
  }

  setCwd(dir) {
    const valid = existingDir(dir)
    if (!valid) return null
    const cli = this.ensureCliPrefs()
    cli.cwd = valid
    cli.recentDirs = [valid, ...cli.recentDirs.filter((d) => d !== valid)].slice(0, MAX_RECENT_DIRS)
    scheduleSave()
    this.emitStatus()
    return valid
  }

  setInheritProxy(inherit) {
    const cli = this.ensureCliPrefs()
    cli.inheritProxy = !!inherit
    scheduleSave()
    this.emitStatus()
    return cli.inheritProxy
  }

  setAuthType(authType) {
    const cli = this.ensureCliPrefs()
    cli.authType = authType === 'vertex-ai' ? 'vertex-ai' : 'gemini-api-key'
    scheduleSave()
    this.emitStatus()
    return cli.authType
  }

  writeSystemSettingsFile(authType) {
    const type = authType === 'vertex-ai' ? 'vertex-ai' : 'gemini-api-key'
    const filePath = path.join(app.getPath('userData'), 'gemini-cli-settings.json')
    try {
      fs.writeFileSync(
        filePath,
        JSON.stringify({ security: { auth: { selectedType: type, enforcedType: type } } }, null, 2),
        'utf8',
      )
      return filePath
    } catch {
      return null
    }
  }

  async detectBinary(force = false) {
    if (!force && this.binPath && this.version !== null) {
      return {
        installed: true,
        binPath: this.binPath,
        version: this.version,
        nodeBin: this.nodeBin,
        nodeVersion: this.nodeVersion,
      }
    }
    if (this.detectPromise) return this.detectPromise
    this.detectPromise = (async () => {
      const dirs = collectCandidateBins()
      let found = null
      for (const d of dirs) {
        const cand = path.join(d, 'gemini')
        if (isExecutableFile(cand)) {
          found = cand
          break
        }
      }
      this.binPath = found
      this.version = null
      const bestNode = await detectPreferredNode(found)
      this.nodeBin = bestNode.bin
      this.nodeVersion = bestNode.version
      if (!found) {
        return { installed: false, binPath: null, version: null, nodeBin: this.nodeBin, nodeVersion: this.nodeVersion }
      }
      try {
        const extraPath = [
          ...(this.nodeBin ? [path.dirname(this.nodeBin)] : []),
          ...dirs,
          path.dirname(found),
        ]
        const env = { ...process.env, PATH: [...new Set(extraPath)].join(path.delimiter) }
        const { stdout } = this.nodeBin && isNodeScript(found)
          ? await execFileAsync(this.nodeBin, [found, '--version'], { timeout: 3000, env })
          : await execFileAsync(found, ['--version'], { timeout: 3000, env })
        this.version = (stdout || '').trim().split(/\r?\n/)[0] || 'unknown'
      } catch {
        this.version = ''
      }
      return {
        installed: true,
        binPath: this.binPath,
        version: this.version,
        nodeBin: this.nodeBin,
        nodeVersion: this.nodeVersion,
      }
    })()
    try {
      return await this.detectPromise
    } finally {
      this.detectPromise = null
    }
  }

  async resolveProxyEnv(prefs) {
    const cli = prefs?.cli || { inheritProxy: true }
    if (cli.inheritProxy === false) {
      return { envPatch: {}, summary: 'off' }
    }
    const proxy = prefs?.proxy || { mode: 'system', rules: '', bypass: '' }
    if (proxy.mode === 'direct') {
      return { envPatch: {}, summary: 'direct' }
    }
    let proxyUrl = ''
    if (proxy.mode === 'custom' && proxy.rules) {
      proxyUrl = normalizeProxyRule(proxy.rules)
    } else {
      try {
        const pac = await this.ctx.ses?.resolveProxy?.('https://generativelanguage.googleapis.com')
        proxyUrl = parseSystemPacString(pac)
      } catch {}
      if (!proxyUrl) {
        proxyUrl = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy || ''
      }
    }
    if (!proxyUrl) {
      return { envPatch: {}, summary: 'direct' }
    }
    let proxyHost
    try { proxyHost = new URL(proxyUrl).host } catch { return { envPatch: {}, summary: 'direct' } }
    const bypass = (proxy.bypass || 'localhost,127.0.0.1')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && s.toLowerCase() !== '<local>')
      .join(',') || 'localhost,127.0.0.1'
    return {
      envPatch: {
        HTTP_PROXY: proxyUrl,
        HTTPS_PROXY: proxyUrl,
        ALL_PROXY: proxyUrl,
        http_proxy: proxyUrl,
        https_proxy: proxyUrl,
        all_proxy: proxyUrl,
        NO_PROXY: bypass,
        no_proxy: bypass,
      },
      summary: proxyHost,
    }
  }

  async getStatus({ detect = false } = {}) {
    if (detect || !this.binPath) {
      await this.detectBinary(detect)
    }
    const cli = this.ensureCliPrefs()
    const cwd = this.effectiveCwd()
    const prefs = getStore().prefs
    if (!this.running) {
      const { summary } = await this.resolveProxyEnv(prefs).catch(() => ({ summary: 'off' }))
      this.proxySummary = summary
    }
    return {
      running: this.running,
      installed: !!this.binPath,
      version: this.version,
      nodeVersion: this.nodeVersion,
      binPath: this.binPath,
      cwd,
      recentDirs: cli.recentDirs.filter((d) => !!existingDir(d)),
      inheritProxy: cli.inheritProxy !== false,
      authType: cli.authType,
      proxySummary: this.proxySummary || 'off',
      pid: this.proc?.pid || null,
      lastExitCode: this.lastExitCode,
    }
  }

  emitStatus() {
    this.getStatus().then((st) => {
      const wc = this.ctx.win?.webContents
      if (wc && !wc.isDestroyed()) wc.send('cli-status', st)
    }).catch(() => {})
  }

  appendReplay(chunkStr) {
    if (!chunkStr) return
    this.replayBuf += chunkStr
    if (this.replayBuf.length > MAX_REPLAY_BYTES) {
      this.replayBuf = this.replayBuf.slice(this.replayBuf.length - MAX_REPLAY_BYTES)
    }
  }

  getReplayBuffer() {
    return this.replayBuf
  }

  async start(opts = {}) {
    if (this.startPromise && !opts.forceRestart) return this.startPromise
    const pending = this.startPromise
    const revision = ++this.startRevision
    const run = (async () => {
      await pending?.catch(() => {})
      await this.stopPromise
      if (revision !== this.startRevision) return this.getStatus()
      return this._startInternal(opts, revision)
    })().finally(() => {
      if (this.startPromise === run) this.startPromise = null
    })
    this.startPromise = run
    return run
  }

  async _startInternal({ cols, rows, cwd, forceRestart = false }, revision) {
    if (Number.isFinite(cols)) this.cols = Math.max(20, Math.min(400, Math.round(cols)))
    if (Number.isFinite(rows)) this.rows = Math.max(5, Math.min(160, Math.round(rows)))
    if (cwd) this.setCwd(cwd)

    if (this.running) {
      if (!forceRestart) return this.getStatus()
      await this.stopProcess()
    }

    const det = await this.detectBinary()
    if (!det.installed || !det.binPath) {
      return this.getStatus()
    }

    const prefs = getStore().prefs
    const workDir = this.effectiveCwd()
    const { envPatch, summary } = await this.resolveProxyEnv(prefs)
    if (revision !== this.startRevision) return this.getStatus()
    this.proxySummary = summary
    this.lastExitCode = null
    if (forceRestart) this.replayBuf = ''

    const baseEnv = { ...process.env }
    for (const k of PROXY_ENV_KEYS) delete baseEnv[k]
    const dirs = [
      ...(det.nodeBin ? [path.dirname(det.nodeBin)] : []),
      ...collectCandidateBins(),
      path.dirname(det.binPath),
    ]
    baseEnv.PATH = [...new Set(dirs)].join(path.delimiter)
    baseEnv.TERM = 'xterm-256color'
    baseEnv.COLORTERM = 'truecolor'
    const authType = this.ensureCliPrefs().authType
    const sysSettingsPath = this.writeSystemSettingsFile(authType)
    if (sysSettingsPath) {
      baseEnv.GEMINI_CLI_SYSTEM_SETTINGS_PATH = sysSettingsPath
    }
    Object.assign(baseEnv, envPatch)

    const useDirectNode = !!(det.nodeBin && isNodeScript(det.binPath))
    if (useDirectNode) baseEnv.GEMINI_CLI_NO_RELAUNCH = 'true'
    const targetCmd = useDirectNode
      ? [det.nodeBin, '--max-old-space-size=8192', det.binPath]
      : [det.binPath]

    const gen = ++this.generation
    const pyBin = resolvePythonBin()
    const child = spawn(
      pyBin,
      [this.bridgePath, '--cols', String(this.cols), '--rows', String(this.rows), '--', ...targetCmd],
      {
        cwd: workDir,
        env: baseEnv,
        stdio: ['pipe', 'pipe', 'pipe'],
      },
    )

    this.proc = child
    this.bracketedPaste = false
    this.outputTail = ''
    let spawnError = null
    child.stdin.on('error', () => {})
    this.decoder = new StringDecoder('utf8')

    const broadcastText = (text) => {
      if (!text || this.generation !== gen) return
      this.appendReplay(text)
      const wc = this.ctx.win?.webContents
      if (wc && !wc.isDestroyed()) wc.send('cli-data', text)
    }

    child.stdout.on('data', (buf) => {
      if (this.generation !== gen) return
      const output = this.decoder.write(buf)
      const sequence = this.outputTail + output
      for (const match of sequence.matchAll(/\x1b\[\?(?:\d+;)*2004(?:;\d+)*([hl])/g)) {
        this.bracketedPaste = match[1] === 'h'
      }
      this.outputTail = sequence.match(/\x1b(?:\[\?[0-9;]*)?$/)?.[0].slice(-64) || ''
      broadcastText(output)
    })

    child.stderr.on('data', (buf) => {
      if (this.generation !== gen) return
      broadcastText(buf.toString('utf8'))
    })

    child.on('close', (code, signal) => {
      if (this.generation !== gen) return
      const tail = this.decoder?.end()
      if (tail) broadcastText(tail)
      this.proc = null
      this.decoder = null
      this.lastExitCode = code ?? (signal ? 128 + (os.constants.signals[signal] || 0) : spawnError ? 1 : 0)
      const wc = this.ctx.win?.webContents
      if (wc && !wc.isDestroyed()) wc.send('cli-exit', { code: this.lastExitCode })
      this.emitStatus()
    })

    child.on('error', (err) => {
      if (this.generation !== gen) return
      broadcastText(`\r\n[Gemini CLI error: ${err?.message || err}]\r\n`)
      spawnError = err
    })

    const st = await this.getStatus()
    const wc = this.ctx.win?.webContents
    if (wc && !wc.isDestroyed()) wc.send('cli-status', st)
    return st
  }

  write(data) {
    if (typeof data !== 'string' || !data || !this.running || !this.proc?.stdin?.writable) return false
    if (this.proc.stdin.writableLength > 1024 * 1024 || Buffer.byteLength(data, 'utf8') > 1024 * 1024) return false
    const frame = JSON.stringify({ t: 'in', d: Buffer.from(data, 'utf8').toString('base64') })
    try {
      this.proc.stdin.write(`${frame}\n`)
      return true
    } catch {
      return false
    }
  }

  async sendText(text) {
    if (typeof text !== 'string') return false
    const clean = text.replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '').trim()
    if (!clean) return false
    if (!this.running) {
      const st = await this.start()
      if (!st.running) return false
    }
    const child = this.proc
    const deadline = Date.now() + 3000
    while (this.proc === child && this.running && !this.bracketedPaste && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    if (this.proc !== child || !this.bracketedPaste) return false
    const payload = '\x1b[200~' + clean + '\x1b[201~'
    return this.write(payload)
  }

  resize(cols, rows) {
    if (!Number.isFinite(cols) || !Number.isFinite(rows)) return
    this.cols = Math.max(20, Math.min(400, Math.round(cols)))
    this.rows = Math.max(5, Math.min(160, Math.round(rows)))
    if (!this.running || !this.proc?.stdin?.writable) return
    try {
      this.proc.stdin.write(`${JSON.stringify({ t: 'resize', cols: this.cols, rows: this.rows })}\n`)
    } catch {}
  }

  stop() {
    this.startRevision++
    this.startPromise = null
    return this.stopProcess()
  }

  stopProcess() {
    const child = this.proc
    if (!child) return this.stopPromise || Promise.resolve()
    this.generation++
    this.proc = null
    this.decoder = null
    this.stopPromise = new Promise((resolve) => {
      let done = false
      const finish = () => {
        if (done) return
        done = true
        clearTimeout(timer)
        resolve()
      }
      const timer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) {
          try { child.kill('SIGKILL') } catch {}
        }
        finish()
      }, 900)
      child.once('close', finish)
      try {
        if (child.stdin?.writable) child.stdin.end()
      } catch {}
      try {
        child.kill('SIGTERM')
      } catch {}
    }).finally(() => { this.stopPromise = null })
    return this.stopPromise
  }

  dispose() {
    void this.stop()
  }
}
