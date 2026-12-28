# 魔力翻（MoLiFan）

LINE / WhatsApp 多开 + 聊天翻译，Electron 桌面应用。
**一个主窗口**：左边账号列表，右边舞台；每个账号在自己的独立 session 分区里登录，点左边随时切换，不弹一堆独立窗口。
只做两件事：**多账号在线（独立分区、扫码登录持久化）** 和 **日 / 英 / 韩 → 简体中文的双语气泡翻译**。
界面是白色简约风；只有 1024×1024 的「魔」字图标是霓虹赛博朋克。

- 显示名：魔力翻
- appId：`com.molifan.desktop`
- 可执行文件：`MoLiFan`
- 版本：1.0.1（修复 LINE 头像资料/备注与表情包弹窗；Windows 安装包由 `.github/workflows/build-win.yml` 构建，macOS 构建配置见 `.github/workflows/build-mac.yml`）
- 数据目录：`%APPDATA%\MoLiFan`（macOS：`~/Library/Application Support/MoLiFan`）
- 日志：`%APPDATA%\MoLiFan\logs\main.log`

## 功能

### 单窗口多开（和 TranGPT 一样的形态）
- 主窗口 = 左侧账号列表 + 右侧舞台（`<webview>` 承载当前账号页面）。
- 「＋ 添加账号」只在左侧账号栏底部一个入口（收起时是蓝色「＋」图标，展开时是整行按钮）→ 选 WhatsApp 或 LINE → 填备注名 → 账号加入左侧列表，右侧舞台直接进官方登录页。
- 每个账号独占一个 session 分区（`persist:mlf-wa-…` / `persist:mlf-line-…`），Cookie、localStorage、IndexedDB 各自隔离；切账号只是切换舞台里显示的视图，登录态互不干扰。
- WhatsApp 载入 `https://web.whatsapp.com`；LINE 载入官方 Chrome 扩展 v3.7.1（解包内置，经 `electron-chrome-extensions` 兼容层运行在同一窗口的 webview 里）。LINE 官方的「Chrome 与 Whale 版 LINE 停止服务」等 `popup.html` 通知弹窗在后台静默拦截（不弹窗，登录与聊天不受影响）。
- 登录：官方页面扫码（LINE 同时保留邮箱/密码入口）。关闭账号（卸载视图）、退出程序后登录态保留，再点开免扫码。
- 同时在线账号默认软上限 50，可在设置里调到 1–999；到上限只提示，账号加进列表但不载入，调大后点一下即可上线。
- 账号列表显示平台、备注、在线/登录状态（已登录 / 待扫码 / 待登录 / 加载中）；悬停出「改备注 / 删」；右侧舞台头部有「重新加载 / 关闭账号（卸载视图，保留登录态）」。
- 左侧账号栏默认收起成 56px 图标条，只露 LINE / WhatsApp 图标和状态点；点顶部小箭头展开成 250px（显示备注、平台、状态、改备注/删），右边缘可左右拖动调宽（160–380px），拖到 120px 以下自动收起；折叠状态与宽度记在 localStorage，下次打开沿用。
- 关闭主窗口 = 隐藏到托盘；托盘菜单：打开主界面 / 退出魔力翻。视频/语音通话等弹窗（LINE 官方通知等）才会临时开小窗，账号本身都在主窗口里。
- 账号列表、备注、在线账号、上次在线状态保存在 `accounts.json`，重启后自动恢复并重新载入在线账号。

### 翻译
- 只翻当前聊天里已加载的文字消息：对方发的 + 自己已发出的；输入框不翻、发送前不转换、不自动发送。
- 方向：日→中、英→中、韩→中，目标固定简体中文；中文消息跳过。
- 源语言自动检测（假名→日、谚文→韩、拉丁→英）；检测不出时消息下出现「日 / 英 / 韩」小按钮，手动点选；每条译文行尾的「日 英 韩」可随时改源语言重译。
- 双语对照：跟 TranGPT 一样，译文就是一行蓝字直接接在原文正下方，字号继承原文，没有底框、没有「译」标签；浅色气泡用 `#1a73e8`，深色气泡自动换亮蓝 `#7cc4ff`；鼠标移到译文行，行尾才浮出「日 英 韩」小按钮可改源语言重译。
- 没配置引擎 Key 时气泡保持原样，不生成任何翻译行；在设置里配好 Key 保存后，当前已加载的对话自动补上译文。
- 翻译失败时只在原文下方显示一行很淡的「翻译失败 · 点击重试」，错误详情放 tooltip，不再每条消息堆红字。
- 三个引擎（设置页切换，保存即生效）：
  - 有道智云（默认）：AppKey + AppSecret，`openapi.youdao.com`，v3 签名，`to=zh-CHS`
  - DeepL API：API Key（`:fx` 结尾自动走 `api-free.deepl.com`）
  - OpenAI 兼容：Base URL + API Key + Model（OpenAI / DeepSeek / 通义 / Moonshot）
- Key 用 Electron `safeStorage` 加密保存（Windows DPAPI / macOS Keychain）；Key 输入框留空表示保持不变。
- 翻译缓存按「引擎 + 凭据指纹 + 源语言 + 文本」去重；改引擎或改 Key 自动清空缓存；默认并发 4。

## 测试版验收清单

1. 启动 `MoLiFan.exe`：一个主窗口，左侧「ACCOUNTS」列表，右侧舞台显示「一个窗口，装满所有账号」。
2. 添加 WhatsApp → 右侧舞台出现二维码 → 手机扫码登录 → 左侧状态变「已登录」。
3. 添加 LINE → 右侧舞台出现官方扩展登录页（二维码登录；如先弹官方停服通知，点「确定」）→ 扫码登录 → 状态变「已登录」。
4. 左侧点哪个账号，右侧舞台就切到哪个账号；两个账号来回切，登录态都在。
5. 让对方发日文 / 英文 / 韩文消息，原文正下方出现中文译文；自己发出的日 / 英 / 韩消息同样出译文。
6. 发一条俄文或泰文（或别的不支持的语言），出现「检测不出源语言，点选：日 英 韩」，点一个即翻。
7. 点译文行尾的「日 / 英 / 韩」可改源语言重译。
8. 设置 → 填有道 / DeepL / OpenAI 兼容的 Key → 「测试当前引擎」显示连接成功；来消息即按新引擎翻译。
9. 加 10 个账号，都在左侧列表、右侧舞台切换，互不串号；设置里把上限调到 2 再添加第 3 个 → 提示到上限，账号已在列表但未在线；调大后点它上线。
10. 舞台头部「关闭账号」→ 该账号视图卸载、状态「未打开」；再点左侧账号 → 重新载入且免扫码。
11. 关主窗口，托盘还在；托盘 → 打开主界面 / 退出魔力翻；退出再开，在线账号自动恢复。
12. 先不填 Key 打开有消息的聊天：气泡保持原样、没有任何翻译行；再到设置里填好 Key 保存，已打开的对话自动补出蓝色译文（不用重开窗口）。
13. 左侧账号栏默认只露 LINE / WhatsApp 图标和状态点；点顶部 › 展开看到备注、平台、状态、改备注/删；拖右边缘能左右调宽；收起/展开与宽度下次打开仍保留。
14. 登录 LINE 时官方「Chrome 与 Whale 版 LINE 停止服务的通知」弹窗不再跳出（后台静默拦截）。

## CI 打包（阶段二）

把仓库推到 GitHub 后，在 Actions 页手动 `Run workflow`，或推送 `v*` 标签：

- `.github/workflows/build-win.yml`：`windows-latest` 上跑 `npm run dist:win`，上传 `MoLiFan-Setup-*.exe`。
- `.github/workflows/build-mac.yml`：`macos-15` 上矩阵跑 `x64` 与 `arm64`，`npx electron-builder --mac dmg zip --<arch>`，上传 `MoLiFan-*-<arch>.dmg` 与对应 zip。
- 两个产物都不签名：Windows 安装包首次运行过 SmartScreen；macOS DMG 首次打开走「系统设置 → 隐私与安全性 → 仍要打开」。配置 Apple 开发者证书并设置 `CSC_LINK` / `CSC_KEY_PASSWORD` 与 notarize 后可去掉这两步。

## 已知边界

- **LINE Chrome 版官方停服日：2027-01-26**。LINE 官方帮助中心 2026-11-24 公告（Chrome 版与 Whale 版 LINE 停止服务）。TranGPT 3.1.205 内置的也是同一套官方扩展 v3.7.1，同一天停。到期后本应用 LINE 模块随官方停止工作（WhatsApp 不受影响），届时另立项做 LINE 电脑版方案。
- 译文只覆盖当前打开聊天里已加载的消息（上翻加载的历史会跟着翻）。
- macOS 安装包需在 macOS 构建（`npm run dist:mac` 或 GitHub Actions `macos-15`），未签名 DMG 在别人 Mac 首次打开走「系统设置 → 隐私与安全性 → 仍要打开」。

## 开发

```powershell
# 环境：Node.js LTS（本次 26.15.0）+ Git；Windows 11
npm install                        # 首次需下载 Electron 45.7.0
npm start                          # 开发运行
npm run gen:icon                   # 重新生成 build/icon.ico / icon.icns / assets
npm run smoke                      # 聊天注入冒烟测试（Mock WhatsApp + LINE DOM）
npm run smoke:webview              # 真实 <webview> + preload 路径冒烟
npm run test:providers             # 三引擎 + 队列/缓存 单测（Node）
npm run verify                     # 以上三项串跑
npm run pack:win                   # Windows 免安装目录 dist/win-unpacked
npm run dist:win                   # Windows NSIS 安装包 MoLiFan-Setup-0.1.0.exe
npm run dist:mac                   # macOS DMG + zip（需 macOS；x64 + arm64 见 package.json）
```

开发用假数据：

- `set MLF_MOCK_DIR=%CD%\scripts` 后 `npm start`：账号载入 `mock-wa.html` / `mock-line.html`，用真实 IPC + 翻译管线测试。
- `node scripts/mock-openai-server.js 8799`：本地 OpenAI 兼容 mock 服务（设置里 Base URL 填 `http://127.0.0.1:8799/v1`）。
- `node scripts/cdp-shot.js <port> <out.png> [url子串] [要执行的JS]`：配合 `electron . --remote-debugging-port=9333` 截图/取值。

## 目录

```
src/main/index.js       入口、单实例、托盘、IPC
src/main/store.js       配置/账号 JSON、safeStorage 加密
src/main/providers.js   有道 / DeepL / OpenAI 兼容
src/main/translator.js  并发队列 + 缓存 + 去重
src/main/accounts.js    账号、分区、LINE 扩展、webview 注册、登录探测
src/main/log.js         主日志
src/preload/main-preload.js  主界面桥接
src/preload/chat-preload.js  聊天 DOM 注入与译文渲染（WhatsApp + LINE）
src/renderer/           赛博朋克单窗口工作台（左侧账号列表 + 右侧 webview 舞台）
vendor/line-extension/  LINE 官方 Chrome 扩展 v3.7.1（来自 TranGPT 3.1.205 内置）
scripts/                图标生成、冒烟测试、单测、mock、CDP 截图
build/                  icon.png / icon.ico / icon.icns
```
