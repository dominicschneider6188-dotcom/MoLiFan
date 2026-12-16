'use strict'

const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

app.disableHardwareAcceleration()
app.on('window-all-closed', () => {})

const CANVAS = 666

async function capturePage(file, width, height, transform) {
  const win = new BrowserWindow({
    width,
    height,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    paintWhenInitiallyHidden: true,
    resizable: false,
    webPreferences: {
      backgroundThrottling: false
    }
  })
  await win.loadFile(file)
  if (transform) {
    await win.webContents.executeJavaScript(
      `document.fonts.ready.then(() => {
        document.body.style.transformOrigin = '0 0';
        document.body.style.transform = 'scale(${transform})';
        return true;
      })`
    )
  } else {
    await win.webContents.executeJavaScript('document.fonts.ready.then(() => true)')
  }
  await new Promise((resolve) => setTimeout(resolve, 700))
  const image = await win.webContents.capturePage()
  const raw = image.toPNG()
  win.destroy()
  return raw
}

app.whenReady().then(async () => {
  let exitCode = 0
  try {
    const root = path.join(__dirname, '..')
    const sharp = require('sharp')
    const raw = await capturePage(path.join(__dirname, 'icon.html'), CANVAS, CANVAS, CANVAS / 1024)
    const meta = await sharp(raw).metadata()
    console.log('captured icon', meta.width + 'x' + meta.height, 'bytes', raw.length)

    const png = await sharp(raw)
      .resize(1024, 1024, { fit: 'fill' })
      .png()
      .toBuffer()

    const buildDir = path.join(root, 'build')
    const assetsDir = path.join(root, 'assets')
    fs.mkdirSync(buildDir, { recursive: true })
    fs.mkdirSync(assetsDir, { recursive: true })
    fs.writeFileSync(path.join(buildDir, 'icon.png'), png)

    const png2icons = require('png2icons')
    const ico = png2icons.createICO(png, png2icons.BICUBIC, 0, false, true)
    if (!ico) throw new Error('ICO generation failed')
    fs.writeFileSync(path.join(buildDir, 'icon.ico'), ico)

    const icns = png2icons.createICNS(png, png2icons.BILINEAR, 0)
    if (!icns) throw new Error('ICNS generation failed')
    fs.writeFileSync(path.join(buildDir, 'icon.icns'), icns)

    await sharp(png).resize(512, 512).png().toFile(path.join(assetsDir, 'icon.png'))

    const trayRaw = await capturePage(path.join(__dirname, 'tray.html'), 256, 256, null)
    await sharp(trayRaw).resize(32, 32).png().toFile(path.join(assetsDir, 'tray.png'))
    await sharp(trayRaw).resize(64, 64).png().toFile(path.join(assetsDir, 'tray@2x.png'))

    console.log(
      'icons written: build/icon.png, build/icon.ico, build/icon.icns, assets/icon.png, assets/tray.png, assets/tray@2x.png'
    )
  } catch (err) {
    console.error('ICON GEN FAILED', err)
    exitCode = 1
  } finally {
    app.exit(exitCode)
  }
})
