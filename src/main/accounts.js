'use strict'

/*
 * 单窗口多开：所有账号都装进主窗口的 <webview> 里。
 * 每个账号仍是独立的 session 分区（Cookie / localStorage / IndexedDB 隔离），
 * 主进程负责分区、LINE 扩展、登录探测和视图注册；窗口与标签切换由渲器完成。
 */

const { BrowserWindow, session, shell, webContents } = require('electron')
const crypto = require('node:crypto')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { ElectronChromeExtensions } = require('electron-chrome-extensions')
const { log } = require('./log')

const WA_URL = 'https://web.whatsapp.com/'
const LINE_GW_URL = 'https://line-chrome-gw.line-apps.com/'
const ALLOWED_PERMISSIONS = [
  'notifications',
  'media',
  'clipboard-read',
  'clipboard-sanitized-write',
  'fullscreen',
  'pointerLock'
]

function platformLabel(platform) {
  return platform === 'line' ? 'LINE' : 'WhatsApp'
}

function chromeUserAgent() {
  const chrome = process.versions.chrome || '120.0.0.0'
  let plat = 'X11; Linux x86_64'
  if (process.platform === 'darwin') plat = 'Macintosh; Intel Mac OS X 10_15_7'
  else if (process.platform === 'win32') plat = 'Windows NT 10.0; Win64; x64'
  return `Mozilla/5.0 (${plat}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome} Safari/537.36`
}

function sanitizeNote(note, fallback) {
  const text = typeof note === 'string' ? note.trim().slice(0, 60) : ''
  return text || fallback
}

class AccountManager {
  constructor(options) {
    this.store = options.store
    this.configStore = options.configStore
    this.iconPath = options.iconPath
    this.preloadPath = options.preloadPath
    this.preloadUrl = options.preloadUrl
    this.extensionPath = options.extensionPath
    this.getMainWindow = options.getMainWindow || (() => null)
    this.isQuitting = options.isQuitting
    this.onChange = options.onChange || (() => {})

    this.openSet = new Set()
    this.states = new Map()
    this.extSystems = new Map()
    this.lineExtIds = new Map()
    this.sessionsReady = new WeakSet()
    this.viewByAccount = new Map()
    this.viewAccount = new Map()
    this.auxWindows = new Map()

    this.pollTimer = setInterval(() => {
      this.pollLineLogin().catch(() => {})
    }, 5000)
    if (typeof this.pollTimer.unref === 'function') this.pollTimer.unref()
  }

  dispose() {
    clearInterval(this.pollTimer)
  }

  notify() {
    try {
      this.onChange()
    } catch (err) {
      log('onChange failed', String(err))
    }
  }

  snapshotItem(acc) {
    const state = this.states.get(acc.id)
    return {
      id: acc.id,
      platform: acc.platform,
      note: acc.note,
      createdAt: acc.createdAt,
      opened: this.openSet.has(acc.id),
      login: state?.login || 'unknown'
    }
  }

  snapshot() {
    return this.store
      .list()
      .map((acc) => this.snapshotItem(acc))
      .sort((a, b) => a.createdAt - b.createdAt)
  }

  setLogin(id, value) {
    const state = this.states.get(id) || {}
    if (state.login === value) return
    state.login = value
    this.states.set(id, state)
    this.notify()
  }

  setupSession(ses) {
    if (this.sessionsReady.has(ses)) return
    this.sessionsReady.add(ses)
    try {
      ses.setUserAgent(chromeUserAgent())
    } catch (err) {
      log('setUserAgent failed', String(err))
    }
    try {
      ses.setPermissionRequestHandler((_wc, permission, callback) => {
        callback(ALLOWED_PERMISSIONS.includes(permission))
      })
      ses.setPermissionCheckHandler((_wc, permission) => ALLOWED_PERMISSIONS.includes(permission))
    } catch (err) {
      log('permission handler failed', String(err))
    }
  }

  async ensureLineExtension(acc, ses) {
    if (this.lineExtIds.has(acc.id)) return this.lineExtIds.get(acc.id)
    try {
      const loaded = await ses.extensions.loadExtension(this.extensionPath, { allowFileAccess: true })
      log('LINE extension loaded', loaded.id, loaded.version)
      this.lineExtIds.set(acc.id, loaded.id)
      return loaded.id
    } catch (err) {
      const all = ses.extensions.getAllExtensions()
      const found = all.find((e) => e.name === 'LINE')
      if (found) {
        this.lineExtIds.set(acc.id, found.id)
        return found.id
      }
      throw err
    }
  }

  ensureExtSystem(acc, ses) {
    if (this.extSystems.has(acc.id)) return this.extSystems.get(acc.id)
    const sys = new ElectronChromeExtensions({
      session: ses,
      createTab: (details) => this.createAuxTab(acc, details),
      createWindow: (details) => this.createAuxWindow(acc, details),
      removeWindow: async (bw) => {
        if (bw && !bw.isDestroyed()) bw.close()
      }
    })
    this.extSystems.set(acc.id, sys)
    return sys
  }

  async prepareAccount(acc) {
    const ses = session.fromPartition(acc.partition)
    this.setupSession(ses)
    if (acc.platform === 'line') {
      try {
        this.ensureExtSystem(acc, ses)
      } catch (err) {
        log('ensureExtSystem failed', String(err))
      }
      try {
        await this.ensureLineExtension(acc, ses)
      } catch (err) {
        log('LINE extension load error', String(err && err.stack ? err.stack : err))
      }
    }
    return ses
  }

  lineErrorDataUrl() {
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>魔力翻</title></head><body style="background:#07070d;color:#9ff;font-family:sans-serif;padding:40px"><h2>LINE 扩展没有加载成功</h2><p>请查看日志 %APPDATA%\\MoLiFan\\logs\\main.log，然后关闭账号重试。</p></body></html>`
    return 'data:text/html;charset=utf-8,' + encodeURIComponent(html)
  }

  viewUrlFor(acc) {
    const mockDir = process.env.MLF_MOCK_DIR
    if (mockDir) {
      const file = path.join(mockDir, acc.platform === 'line' ? 'mock-line.html' : 'mock-wa.html')
      const url = pathToFileURL(file)
      url.searchParams.set('mlf_platform', acc.platform)
      return url.href
    }
    if (acc.platform === 'wa') return WA_URL
    const extId = this.lineExtIds.get(acc.id)
    return extId ? `chrome-extension://${extId}/index.html` : this.lineErrorDataUrl()
  }

  markRestoredOpen() {
    for (const acc of this.store.list()) {
      if (!acc.wasOpen) continue
      this.openSet.add(acc.id)
      this.states.set(acc.id, { login: 'loading' })
    }
  }

  /** Open (or return view info for) an account inside the single main window. */
  async open(id) {
    const acc = this.store.get(id)
    if (!acc) return { ok: false, code: 'NOT_FOUND' }
    const wasOpened = this.openSet.has(id)
    if (!wasOpened) {
      const limit = Number(this.configStore.get().maxAccounts) || 50
      if (this.openSet.size >= limit) return { ok: false, code: 'LIMIT', limit }
    }
    await this.prepareAccount(acc)
    if (!wasOpened) {
      this.openSet.add(id)
      acc.wasOpen = true
      this.store.saveDebounced()
      this.states.set(id, { login: 'loading' })
      this.notify()
    }
    return {
      ok: true,
      view: {
        partition: acc.partition,
        url: this.viewUrlFor(acc),
        preloadUrl: this.preloadUrl
      }
    }
  }

  async add(payload) {
    const platform = payload?.platform === 'line' ? 'line' : payload?.platform === 'wa' ? 'wa' : null
    if (!platform) return { ok: false, code: 'BAD_PLATFORM' }
    const id = crypto.randomUUID()
    const fallback = `${platformLabel(platform)} ${this.store.list().filter((a) => a.platform === platform).length + 1}`
    const note = sanitizeNote(payload?.note, fallback)
    const acc = {
      id,
      platform,
      note,
      partition: `persist:mlf-${platform}-${id.replace(/-/g, '')}`,
      createdAt: Date.now(),
      wasOpen: false
    }
    this.store.add(acc)
    this.notify()

    let limitReached = false
    let limit = Number(this.configStore.get().maxAccounts) || 50
    const res = await this.open(id)
    if (!res.ok) {
      if (res.code === 'LIMIT') {
        limitReached = true
        limit = res.limit
      } else {
        log('add: open failed', res.code, res.error || '')
      }
    }
    return { ok: true, account: this.snapshotItem(acc), limitReached, limit }
  }

  async close(id) {
    const acc = this.store.get(id)
    if (!acc) return { ok: false, code: 'NOT_FOUND' }
    this.openSet.delete(id)
    this.states.delete(id)
    acc.wasOpen = false
    this.store.saveNow()
    const wc = this.viewByAccount.get(id)
    if (wc) {
      this.viewByAccount.delete(id)
      this.viewAccount.delete(wc.id)
      const sys = this.extSystems.get(id)
      if (sys) {
        try {
          sys.removeTab(wc)
        } catch {
          // guest may already be gone
        }
      }
    }
    this.notify()
    return { ok: true }
  }

  async rename(id, note) {
    const acc = this.store.get(id)
    if (!acc) return { ok: false, code: 'NOT_FOUND' }
    acc.note = sanitizeNote(note, acc.note)
    this.store.saveNow()
    this.notify()
    return { ok: true, account: this.snapshotItem(acc) }
  }

  async remove(id) {
    const acc = this.store.get(id)
    if (!acc) return { ok: false, code: 'NOT_FOUND' }
    this.openSet.delete(id)
    this.states.delete(id)
    const wc = this.viewByAccount.get(id)
    this.viewByAccount.delete(id)
    if (wc) this.viewAccount.delete(wc.id)
    this.closeAuxWindows(id)
    this.lineExtIds.delete(id)
    this.extSystems.delete(id)
    try {
      const ses = session.fromPartition(acc.partition)
      await ses.clearStorageData()
      await ses.clearCache()
      if (typeof ses.clearAuthCache === 'function') await ses.clearAuthCache()
    } catch (err) {
      log('clear partition failed', String(err))
    }
    this.store.remove(id)
    this.notify()
    return { ok: true }
  }

  /** Called by the renderer once a <webview> guest exists. */
  registerView(accountId, wcId) {
    const acc = this.store.get(accountId)
    if (!acc) return { ok: false, code: 'NOT_FOUND' }
    const wc = webContents.fromId(Number(wcId))
    if (!wc) return { ok: false, code: 'NO_WEB_CONTENTS' }
    if (this.viewAccount.get(wc.id) === accountId) return { ok: true }

    const prev = this.viewByAccount.get(accountId)
    if (prev && prev.id !== wc.id) this.viewAccount.delete(prev.id)
    this.viewByAccount.set(accountId, wc)
    this.viewAccount.set(wc.id, accountId)

    wc.once('destroyed', () => {
      if (this.viewByAccount.get(accountId) === wc) this.viewByAccount.delete(accountId)
      this.viewAccount.delete(wc.id)
    })

    const sys = this.extSystems.get(accountId)
    if (sys) {
      try {
        sys.addTab(wc, this.getMainWindow())
      } catch (err) {
        log('addTab failed', String(err))
      }
    }

    wc.on('console-message', (event, ...args) => {
      try {
        const message =
          event && typeof event === 'object' && 'message' in event ? String(event.message) : String(args[1] || '')
        if (message.includes('[mlf]')) log(`[${acc.platform} console] ${message}`)
      } catch {
        // ignore
      }
    })

    if (acc.platform === 'line') {
      wc.setWindowOpenHandler(({ url }) => {
        if (/^https?:\/\//i.test(url)) {
          try {
            shell.openExternal(url).catch(() => {})
          } catch {
            // ignore
          }
          return { action: 'deny' }
        }
        return { action: 'allow', overrideBrowserWindowOptions: this.auxWindowOptions(acc, true) }
      })
      wc.on('did-create-window', (child) => {
        try {
          // LINE uses window.open for profile, sticker and sandbox surfaces.
          // Register those webContents with the extension bridge so chrome.*
          // APIs keep working in the child window as they do in the main view.
          this.configureAuxWindow(acc, child)
        } catch (err) {
          log('did-create-window handler failed', String(err))
        }
      })
    } else {
      wc.setWindowOpenHandler(({ url }) => {
        if (/^https?:\/\//i.test(url)) {
          try {
            shell.openExternal(url).catch(() => {})
          } catch {
            // ignore
          }
        }
        return { action: 'deny' }
      })
      wc.on('will-navigate', (event, target) => {
        let host = ''
        try {
          host = new URL(target).hostname
        } catch {
          host = ''
        }
        if (host === 'web.whatsapp.com') return
        if (/^https?:\/\//i.test(target)) {
          event.preventDefault()
          try {
            shell.openExternal(target).catch(() => {})
          } catch {
            // ignore
          }
        }
      })
    }

    return { ok: true }
  }

  trackAuxWindow(acc, win) {
    if (!win || win.isDestroyed()) return
    let set = this.auxWindows.get(acc.id)
    if (!set) {
      set = new Set()
      this.auxWindows.set(acc.id, set)
    }
    set.add(win)
    win.on('closed', () => {
      const s = this.auxWindows.get(acc.id)
      if (s) s.delete(win)
    })
  }

  registerExtensionTab(acc, wc, win) {
    if (!wc || wc.isDestroyed()) return
    const sys = this.extSystems.get(acc.id)
    if (!sys) return
    try {
      sys.addTab(wc, win)
      log('LINE auxiliary tab registered', acc.id.slice(0, 8), wc.id, process.platform)
    } catch (err) {
      log('add auxiliary LINE tab failed', String(err && err.stack ? err.stack : err))
    }
  }

  configureAuxWindow(acc, win, { focus = true } = {}) {
    if (!win || win.isDestroyed()) return
    this.trackAuxWindow(acc, win)
    this.registerExtensionTab(acc, win.webContents, win)

    // Windows can keep a window created by window.open hidden when the
    // opener supplied popup feature flags. Explicitly show it once Electron
    // has a first frame so LINE's profile, remark and sticker surfaces are
    // interactive on every desktop platform.
    const showWindow = () => {
      try {
        if (!win.isDestroyed()) {
          if (focus) {
            win.show()
            win.focus()
          } else {
            win.showInactive()
          }
        }
      } catch (err) {
        log('show LINE auxiliary window failed', String(err))
      }
    }
    win.once('ready-to-show', showWindow)
    win.webContents.once('did-finish-load', showWindow)

    // A LINE popup may open another extension popup. Keep those child
    // windows in the same extension session and allow the bridge to expose
    // chrome.* APIs to them too.
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) {
        try {
          shell.openExternal(url).catch(() => {})
        } catch {
          // ignore
        }
        return { action: 'deny' }
      }
      return { action: 'allow', overrideBrowserWindowOptions: this.auxWindowOptions(acc, true) }
    })
    win.webContents.on('did-create-window', (child) => {
      try {
        this.configureAuxWindow(acc, child)
      } catch (err) {
        log('nested LINE auxiliary window failed', String(err && err.stack ? err.stack : err))
      }
    })
  }

  /** Early registration for <webview> guests, before dom-ready fires. */
  attachGuestBySession(wc) {
    try {
      if (!wc || wc.isDestroyed()) return false
      if (this.viewAccount.has(wc.id)) return true
      const guestSession = wc.session
      for (const acc of this.store.list()) {
        let ses = null
        try {
          ses = session.fromPartition(acc.partition)
        } catch {
          ses = null
        }
        if (!ses) continue
        const same = ses === guestSession || (ses.storagePath && guestSession && ses.storagePath === guestSession.storagePath)
        if (!same) continue
        const res = this.registerView(acc.id, wc.id)
        if (res.ok) log('webview guest attached', acc.platform, acc.id.slice(0, 8))
        return res.ok
      }
    } catch (err) {
      log('attachGuestBySession failed', String(err))
    }
    return false
  }

  broadcastConfig(configured) {
    const payload = { configured: !!configured }
    for (const wc of this.viewByAccount.values()) {
      try {
        if (wc && !wc.isDestroyed()) wc.send('mlf:config-changed', payload)
      } catch {
        // ignore
      }
    }
    for (const set of this.auxWindows.values()) {
      for (const win of set) {
        try {
          if (win && !win.isDestroyed()) win.webContents.send('mlf:config-changed', payload)
        } catch {
          // ignore
        }
      }
    }
  }

  handlePageState(event, payload) {
    try {
      if (typeof payload?.loggedIn !== 'boolean') return
      const accountId = this.viewAccount.get(event.sender.id)
      if (!accountId) return
      const acc = this.store.get(accountId)
      if (!acc) return
      if (acc.platform === 'wa') {
        this.setLogin(accountId, payload.loggedIn ? 'logged-in' : 'logged-out')
      } else if (payload.loggedIn) {
        this.setLogin(accountId, 'logged-in')
      }
    } catch (err) {
      log('handlePageState failed', String(err))
    }
  }

  async pollLineLogin() {
    for (const id of [...this.openSet]) {
      const acc = this.store.get(id)
      if (!acc || acc.platform !== 'line') continue
      try {
        const ses = session.fromPartition(acc.partition)
        const list = await ses.cookies.get({ url: LINE_GW_URL, name: 'lct' })
        this.setLogin(id, list && list.length > 0 ? 'logged-in' : 'logged-out')
      } catch {
        // ignore
      }
    }
  }

  auxWindowOptions(acc, popup) {
    const options = {
      width: popup ? 900 : 980,
      height: popup ? 680 : 760,
      autoHideMenuBar: true,
      backgroundColor: '#0a0a12',
      icon: this.iconPath,
      webPreferences: {
        session: session.fromPartition(acc.partition),
        // Keep a string partition alongside the Session object. Electron's
        // Windows popup path has historically been more reliable when both
        // forms identify the same storage partition.
        partition: acc.partition,
        preload: this.preloadPath,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        nativeWindowOpen: true,
        spellcheck: false,
        backgroundThrottling: false,
        additionalArguments: [`--mlf-account=${acc.id}`, '--mlf-platform=aux']
      }
    }
    return options
  }

  async createAuxWindow(acc, details) {
    const rawUrl = details?.url
    const target = Array.isArray(rawUrl) ? rawUrl[0] : rawUrl || 'about:blank'
    const options = this.auxWindowOptions(acc, false)
    if (typeof details?.width === 'number') options.width = Math.min(2000, Math.max(300, details.width))
    if (typeof details?.height === 'number') options.height = Math.min(1400, Math.max(240, details.height))
    if (typeof details?.left === 'number') options.x = Math.round(details.left)
    if (typeof details?.top === 'number') options.y = Math.round(details.top)
    const win = new BrowserWindow(options)
    this.configureAuxWindow(acc, win, { focus: details?.focused !== false })
    win.loadURL(target).catch(() => {})
    return win
  }

  async createAuxTab(acc, details) {
    const win = await this.createAuxWindow(acc, details || {})
    return [win.webContents, win]
  }

  closeAuxWindows(accountId) {
    const set = this.auxWindows.get(accountId)
    if (!set) return
    for (const win of [...set]) {
      try {
        if (!win.isDestroyed()) win.close()
      } catch {
        // ignore
      }
    }
    this.auxWindows.delete(accountId)
  }
}

module.exports = { AccountManager }
