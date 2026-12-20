const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('shelf', {
  catalog: () => ipcRenderer.invoke('catalog:list'),
  getBook: (id) => ipcRenderer.invoke('book:get', id),
  getBookPath: (id) => ipcRenderer.invoke('book:path', id),
  getPdfAssets: () => ipcRenderer.invoke('pdf:assets'),
  importBook: () => ipcRenderer.invoke('book:import'),
  renameBook: (id, title) => ipcRenderer.invoke('book:rename', { id, title }),
  deleteBook: (id) => ipcRenderer.invoke('book:delete', id),
  exportBackup: (localData) => ipcRenderer.invoke('backup:export', localData),
  importBackup: () => ipcRenderer.invoke('backup:import'),
  downloadBook: (id) => ipcRenderer.invoke('book:download', id),
  searchGutenberg: (query) => ipcRenderer.invoke('gutenberg:search', query),
  addCatalogBook: (result) => ipcRenderer.invoke('catalog:add', result),
  onDownloadProgress: (callback) =>
    ipcRenderer.on('book:download-progress', (_event, payload) => callback(payload)),
  getCover: (id) => ipcRenderer.invoke('cover:get', id),
  startSession: (options) => ipcRenderer.invoke('session:start', options),
  endSession: (options) => ipcRenderer.invoke('session:end', options),
  sessionStatus: () => ipcRenderer.invoke('session:status'),
  reportSessionSpeed: (payload) => ipcRenderer.invoke('session:speed', payload),
  reportSessionPosition: (payload) => ipcRenderer.invoke('session:position', payload),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (settings) => ipcRenderer.invoke('settings:set', settings),
  getStats: () => ipcRenderer.invoke('stats:get'),
  clearStats: () => ipcRenderer.invoke('stats:clear'),
  lookupWord: (word) => ipcRenderer.invoke('dict:lookup', word),
  getVersion: () => ipcRenderer.invoke('app:version'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  openUpdate: (url) => ipcRenderer.invoke('update:open', url),
  onCatalogChanged: (callback) =>
    ipcRenderer.on('catalog:changed', (_event, entry) => callback(entry)),
  quitApp: () => ipcRenderer.invoke('window:quit'),
  onSessionDone: (callback) => ipcRenderer.on('session:done', (_event, summary) => callback(summary)),
  onSessionKill: (callback) =>
    ipcRenderer.on('session:kill', (_event, name, message) => callback(name, message)),
  onEndRequested: (callback) => ipcRenderer.on('session:end-requested', () => callback()),
});
