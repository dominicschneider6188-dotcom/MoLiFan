'use strict'

/* Verify that build prerequisites exist before invoking electron-builder. */

const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const required = [
  'build/icon.ico',
  'build/icon.icns',
  'build/icon.png',
  'assets/icon.png',
  'assets/tray.png',
  'vendor/line-extension/manifest.json'
]

const missing = required.filter((item) => !fs.existsSync(path.join(root, item)))
if (missing.length > 0) {
  console.error('缺少打包前置文件：' + missing.join(', '))
  console.error('先运行 npm run gen:icon 生成图标；LINE 扩展应位于 vendor/line-extension。')
  process.exit(1)
}

console.log('打包前置文件齐全：' + required.length + ' 项')
