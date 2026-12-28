# 魔力翻 1.0.2 发布说明

版本：1.0.2

## 本次修复

- 兼容 Windows 上 LINE `window.open` 子窗口的显示和聚焦。
- 让资料、备注、表情包和媒体编辑等 LINE 子窗口递归继承对应账号的扩展会话。
- 为 Windows 子窗口补充扩展标签注册和重复注册保护，确保 `chrome.*` API 可用。
- 启用原生 `window.open`，并固定辅助窗口使用账号分区。

## 构建安装包

- Windows x64：在 GitHub Actions 运行 `Build Windows installer`，下载 `MoLiFan-win64` 制品。
- macOS x64 / arm64：在 GitHub Actions 运行 `Build macOS packages`，下载对应架构制品。

构建命令会使用 `dist/MoLiFan-Setup-1.0.2.exe`、`dist/MoLiFan-1.0.2-*.dmg` 和对应 zip 文件名。
