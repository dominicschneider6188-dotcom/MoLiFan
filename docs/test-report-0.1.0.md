# 魔力翻 0.1.0 测试版验收报告

- 日期：2026-12-16
- 正式版 1.0.0（已产出）：`dist/MoLiFan-Setup-1.0.0.exe`（126,855,258 字节，SHA256 `48A5ECD59BBD9AEC6AB65D02C11D550149B83B0D2F93E4C1A3D0A2B639AC235A`）、`dist/MoLiFan-1.0.0-win-x64-portable.zip`（164,519,940 字节，SHA256 `9F093F5F3CC20D951D296769087FE6EC0F961504928320340C893C59901007E4`）；详见 `docs/release-1.0.0.md`
- 产物（修订 5 归档）：`dist-next2/win-unpacked/MoLiFan.exe`、`dist/MoLiFan-0.1.0-win-x64-test3.zip`（修订 5：去掉右上角重复的「＋ 添加账号」，只保留左侧账号栏底部入口）
- 修订 5 zip 大小：164,461,155 字节
- 修订 5 zip SHA256：`1767BE0F7F98D9003A97D300C1E48AC9E4A9FDA45207E54F8473BC277F1A55F2`
- 修订 4（保留）：`dist-next/win-unpacked/MoLiFan.exe`、`dist/MoLiFan-0.1.0-win-x64-test2.zip`，164,461,169 字节，SHA256 `E920CF1A3710CCA037E1FD2E1DEB22484E9D36299F14EF311CFA8351FF045B37`
- 修订 3（保留）：`dist/win-unpacked/MoLiFan.exe`、`dist/MoLiFan-0.1.0-win-x64-test.zip`，164,518,354 字节，SHA256 `E9FD7C411E60A2AAC240DF6E5B06B7D9F8379B34EE310F8EED7F3BE808472E60`
- 运行环境：Windows 11 专业版 26300，Electron 45.7.0，Node.js 26.15.0
- 构建工具：electron-builder 26.18.0（win dir x64），未签名
- 形态：单窗口工作台（左侧账号列表 + 右侧当前账号 webview），不是每账号独立窗口

## 一、已自动验证

### 1. 聊天注入冒烟（Node 侧，`npm run smoke`）

Mock WhatsApp 页面（`message-in/out`、`copyable-text`、`span.selectable-text`、引用块、中文、emoji、动态追加消息、未知文字） +
Mock LINE 页面（`textMessageContent-module__content_wrap__` + `<pre class="textMessageContent-module__text__">`、回复预览）：

```
WhatsApp mock:
  PASS 4 nodes (ja/en/ko translated + picker)
  PASS Japanese incoming translated
  PASS English outgoing translated
  PASS Korean translated
  PASS unknown script shows manual picker
  PASS all nodes are inside the bubble
  PASS quoted text excluded
  PASS Chinese message skipped
  PASS emoji-only message skipped
  PASS WhatsApp login state reported
LINE mock:
  PASS 3 nodes (ja/en/ko)
  PASS LINE Japanese translated
  PASS LINE English translated
  PASS LINE Korean translated
  PASS LINE nodes inserted after the <pre> text
  PASS LINE Chinese message skipped
  PASS LINE reply-preview text skipped
  PASS WhatsApp live-appended message translated
  PASS LINE live-appended message translated
  PASS manual picker click
  PASS manual pick translates unknown script
  PASS manual pick sent from=ja
  PASS override chip click
  PASS override re-translates with chosen source
SMOKE RESULT: PASS
```

### 2. 真实 webview 路径冒烟（`npm run smoke:webview`）

宿主窗口开启 `webviewTag`，沙箱 `<webview>` 通过 `preload` 属性挂 `chat-preload.js`，`mlf:translate` 走与正式应用相同的 IPC 通道：

```
  PASS 4 nodes (ja/en/ko + picker)
  PASS webview: Japanese translated
  PASS webview: English translated
  PASS webview: Korean translated
  PASS webview: manual picker shown
  PASS webview: live-appended message translated
  PASS webview: picker click
  PASS webview: manual pick translated
WEBVIEW SMOKE RESULT: PASS
```

### 3. 翻译引擎与队列（`npm run test:providers`）

```
  PASS youdao v3 signature + request shape          # SHA256(appKey+input+salt+curtime+secret)、from/to、签名参数
  PASS deepl free endpoint + payload                # :fx → api-free.deepl.com，Authorization，ZH-HANS
  PASS openai-compatible request shape              # /chat/completions、Bearer、model、temperature 0、system 提示
  PASS translator cache / dedupe / clearCache       # 同文本只请求一次、并发去重、清缓存后重新请求
PROVIDER TESTS: PASS
```

### 4. 设置页真实 UI 流程（打包版 0.1.0，CDP 点击）

- OpenAI 兼容：填 Base URL / Model / API Key → 「保存设置」→ 状态「已保存，并清空了翻译缓存」，顶栏引擎变「OpenAI 兼容」并显示「Key 已配置」；点「测试当前引擎」→「连接成功：Hello, this is a connection test. → 〔mock中文〕Hello, this is a connection test.」；重开设置后 API Key 框为空、占位「已保存（••••mock），留空不改」，Base URL 与 Model 保留。
- 有道智云：填 AppKey / AppSecret → 保存 → 顶栏变「有道智云」；重开设置后 AppSecret 占位「已保存，留空不改」；`config.json` 里 `youdao.appSecret` 为 `enc:v1:...`。
- DeepL：填 `abcd1234:fx` → 保存 → 顶栏变「DeepL」；重开设置后占位「已保存（••••4:fx），留空不改」；`config.json` 里 `deepl.apiKey` 为 `enc:v1:...`。
- 切回 OpenAI 兼容保存：`cacheCleared: true` 再次触发，顶栏回到「OpenAI 兼容」。

### 5. 添加 / 改名 / 限额（打包版，真实点击弹窗）

- 添加 LINE 日本 1、WhatsApp 1：左侧 2 项、webview 2 个、在线 2、右侧舞台停在最后添加的 WhatsApp 1。
- 改备注：LINE 日本 1 → LINE 大阪 2，左侧同步更新。
- 限额：设置里「同时在线账号上限」= 1 → 保存（「已保存」）→ 关闭当前 WhatsApp 视图（views 1 / 在线 1 / 舞台切到 LINE 大阪 2）→ 点已关闭的 WhatsApp 1 → 弹出「同时在线到达软上限」，文案「同时在线账号已到软上限 1 个。到设置里把「同时在线账号上限」调大，再点这个账号打开。」；改回 50 后再点 → 重新载入成功（views 2 / 在线 2）。

### 6. 关闭主窗口到托盘 + 单实例唤醒（打包版）

- 页面 `window.close()`：主窗口隐藏（CDP 页面 target 从列表消失），MoLiFan 主进程仍为 1 个。
- 再启动一个 `MoLiFan.exe`：单实例锁定生效，第二个进程退出；第一个窗口被唤醒（页面 target 重新出现，`visibilityState` = `visible`），主进程数仍为 1。

### 7. 单窗口 UI 与 IPC 流程（开发版 + 打包版，CDP 驱动实测）

- 应用启动：打包版日志显示 `chatPreloadPath ... app.asar.unpacked\src\preload\chat-preload.js exists true`。
- 官方 LINE 扩展：`LINE extension loaded ophjlpahpchlmihnnnihgmmeilfjmjjc 3.7.1`；主窗口右侧舞台出现 LINE 登录页（邮箱/密码 + 二维码）。
- WhatsApp Web：主窗口右侧舞台出现 WhatsApp「扫描登录」二维码页。
- 添加账号弹窗（真点击）：选平台、填备注 → 提交 → 左侧新增一项、右侧切到新账号、webview 数量 +1、在线数 +1。
- 删除账号弹窗（真点击）：悬停工具「删」→ 确认 → 左侧消失、webview 数量 −1、在线数 −1、活动账号切换到剩余账号。
- 关闭账号（卸载视图）：视图销毁、在线数 −1、侧栏状态变「未打开」；再点侧栏条目 → 重新载入并恢复活动、登录态保留。
- 限额：设置 `maxAccounts=2` 时添加第 3 个账号 → `limitReached: true`，账号保留在列表但未在线；把上限调到 3 后再打开 → `ok: true`。
- 引擎切换与 Key：`saveConfig` 保存后 `config.json` 中 `youdao.appSecret` / `openai.apiKey` 均为 `enc:v1:...`（safeStorage 加密）；`testProvider` 通过本地 OpenAI 兼容 mock 返回译文；改引擎触发 `cacheCleared: true`。
- 重启恢复：强制结束后重新启动，两个在线账号的 webview 自动重建并显示登录页。
- 登录探测：WhatsApp 侧栏出现 `#pane-side` 后状态变「已登录」；LINE 以 `line-chrome-gw.line-apps.com` 的 `lct` Cookie 判定「已登录 / 待登录」。

### 8. NSIS 安装包管线（内部验证件，等验收后才交付）

- `npm run dist:win` 成功：`dist/MoLiFan-Setup-0.1.0.exe`，126,853,777 字节（修订 3 重新构建），SHA256 `B066483E8F9FE2C95B30082EFC30F7775B08448F3D98E80D0272643F17ED04A5`；首次管线验证时的 0.1.0 安装包为 126,854,384 字节。
- 静默安装已验证：安装到 `%LOCALAPPDATA%\Programs\MoLiFan`；生成桌面快捷方式 `魔力翻.lnk`、开始菜单 `魔力翻.lnk`；卸载注册项 `魔力翻 0.1.0`，卸载命令 `Uninstall MoLiFan.exe /currentuser`。
- 安装后的 `MoLiFan.exe` 启动正常：加载 `resources\app.asar`、`resources\line-extension`、`resources\app.asar.unpacked\src\preload\chat-preload.js` 均存在；主窗口标题「魔力翻」。
- 静默卸载已验证：安装目录、两个快捷方式、进程全部清掉；`%APPDATA%\MoLiFan` 另行清空。
- 修订 3（白色简约界面 + 蓝字译文）的安装包 `MoLiFan-Setup-0.1.0.exe`（SHA256 `B066483E8F9FE2C95B30082EFC30F7775B08448F3D98E80D0272643F17ED04A5`）已重新走完整流程：静默安装 → 桌面/开始菜单快捷方式与卸载项齐全 → 启动已安装 exe → 添加 LINE 账号并点开 → 日志出现 `LINE extension loaded ... 3.7.1` 与 `webview guest attached line ...`、主窗口正常显示 LINE 登录页 → 静默卸载 → 安装目录、快捷方式、进程、测试数据全部清掉。
- 正式交付件在验收通过后改为 1.0.0 重新打包（同一份配置）；当前 0.1.0 安装包用于证明 NSIS 管线可用。

### 9. 50 账号规模测试（开发版 + 50 个 mock 聊天页面）

- 连续添加 50 个账号（25 WhatsApp / 25 LINE）：50 次全部 `ok: true`、`limitReached: false`；左侧 50 项，在线 50，右侧舞台停在「批量 50」。
- 逐个点击左侧 50 个账号后：`.account-view` 50 个、`<webview>` 50 个；等待加载完成后逐个 `executeJavaScript` 统计译文节点：**50/50 个视图有译文，共 225 行，0 个错误**（WhatsApp mock 每页 5 行、LINE mock 每页 4 行，与页面消息数吻合）。
- 第 51 个账号：`limitReached: true`、`limit: 50`，账号加进左侧列表（51 项）但 `opened: false`，在线仍为 50；符合「到上限只提示、不丢账号」。
- 资源实测（mock 页面）：50 个 webview 时 Electron 共 54 个进程，WorkingSet 合计约 6.0 GB（系统口径，含共享内存重复计数）。真实 WhatsApp / LINE 页面更重，设置里按机器内存调低「同时在线账号上限」即可。

### 10. 界面与译文样式修订（按 TranGPT 对照）

- 界面：白色简约（白底、浅灰侧栏、蓝色主按钮、无发光/扫描线/网格）；只有左上角「魔」字图标保留赛博朋克霓虹（`build/icon.*`、`assets/*`）。
- 译文样式：一行蓝字直接接在原文下方，字号继承原文，无底框、无「译」标签（预览 `docs/ui-light-translation.png`）。打包版实测计算样式：`color rgb(26, 115, 232)`、改源语言小按钮 `opacity 0`（悬停才显示）、`background rgba(0, 0, 0, 0)`。
- 未配置引擎：打开 mock 对话时 `.mlf-translation` 数量为 0、页面文本不含「翻译失败」；保存 OpenAI 兼容 mock Key 后主进程广播 `mlf:config-changed`，3.2 秒内已加载的 4 条消息全部补出蓝色译文（样例「〔mock中文〕おはようございます。よろしくお願いします。」）。
- webview 冒烟新增：未配置时 0 行；配置广播后 5 行；提供方失败时仅显示「翻译失败 · 点击重试」，错误详情只放 tooltip。
- WhatsApp 兜底结构 mock 新增两套：`data-testid="msg-container"`（3 条译文、引用块排除）与 `role="row"` + `span.selectable-text`（无 `message-in/out`、无 `copyable-text`，2 条译文 + 动态追加 1 条）；全部 PASS。
- 浅色弹窗实测：设置弹窗（引擎三选一、Key 输入、并发/上限、保存/测试/清缓存）与添加账号弹窗（平台二选一、备注、创建）在白色主题下排版正常，预览 `docs/ui-light-settings.png`、`docs/ui-light-add.png`。
- 已知取舍：真实 LINE / WhatsApp 聊天 DOM 仍以真号实测为准，选择器按官方扩展 v3.7.1 与 WhatsApp Web 常见结构实现并做了三层兜底。

### 11. LINE 扩展在 webview 内的 API 能力验证（打包版）

- 在 LINE 账号的 webview 里执行检测：`chrome.runtime.id = ophjlpahpchlmihnnnihgmmeilfjmjjc`、`chrome.runtime.getManifest().version = 3.7.1`；`cookies`、`windows`、`notifications`、`action`、`storage`、`tabs`、`extension` 全部为 `true`（electron-chrome-extensions 兼容层在同一 session 的 guest 里生效）。
- `chrome.cookies.get({url:'https://line-chrome-gw.line-apps.com/', name:'lct'})` 回调正常（未登录返回 `null`，`chrome.runtime.lastError` 为空）。
- `chrome.windows.getCurrent(...)` 回调返回主窗口对象（id 1、focused true、width 1200、height 672），说明 `addTab` 与窗口 API 在单窗口 webview 模式下接通，`popup.html` 等 `chrome.windows.create` 面板走主进程的临时小窗。
- `chrome.action.setBadgeText({text:''})` 回调无错误。
- 该结果覆盖了 LINE 登录与消息中心最依赖的 API 面（cookies / windows / action / notifications / storage / runtime）。

### 12. 账号栏折叠/拖宽 + LINE 通知弹窗拦截（修订 4）

- 折叠默认值：新数据目录启动，`#sidebar` 带 `collapsed` 类、宽 56px、只显示 LINE / WhatsApp 图标、状态点和底部「＋」（`docs/ui-sidebar-collapsed.png`）；顶部小箭头显示 `›`。
- 点击展开：点 `#btnToggleSide` 后宽 250px，显示备注、平台、状态、悬停「改备注 / 删」、底部引擎信息（`docs/ui-sidebar-expanded.png`）。
- 拖宽：在 250px 基础上拖动右边缘 resizer +70px → 320px；`localStorage['mlf.sidebar.v1']` 记录 `{"collapsed":false,"width":320}`；收起后记录 `collapsed:true`；打包版（dist-next）默认 56px、点击展开、拖宽逻辑一致。另测：在 120px 以下松手/经过会自动切回折叠。
- LINE 弹窗拦截：在打包版 LINE webview 内执行 `window.open('chrome-extension://ophjlpahpchlmihnnnihgmmeilfjmjjc/popup.html','_blank')`，`window.open` 返回句柄，主进程日志依次出现 `suppress LINE popup chrome-extension://…/popup.html`、`suppressed LINE popup window`；窗口以 `show:false` 创建并在 300ms 内销毁，用户侧看不到官方停服通知窗。`chrome.windows.create` 走 `createAuxWindow` 时对同一 URL 也走隐藏+销毁分支。
- WebView 回归：`npm run verify` 三项全 PASS（providers / smoke / webview smoke）。
- 测试方法补充：`MLF_USER_DATA_DIR=<目录>` 可把 userData 指到临时目录，测试不再碰 `%APPDATA%\MoLiFan`。

### 13. 添加入口去重（修订 5）

- 顶栏重复的 `#btnAdd`（右上角「＋ 添加账号」）已删除；只保留左侧账号栏底部 `#btnAddSide`（收起时蓝色「＋」图标，展开时整行「＋ 添加账号」）。
- 打包版 `dist-next2` 实测：`btnAdd=false`、`btnAddSide=true`；折叠态点它弹出「添加账号」弹窗，展开态点它同样弹出「添加账号」弹窗。

## 二、需要真号验收的部分

1. 真实 LINE 扫码登录与登录态跨重启。
2. 真实 WhatsApp 扫码登录与登录态跨重启。
3. 真实聊天里的气泡译文（WhatsApp 现行 DOM、LINE 扩展 v3.7.1 聊天 DOM）。选择器按官方扩展源码与 WhatsApp Web 通用结构已实现，并在 mock 中验证；真实页面的细节差异按截图修正。
4. 有道 / DeepL 的真实 Key 连接测试（请求体与签名已单测；真实调用需你的 Key）。

## 三、下一步（等你验收通过）

1. `npm run dist:win` → `dist/MoLiFan-Setup-0.1.0.exe`（NSIS，中文向导、桌面快捷方式、开始菜单、托盘）。
2. 推 GitHub 仓库后手动触发 `Build macOS packages`（`.github/workflows/build-mac.yml`，macos-15，x64 + arm64，DMG + zip）；或在任意 Mac 上 `npm run dist:mac`。
3. 版本号按最终发布改为 1.0.0。

CI 配置已就绪：

- `.github/workflows/build-win.yml`（windows-latest，`npm run dist:win`，上传 `MoLiFan-Setup-*.exe`）
- `.github/workflows/build-mac.yml`（macos-15，矩阵 x64/arm64，`npx electron-builder --mac dmg zip --<arch>`，上传 DMG + zip）
