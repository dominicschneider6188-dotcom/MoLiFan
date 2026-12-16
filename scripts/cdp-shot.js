'use strict'

/* Dev helper: capture a screenshot of an Electron page over CDP.
 * Usage: node scripts/cdp-shot.js <port> <out.png> [url-substring] [js-to-eval] */

const fs = require('node:fs')
const path = require('node:path')

const port = process.argv[2] || '9333'
const out = process.argv[3] || 'shot.png'
const match = process.argv[4] || ''
let evalScript = process.argv[5] || ''
if (evalScript.startsWith('@')) {
  evalScript = fs.readFileSync(path.resolve(process.cwd(), evalScript.slice(1)), 'utf8')
}

async function main() {
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
  const target = list.find((t) => t.type === 'page' && t.url.includes(match))
  if (!target) {
    console.error('no matching target:', list.map((t) => `${t.type} ${t.url}`))
    process.exit(1)
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  let nextId = 0
  const pending = new Map()
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data)
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg)
      pending.delete(msg.id)
    }
  }
  await new Promise((resolve, reject) => {
    ws.onopen = resolve
    ws.onerror = reject
  })
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const id = ++nextId
      pending.set(id, resolve)
      ws.send(JSON.stringify({ id, method, params }))
    })

  if (evalScript) {
    const res = await send('Runtime.evaluate', { expression: evalScript, awaitPromise: true, returnByValue: true })
    console.log('eval:', JSON.stringify(res.result?.result?.value ?? res.result))
  }

  await new Promise((resolve) => setTimeout(resolve, 450))
  const shot = await send('Page.captureScreenshot', { format: 'png' })
  if (!shot.result || !shot.result.data) {
    console.error('screenshot failed:', JSON.stringify(shot))
    process.exit(1)
  }
  fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64'))
  console.log('saved', out, 'target', target.url)
  ws.close()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
