'use strict'

/* Smoke test for the real single-window path: a sandboxed <webview> guest with
 * the chat preload attached, translating a mock WhatsApp conversation through
 * the same IPC channel the app uses. */

const { app, BrowserWindow, ipcMain } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

app.commandLine.appendSwitch('disable-gpu')
app.disableHardwareAcceleration()
app.on('window-all-closed', () => {})

let guest = null
let failures = 0

ipcMain.handle('mlf:translate', async (_event, payload) => ({
  ok: true,
  text: `〔${payload.from}〕${payload.text}`
}))
ipcMain.on('mlf:page-state', () => {})
ipcMain.on('mlf:log', () => {})

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function check(cond, label, detail) {
  if (cond) {
    console.log('  PASS', label)
  } else {
    failures += 1
    console.log('  FAIL', label, detail === undefined ? '' : JSON.stringify(detail))
  }
}

app.whenReady().then(async () => {
  let exitCode = 0
  try {
    const chatPreload = path.join(__dirname, '..', 'src', 'preload', 'chat-preload.js')
    const mockWa = path.join(__dirname, 'mock-wa.html')
    const outDir = path.join(__dirname, '.smoke-out')
    fs.mkdirSync(outDir, { recursive: true })
    const hostFile = path.join(outDir, 'webview-host.html')

    const preloadUrl = pathToFileURL(chatPreload).href
    const srcUrl = pathToFileURL(mockWa).href + '?mlf_platform=wa'
    fs.writeFileSync(
      hostFile,
      `<!doctype html><html><body style="margin:0;background:#111"><webview id="wv" partition="persist:mlf-smoke-webview" preload="${preloadUrl}" src="${srcUrl}" style="width:900px;height:640px" webpreferences="backgroundThrottling=no"></webview></body></html>`
    )

    app.on('web-contents-created', (_event, wc) => {
      if (wc.getType() === 'webview') guest = wc
    })

    const win = new BrowserWindow({
      width: 1000,
      height: 700,
      show: false,
      webPreferences: {
        webviewTag: true,
        contextIsolation: true,
        sandbox: true,
        backgroundThrottling: false
      }
    })
    await win.loadFile(hostFile)

    const started = Date.now()
    while (!guest && Date.now() - started < 8000) await sleep(100)
    if (!guest) throw new Error('webview guest was not created')

    await sleep(2400)
    const readNodes = () =>
      guest.executeJavaScript(
        `[...document.querySelectorAll('.mlf-translation')].map(n => n.innerText.replace(/\\s+/g, ' ').trim())`
      )

    let nodes = await readNodes()
    console.log('  nodes:', JSON.stringify(nodes))
    check(nodes.length === 4, '4 nodes (ja/en/ko + picker)', nodes.length)
    check(nodes.some((n) => n.includes('〔ja〕こんにちは、今日の会議は何時ですか？')), 'webview: Japanese translated')
    check(nodes.some((n) => n.includes('〔en〕Please send me the invoice for March.')), 'webview: English translated')
    check(nodes.some((n) => n.includes('〔ko〕내일 다시 연락드리겠습니다.')), 'webview: Korean translated')
    check(nodes.some((n) => n.includes('检测不出源语言')), 'webview: manual picker shown')

    await sleep(2400)
    nodes = await readNodes()
    check(nodes.some((n) => n.includes('〔ja〕ありがとうございます。')), 'webview: live-appended message translated')

    const clicked = await guest.executeJavaScript(
      `(() => {
        const node = [...document.querySelectorAll('.mlf-translation')].find(n => n.innerText.includes('检测不出源语言'))
        if (!node) return 'no-node'
        const btn = node.querySelector('button[data-mlf-lang="ja"]')
        if (!btn) return 'no-button'
        btn.click()
        return 'clicked'
      })()`
    )
    check(clicked === 'clicked', 'webview: picker click', clicked)
    await sleep(700)
    nodes = await readNodes()
    check(nodes.some((n) => n.includes('〔ja〕Привет, как дела?')), 'webview: manual pick translated')

    console.log(failures === 0 ? '\nWEBVIEW SMOKE RESULT: PASS' : `\nWEBVIEW SMOKE RESULT: FAIL (${failures})`)
    if (failures > 0) exitCode = 1
  } catch (err) {
    console.error('WEBVIEW SMOKE ERROR', err)
    exitCode = 1
  } finally {
    app.exit(exitCode)
  }
})
