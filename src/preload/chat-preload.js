'use strict'

const { ipcRenderer } = require('electron')

/* ------------------------------------------------------------------ *
 * 魔力翻 chat preload
 * Runs inside WhatsApp Web windows and LINE extension windows.
 * Detects message bubbles, requests translations from the main
 * process, and renders the bilingual row inside each bubble.
 * ------------------------------------------------------------------ */

const ARGS = Array.isArray(process.argv) ? process.argv : []
function argOf(name) {
  const prefix = `--mlf-${name}=`
  const found = ARGS.find((item) => typeof item === 'string' && item.startsWith(prefix))
  return found ? found.slice(prefix.length) : ''
}

const ACCOUNT_ID = argOf('account')

function detectPlatform() {
  const fromArg = argOf('platform')
  if (fromArg === 'line' || fromArg === 'wa' || fromArg === 'aux') return fromArg
  try {
    const queryPlatform = new URLSearchParams(location.search).get('mlf_platform')
    if (queryPlatform === 'line' || queryPlatform === 'wa') return queryPlatform
    if (location.protocol === 'chrome-extension:') return 'line'
    if (location.hostname === 'web.whatsapp.com') return 'wa'
  } catch {
    // ignore
  }
  return 'aux'
}

const PLATFORM = detectPlatform()
const ACTIVE = PLATFORM === 'line' || PLATFORM === 'wa'
const MLF_ATTR = 'data-mlf'
const LANG_LABEL = { ja: '日', en: '英', ko: '韩' }

const RE_KANA = /[\u3040-\u30ff\u31f0-\u31ff\uff66-\uff9f]/
const RE_HANGUL = /[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/
const RE_HAN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/
const RE_LATIN = /[A-Za-z\u00c0-\u024f]/
const RE_ANY_LETTER = /\p{L}/u

const records = new WeakMap()
const liveRecords = new Set()
const overrideBySig = new Map()
let scanTimer = null
let configured = false
let startedAt = Date.now()
let lastWaLogin = null
let lastLineLogin = null

function logPreload(...parts) {
  try {
    ipcRenderer.send(
      'mlf:log',
      `[preload ${PLATFORM}] ` +
        parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(' ')
    )
  } catch {
    // ignore
  }
}

function normalizeText(value) {
  return String(value || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .trim()
}

function hashText(text) {
  let hash = 5381
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash * 33) ^ text.charCodeAt(i)) >>> 0
  }
  return hash.toString(36) + '-' + text.length
}

function sigOf(text) {
  return hashText(text.replace(/\s+/g, ' ').trim())
}

/** Returns 'ja' | 'ko' | 'en' | null (unknown, offer manual pick) | 'zh' | 'none' (skip) */
function detectSource(text) {
  if (RE_KANA.test(text)) return 'ja'
  if (RE_HANGUL.test(text)) return 'ko'
  if (RE_HAN.test(text)) return 'zh'
  if (RE_LATIN.test(text)) return 'en'
  if (RE_ANY_LETTER.test(text)) return null
  return 'none'
}

function setStyles(el, styles) {
  for (const key of Object.keys(styles)) {
    el.style.setProperty(key, styles[key])
  }
}

function pickTextColor(anchor) {
  try {
    let el = anchor
    let bg = ''
    while (el && el !== document.documentElement) {
      const c = getComputedStyle(el).backgroundColor
      if (c && c !== 'transparent' && !/^rgba\(\s*0,\s*0,\s*0,\s*0\s*\)$/.test(c)) {
        bg = c
        break
      }
      el = el.parentElement
    }
    if (!bg) return '#1a73e8'
    const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)
    if (!m) return '#1a73e8'
    const lum = (0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3])) / 255
    return lum < 0.45 ? '#7cc4ff' : '#1a73e8'
  } catch {
    return '#1a73e8'
  }
}

function createUi(rec) {
  const color = rec.textColor || '#1a73e8'
  const wrap = document.createElement('div')
  wrap.setAttribute(MLF_ATTR, '1')
  wrap.className = 'mlf-translation'
  setStyles(wrap, {
    display: 'block',
    margin: '2px 0 0 0',
    padding: '0',
    border: 'none',
    background: 'transparent',
    'box-shadow': 'none',
    color,
    font: 'inherit',
    'line-height': '1.4',
    'white-space': 'pre-wrap',
    'word-break': 'break-word',
    direction: 'ltr',
    'text-align': 'left',
    'max-width': '100%',
    'box-sizing': 'border-box',
    'user-select': 'text',
    '-webkit-user-select': 'text',
    position: 'relative',
    'z-index': '1'
  })

  const textEl = document.createElement('span')
  setStyles(textEl, { display: 'inline' })

  const chips = document.createElement('span')
  setStyles(chips, {
    display: 'inline-flex',
    gap: '3px',
    'margin-left': '6px',
    'vertical-align': 'middle',
    opacity: '0',
    transition: 'opacity 0.12s'
  })

  const buttons = {}
  for (const lang of ['ja', 'en', 'ko']) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.textContent = LANG_LABEL[lang]
    btn.setAttribute('data-mlf-lang', lang)
    btn.setAttribute('title', `按${LANG_LABEL[lang]}语重新翻译`)
    setStyles(btn, {
      cursor: 'pointer',
      background: 'transparent',
      border: '1px solid currentColor',
      color,
      'font-size': '10px',
      'line-height': '1.2',
      padding: '0 3px',
      'border-radius': '3px',
      opacity: '0.5',
      'font-family': 'inherit'
    })
    const stop = (event) => {
      event.preventDefault()
      event.stopPropagation()
    }
    btn.addEventListener('mousedown', stop)
    btn.addEventListener('click', (event) => {
      stop(event)
      onPick(rec, lang)
    })
    chips.appendChild(btn)
    buttons[lang] = btn
  }

  wrap.appendChild(textEl)
  wrap.appendChild(chips)

  wrap.addEventListener('mouseenter', () => {
    if (rec.status !== 'pick') chips.style.setProperty('opacity', '0.95')
  })
  wrap.addEventListener('mouseleave', () => {
    if (rec.status !== 'pick') chips.style.setProperty('opacity', '0')
  })

  textEl.addEventListener('click', (event) => {
    if (rec.status === 'error' && rec.from) {
      event.preventDefault()
      event.stopPropagation()
      requestTranslation(rec)
    }
  })

  rec.ui = { wrap, textEl, chips, buttons }
  return wrap
}

function paint(rec) {
  const ui = rec.ui
  if (!ui) return
  const color = rec.textColor || '#1a73e8'
  for (const lang of ['ja', 'en', 'ko']) {
    const btn = ui.buttons[lang]
    const active = rec.from === lang
    btn.style.setProperty('opacity', active ? '1' : '0.5')
    btn.style.setProperty('background', active ? 'rgba(26, 115, 232, 0.14)' : 'transparent')
    btn.style.setProperty('font-weight', active ? '700' : '400')
  }

  if (rec.status === 'unconfigured') {
    ui.wrap.style.setProperty('display', 'none')
    ui.chips.style.setProperty('opacity', '0')
    return
  }

  ui.wrap.style.setProperty('display', 'block')

  if (rec.status === 'pick') {
    ui.textEl.textContent = '检测不出源语言，点选：'
    ui.textEl.style.setProperty('color', color)
    ui.textEl.style.setProperty('opacity', '0.8')
    ui.textEl.style.setProperty('cursor', 'auto')
    ui.chips.style.setProperty('opacity', '1')
  } else if (rec.status === 'loading') {
    ui.textEl.textContent = '翻译中'
    ui.textEl.style.setProperty('color', color)
    ui.textEl.style.setProperty('opacity', '0.55')
    ui.textEl.style.setProperty('cursor', 'auto')
    ui.chips.style.setProperty('opacity', '0')
  } else if (rec.status === 'error') {
    ui.textEl.textContent = '翻译失败 · 点击重试'
    ui.textEl.style.setProperty('color', color)
    ui.textEl.style.setProperty('opacity', '0.55')
    ui.textEl.style.setProperty('cursor', 'pointer')
    ui.textEl.title = rec.error || ''
    ui.chips.style.setProperty('opacity', '0')
  } else if (rec.status === 'done') {
    ui.textEl.textContent = rec.translation || ''
    ui.textEl.style.setProperty('color', color)
    ui.textEl.style.setProperty('opacity', '1')
    ui.textEl.style.setProperty('cursor', 'auto')
    ui.textEl.title = ''
    ui.chips.style.setProperty('opacity', '0')
  }
}

function onPick(rec, lang) {
  if (!rec || !rec.text) return
  overrideBySig.set(rec.sig, lang)
  rec.from = lang
  requestTranslation(rec)
}

async function requestTranslation(rec) {
  if (!rec.from) return
  const token = Symbol('request')
  rec.token = token
  rec.status = 'loading'
  rec.error = ''
  paint(rec)

  let res = null
  try {
    res = await ipcRenderer.invoke('mlf:translate', { text: rec.text, from: rec.from })
  } catch (err) {
    res = { ok: false, error: String((err && err.message) || err) }
  }

  if (rec.token !== token) return
  if (res && res.code === 'NOT_CONFIGURED') {
    configured = false
    rec.status = 'unconfigured'
    rec.error = ''
    paint(rec)
    return
  }
  if (res && res.ok && typeof res.text === 'string' && res.text.trim()) {
    rec.translation = res.text.trim()
    rec.status = 'done'
    rec.error = ''
  } else {
    rec.error = res && res.error ? String(res.error) : '没有译文'
    rec.status = 'error'
  }
  paint(rec)
}

function attachUi(rec, root, anchor) {
  const { wrap } = rec.ui
  if (root.contains(wrap)) return
  if (anchor && anchor !== root && anchor.parentElement && root.contains(anchor)) {
    anchor.insertAdjacentElement('afterend', wrap)
  } else {
    root.appendChild(wrap)
  }
}

/* ------------------------------ WhatsApp ------------------------------ */

function collectWaRoots() {
  const main = document.querySelector('#main')
  if (!main) return []
  let roots = Array.from(main.querySelectorAll('div.message-in, div.message-out'))
  if (!roots.length) roots = Array.from(main.querySelectorAll('[data-testid="msg-container"]'))
  if (!roots.length) {
    roots = Array.from(main.querySelectorAll('div[role="row"]')).filter((row) =>
      row.querySelector('.copyable-text, span.selectable-text')
    )
  }
  const set = new Set(roots)
  return roots.filter((root) => {
    let parent = root.parentElement
    while (parent && parent !== main) {
      if (set.has(parent)) return false
      parent = parent.parentElement
    }
    return true
  })
}

function blockAnchor(el, root) {
  let cur = el
  while (cur && cur.parentElement && cur.parentElement !== root) {
    let display = ''
    try {
      display = getComputedStyle(cur).display
    } catch {
      display = ''
    }
    if (
      display === 'block' ||
      display === 'flex' ||
      display === 'grid' ||
      display === 'list-item' ||
      display === 'table'
    ) {
      break
    }
    cur = cur.parentElement
  }
  return cur || root
}

function extractWa(root) {
  const spans = Array.from(root.querySelectorAll('span.selectable-text')).filter((span) => {
    if (span.closest(`[${MLF_ATTR}="1"]`)) return false
    if (span.closest('.quoted-mention')) return false
    if (span.closest('blockquote')) return false
    if (span.closest('[data-testid*="quoted"]')) return false
    if (span.closest('[data-testid*="quoted-message"]')) return false
    return true
  })
  if (!spans.length) return null
  const leaves = spans.filter((span) => !spans.some((other) => other !== span && span.contains(other)))
  const parts = []
  for (const span of leaves) {
    const t = normalizeText(span.innerText != null ? span.innerText : span.textContent)
    if (t) parts.push(t)
  }
  if (!parts.length) return null
  const last = leaves[leaves.length - 1]
  return { text: parts.join('\n'), anchor: blockAnchor(last, root) }
}

/* -------------------------------- LINE -------------------------------- */

function extractLine(root) {
  const pre = root.querySelector('pre[class*="textMessageContent-module__text__"]')
  if (!pre) return null
  const text = normalizeText(pre.innerText != null ? pre.innerText : pre.textContent)
  if (!text) return null
  return { text, anchor: pre }
}

function collectLineRoots() {
  return Array.from(document.querySelectorAll('div[class*="textMessageContent-module__content_wrap__"]'))
}

/* ------------------------------ processing ---------------------------- */

function removeRecord(root, rec) {
  if (rec && rec.ui && rec.ui.wrap && rec.ui.wrap.parentNode) {
    rec.ui.wrap.parentNode.removeChild(rec.ui.wrap)
  }
  if (rec) liveRecords.delete(rec)
  records.delete(root)
}

function processRoot(root) {
  let found = null
  try {
    found = PLATFORM === 'line' ? extractLine(root) : extractWa(root)
  } catch {
    found = null
  }
  const old = records.get(root)
  if (!found) {
    if (old) removeRecord(root, old)
    return
  }

  const text = normalizeText(found.text)
  if (!text) {
    if (old) removeRecord(root, old)
    return
  }

  const detected = detectSource(text)
  if (detected === 'zh' || detected === 'none') {
    if (old) removeRecord(root, old)
    return
  }

  const sig = sigOf(text)
  let rec = old
  if (!rec) {
    rec = {
      text,
      sig,
      from: null,
      status: 'idle',
      translation: '',
      error: '',
      token: null,
      ui: null
    }
    records.set(root, rec)
    liveRecords.add(rec)
  } else if (rec.sig !== sig) {
    rec.text = text
    rec.sig = sig
    rec.from = null
    rec.status = 'idle'
    rec.translation = ''
    rec.error = ''
    rec.token = null
  }

  if (!rec.textColor) {
    rec.textColor = pickTextColor(found.anchor || root)
    rec.errorColor = rec.textColor === '#1a73e8' ? '#d93025' : '#ff8a80'
  }

  if (!rec.ui) {
    createUi(rec)
    attachUi(rec, root, found.anchor)
  } else if (!root.contains(rec.ui.wrap)) {
    attachUi(rec, root, found.anchor)
  }

  if (rec.status === 'idle') {
    const override = overrideBySig.get(sig) || null
    rec.from = override || (detected === null ? null : detected)
    if (!rec.from) {
      rec.status = 'pick'
      paint(rec)
    } else {
      requestTranslation(rec)
    }
  } else if (rec.status === 'pick') {
    const override = overrideBySig.get(sig)
    if (override) {
      rec.from = override
      requestTranslation(rec)
    }
  }
}

function scan() {
  try {
    if (!document.body) return
    if (PLATFORM === 'line') {
      reportLineLogin()
      if (!configured) return
      for (const root of collectLineRoots()) processRoot(root)
    } else {
      reportWaLogin()
      if (!configured) return
      for (const root of collectWaRoots()) processRoot(root)
    }
  } catch (err) {
    logPreload('scan error', String((err && err.stack) || err))
  }
}

function reportWaLogin() {
  const loggedIn = !!document.querySelector('#pane-side')
  if (!loggedIn && Date.now() - startedAt < 5000) return
  if (loggedIn !== lastWaLogin) {
    lastWaLogin = loggedIn
    ipcRenderer.send('mlf:page-state', { accountId: ACCOUNT_ID, loggedIn })
  }
}

function reportLineLogin() {
  const loggedIn = !!document.querySelector(
    '[class*="chatlist-module__chatlist__"], [class*="chatroomContent-module__content_area__"]'
  )
  if (loggedIn !== lastLineLogin) {
    lastLineLogin = loggedIn
    if (loggedIn) ipcRenderer.send('mlf:page-state', { accountId: ACCOUNT_ID, loggedIn: true })
  }
}

function scheduleScan(delay) {
  if (scanTimer) return
  scanTimer = setTimeout(() => {
    scanTimer = null
    scan()
  }, delay || 220)
}

function start() {
  startedAt = Date.now()
  try {
    const observer = new MutationObserver(() => scheduleScan(220))
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true })
  } catch (err) {
    logPreload('observer failed', String(err))
  }
  setInterval(() => scan(), 1800)
  scan()
}

function applyConfigured(next) {
  configured = !!next
  if (!configured) return
  for (const rec of liveRecords) {
    if (rec.status === 'unconfigured' || rec.status === 'error') {
      rec.status = 'idle'
      rec.from = null
      rec.token = null
      rec.error = ''
      rec.translation = ''
    }
  }
  scheduleScan(80)
}

if (ACTIVE) {
  try {
    ipcRenderer
      .invoke('mlf:translate:state')
      .then((res) => applyConfigured(res && res.configured))
      .catch(() => {})
    ipcRenderer.on('mlf:config-changed', (_event, payload) => applyConfigured(payload && payload.configured))
  } catch {
    // ignore
  }

  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', () => setTimeout(start, 120), { once: true })
  } else {
    setTimeout(start, 120)
  }
}
