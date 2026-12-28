'use strict'

const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, shell } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { pathToFileURL } = require('node:url')
const { ConfigStore, AccountsStore } = require('./store')
const { Translator } = require('./translator')
const { AccountManager } = require('./accounts')
const { initLogger, log } = require('./log')

const APP_ID = 'com.molifan.desktop'
const APP_NAME = '魔力翻'

const userDataDir = process.env.MLF_USER_DATA_DIR
  ? path.resolve(process.env.MLF_USER_DATA_DIR)
  : path.join(app.getPath('appData'), 'MoLiFan')
app.setPath('userData', userDataDir)
try {
  fs.mkdirSync(userDataDir, { recursive: true })
} catch {
  // ignore
}
app.setName('MoLiFan')
if (process.platform === 'win32') app.setAppUserModelId(APP_ID)

let mainWindow = null
let tray = null
let quitting = false
let configStore = null
let accountsStore = null
let translator = null
let manager = null

const rootDir = path.join(__dirname, '..', '..')
const iconPath = path.join(rootDir, 'assets', 'icon.png')
const trayPath = path.join(rootDir, 'assets', 'tray.png')
const extensionPath = app.isPackaged
  ? path.join(process.resourcesPath, 'line-extension')
  : path.join(rootDir, 'vendor', 'line-extension')

function broadcastAccounts() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.webContents.send('mlf:accounts', manager.snapshot())
    } catch {
      // ignore
    }
  }
}

function showDashboard() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createDashboard()
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

function createDashboard() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 960,
    minHeight: 620,
    title: APP_NAME,
    icon: iconPath,
    backgroundColor: '#06060d',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'main-preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nativeWindowOpen: true,
      webviewTag: true,
      spellcheck: false
    }
  })

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.show()
  })

  mainWindow.on('close', (event) => {
    if (!quitting) {
      event.preventDefault()
      mainWindow.hide()
    }
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url).catch(() => {})
    }
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, url) => {
    event.preventDefault()
  })

  mainWindow.loadFile(path.join(rootDir, 'src', 'renderer', 'index.html'))
  if (configStore) {
    mainWindow.webContents.once('did-finish-load', () => {
      broadcastAccounts()
    })
  }
}

function createTray() {
  try {
    let image = nativeImage.createFromPath(trayPath)
    if (image.isEmpty()) image = nativeImage.createFromPath(iconPath)
    tray = new Tray(image)
    tray.setToolTip(APP_NAME)
    tray.setContextMenu(
      Menu.buildFromTemplate([
        {
          label: '打开主界面',
          click: () => showDashboard()
        },
        { type: 'separator' },
        {
          label: '退出魔力翻',
          click: () => {
            quitting = true
            app.quit()
          }
        }
      ])
    )
    tray.on('click', () => showDashboard())
    tray.on('double-click', () => showDashboard())
  } catch (err) {
    log('tray create failed', String(err))
  }
}

function registerIpc() {
  const safe = (fn) => async (event, payload) => {
    try {
      return await fn(event, payload)
    } catch (err) {
      log('ipc failed', String(err && err.stack ? err.stack : err))
      return { ok: false, error: String(err?.message || err) }
    }
  }

  ipcMain.handle('mlf:app:info', async () => ({
    name: APP_NAME,
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    platform: process.platform,
    userData: userDataDir
  }))

  ipcMain.handle('mlf:config:get', async () => configStore.publicConfig())

  ipcMain.handle(
    'mlf:config:save',
    safe(async (_event, patch) => {
      const result = configStore.applyPatch(patch)
      if (result.providerChanged) translator.clearCache()
      translator.pump()
      if (manager) manager.broadcastConfig(translator.isConfigured())
      return { ok: true, config: configStore.publicConfig(), cacheCleared: result.providerChanged }
    })
  )

  ipcMain.handle(
    'mlf:config:test',
    safe(async () => {
      const text = await translator.testCurrent()
      return { ok: true, text }
    })
  )

  ipcMain.handle(
    'mlf:cache:clear',
    safe(async () => {
      translator.clearCache()
      return { ok: true }
    })
  )

  ipcMain.handle('mlf:accounts:list', async () => manager.snapshot())
  ipcMain.handle('mlf:accounts:add', safe((_event, payload) => manager.add(payload)))
  ipcMain.handle('mlf:accounts:open', safe((_event, id) => manager.open(id)))
  ipcMain.handle('mlf:accounts:close', safe((_event, id) => manager.close(id)))
  ipcMain.handle('mlf:accounts:remove', safe((_event, id) => manager.remove(id)))
  ipcMain.handle('mlf:accounts:rename', safe((_event, payload) => manager.rename(payload?.id, payload?.note)))
  ipcMain.handle(
    'mlf:view:register',
    safe((_event, payload) => manager.registerView(payload?.accountId, payload?.webContentsId))
  )

  ipcMain.handle('mlf:translate:state', async () => ({ configured: translator.isConfigured() }))

  ipcMain.handle(
    'mlf:translate',
    safe(async (_event, payload) => {
      if (!translator.isConfigured()) {
        return { ok: false, code: 'NOT_CONFIGURED', error: '翻译引擎未配置' }
      }
      const text = await translator.translate({ text: payload?.text, from: payload?.from })
      return { ok: true, text }
    })
  )

  ipcMain.handle(
    'mlf:app:openExternal',
    safe(async (_event, url) => {
      let parsed = null
      try {
        parsed = new URL(String(url))
      } catch {
        parsed = null
      }
      if (parsed && (parsed.protocol === 'https:' || parsed.protocol === 'http:')) {
        await shell.openExternal(parsed.href)
        return { ok: true }
      }
      return { ok: false, error: '仅支持 http/https 链接' }
    })
  )

  ipcMain.on('mlf:page-state', (event, payload) => {
    if (manager) manager.handlePageState(event, payload)
  })

  ipcMain.on('mlf:log', (_event, message) => {
    log(String(message).slice(0, 1000))
  })
}

async function bootstrap() {
  initLogger(userDataDir)
  log('starting', APP_NAME, app.getVersion(), 'electron', process.versions.electron, 'platform', process.platform)
  log('userData', userDataDir)
  log('extensionPath', extensionPath, 'exists', fs.existsSync(path.join(extensionPath, 'manifest.json')))

  configStore = new ConfigStore(userDataDir)
  accountsStore = new AccountsStore(userDataDir)
  translator = new Translator({
    getConfig: () => configStore.get(),
    getSecrets: (engine) => configStore.secretsFor(engine),
    cacheFile: path.join(userDataDir, 'translations-cache.json')
  })

  let chatPreloadPath = path.join(__dirname, '..', 'preload', 'chat-preload.js')
  if (app.isPackaged) {
    const unpacked = path.join(process.resourcesPath, 'app.asar.unpacked', 'src', 'preload', 'chat-preload.js')
    if (fs.existsSync(unpacked)) chatPreloadPath = unpacked
  }
  log('chatPreloadPath', chatPreloadPath, 'exists', fs.existsSync(chatPreloadPath))
  manager = new AccountManager({
    store: accountsStore,
    configStore,
    iconPath,
    preloadPath: chatPreloadPath,
    preloadUrl: pathToFileURL(chatPreloadPath).href,
    extensionPath,
    getMainWindow: () => mainWindow,
    isQuitting: () => quitting,
    onChange: broadcastAccounts
  })

  registerIpc()
  manager.markRestoredOpen()
  createDashboard()
  createTray()
  broadcastAccounts()
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    showDashboard()
  })

  app.on('web-contents-created', (_event, wc) => {
    try {
      if (manager && wc.getType() === 'webview') manager.attachGuestBySession(wc)
    } catch (err) {
      log('web-contents-created handler failed', String(err))
    }
  })

  app.whenReady().then(() => {
    bootstrap().catch((err) => {
      log('bootstrap failed', String(err && err.stack ? err.stack : err))
    })
  })

  app.on('activate', () => {
    showDashboard()
  })

  app.on('before-quit', () => {
    quitting = true
    if (manager) manager.dispose()
    if (translator) translator.flush()
  })

  app.on('window-all-closed', () => {
    // Stay resident in the tray.
  })
}
