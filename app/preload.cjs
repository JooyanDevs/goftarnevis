// GoftarNevis — preload bridge (GPL-3.0-or-later)
'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const listen = (channel) => (cb) => {
  const fn = (_event, payload) => { try { cb(payload); } catch (err) { console.error(err); } };
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
};

contextBridge.exposeInMainWorld('goftar', {
  getAppInfo: () => ipcRenderer.invoke('app:info'),
  listModels: () => ipcRenderer.invoke('models:list'),
  downloadModel: (file) => ipcRenderer.invoke('models:download', String(file)),
  cancelModelDownload: (file) => ipcRenderer.invoke('models:cancel', String(file)),
  deleteModel: (file) => ipcRenderer.invoke('models:delete', String(file)),
  importModel: () => ipcRenderer.invoke('models:import'),
  onModelProgress: listen('models:progress'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch || {}),
  getServerStatus: () => ipcRenderer.invoke('server:status'),
  onServerStatus: listen('server:status'),
  checkForUpdate: (silent) => ipcRenderer.invoke('update:check', !!silent),
  downloadAndInstallUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdateStatus: listen('update:status'),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', String(url)),
  saveTextFile: (opts) => ipcRenderer.invoke('app:save-text', opts || {}),
  readDroppedFile: (file) => {
    try {
      const filePath = webUtils.getPathForFile(file);
      return filePath ? ipcRenderer.invoke('app:read-file', filePath) : Promise.resolve(null);
    } catch { return Promise.resolve(null); }
  },
  onOpenFile: listen('app:open-file'),
  onMenuAction: listen('menu:action'),
  setWindowTitle: (title) => ipcRenderer.send('app:set-title', String(title || '')),
  pathForFile: (file) => { try { return webUtils.getPathForFile(file) || null; } catch { return null; } },
  platform: process.platform,
});
