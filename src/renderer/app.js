(() => {
  'use strict'

  const mlf = window.mlf
  if (!mlf) return

  const ENGINE_INFO = {
    youdao: { label: '有道智云' },
    deepl: { label: 'DeepL' },
    openai: { label: 'OpenAI 兼容' }
  }

  const LOGIN_TEXT = {
    wa: {
      'logged-in': ['已登录', 'green'],
      'logged-out': ['待扫码', 'warn'],
      loading: ['加载中', 'loading'],
      unknown: ['等待状态', 'off']
    },
    line: {
      'logged-in': ['已登录', 'green'],
      'logged-out': ['待登录', 'warn'],
      loading: ['加载中', 'loading'],
      unknown: ['等待状态', 'off']
    }
  }

  const ICON_WA =
    '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38a9.9 9.9 0 0 0 4.79 1.22h.01c5.46 0 9.91-4.45 9.91-9.91S17.5 2 12.04 2zm0 18.15c-1.48 0-2.93-.4-4.2-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.23 8.23 0 0 1-1.26-4.38c0-4.54 3.7-8.24 8.25-8.24 4.54 0 8.24 3.7 8.24 8.24 0 4.55-3.7 8.24-8.24 8.24zm4.52-6.16c-.25-.12-1.47-.72-1.7-.8-.23-.08-.39-.12-.56.13-.17.25-.64.8-.79.97-.15.17-.29.19-.54.06-.25-.12-1.05-.39-2-1.23-.74-.66-1.24-1.47-1.38-1.72-.15-.25-.02-.39.11-.51.11-.11.25-.29.37-.43.12-.15.17-.25.25-.42.08-.17.04-.31-.02-.43-.06-.12-.56-1.34-.76-1.84-.2-.48-.41-.42-.56-.42h-.48c-.17 0-.43.06-.66.31-.23.25-.86.84-.86 2.05 0 1.21.88 2.38 1 2.54.12.17 1.73 2.64 4.19 3.7.59.25 1.04.4 1.4.51.59.19 1.12.16 1.55.1.47-.07 1.47-.6 1.68-1.18.21-.58.21-1.08.15-1.18-.06-.11-.23-.17-.48-.29z"/></svg>'

  const ICON_LINE =
    '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.6c-5.35 0-9.7 3.56-9.7 7.95 0 3.94 3.49 7.25 8.2 7.86.32.07.76.21.87.49.1.25.06.65.03.9l-.14.86c-.04.25-.2.99.87.54 1.07-.45 5.76-3.39 7.86-5.8 1.45-1.6 2.14-3.22 2.14-4.85 0-4.39-4.36-7.95-10.13-7.95zM7.3 12.9H5.6c-.24 0-.43-.19-.43-.43V8.9c0-.24.19-.43.43-.43s.43.19.43.43v3.14h1.27c.24 0 .43.19.43.43s-.19.43-.43.43zm1.9-.43c0 .24-.19.43-.43.43s-.43-.19-.43-.43V8.9c0-.24.19-.43.43-.43s.43.19.43.43v3.57zm4.57 0c0 .19-.12.35-.3.41l-.11.02c-.13 0-.26-.06-.34-.16l-1.87-2.57v2.3c0 .24-.19.43-.43.43s-.43-.19-.43-.43V8.9c0-.19.12-.35.3-.41.05-.01.1-.02.14-.02.13 0 .25.06.33.16l1.88 2.57V8.9c0-.24.19-.43.43-.43s.43.19.43.43v3.57zm2.94-2.14c.24 0 .43.19.43.43s-.19.43-.43.43h-1.27v1.28h1.27c.24 0 .43.19.43.43s-.19.43-.43.43h-1.7c-.24 0-.43-.19-.43-.43V8.9c0-.24.19-.43.43-.43h1.7c.24 0 .43.19.43.43s-.19.43-.43.43h-1.27v1h1.27z"/></svg>'

  const state = {
    accounts: [],
    config: null,
    info: null,
    activeId: null
  }

  const views = new Map()
  const pendingViews = new Map()
  const SIDE_KEY = 'mlf.sidebar.v1'
  const sidebarState = { collapsed: true, width: 250 }

  const $ = (id) => document.getElementById(id)

  function readSidebarPrefs() {
    try {
      const raw = JSON.parse(localStorage.getItem(SIDE_KEY) || 'null')
      if (raw && typeof raw === 'object') {
        sidebarState.collapsed = raw.collapsed !== false
        const w = Number(raw.width)
        if (Number.isFinite(w)) sidebarState.width = Math.min(380, Math.max(160, Math.round(w)))
      }
    } catch {
      // keep defaults
    }
  }

  function applySidebar() {
    const app = $('app')
    const side = $('sidebar')
    const btn = $('btnToggleSide')
    if (!app || !side) return
    app.style.setProperty('--sidebar-w', (sidebarState.collapsed ? 56 : sidebarState.width) + 'px')
    side.classList.toggle('collapsed', sidebarState.collapsed)
    if (btn) {
      btn.textContent = sidebarState.collapsed ? '›' : '‹'
      btn.title = sidebarState.collapsed ? '展开账号栏' : '收起账号栏'
      btn.setAttribute('aria-label', btn.title)
    }
  }

  function saveSidebarPrefs() {
    try {
      localStorage.setItem(SIDE_KEY, JSON.stringify(sidebarState))
    } catch {
      // ignore
    }
  }

  function bindSidebar() {
    const toggle = $('btnToggleSide')
    if (toggle) {
      toggle.addEventListener('click', () => {
        if (sidebarState.collapsed) {
          sidebarState.collapsed = false
          if (sidebarState.width < 180) sidebarState.width = 250
        } else {
          sidebarState.collapsed = true
        }
        applySidebar()
        saveSidebarPrefs()
      })
    }
    const resizer = $('sideResizer')
    const side = $('sidebar')
    if (resizer && side) {
      resizer.addEventListener('mousedown', (event) => {
        event.preventDefault()
        const startX = event.clientX
        const startWidth = side.getBoundingClientRect().width
        let lastWidth = startWidth
        let moved = false
        side.classList.add('resizing')
        const onMove = (ev) => {
          const raw = Math.min(380, Math.max(56, startWidth + (ev.clientX - startX)))
          lastWidth = raw
          moved = true
          if (raw < 120) {
            sidebarState.collapsed = true
          } else {
            sidebarState.collapsed = false
            sidebarState.width = Math.max(160, Math.round(raw))
          }
          applySidebar()
          side.classList.add('resizing')
        }
        const onUp = () => {
          window.removeEventListener('mousemove', onMove)
          window.removeEventListener('mouseup', onUp)
          side.classList.remove('resizing')
          if (moved) {
            if (!sidebarState.collapsed) {
              sidebarState.width = Math.min(380, Math.max(160, Math.round(lastWidth)))
            }
            saveSidebarPrefs()
            applySidebar()
          }
        }
        window.addEventListener('mousemove', onMove)
        window.addEventListener('mouseup', onUp)
      })
    }
  }

  function el(tag, className, text) {
    const node = document.createElement(tag)
    if (className) node.className = className
    if (text !== undefined) node.textContent = text
    return node
  }

  function button(label, className, onClick) {
    const b = el('button', className)
    b.type = 'button'
    b.textContent = label
    if (onClick) b.addEventListener('click', onClick)
    return b
  }

  function inputEl(type, placeholder, value) {
    const input = el('input', 'input')
    input.type = type
    if (placeholder) input.placeholder = placeholder
    if (value !== undefined && value !== null) input.value = String(value)
    return input
  }

  function field(labelText, input, hint) {
    const wrap = el('div', 'field')
    wrap.appendChild(el('label', '', labelText))
    wrap.appendChild(input)
    if (hint) wrap.appendChild(el('div', 'field-hint', hint))
    return wrap
  }

  function msgOf(err) {
    if (!err) return '未知错误'
    return String(err.message || err)
  }

  function toast(message, variant) {
    const root = $('toastRoot')
    while (root.children.length >= 4) root.firstElementChild.remove()
    const node = el('div', 'toast' + (variant ? ' ' + variant : ''), message)
    root.appendChild(node)
    setTimeout(() => {
      if (node.parentNode) node.parentNode.removeChild(node)
    }, 4200)
  }

  function closeModal() {
    const root = $('modalRoot')
    if (root) root.textContent = ''
  }

  function modalShell(options) {
    closeModal()
    const backdrop = el('div', 'modal-backdrop')
    const modal = el('div', 'modal' + (options.wide ? ' modal-wide' : ''))

    const head = el('div', 'modal-head')
    head.appendChild(el('h2', '', options.title))
    const closeBtn = button('✕', 'modal-close', closeModal)
    closeBtn.setAttribute('aria-label', '关闭')
    head.appendChild(closeBtn)
    modal.appendChild(head)

    if (options.sub) modal.appendChild(el('p', 'modal-sub', options.sub))

    const body = el('div', 'modal-body')
    modal.appendChild(body)
    backdrop.appendChild(modal)
    backdrop.addEventListener('mousedown', (event) => {
      if (event.target === backdrop) closeModal()
    })
    $('modalRoot').appendChild(backdrop)

    return { body, modal, backdrop, close: closeModal }
  }

  /* ------------------------------ accounts ------------------------------ */

  function loginInfo(acc) {
    const map = LOGIN_TEXT[acc.platform] || LOGIN_TEXT.wa
    const info = map[acc.login] || map.unknown
    return { text: info[0], variant: info[1] }
  }

  function pillNode(text, variant) {
    const node = el('span', 'pill' + (variant ? ' ' + variant : ''))
    node.appendChild(el('i', 'pdot'))
    node.appendChild(document.createTextNode(text))
    return node
  }

  function updateEmptyState() {
    const empty = $('emptyState')
    if (empty) empty.hidden = views.size > 0
  }

  function syncViewVisibility() {
    for (const [id, rec] of views) {
      rec.holder.classList.toggle('active', id === state.activeId)
    }
    updateEmptyState()
  }

  function renderStats() {
    const cfg = state.config
    if (!cfg) return
    const label = (ENGINE_INFO[cfg.engine] && ENGINE_INFO[cfg.engine].label) || cfg.engine
    $('statTotal').textContent = String(state.accounts.length)
    $('statOpen').textContent = String(state.accounts.filter((a) => a.opened).length)
    $('statLimit').textContent = String(cfg.maxAccounts)
    $('statEngine').textContent = label
    $('enginePillName').textContent = label
    $('statEngineState').textContent = isConfigured(cfg) ? 'Key 已配置' : '未配置 Key'
  }

  function isConfigured(cfg) {
    if (!cfg) return false
    if (cfg.engine === 'youdao') return !!(cfg.youdao.appKey && cfg.youdao.hasSecret)
    if (cfg.engine === 'deepl') return !!cfg.deepl.hasKey
    if (cfg.engine === 'openai') return !!(cfg.openai.hasKey && cfg.openai.baseUrl && cfg.openai.model)
    return false
  }

  function accountItem(acc) {
    const isLine = acc.platform === 'line'
    const item = el('div', 'acct' + (state.activeId === acc.id ? ' active' : ''))
    item.dataset.id = acc.id
    const login = loginInfo(acc)
    item.title = `${acc.note}\n${isLine ? 'LINE' : 'WhatsApp'} · ${acc.opened ? login.text : '未打开'}`

    const icon = el('span', 'acct-icon ' + (isLine ? 'line' : 'wa'))
    icon.innerHTML = isLine ? ICON_LINE : ICON_WA

    const text = el('span', 'acct-text')
    text.appendChild(el('span', 'acct-note', acc.note))
    text.appendChild(el('span', 'acct-sub', `${isLine ? 'LINE' : 'WhatsApp'} · ${acc.opened ? login.text : '未打开'}`))

    const dot = el('i', 'acct-dot ' + (acc.opened ? login.variant : 'off'))

    const tools = el('span', 'acct-tools')
    const renameBtn = button('改备注', 'tool-btn', (event) => {
      event.stopPropagation()
      openRenameModal(acc)
    })
    const delBtn = button('删', 'tool-btn danger', (event) => {
      event.stopPropagation()
      openDeleteModal(acc)
    })
    tools.appendChild(renameBtn)
    tools.appendChild(delBtn)

    item.appendChild(icon)
    item.appendChild(text)
    item.appendChild(dot)
    item.appendChild(tools)

    item.addEventListener('click', () => {
      selectAccount(acc.id)
    })

    return item
  }

  function renderAccounts() {
    const list = $('accountList')
    list.textContent = ''
    for (const acc of state.accounts) list.appendChild(accountItem(acc))
    $('sideEmpty').hidden = state.accounts.length > 0
  }

  function renderStage() {
    const acc = state.accounts.find((item) => item.id === state.activeId) || null
    const platformEl = $('stagePlatform')
    if (acc) {
      platformEl.className = 'stage-platform ' + acc.platform
      platformEl.textContent = acc.platform === 'line' ? 'LINE' : 'WHATSAPP'
      $('stageNote').textContent = acc.note
    } else {
      platformEl.className = 'stage-platform none'
      platformEl.textContent = '—'
      $('stageNote').textContent = '未选择账号'
    }
    const loginEl = $('stageLogin')
    loginEl.textContent = ''
    if (acc) {
      const login = loginInfo(acc)
      loginEl.appendChild(pillNode(login.text, login.variant))
    }
    const rec = state.activeId ? views.get(state.activeId) : null
    $('btnReload').disabled = !rec
    $('btnCloseView').disabled = !rec
  }

  function activateView(id) {
    if (!views.has(id)) return
    if (!state.accounts.some((a) => a.id === id)) return
    state.activeId = id
    syncViewVisibility()
    renderAccounts()
    renderStage()
  }

  function destroyView(id, options) {
    const rec = views.get(id)
    if (!rec) return
    try {
      rec.holder.remove()
    } catch {
      // ignore
    }
    views.delete(id)
    if (state.activeId === id) {
      state.activeId = null
      if (!options || options.switchActive !== false) {
        const next = state.accounts.find((a) => a.opened && views.has(a.id))
        if (next) state.activeId = next.id
      }
    }
    syncViewVisibility()
    renderAccounts()
    renderStage()
  }

  async function refreshAccounts() {
    try {
      const list = await mlf.listAccounts()
      applyAccounts(list)
    } catch {
      // ignore
    }
  }

  function applyAccounts(list) {
    state.accounts = Array.isArray(list) ? list : []

    for (const [id] of [...views]) {
      const acc = state.accounts.find((a) => a.id === id)
      if (!acc || !acc.opened) destroyView(id, { switchActive: false })
    }

    const active = state.accounts.find((a) => a.id === state.activeId)
    if (!active) state.activeId = null
    if (!state.activeId) {
      const first = state.accounts.find((a) => a.opened && views.has(a.id))
      if (first) state.activeId = first.id
    }

    renderAccounts()
    renderStats()
    renderStage()
    syncViewVisibility()
  }

  async function ensureView(acc, options) {
    const activate = !!(options && options.activate)
    const existing = views.get(acc.id)
    if (existing) {
      if (activate) activateView(acc.id)
      return existing
    }
    if (pendingViews.has(acc.id)) {
      const rec = await pendingViews.get(acc.id).catch(() => null)
      if (rec && activate) activateView(acc.id)
      return rec
    }

    const promise = (async () => {
      let res = null
      try {
        res = await mlf.openAccount(acc.id)
      } catch (err) {
        res = { ok: false, error: msgOf(err) }
      }
      if (!res || !res.ok) {
        if (res && res.code === 'LIMIT') showLimitModal(res.limit)
        else toast('打开失败：' + (res && res.error ? res.error : '未知错误'), 'err')
        return null
      }
      const view = res.view
      if (!view) {
        toast('打开失败：缺少视图信息', 'err')
        return null
      }

      const holder = el('div', 'account-view')
      holder.dataset.accountId = acc.id
      const wv = document.createElement('webview')
      wv.className = 'account-webview'
      wv.setAttribute('partition', view.partition)
      wv.setAttribute('preload', view.preloadUrl)
      wv.setAttribute('webpreferences', 'backgroundThrottling=no')
      wv.setAttribute('allowpopups', '')
      holder.appendChild(wv)

      wv.addEventListener(
        'dom-ready',
        () => {
          try {
            mlf.registerView(acc.id, wv.getWebContentsId()).catch(() => {})
          } catch {
            // guest not ready yet
          }
        },
        { once: true }
      )
      wv.addEventListener('did-fail-load', (event) => {
        if (event && event.isMainFrame && event.errorCode !== -3) {
          toast(`加载失败：${event.errorDescription || event.errorCode}`, 'err')
        }
      })

      $('viewStack').appendChild(holder)
      views.set(acc.id, { holder, webview: wv })
      wv.setAttribute('src', view.url)
      if (activate) activateView(acc.id)
      else syncViewVisibility()
      renderAccounts()
      renderStage()
      return views.get(acc.id)
    })()

    pendingViews.set(acc.id, promise)
    try {
      return await promise
    } finally {
      pendingViews.delete(acc.id)
    }
  }

  async function selectAccount(id) {
    const acc = state.accounts.find((a) => a.id === id)
    if (!acc) return
    if (views.has(id)) {
      activateView(id)
      return
    }
    await ensureView(acc, { activate: true })
  }

  async function unloadAccount(id) {
    await mlf.closeAccount(id)
    if (views.has(id)) destroyView(id)
    await refreshAccounts()
  }

  async function restoreViews() {
    const targets = state.accounts.filter((a) => a.opened)
    if (!targets.length) {
      applyAccounts(state.accounts)
      return
    }
    await Promise.all(targets.map((acc) => ensureView(acc, { activate: false })))
    const first = targets.find((a) => views.has(a.id))
    if (first) activateView(first.id)
    else renderStage()
    renderAccounts()
  }

  async function refreshAll() {
    try {
      const [config, accounts] = await Promise.all([mlf.getConfig(), mlf.listAccounts()])
      state.config = config
      applyAccounts(accounts)
    } catch (err) {
      toast('刷新失败：' + msgOf(err), 'err')
    }
  }

  function openAddModal() {
    const { body, close } = modalShell({
      title: '添加账号',
      sub: '每个账号独占一个 session 分区，全都装在这一扇窗里，扫码登录后随时切换。'
    })

    let platform = 'wa'

    const picker = el('div', 'plat-picker')
    const optWa = makePlatOption('WhatsApp', 'web.whatsapp.com · 扫码登录', ICON_WA, 'wa')
    const optLine = makePlatOption('LINE', '官方 Chrome 扩展 · 扫码登录', ICON_LINE, 'line')
    picker.appendChild(optWa)
    picker.appendChild(optLine)
    body.appendChild(picker)

    const noteInput = inputEl('text', '例如：日本客服 1')
    noteInput.maxLength = 60
    noteInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') createBtn.click()
    })
    body.appendChild(field('备注名', noteInput, '显示在左侧账号列表里，方便区分账号。'))

    const actions = el('div', 'modal-actions')
    actions.appendChild(el('span', 'spacer'))
    actions.appendChild(button('取消', 'btn btn-ghost', close))
    const createBtn = button('创建并登录', 'btn btn-primary', create)
    actions.appendChild(createBtn)
    body.appendChild(actions)

    function setPlatform(next) {
      platform = next
      optWa.classList.toggle('active', platform === 'wa')
      optLine.classList.toggle('active', platform === 'line')
      noteInput.placeholder = platform === 'line' ? '例如：LINE 日本 1' : '例如：WhatsApp 客服 1'
    }
    optWa.addEventListener('click', () => setPlatform('wa'))
    optLine.addEventListener('click', () => setPlatform('line'))
    setPlatform('wa')

    async function create() {
      if (createBtn.disabled) return
      createBtn.disabled = true
      try {
        const res = await mlf.addAccount({ platform, note: noteInput.value })
        if (!res || !res.ok) {
          toast('添加失败：' + (res && res.error ? res.error : '未知错误'), 'err')
          createBtn.disabled = false
          return
        }
        close()
        await refreshAccounts()
        if (res.limitReached) {
          showLimitModal(res.limit)
        } else if (res.account) {
          await ensureView(res.account, { activate: true })
          toast('账号已添加', 'ok')
        }
      } catch (err) {
        toast('添加失败：' + msgOf(err), 'err')
        createBtn.disabled = false
      }
    }
  }

  function makePlatOption(label, desc, iconSvg, cls) {
    const b = el('button', 'plat-option ' + cls)
    b.type = 'button'
    const icon = el('span')
    icon.innerHTML = iconSvg
    const text = el('span')
    text.style.display = 'flex'
    text.style.flexDirection = 'column'
    text.appendChild(el('span', 'plat-name', label))
    text.appendChild(el('span', 'plat-desc', desc))
    b.appendChild(icon)
    b.appendChild(text)
    return b
  }

  function showLimitModal(limit) {
    const box = modalShell({ title: '同时在线到达软上限', sub: '' })
    const note = el('div', 'msg-box', `同时在线账号已到软上限 ${limit} 个。到设置里把「同时在线账号上限」调大，再点这个账号打开。`)
    box.body.appendChild(note)
    const actions = el('div', 'modal-actions')
    actions.appendChild(el('span', 'spacer'))
    actions.appendChild(button('知道了', 'btn btn-ghost', closeModal))
    actions.appendChild(
      button('去设置', 'btn btn-primary', () => {
        closeModal()
        openSettingsModal()
      })
    )
    box.body.appendChild(actions)
  }

  function openRenameModal(acc) {
    const { body, close } = modalShell({ title: '改备注', sub: `当前备注：${acc.note}` })
    const input = inputEl('text', '新的备注名', acc.note)
    input.maxLength = 60
    body.appendChild(field('备注名', input))
    const actions = el('div', 'modal-actions')
    actions.appendChild(el('span', 'spacer'))
    actions.appendChild(button('取消', 'btn btn-ghost', close))
    const save = button('保存', 'btn btn-primary', async () => {
      if (save.disabled) return
      save.disabled = true
      const res = await mlf.renameAccount(acc.id, input.value)
      if (res && res.ok) {
        close()
        await refreshAccounts()
        renderStage()
        toast('备注已更新', 'ok')
      } else {
        toast('保存失败：' + (res && res.error ? res.error : '未知错误'), 'err')
        save.disabled = false
      }
    })
    actions.appendChild(save)
    body.appendChild(actions)
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') save.click()
    })
    setTimeout(() => input.focus(), 30)
  }

  function openDeleteModal(acc) {
    const { body, close } = modalShell({ title: '删除账号', sub: '' })
    const box = el(
      'div',
      'msg-box',
      `将删除账号「${acc.note}」（${acc.platform === 'line' ? 'LINE' : 'WhatsApp'}），并清空它独占分区里的 Cookie、localStorage、IndexedDB 和缓存，登录态一起清掉。`
    )
    body.appendChild(box)
    const actions = el('div', 'modal-actions')
    actions.appendChild(el('span', 'spacer'))
    actions.appendChild(button('取消', 'btn btn-ghost', close))
    const del = button('删除并清空数据', 'btn btn-danger', async () => {
      if (del.disabled) return
      del.disabled = true
      try {
        if (views.has(acc.id)) destroyView(acc.id)
        const res = await mlf.removeAccount(acc.id)
        if (res && res.ok) {
          close()
          await refreshAccounts()
          toast('账号已删除', 'ok')
        } else {
          toast('删除失败：' + (res && res.error ? res.error : '未知错误'), 'err')
          del.disabled = false
        }
      } catch (err) {
        toast('删除失败：' + msgOf(err), 'err')
        del.disabled = false
      }
    })
    actions.appendChild(del)
    body.appendChild(actions)
  }

  /* ------------------------------ settings ------------------------------ */

  function openSettingsModal() {
    if (!state.config) return
    const cfg = state.config
    let engine = cfg.engine

    const { body, close } = modalShell({
      title: '设置',
      sub: '翻译引擎与 Key 只保存在本机，Key 用系统密钥环加密存储。Key 输入框留空表示保持不变。',
      wide: true
    })

    body.appendChild(el('div', 'section-title', 'TRANSLATION ENGINE'))
    const seg = el('div', 'seg')
    const tabs = {}
    for (const key of ['youdao', 'deepl', 'openai']) {
      const tab = button(ENGINE_INFO[key].label, '', () => setEngine(key))
      tabs[key] = tab
      seg.appendChild(tab)
    }
    body.appendChild(seg)

    const youdaoPanel = el('div', 'engine-panel')
    const appKeyInput = inputEl('text', '有道智云 应用 ID（AppKey）', cfg.youdao.appKey)
    const appSecretInput = inputEl(
      'password',
      cfg.youdao.hasSecret ? '已保存，留空不改' : '有道智云 应用密钥（AppSecret）'
    )
    youdaoPanel.appendChild(field('AppKey / 应用 ID', appKeyInput))
    youdaoPanel.appendChild(
      field('AppSecret / 应用密钥', appSecretInput, '有道智云文本翻译接口：openapi.youdao.com，v3 签名，目标语言 zh-CHS。')
    )
    body.appendChild(youdaoPanel)

    const deeplPanel = el('div', 'engine-panel')
    const deeplKeyInput = inputEl(
      'password',
      cfg.deepl.hasKey ? `已保存（${cfg.deepl.keyHint}），留空不改` : 'DeepL API Key'
    )
    deeplPanel.appendChild(
      field('DeepL API Key', deeplKeyInput, '以 :fx 结尾的 Key 自动走 api-free.deepl.com，其余走 api.deepl.com；目标语言简体中文。')
    )
    body.appendChild(deeplPanel)

    const openaiPanel = el('div', 'engine-panel')
    const openaiBaseInput = inputEl('text', 'https://api.openai.com/v1', cfg.openai.baseUrl)
    const openaiModelInput = inputEl('text', 'gpt-4o-mini', cfg.openai.model)
    const openaiKeyInput = inputEl(
      'password',
      cfg.openai.hasKey ? `已保存（${cfg.openai.keyHint}），留空不改` : 'API Key'
    )
    const openaiRow = el('div', 'row2')
    openaiRow.appendChild(field('Base URL', openaiBaseInput))
    openaiRow.appendChild(field('Model', openaiModelInput))
    openaiPanel.appendChild(openaiRow)
    openaiPanel.appendChild(
      field('API Key', openaiKeyInput, 'OpenAI 兼容的 /chat/completions 接口，可接 OpenAI、DeepSeek、通义、Moonshot。')
    )
    body.appendChild(openaiPanel)

    body.appendChild(el('div', 'section-title', 'ONLINE & QUEUE'))
    const row = el('div', 'row2')
    const concInput = inputEl('number', '', String(cfg.concurrency))
    concInput.min = '1'
    concInput.max = '16'
    concInput.step = '1'
    const maxInput = inputEl('number', '', String(cfg.maxAccounts))
    maxInput.min = '1'
    maxInput.max = '999'
    maxInput.step = '1'
    row.appendChild(field('翻译并发数（1–16）', concInput))
    row.appendChild(field('同时在线账号上限（1–999）', maxInput))
    body.appendChild(row)

    const statusEl = el('div', 'form-status')
    body.appendChild(statusEl)

    const actions = el('div', 'modal-actions')
    const saveBtn = button('保存设置', 'btn btn-primary', () => saveSettings())
    const testBtn = button('测试当前引擎', 'btn btn-ghost', testConnection)
    const clearBtn = button('清空翻译缓存', 'btn btn-ghost', clearCache)
    actions.appendChild(saveBtn)
    actions.appendChild(testBtn)
    actions.appendChild(clearBtn)
    actions.appendChild(el('span', 'spacer'))
    actions.appendChild(button('关闭', 'btn btn-ghost', close))
    body.appendChild(actions)

    body.appendChild(
      el('div', 'modal-scroll-note', '凭据保存在 %APPDATA%\\MoLiFan\\config.json（macOS 为 ~/Library/Application Support/MoLiFan）。')
    )

    function setStatus(text, cls) {
      statusEl.textContent = text || ''
      statusEl.className = 'form-status' + (cls ? ' ' + cls : '')
    }

    function setEngine(next) {
      engine = next
      for (const key of Object.keys(tabs)) tabs[key].classList.toggle('active', key === engine)
      youdaoPanel.hidden = engine !== 'youdao'
      deeplPanel.hidden = engine !== 'deepl'
      openaiPanel.hidden = engine !== 'openai'
    }

    async function saveSettings(options) {
      const silent = !!(options && options.silent)
      const patch = {
        engine,
        concurrency: Number(concInput.value),
        maxAccounts: Number(maxInput.value),
        youdao: { appKey: appKeyInput.value.trim() },
        deepl: {},
        openai: {
          baseUrl: openaiBaseInput.value.trim(),
          model: openaiModelInput.value.trim()
        }
      }
      if (appSecretInput.value !== '') patch.youdao.appSecret = appSecretInput.value
      if (deeplKeyInput.value !== '') patch.deepl.apiKey = deeplKeyInput.value
      if (openaiKeyInput.value !== '') patch.openai.apiKey = openaiKeyInput.value

      try {
        const res = await mlf.saveConfig(patch)
        if (!res || !res.ok) {
          setStatus('保存失败：' + (res && res.error ? res.error : '未知错误'), 'err')
          return false
        }
        state.config = res.config
        renderStats()

        concInput.value = String(res.config.concurrency)
        maxInput.value = String(res.config.maxAccounts)
        appSecretInput.value = ''
        deeplKeyInput.value = ''
        openaiKeyInput.value = ''
        appSecretInput.placeholder = res.config.youdao.hasSecret
          ? '已保存，留空不改'
          : '有道智云 应用密钥（AppSecret）'
        deeplKeyInput.placeholder = res.config.deepl.hasKey
          ? `已保存（${res.config.deepl.keyHint}），留空不改`
          : 'DeepL API Key'
        openaiKeyInput.placeholder = res.config.openai.hasKey
          ? `已保存（${res.config.openai.keyHint}），留空不改`
          : 'API Key'

        if (!silent) setStatus('已保存' + (res.cacheCleared ? '，并清空了翻译缓存' : ''), 'ok')
        return true
      } catch (err) {
        setStatus('保存失败：' + msgOf(err), 'err')
        return false
      }
    }

    async function testConnection() {
      setStatus('正在保存并连接翻译引擎…', 'work')
      const ok = await saveSettings({ silent: true })
      if (!ok) return
      testBtn.disabled = true
      try {
        const res = await mlf.testProvider()
        if (res && res.ok) {
          setStatus('连接成功：Hello, this is a connection test. → ' + res.text, 'ok')
        } else {
          setStatus('连接失败：' + (res && res.error ? res.error : '未知错误'), 'err')
        }
      } catch (err) {
        setStatus('连接失败：' + msgOf(err), 'err')
      } finally {
        testBtn.disabled = false
      }
    }

    async function clearCache() {
      try {
        const res = await mlf.clearCache()
        setStatus(res && res.ok ? '翻译缓存已清空' : '清空失败', res && res.ok ? 'ok' : 'err')
      } catch (err) {
        setStatus('清空失败：' + msgOf(err), 'err')
      }
    }

    setEngine(engine)
    setTimeout(() => {
      const focusTarget = engine === 'youdao' ? appKeyInput : engine === 'deepl' ? deeplKeyInput : openaiBaseInput
      if (focusTarget && focusTarget.offsetParent !== null) focusTarget.focus()
    }, 40)
  }

  /* -------------------------------- init -------------------------------- */

  async function init() {
    readSidebarPrefs()
    applySidebar()
    bindSidebar()
    try {
      const [info, config, accounts] = await Promise.all([
        mlf.getAppInfo(),
        mlf.getConfig(),
        mlf.listAccounts()
      ])
      state.info = info
      state.config = config
      state.accounts = Array.isArray(accounts) ? accounts : []
      $('footInfo').textContent = `魔力翻 v${info.version} · Electron ${info.electron} · ${info.platform === 'win32' ? 'Windows' : info.platform === 'darwin' ? 'macOS' : info.platform}`
      renderAccounts()
      renderStats()
      renderStage()

      mlf.onAccounts((list) => {
        applyAccounts(list)
      })

      $('btnAdd').addEventListener('click', openAddModal)
      $('btnAddSide').addEventListener('click', openAddModal)
      $('btnSettings').addEventListener('click', openSettingsModal)
      $('enginePill').addEventListener('click', openSettingsModal)
      $('btnReload').addEventListener('click', () => {
        const rec = state.activeId ? views.get(state.activeId) : null
        if (rec) rec.webview.reload()
      })
      $('btnCloseView').addEventListener('click', () => {
        if (state.activeId && views.has(state.activeId)) unloadAccount(state.activeId)
      })

      document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') closeModal()
      })
      window.addEventListener('focus', () => {
        refreshAccounts()
      })

      await restoreViews()
    } catch (err) {
      toast('初始化失败：' + msgOf(err), 'err')
    }
  }

  init()
})()
