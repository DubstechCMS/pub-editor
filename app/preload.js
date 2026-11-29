const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  openFile: () => ipcRenderer.invoke('open-file'),
  openPath: (p) => ipcRenderer.invoke('open-path', p),
  saveFile: (data, path) => ipcRenderer.invoke('save-file', data, path),
  pickImage: () => ipcRenderer.invoke('pick-image'),
  exportPdf: (opts) => ipcRenderer.invoke('export-pdf', opts),
  print: () => ipcRenderer.invoke('print'),
  setTitle: (t) => ipcRenderer.send('set-title', t),
  onOpenRequest: (cb) => ipcRenderer.on('open-request', (_e, p) => cb(p)),
});
