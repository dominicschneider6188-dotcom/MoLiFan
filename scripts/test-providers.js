'use strict'

/* Node-only tests for the three translation providers and the queue/cache layer. */

const assert = require('node:assert')
const crypto = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')

const { translateYoudao, translateDeepL, translateOpenAI } = require('../src/main/providers')
const { Translator } = require('../src/main/translator')

function jsonResponse(obj) {
  return new Response(JSON.stringify(obj), { status: 200, headers: { 'content-type': 'application/json' } })
}

async function testYoudao() {
  const realFetch = global.fetch
  let captured = null
  global.fetch = async (url, options) => {
    assert.strictEqual(url, 'https://openapi.youdao.com/api')
    const body = new URLSearchParams(String(options.body))
    const appKey = 'test-app-key'
    const secret = 'test-secret'
    const q = body.get('q')
    const salt = body.get('salt')
    const curtime = body.get('curtime')
    const input = q.length <= 20 ? q : q.slice(0, 10) + q.length + q.slice(-10)
    const expected = crypto.createHash('sha256').update(appKey + input + salt + curtime + secret).digest('hex')
    assert.strictEqual(body.get('appKey'), appKey)
    assert.strictEqual(body.get('sign'), expected)
    assert.strictEqual(body.get('signType'), 'v3')
    assert.strictEqual(body.get('from'), 'ja')
    assert.strictEqual(body.get('to'), 'zh-CHS')
    captured = { q }
    return jsonResponse({ errorCode: '0', translation: ['你好'] })
  }
  try {
    const out = await translateYoudao({ appKey: 'test-app-key', appSecret: 'test-secret' }, 'こんにちは', 'ja')
    assert.strictEqual(out, '你好')
    assert.strictEqual(captured.q, 'こんにちは')
    await assert.rejects(
      () => translateYoudao({ appKey: '', appSecret: '' }, 'x', 'ja'),
      /未填写/
    )
    console.log('  PASS youdao v3 signature + request shape')
  } finally {
    global.fetch = realFetch
  }
}

async function testDeepL() {
  const realFetch = global.fetch
  let seen = null
  global.fetch = async (url, options) => {
    assert.strictEqual(url, 'https://api-free.deepl.com/v2/translate')
    assert.strictEqual(options.headers.Authorization, 'DeepL-Auth-Key test-key:fx')
    const payload = JSON.parse(options.body)
    assert.strictEqual(payload.text[0], 'こんにちは')
    assert.strictEqual(payload.source_lang, 'JA')
    assert.strictEqual(payload.target_lang, 'ZH-HANS')
    seen = payload
    return jsonResponse({ translations: [{ text: '你好' }] })
  }
  try {
    const out = await translateDeepL({ apiKey: 'test-key:fx' }, 'こんにちは', 'ja')
    assert.strictEqual(out, '你好')
    assert.ok(seen)
    await assert.rejects(() => translateDeepL({ apiKey: '' }, 'x', 'ja'), /未填写/)
    console.log('  PASS deepl free endpoint + payload')
  } finally {
    global.fetch = realFetch
  }
}

async function testOpenAI() {
  const realFetch = global.fetch
  global.fetch = async (url, options) => {
    assert.strictEqual(url, 'https://example.invalid/v1/chat/completions')
    assert.strictEqual(options.headers.Authorization, 'Bearer sk-x')
    const payload = JSON.parse(options.body)
    assert.strictEqual(payload.model, 'mock-model')
    assert.strictEqual(payload.temperature, 0)
    assert.ok(payload.messages[0].content.includes('Simplified Chinese'))
    assert.ok(payload.messages[1].content.includes('こんにちは'))
    return jsonResponse({ choices: [{ message: { content: '你好' } }] })
  }
  try {
    const out = await translateOpenAI(
      { baseUrl: 'https://example.invalid/v1/', apiKey: 'sk-x', model: 'mock-model' },
      'こんにちは',
      'ja'
    )
    assert.strictEqual(out, '你好')
    await assert.rejects(
      () => translateOpenAI({ baseUrl: '', apiKey: '', model: '' }, 'x', 'ja'),
      /未填写/
    )
    console.log('  PASS openai-compatible request shape')
  } finally {
    global.fetch = realFetch
  }
}

async function testQueueAndCache() {
  let requests = 0
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/v1/chat/completions') {
      let body = ''
      req.on('data', (chunk) => {
        body += chunk
      })
      req.on('end', () => {
        requests += 1
        try {
          const payload = JSON.parse(body)
          assert.strictEqual(payload.model, 'mock-model')
          assert.strictEqual(req.headers.authorization, 'Bearer sk-test')
        } catch (err) {
          res.writeHead(400, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ error: { message: String(err) } }))
          return
        }
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ choices: [{ message: { content: '你好世界' } }] }))
      })
    } else {
      res.writeHead(404)
      res.end()
    }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  const cacheFile = path.join(os.tmpdir(), `molifan-test-cache-${Date.now()}.json`)

  let config = { engine: 'openai', concurrency: 2 }
  const secrets = { baseUrl: `http://127.0.0.1:${port}/v1`, apiKey: 'sk-test', model: 'mock-model' }
  const translator = new Translator({
    getConfig: () => config,
    getSecrets: () => secrets,
    cacheFile
  })

  try {
    assert.strictEqual(translator.isConfigured(), true)
    const unconfigured = new Translator({
      getConfig: () => ({ engine: 'youdao', concurrency: 1 }),
      getSecrets: () => ({ appKey: '', appSecret: '' }),
      cacheFile: cacheFile + '.other'
    })
    assert.strictEqual(unconfigured.isConfigured(), false)

    const a = await translator.translate({ text: 'Hello world', from: 'en' })
    const b = await translator.translate({ text: 'Hello world', from: 'en' })
    assert.strictEqual(a, '你好世界')
    assert.strictEqual(b, '你好世界')
    assert.strictEqual(requests, 1, 'second call must hit cache')

    await Promise.all([
      translator.translate({ text: '  Hello  ', from: 'en' }),
      translator.translate({ text: 'Hello', from: 'en' })
    ])
    assert.strictEqual(requests, 2, 'trimmed duplicate must hit cache')

    const testText = await translator.testCurrent()
    assert.strictEqual(testText, '你好世界')
    assert.strictEqual(requests, 3)

    translator.clearCache()
    await translator.translate({ text: 'Hello world', from: 'en' })
    assert.strictEqual(requests, 4, 'clearCache must drop cached entries')
    console.log('  PASS translator cache / dedupe / clearCache')
  } finally {
    server.close()
    try {
      fs.rmSync(cacheFile, { force: true })
    } catch {
      // ignore
    }
  }
}

async function main() {
  console.log('Provider tests:')
  await testYoudao()
  await testDeepL()
  await testOpenAI()
  await testQueueAndCache()
  console.log('PROVIDER TESTS: PASS')
}

main().catch((err) => {
  console.error('PROVIDER TESTS: FAIL')
  console.error(err)
  process.exit(1)
})
