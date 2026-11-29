const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  openFile: () => ipcRenderer.invoke('open-file'),
  openPath: (p) => ipcRenderer.invoke('open-path', p),
  saveFile: (data, path) => ipcRenderer.invoke('save-file', data, path),
  pickImage: () => ipcRenderer.invoke('pick-image'),
  exportPdf: (opts) => ipcRenderer.invoke('export-pdf', opts),
  print: () => ipcRenderer.invoke('print'),
  askSave: (name) => ipcRenderer.invoke('ask-save', name),
  listFonts: () => ipcRenderer.invoke('list-fonts'),
  loadData: () => ipcRenderer.invoke('load-data'),
  version: () => ipcRenderer.invoke('app-version'),
  pickFolder: (title) => ipcRenderer.invoke('pick-folder', title),
  listPubs: (dir, recursive) => ipcRenderer.invoke('list-pubs', dir, recursive),
  convertPub: (file) => ipcRenderer.invoke('convert-pub', file),
  batchTarget: (src, base, out, ext) => ipcRenderer.invoke('batch-target', src, base, out, ext),
  writeText: (file, data) => ipcRenderer.invoke('write-text', file, data),
  pdfToFile: (file, w, h) => ipcRenderer.invoke('pdf-to-file', file, w, h),
  showFolder: (p) => ipcRenderer.invoke('show-folder', p),
  pathForFile: (f) => webUtils.getPathForFile(f),
  setTitle: (t) => ipcRenderer.send('set-title', t),
  onOpenRequest: (cb) => ipcRenderer.on('open-request', (_e, p) => cb(p)),
});
