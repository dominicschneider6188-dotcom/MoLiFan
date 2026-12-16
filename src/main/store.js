'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { safeStorage } = require('electron')

const ENGINES = ['youdao', 'deepl', 'openai']

const DEFAULT_CONFIG = {
  engine: 'youdao',
  concurrency: 4,
  maxAccounts: 50,
  youdao: { appKey: '', appSecret: '' },
  deepl: { apiKey: '' },
  openai: { baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4o-mini' }
}

function clampInt(value, min, max, fallback) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

function writeJsonAtomic(file, data) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = file + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8')
    fs.renameSync(tmp, file)
  } catch {
    // disk errors should not crash the app
  }
}

function encryptSecret(plain) {
  const text = String(plain ?? '')
  if (!text) return ''
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return 'enc:v1:' + safeStorage.encryptString(text).toString('base64')
    }
  } catch {
    // fall through to plain encoding
  }
  return 'plain:v1:' + Buffer.from(text, 'utf8').toString('base64')
}

function decryptSecret(stored) {
  const s = String(stored ?? '')
  if (!s) return ''
  try {
    if (s.startsWith('enc:v1:')) {
      return safeStorage.decryptString(Buffer.from(s.slice(7), 'base64'))
    }
    if (s.startsWith('plain:v1:')) {
      return Buffer.from(s.slice(9), 'base64').toString('utf8')
    }
  } catch {
    return ''
  }
  return s
}

function keyHint(key) {
  if (!key) return ''
  return key.length <= 6 ? '••••' : '••••' + key.slice(-4)
}

class ConfigStore {
  constructor(userDataDir) {
    this.file = path.join(userDataDir, 'config.json')
    const raw = readJson(this.file, {}) || {}
    this.data = {
      engine: ENGINES.includes(raw.engine) ? raw.engine : DEFAULT_CONFIG.engine,
      concurrency: clampInt(raw.concurrency, 1, 16, DEFAULT_CONFIG.concurrency),
      maxAccounts: clampInt(raw.maxAccounts, 1, 999, DEFAULT_CONFIG.maxAccounts),
      youdao: {
        appKey: typeof raw?.youdao?.appKey === 'string' ? raw.youdao.appKey : '',
        appSecret: typeof raw?.youdao?.appSecret === 'string' ? raw.youdao.appSecret : ''
      },
      deepl: {
        apiKey: typeof raw?.deepl?.apiKey === 'string' ? raw.deepl.apiKey : ''
      },
      openai: {
        baseUrl:
          typeof raw?.openai?.baseUrl === 'string' && raw.openai.baseUrl.trim()
            ? raw.openai.baseUrl.trim()
            : DEFAULT_CONFIG.openai.baseUrl,
        apiKey: typeof raw?.openai?.apiKey === 'string' ? raw.openai.apiKey : '',
        model:
          typeof raw?.openai?.model === 'string' && raw.openai.model.trim()
            ? raw.openai.model.trim()
            : DEFAULT_CONFIG.openai.model
      }
    }
    this.save()
  }

  save() {
    writeJsonAtomic(this.file, this.data)
  }

  get() {
    return this.data
  }

  secretsFor(engine) {
    const d = this.data
    if (engine === 'youdao') {
      return { appKey: d.youdao.appKey.trim(), appSecret: decryptSecret(d.youdao.appSecret) }
    }
    if (engine === 'deepl') {
      return { apiKey: decryptSecret(d.deepl.apiKey) }
    }
    if (engine === 'openai') {
      return { baseUrl: d.openai.baseUrl.trim(), apiKey: decryptSecret(d.openai.apiKey), model: d.openai.model.trim() }
    }
    return {}
  }

  publicConfig() {
    const d = this.data
    const deeplKey = decryptSecret(d.deepl.apiKey)
    const openaiKey = decryptSecret(d.openai.apiKey)
    return {
      engine: d.engine,
      concurrency: d.concurrency,
      maxAccounts: d.maxAccounts,
      youdao: { appKey: d.youdao.appKey, hasSecret: !!decryptSecret(d.youdao.appSecret) },
      deepl: { hasKey: !!deeplKey, keyHint: keyHint(deeplKey) },
      openai: {
        baseUrl: d.openai.baseUrl,
        model: d.openai.model,
        hasKey: !!openaiKey,
        keyHint: keyHint(openaiKey)
      }
    }
  }

  /** Apply a patch from the settings UI. Secret fields left empty stay unchanged. */
  applyPatch(patch) {
    const p = patch && typeof patch === 'object' ? patch : {}
    const snapshot = () =>
      JSON.stringify({
        engine: this.data.engine,
        youdao: this.data.youdao,
        deepl: this.data.deepl,
        openai: this.data.openai
      })
    const before = snapshot()

    if (ENGINES.includes(p.engine)) this.data.engine = p.engine
    if (p.concurrency !== undefined) this.data.concurrency = clampInt(p.concurrency, 1, 16, this.data.concurrency)
    if (p.maxAccounts !== undefined) this.data.maxAccounts = clampInt(p.maxAccounts, 1, 999, this.data.maxAccounts)

    if (p.youdao && typeof p.youdao === 'object') {
      if (typeof p.youdao.appKey === 'string') this.data.youdao.appKey = p.youdao.appKey.trim()
      if (typeof p.youdao.appSecret === 'string' && p.youdao.appSecret !== '') {
        this.data.youdao.appSecret = encryptSecret(p.youdao.appSecret)
      }
    }
    if (p.deepl && typeof p.deepl === 'object') {
      if (typeof p.deepl.apiKey === 'string' && p.deepl.apiKey !== '') {
        this.data.deepl.apiKey = encryptSecret(p.deepl.apiKey)
      }
    }
    if (p.openai && typeof p.openai === 'object') {
      if (typeof p.openai.baseUrl === 'string' && p.openai.baseUrl.trim() !== '') {
        this.data.openai.baseUrl = p.openai.baseUrl.trim().replace(/\/+$/, '')
      }
      if (typeof p.openai.model === 'string' && p.openai.model.trim() !== '') {
        this.data.openai.model = p.openai.model.trim()
      }
      if (typeof p.openai.apiKey === 'string' && p.openai.apiKey !== '') {
        this.data.openai.apiKey = encryptSecret(p.openai.apiKey)
      }
    }

    this.save()
    return { providerChanged: before !== snapshot() }
  }
}

class AccountsStore {
  constructor(userDataDir) {
    this.file = path.join(userDataDir, 'accounts.json')
    const raw = readJson(this.file, { accounts: [] }) || {}
    const list = Array.isArray(raw.accounts)
      ? raw.accounts.filter((a) => a && typeof a.id === 'string' && ['line', 'wa'].includes(a.platform))
      : []
    this.accounts = list.map((a) => ({
      id: a.id,
      platform: a.platform,
      note:
        typeof a.note === 'string' && a.note.trim()
          ? a.note.trim()
          : a.platform === 'line'
            ? 'LINE'
            : 'WhatsApp',
      partition:
        typeof a.partition === 'string' && a.partition.startsWith('persist:')
          ? a.partition
          : `persist:mlf-${a.platform}-${a.id.replace(/-/g, '')}`,
      createdAt: Number(a.createdAt) || Date.now(),
      wasOpen: !!a.wasOpen
    }))
    this.timer = null
  }

  list() {
    return this.accounts
  }

  get(id) {
    return this.accounts.find((a) => a.id === id) || null
  }

  add(account) {
    this.accounts.push(account)
    this.saveNow()
  }

  remove(id) {
    const i = this.accounts.findIndex((a) => a.id === id)
    if (i >= 0) this.accounts.splice(i, 1)
    this.saveNow()
  }

  saveNow() {
    writeJsonAtomic(this.file, { accounts: this.accounts })
  }

  saveDebounced() {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.saveNow(), 350)
  }
}

module.exports = { ConfigStore, AccountsStore, DEFAULT_CONFIG, ENGINES, clampInt }
