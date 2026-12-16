'use strict'

const crypto = require('node:crypto')

const SOURCE_NAMES = { ja: 'Japanese', en: 'English', ko: 'Korean', auto: 'auto-detect' }
const VALID_SOURCES = ['ja', 'en', 'ko', 'auto']

async function fetchJson(url, options = {}, timeoutMs = 30000) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) })
  const raw = await res.text()
  let json = null
  try {
    json = JSON.parse(raw)
  } catch {
    json = null
  }
  if (!res.ok) {
    const detail =
      (json && json.error && (json.error.message || json.error)) ||
      (json && json.message) ||
      raw.slice(0, 240) ||
      `HTTP ${res.status}`
    throw new Error(`HTTP ${res.status}: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`)
  }
  if (json === null) throw new Error('接口返回的不是 JSON')
  return json
}

async function translateYoudao(creds, text, from) {
  const appKey = String(creds.appKey || '').trim()
  const appSecret = String(creds.appSecret || '').trim()
  if (!appKey || !appSecret) throw new Error('有道 AppKey / AppSecret 未填写')

  const q = text
  const salt = crypto.randomBytes(8).toString('hex')
  const curtime = String(Math.floor(Date.now() / 1000))
  const input = q.length <= 20 ? q : q.slice(0, 10) + q.length + q.slice(-10)
  const sign = crypto.createHash('sha256').update(appKey + input + salt + curtime + appSecret).digest('hex')

  const body = new URLSearchParams({
    q,
    from: VALID_SOURCES.includes(from) ? from : 'auto',
    to: 'zh-CHS',
    appKey,
    salt,
    sign,
    signType: 'v3',
    curtime
  })

  const json = await fetchJson('https://openapi.youdao.com/api', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  })

  if (String(json.errorCode) !== '0') {
    const extra = json.msg ? `：${json.msg}` : ''
    throw new Error(`有道翻译错误码 ${json.errorCode}${extra}`)
  }
  const out = Array.isArray(json.translation) ? json.translation.join('\n').trim() : ''
  if (!out) throw new Error('有道翻译返回空结果')
  return out
}

async function translateDeepL(creds, text, from) {
  const key = String(creds.apiKey || '').trim()
  if (!key) throw new Error('DeepL API Key 未填写')

  const endpoint = key.endsWith(':fx')
    ? 'https://api-free.deepl.com/v2/translate'
    : 'https://api.deepl.com/v2/translate'
  const source = { ja: 'JA', en: 'EN', ko: 'KO' }[from]

  const call = async (targetLang) => {
    const payload = { text: [text], target_lang: targetLang, preserve_formatting: true }
    if (source) payload.source_lang = source
    return fetchJson(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `DeepL-Auth-Key ${key}` },
      body: JSON.stringify(payload)
    })
  }

  let json
  try {
    json = await call('ZH-HANS')
  } catch (err) {
    const msg = String(err && err.message)
    if (/target_lang/i.test(msg) || /ZH-HANS/i.test(msg)) {
      json = await call('ZH')
    } else {
      throw err
    }
  }
  const out = json?.translations?.[0]?.text
  if (typeof out !== 'string' || !out.trim()) throw new Error('DeepL 返回空结果')
  return out.trim()
}

async function translateOpenAI(creds, text, from) {
  const baseUrl = String(creds.baseUrl || '').trim().replace(/\/+$/, '')
  const apiKey = String(creds.apiKey || '').trim()
  const model = String(creds.model || '').trim()
  if (!baseUrl) throw new Error('OpenAI 兼容接口的 Base URL 未填写')
  if (!apiKey) throw new Error('OpenAI 兼容接口的 API Key 未填写')
  if (!model) throw new Error('OpenAI 兼容接口的 Model 未填写')

  const json = await fetchJson(
    `${baseUrl}/chat/completions`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        temperature: 0,
        messages: [
          {
            role: 'system',
            content:
              'You are a professional translator. Translate the user message into Simplified Chinese. Preserve line breaks, emoji and formatting. Output only the translation, with no explanations or quotes.'
          },
          {
            role: 'user',
            content: `Source language: ${SOURCE_NAMES[from] || 'auto-detect'}\n\n${text}`
          }
        ]
      })
    },
    45000
  )

  const out = json?.choices?.[0]?.message?.content
  if (typeof out !== 'string' || !out.trim()) throw new Error('OpenAI 兼容接口返回空结果')
  return out.trim()
}

const ENGINES = {
  youdao: { label: '有道智云', translate: translateYoudao },
  deepl: { label: 'DeepL', translate: translateDeepL },
  openai: { label: 'OpenAI 兼容', translate: translateOpenAI }
}

async function translateWithEngine(engine, creds, text, from) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('待翻译文本为空')
  const impl = ENGINES[engine]
  if (!impl) throw new Error('未知翻译引擎：' + engine)
  const out = await impl.translate(creds || {}, text.trim(), VALID_SOURCES.includes(from) ? from : 'auto')
  return String(out || '').trim()
}

module.exports = {
  ENGINES,
  VALID_SOURCES,
  SOURCE_NAMES,
  translateWithEngine,
  translateYoudao,
  translateDeepL,
  translateOpenAI
}
