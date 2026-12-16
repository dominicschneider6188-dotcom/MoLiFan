'use strict'

/* Tiny OpenAI-compatible mock server for development tests.
 * Run: node scripts/mock-openai-server.js [port]
 * Then set Base URL to http://127.0.0.1:<port>/v1 and any API Key / Model. */

const http = require('node:http')

const port = Number(process.argv[2]) || 8799

const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/v1/chat/completions') {
    let body = ''
    req.on('data', (chunk) => {
      body += chunk
    })
    req.on('end', () => {
      let text = ''
      try {
        const payload = JSON.parse(body)
        const user = payload.messages && payload.messages[payload.messages.length - 1]
        text = user && user.content ? String(user.content) : ''
      } catch {
        text = ''
      }
      const tail = text.split(/\n\n/).slice(1).join('\n\n') || text
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          id: 'chatcmpl-mock',
          object: 'chat.completion',
          choices: [{ index: 0, message: { role: 'assistant', content: `〔mock中文〕${tail.trim()}` }, finish_reason: 'stop' }]
        })
      )
    })
    return
  }
  res.writeHead(404, { 'content-type': 'application/json' })
  res.end(JSON.stringify({ error: { message: 'not found' } }))
})

server.listen(port, '127.0.0.1', () => {
  console.log(`mock OpenAI-compatible server listening on http://127.0.0.1:${port}/v1`)
})
