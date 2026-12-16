'use strict'

const fs = require('node:fs')
const path = require('node:path')

let logFile = ''

function initLogger(userDataDir) {
  try {
    const dir = path.join(userDataDir, 'logs')
    fs.mkdirSync(dir, { recursive: true })
    logFile = path.join(dir, 'main.log')
  } catch {
    logFile = ''
  }
}

function serialize(value) {
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

function log(...args) {
  const line = `[${new Date().toISOString()}] ` + args.map(serialize).join(' ')
  try {
    console.log(line)
  } catch {
    // ignore
  }
  if (logFile) {
    try {
      fs.appendFileSync(logFile, line + '\n')
    } catch {
      // ignore
    }
  }
}

module.exports = { initLogger, log }
