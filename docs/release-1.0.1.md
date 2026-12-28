# 魔力翻 1.0.1 发布说明

版本：1.0.1

## 本次修复

- 修复 LINE 登录后点击联系人头像无法打开资料、无法进行备注的问题。
- 修复 LINE 表情包面板无法打开或点击无响应的问题。
- LINE 的资料、备注、表情包和媒体编辑等弹窗现在会正常显示，并继续使用对应账号的扩展会话。

## 构建安装包

- Windows x64：在 GitHub Actions 运行 `Build Windows installer`，下载 `MoLiFan-win64` 制品。
- macOS x64 / arm64：在 GitHub Actions 运行 `Build macOS packages`，下载对应架构制品。

构建命令会使用 `dist/MoLiFan-Setup-1.0.1.exe`、`dist/MoLiFan-1.0.1-*.dmg` 和对应 zip 文件名。
