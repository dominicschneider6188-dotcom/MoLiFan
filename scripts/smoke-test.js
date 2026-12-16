'use strict'

/* End-to-end smoke test of the chat preload against mock WhatsApp / LINE pages. */

const { app, BrowserWindow, ipcMain } = require('electron')
const path = require('node:path')

app.commandLine.appendSwitch('disable-gpu')
app.disableHardwareAcceleration()
app.on('window-all-closed', () => {})

const calls = []
const stateEvents = []
let failures = 0

ipcMain.handle('mlf:translate', async (_event, payload) => {
  calls.push({ text: payload.text, from: payload.from })
  return { ok: true, text: `〔${payload.from}〕${payload.text}` }
})
ipcMain.handle('mlf:translate:state', async () => ({ configured: true }))
ipcMain.on('mlf:page-state', (_event, payload) => stateEvents.push(payload))
ipcMain.on('mlf:log', (_event, message) => {
  if (process.env.MLF_SMOKE_VERBOSE) console.log('[page]', message)
})

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function check(cond, label, detail) {
  if (cond) {
    console.log('  PASS', label)
  } else {
    failures += 1
    console.log('  FAIL', label, detail === undefined ? '' : JSON.stringify(detail))
  }
}

async function openMock(platform, file) {
  const win = new BrowserWindow({
    width: 900,
    height: 700,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'src', 'preload', 'chat-preload.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      additionalArguments: [`--mlf-account=smoke-${platform}`, `--mlf-platform=${platform}`]
    }
  })
  win.webContents.on('console-message', (event, ...args) => {
    try {
      const msg = event && typeof event === 'object' && 'message' in event ? event.message : args[1]
      if (process.env.MLF_SMOKE_VERBOSE && String(msg).includes('[mlf]')) console.log(`[${platform} console]`, msg)
    } catch {
      // ignore
    }
  })
  await win.loadFile(path.join(__dirname, file))
  return win
}

async function collect(win) {
  return win.webContents.executeJavaScript(`(() => {
    const nodes = [...document.querySelectorAll('.mlf-translation')]
    return nodes.map((n) => ({
      text: n.innerText.replace(/\\s+/g, ' ').trim(),
      inBubble: !!n.closest('#main, .textMessageContent-module__content_wrap__mockA'),
      afterText: n.previousElementSibling ? n.previousElementSibling.tagName : null
    }))
  })()`)
}

async function clickChip(win, matcher, lang) {
  return win.webContents.executeJavaScript(`(() => {
    const nodes = [...document.querySelectorAll('.mlf-translation')]
    const node = nodes.find((n) => n.innerText.includes(${JSON.stringify(matcher)}))
    if (!node) return 'no-node'
    const btn = node.querySelector('button[data-mlf-lang="${lang}"]')
    if (!btn) return 'no-button'
    btn.click()
    return 'clicked'
  })()`)
}

async function main() {
  const waWin = await openMock('wa', 'mock-wa.html')
  const lineWin = await openMock('line', 'mock-line.html')
  await sleep(2200)

  console.log('WhatsApp mock:')
  let nodes = await collect(waWin)
  console.log('  nodes:', JSON.stringify(nodes.map((n) => n.text)))
  check(nodes.length === 4, '4 nodes (ja/en/ko translated + picker)', nodes.length)
  check(nodes.some((n) => n.text.includes('〔ja〕こんにちは、今日の会議は何時ですか？')), 'Japanese incoming translated')
  check(nodes.some((n) => n.text.includes('〔en〕Please send me the invoice for March.')), 'English outgoing translated')
  check(nodes.some((n) => n.text.includes('〔ko〕내일 다시 연락드리겠습니다.')), 'Korean translated')
  check(nodes.some((n) => n.text.includes('检测不出源语言')), 'unknown script shows manual picker')
  check(nodes.every((n) => n.inBubble), 'all nodes are inside the bubble')
  check(!calls.some((c) => c.text.includes('これは引用のテキストです')), 'quoted text excluded')
  check(!calls.some((c) => c.text.includes('你好，这是一条中文消息')), 'Chinese message skipped')
  check(!calls.some((c) => c.text.includes('😀')), 'emoji-only message skipped')
  check(stateEvents.some((e) => e.accountId === 'smoke-wa' && e.loggedIn === true), 'WhatsApp login state reported')

  console.log('LINE mock:')
  nodes = await collect(lineWin)
  console.log('  nodes:', JSON.stringify(nodes.map((n) => n.text)))
  check(nodes.length === 3, '3 nodes (ja/en/ko)', nodes.length)
  check(nodes.some((n) => n.text.includes('〔ja〕おはようございます。よろしくお願いします。')), 'LINE Japanese translated')
  check(nodes.some((n) => n.text.includes('〔en〕Thanks for your quick reply.')), 'LINE English translated')
  check(nodes.some((n) => n.text.includes('〔ko〕안녕하세요, 반갑습니다.')), 'LINE Korean translated')
  check(nodes.every((n) => n.afterText === 'PRE'), 'LINE nodes inserted after the <pre> text')
  check(!calls.some((c) => c.text.includes('这是一条中文消息')), 'LINE Chinese message skipped')
  check(!calls.some((c) => c.text.includes('前のメッセージ')), 'LINE reply-preview text skipped')

  console.log('WhatsApp fallback variants:')
  const dtWin = await openMock('wa', 'mock-wa-data-testid.html')
  const rowsWin = await openMock('wa', 'mock-wa-rows.html')
  await sleep(2000)
  const dtNodes = await collect(dtWin)
  const rowsNodes = await collect(rowsWin)
  console.log('  data-testid nodes:', JSON.stringify(dtNodes.map((n) => n.text)))
  check(dtNodes.length === 3, 'data-testid: 3 nodes', dtNodes.length)
  check(dtNodes.some((n) => n.text.includes('〔ja〕お疲れさまです。資料を送ります。')), 'data-testid: Japanese translated')
  check(dtNodes.some((n) => n.text.includes('〔ko〕노고가 많으십니다.')), 'data-testid: Korean translated')
  check(dtNodes.some((n) => n.text.includes('〔en〕Let me check and get back to you.')), 'data-testid: English translated')
  check(!calls.some((c) => c.text.includes('引用されたテキスト')), 'data-testid: quoted block excluded')
  console.log('  role=row nodes:', JSON.stringify(rowsNodes.map((n) => n.text)))
  check(rowsNodes.length === 2, 'role=row fallback: 2 nodes', rowsNodes.length)
  check(rowsNodes.some((n) => n.text.includes('〔ja〕明日の会議は10時からです。')), 'role=row fallback: Japanese translated')
  check(rowsNodes.some((n) => n.text.includes('〔en〕Understood, see you tomorrow.')), 'role=row fallback: English translated')
  check(rowsNodes.every((n) => n.inBubble), 'role=row fallback: nodes inside #main')

  // live-arriving messages
  await sleep(2600)
  const waLater = await collect(waWin)
  const lineLater = await collect(lineWin)
  check(waLater.some((n) => n.text.includes('〔ja〕ありがとうございます。')), 'WhatsApp live-appended message translated')
  check(lineLater.some((n) => n.text.includes('〔ja〕遅れてすみません、確認しました。')), 'LINE live-appended message translated')
  const rowsLater = await collect(rowsWin)
  check(rowsLater.some((n) => n.text.includes('〔ja〕遅くなってすみません。')), 'role=row fallback: live-appended message translated')

  // manual pick on unknown-script message
  const click1 = await clickChip(waWin, '检测不出源语言', 'ja')
  check(click1 === 'clicked', 'manual picker click', click1)
  await sleep(700)
  const waAfterPick = await collect(waWin)
  check(
    waAfterPick.some((n) => n.text.includes('〔ja〕Привет, как дела?')),
    'manual pick translates unknown script',
    waAfterPick.map((n) => n.text)
  )
  check(
    calls.some((c) => c.from === 'ja' && c.text === 'Привет, как дела?'),
    'manual pick sent from=ja'
  )

  // manual override on a translated message
  const click2 = await clickChip(waWin, 'こんにちは', 'ko')
  check(click2 === 'clicked', 'override chip click', click2)
  await sleep(700)
  const waAfterOverride = await collect(waWin)
  check(
    waAfterOverride.some((n) => n.text.includes('〔ko〕こんにちは、今日の会議は何時ですか？')),
    'override re-translates with chosen source',
    waAfterOverride.map((n) => n.text)
  )

  console.log(failures === 0 ? '\nSMOKE RESULT: PASS' : `\nSMOKE RESULT: FAIL (${failures})`)
}

app.whenReady().then(async () => {
  let exitCode = 0
  try {
    await main()
    if (failures > 0) exitCode = 1
  } catch (err) {
    console.error('SMOKE ERROR', err)
    exitCode = 1
  } finally {
    app.exit(exitCode)
  }
})
