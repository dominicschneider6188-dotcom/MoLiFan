# 魔力翻 1.0.0 发布说明

日期：2026-12-16
版本：1.0.0（Windows x64 安装包已产出；macOS 构建配置就绪）

## Windows 交付件

| 文件 | 大小 | SHA256 |
| --- | --- | --- |
| `dist/MoLiFan-Setup-1.0.0.exe` | 126,855,258 字节 | `48A5ECD59BBD9AEC6AB65D02C11D550149B83B0D2F93E4C1A3D0A2B639AC235A` |
| `dist/MoLiFan-1.0.0-win-x64-portable.zip` | 164,519,940 字节 | `9F093F5F3CC20D951D296769087FE6EC0F961504928320340C893C59901007E4` |

- 安装包：双击 → NSIS 中文向导，按用户安装到 `%LOCALAPPDATA%\Programs\MoLiFan`，创建桌面与开始菜单快捷方式「魔力翻」、托盘常驻；卸载走 Windows「设置 → 应用」或 `Uninstall MoLiFan.exe`。
- 便携版：解压 zip，运行 `win-unpacked\MoLiFan.exe`。
- 数据目录：`%APPDATA%\MoLiFan`（`config.json`、`accounts.json`、`Partitions\`、`translations-cache.json`、`logs\main.log`）；与测试版共用，已有账号、登录态、Key 直接沿用。

## 1.0.0 功能清单

- 单窗口白色简约界面（只有 1024×1024「魔」字图标是赛博朋克霓虹风）。
- 左侧账号栏默认收起为 56px 图标条（LINE / WhatsApp 图标 + 状态点 + 蓝色「＋」）；点顶部 `›` 展开 250px 看备注、平台、登录状态、改备注/删；拖右边缘可调宽 160–380px，拖到 120px 以下自动收起；宽度与折叠状态本地记忆。
- 添加账号入口只在左侧账号栏底部（收起为蓝色「＋」，展开为整行按钮）。
- 每个账号独立 session 分区、在同一个窗口的 `<webview>` 里切换；右侧舞台头部有重新加载 / 关闭账号（卸载视图，保留登录态）。
- 默认同时在线软上限 50，可调 1–999；第 51 个账号只提示、不丢账号。
- LINE：官方 Chrome 扩展 v3.7.1（electron-chrome-extensions 兼容层）；登录页内嵌；官方停服通知等 `popup.html` 弹窗静默拦截。
- WhatsApp：`web.whatsapp.com` 扫码登录。
- 翻译：日 / 英 / 韩 → 简体中文，蓝字一行贴在原文正下方（无底框、无标签）；收消息与已发消息都翻；俄文等检测不出时手动点选「日 英 韩」；悬停译文行尾可改源语言重译；未配 Key 时气泡保持干净，保存 Key 后已加载对话自动补译；失败只显示一行很淡的「翻译失败 · 点击重试」。
- 三引擎：有道智云（AppKey + AppSecret，v3 签名）、DeepL（`:fx` 自动走 Free）、OpenAI 兼容（Base URL + Key + Model）；Key 用 safeStorage 加密；并发 1–16 默认 4；同文本缓存去重。
- 关闭主窗口隐藏到托盘；托盘菜单「打开主界面 / 退出魔力翻」；单实例唤醒；重启恢复上次在线账号。

## 本轮最终验证（1.0.0）

- `npm run verify`：Provider tests / smoke / webview smoke 三项全 PASS。
- 安装 `dist/MoLiFan-Setup-1.0.0.exe` 静默成功：安装目录、桌面/开始菜单快捷方式、卸载项「魔力翻 1.0.0」齐全。
- 启动已安装 exe（测试用独立 `MLF_USER_DATA_DIR`，不碰你的 `%APPDATA%\MoLiFan`）：
  - `mlf.getAppInfo().version = 1.0.0`；
  - 右上角 `#btnAdd` 不存在、左侧 `#btnAddSide` 存在；侧栏默认 `collapsed`；
  - 添加 LINE 账号并点开：`LINE extension loaded … 3.7.1`、`webview guest attached line …`；日志出现 `suppress LINE popup …`、`suppressed LINE popup window`（官方通知弹窗被拦掉）；
  - 截图 `scripts/.shot-final.png` 已在清理时删除。
- 静默卸载成功：安装目录、两个快捷方式全部移除；测试用 userData 已删；你的 `accounts.json`、`config.json` 保持原样。

## macOS 构建（需 macOS 环境）

这份 Windows 环境没有 macOS 构建链，DMG 由下面两条路之一产出（工程里已备好）：

1. GitHub Actions（推荐）：把本仓库推到 GitHub → Actions → `Build macOS packages` → `Run workflow`（`.github/workflows/build-mac.yml`，`macos-14` 矩阵 x64/arm64）→ 下载 `MoLiFan-mac-x64`、`MoLiFan-mac-arm64` 制品，内含 `MoLiFan-1.0.0-x64.dmg`、`MoLiFan-1.0.0-arm64.dmg` 与对应 zip。推 `v1.0.0` 标签也会自动触发。
2. 任意一台 Mac：`npm ci` 后执行 `npm run dist:mac:x64` / `npm run dist:mac:arm64`，产物在 `dist/`。

macOS 构建源码包（没有仓库时拷到 Mac 用）：`dist/MoLiFan-1.0.0-mac-build-src.zip`，10,750,332 字节，SHA256 `38B8F6D7932ABB0BCDE62F9EEEE18B814A96CAE75EB8CE55F2D7D65D6856FA6E`（含 src、package.json/package-lock、vendor/line-extension、图标、.github workflow；不含 node_modules）。

未签名说明：包未做 Apple 签名与公证，别人 Mac 首次打开走「系统设置 → 隐私与安全性 → 仍要打开」；配置 Apple Developer 证书（`CSC_LINK`、`CSC_KEY_PASSWORD`）并启用 notarize 后可双击直装。

## 已知边界

- LINE Chrome / Whale 版官方停服日 **2027-01-26**（LINE 官方 2026-11-24 公告）；到期后 LINE 模块随官方停止工作，WhatsApp 不受影响。
- 译文覆盖当前打开聊天里已加载的消息；上翻加载的历史随之翻译。
- 账号栏/托盘/翻译等本地行为已全部实测；真实 LINE / WhatsApp 聊天内容由你 0.1.0 真号验收通过（LINE 1 对话、蓝字译文、多账号切换、登录态保留）。
