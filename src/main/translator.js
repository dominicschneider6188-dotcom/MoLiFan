'use strict'

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { translateWithEngine } = require('./providers')

const MAX_CACHE_ENTRIES = 40000

class Translator {
  constructor({ getConfig, getSecrets, cacheFile }) {
    this.getConfig = getConfig
    this.getSecrets = getSecrets
    this.cacheFile = cacheFile
    this.cache = new Map()
    this.inFlight = new Map()
    this.queue = []
    this.active = 0
    this.generation = 0
    this.saveTimer = null
    this.loadCache()
  }

  loadCache() {
    try {
      const obj = JSON.parse(fs.readFileSync(this.cacheFile, 'utf8'))
      if (obj && typeof obj === 'object') {
        for (const [k, v] of Object.entries(obj)) {
          if (typeof v === 'string') this.cache.set(k, v)
        }
      }
    } catch {
      // first run
    }
  }

  persistSoon() {
    if (this.saveTimer) return
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      try {
        const obj = Object.fromEntries(this.cache)
        fs.mkdirSync(path.dirname(this.cacheFile), { recursive: true })
        const tmp = this.cacheFile + '.tmp'
        fs.writeFileSync(tmp, JSON.stringify(obj), 'utf8')
        fs.renameSync(tmp, this.cacheFile)
      } catch {
        // ignore cache write errors
      }
    }, 1200)
    if (typeof this.saveTimer.unref === 'function') this.saveTimer.unref()
  }

  flush() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
    try {
      fs.mkdirSync(path.dirname(this.cacheFile), { recursive: true })
      fs.writeFileSync(this.cacheFile, JSON.stringify(Object.fromEntries(this.cache)), 'utf8')
    } catch {
      // ignore
    }
  }

  fingerprint(engine, creds) {
    let raw = ''
    if (engine === 'youdao') raw = `${creds.appKey}|${creds.appSecret}`
    else if (engine === 'deepl') raw = `${creds.apiKey}`
    else if (engine === 'openai') raw = `${creds.baseUrl}|${creds.model}|${creds.apiKey}`
    return crypto.createHash('sha1').update(raw).digest('hex').slice(0, 12)
  }

  cacheKey(engine, creds, from, text) {
    return crypto
      .createHash('sha1')
      .update(`${engine}\u0000${this.fingerprint(engine, creds)}\u0000${from}\u0000${text}`)
      .digest('hex')
  }

  setCache(key, value) {
    this.cache.set(key, value)
    while (this.cache.size > MAX_CACHE_ENTRIES) {
      const oldest = this.cache.keys().next().value
      this.cache.delete(oldest)
    }
    this.persistSoon()
  }

  clearCache() {
    this.generation += 1
    this.cache.clear()
    this.inFlight.clear()
    this.flush()
  }

  concurrencyLimit() {
    const n = Number(this.getConfig()?.concurrency)
    if (!Number.isFinite(n)) return 4
    return Math.min(16, Math.max(1, Math.round(n)))
  }

  schedule(task) {
    return new Promise((resolve, reject) => {
      this.queue.push({ task, resolve, reject })
      this.pump()
    })
  }

  pump() {
    while (this.active < this.concurrencyLimit() && this.queue.length > 0) {
      const job = this.queue.shift()
      this.active += 1
      Promise.resolve()
        .then(job.task)
        .then(job.resolve, job.reject)
        .finally(() => {
          this.active -= 1
          this.pump()
        })
    }
  }

  isConfigured() {
    const cfg = this.getConfig()
    const engine = cfg?.engine
    const creds = this.getSecrets(engine) || {}
    if (engine === 'youdao') return !!(creds.appKey && creds.appSecret)
    if (engine === 'deepl') return !!creds.apiKey
    if (engine === 'openai') return !!(creds.baseUrl && creds.apiKey && creds.model)
    return false
  }

  async translate({ text, from }) {
    const sourceText = typeof text === 'string' ? text.trim() : ''
    if (!sourceText) throw new Error('待翻译文本为空')
    const fromCode = ['ja', 'en', 'ko', 'auto'].includes(from) ? from : 'ja'

    const cfg = this.getConfig()
    const engine = cfg.engine
    const creds = this.getSecrets(engine)
    const key = this.cacheKey(engine, creds, fromCode, sourceText)

    if (this.cache.has(key)) return this.cache.get(key)
    if (this.inFlight.has(key)) return this.inFlight.get(key)

    const generation = this.generation
    const promise = this.schedule(async () => {
      const out = await translateWithEngine(engine, creds, sourceText, fromCode)
      if (this.generation === generation) this.setCache(key, out)
      return out
    }).finally(() => {
      if (this.inFlight.get(key) === promise) this.inFlight.delete(key)
    })

    this.inFlight.set(key, promise)
    return promise
  }

  async testCurrent() {
    const cfg = this.getConfig()
    const engine = cfg.engine
    const creds = this.getSecrets(engine)
    return translateWithEngine(engine, creds, 'Hello, this is a connection test.', 'en')
  }
}

module.exports = { Translator }
