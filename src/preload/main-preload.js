'use strict'

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('mlf', {
  getAppInfo: () => ipcRenderer.invoke('mlf:app:info'),
  getConfig: () => ipcRenderer.invoke('mlf:config:get'),
  saveConfig: (patch) => ipcRenderer.invoke('mlf:config:save', patch),
  testProvider: () => ipcRenderer.invoke('mlf:config:test'),
  clearCache: () => ipcRenderer.invoke('mlf:cache:clear'),
  listAccounts: () => ipcRenderer.invoke('mlf:accounts:list'),
  addAccount: (payload) => ipcRenderer.invoke('mlf:accounts:add', payload),
  openAccount: (id) => ipcRenderer.invoke('mlf:accounts:open', id),
  closeAccount: (id) => ipcRenderer.invoke('mlf:accounts:close', id),
  removeAccount: (id) => ipcRenderer.invoke('mlf:accounts:remove', id),
  renameAccount: (id, note) => ipcRenderer.invoke('mlf:accounts:rename', { id, note }),
  registerView: (accountId, webContentsId) =>
    ipcRenderer.invoke('mlf:view:register', { accountId, webContentsId }),
  openExternal: (url) => ipcRenderer.invoke('mlf:app:openExternal', url),
  onAccounts: (callback) => {
    const handler = (_event, list) => callback(list)
    ipcRenderer.on('mlf:accounts', handler)
    return () => ipcRenderer.removeListener('mlf:accounts', handler)
  }
})
