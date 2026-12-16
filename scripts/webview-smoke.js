'use strict'

/* Smoke test for the real single-window path: a sandboxed <webview> guest with
 * the chat preload attached, translating a mock WhatsApp conversation through
 * the same IPC channel the app uses. Also covers the "engine not configured"
 * state (no rows at all) and the config-changed broadcast. */

const { app, BrowserWindow, ipcMain } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

app.commandLine.appendSwitch('disable-gpu')
app.disableHardwareAcceleration()
app.on('window-all-closed', () => {})

let guest = null
let failures = 0
let remoteConfigured = false

ipcMain.handle('mlf:translate', async (_event, payload) => {
  if (!remoteConfigured) return { ok: false, code: 'NOT_CONFIGURED', error: '翻译引擎未配置' }
  return { ok: true, text: `〔${payload.from}〕${payload.text}` }
})
ipcMain.handle('mlf:translate:state', async () => ({ configured: remoteConfigured }))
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

    const readNodes = () =>
      guest.executeJavaScript(
        `[...document.querySelectorAll('.mlf-translation')].map(n => n.innerText.replace(/\\s+/g, ' ').trim())`
      )

    await sleep(2000)
    let nodes = await readNodes()
    check(nodes.length === 0, 'not configured: no translation rows at all', nodes.length)

    remoteConfigured = true
    guest.send('mlf:config-changed', { configured: true })
    await sleep(1500)

    nodes = await readNodes()
    console.log('  nodes:', JSON.stringify(nodes))
    check(nodes.length === 5, '5 nodes (ja/en/ko + picker + live message)', nodes.length)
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

    // Provider failure → subtle text, no error details
    ipcMain.removeHandler('mlf:translate')
    ipcMain.handle('mlf:translate', async () => ({ ok: false, error: 'boom-detail' }))
    await guest.executeJavaScript(
      `(() => {
        const row = document.createElement('div')
        row.className = 'message-in'
        row.innerHTML = '<div class="copyable-text"><div><span class="selectable-text copyable-text" dir="ltr">Failure case message</span></div></div>'
        document.getElementById('main').appendChild(row)
        return true
      })()`
    )
    await sleep(2400)
    const failedTexts = await readNodes()
    check(
      failedTexts.some((n) => n.includes('翻译失败 · 点击重试')) && !failedTexts.some((n) => n.includes('boom-detail')),
      'failure text is subtle and hides error details',
      failedTexts.slice(0, 3)
    )

    console.log(failures === 0 ? '\nWEBVIEW SMOKE RESULT: PASS' : `\nWEBVIEW SMOKE RESULT: FAIL (${failures})`)
    if (failures > 0) exitCode = 1
  } catch (err) {
    console.error('WEBVIEW SMOKE ERROR', err)
    exitCode = 1
  } finally {
    app.exit(exitCode)
  }
})
