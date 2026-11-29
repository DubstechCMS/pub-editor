// pub-editor main process: window, file dialogs, .pub import via pub2json,
// PDF export and printing.
const { app, BrowserWindow, dialog, ipcMain, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');
const data = require('./data');

let win;

function pub2jsonPath() {
  const exe = process.platform === 'win32' ? 'pub2json.exe' : 'pub2json';
  const candidates = [
    path.join(process.resourcesPath || '', 'bin', exe),
    path.join(__dirname, 'bin', exe),
  ];
  return candidates.find((p) => fs.existsSync(p)) || candidates[1];
}

// Copy to a temporary ASCII-only path first: the converter opens files with
// the C runtime, which cannot handle every Unicode file name on Windows.
function convertPub(file) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pub-editor-'));
  const src = path.join(dir, 'in.pub');
  const out = path.join(dir, 'out.json');
  fs.copyFileSync(file, src);
  const cleanup = () => fs.rmSync(dir, { recursive: true, force: true });
  return new Promise((resolve, reject) => {
    execFile(pub2jsonPath(), [src, out], { windowsHide: true }, (err) => {
      try {
        if (err) throw new Error('Die Datei konnte nicht gelesen werden.');
        resolve(JSON.parse(fs.readFileSync(out, 'utf8')));
      } catch (e) {
        reject(e);
      } finally {
        cleanup();
      }
    });
  });
}

async function loadPath(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.pub') {
    return { kind: 'pub', path: file, name: path.basename(file), events: await convertPub(file) };
  }
  const text = fs.readFileSync(file, 'utf8');
  return { kind: 'doc', path: file, name: path.basename(file), doc: JSON.parse(text) };
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    title: 'pub-editor',
    backgroundColor: '#e9e9e9',
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  Menu.setApplicationMenu(null);
  let closing = false;
  win.on('close', async (e) => {
    if (closing) return;
    e.preventDefault();
    let ok = true;
    try { ok = await win.webContents.executeJavaScript('window.pubEditor ? window.pubEditor.confirmUnsaved() : true'); } catch (_) { ok = true; }
    if (ok) { closing = true; win.close(); }
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  const fileArg = process.argv.slice(1).find((a) => /\.(pub|pbe)$/i.test(a));
  if (fileArg) win.webContents.once('did-finish-load', () => win.webContents.send('open-request', fileArg));
}

ipcMain.handle('open-file', async () => {
  const r = await dialog.showOpenDialog(win, {
    properties: ['openFile'],
    filters: [
      { name: 'Alle unterstützten Dateien', extensions: ['pub', 'pbe'] },
      { name: 'Publisher-Dateien', extensions: ['pub'] },
      { name: 'pub-editor-Dokumente', extensions: ['pbe'] },
    ],
  });
  if (r.canceled || !r.filePaths.length) return null;
  return loadPath(r.filePaths[0]);
});

ipcMain.handle('open-path', (_e, p) => loadPath(p));

ipcMain.handle('save-file', async (_e, data, current) => {
  let target = current;
  if (!target) {
    const r = await dialog.showSaveDialog(win, {
      filters: [{ name: 'pub-editor-Dokument', extensions: ['pbe'] }],
    });
    if (r.canceled || !r.filePath) return null;
    target = r.filePath;
  }
  fs.writeFileSync(target, data, 'utf8');
  return { path: target, name: path.basename(target) };
});

ipcMain.handle('pick-image', async () => {
  const r = await dialog.showOpenDialog(win, {
    properties: ['openFile'],
    filters: [{ name: 'Bilder', extensions: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'svg'] }],
  });
  if (r.canceled || !r.filePaths.length) return null;
  const f = r.filePaths[0];
  const ext = path.extname(f).slice(1).toLowerCase();
  const mime = ext === 'svg' ? 'image/svg+xml' : ext === 'jpg' ? 'image/jpeg' : 'image/' + ext;
  return 'data:' + mime + ';base64,' + fs.readFileSync(f).toString('base64');
});

ipcMain.handle('export-pdf', async (_e, { suggestedName, widthIn, heightIn }) => {
  const r = await dialog.showSaveDialog(win, {
    defaultPath: suggestedName,
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (r.canceled || !r.filePath) return null;
  const pdf = await win.webContents.printToPDF({
    printBackground: true,
    preferCSSPageSize: true,
    pageSize: { width: widthIn, height: heightIn },
    margins: { marginType: 'none' },
  });
  fs.writeFileSync(r.filePath, pdf);
  return r.filePath;
});

ipcMain.handle('print', () => new Promise((resolve) => {
  win.webContents.print({ printBackground: true }, (ok) => resolve(ok));
}));

ipcMain.handle('ask-save', async (_e, name) => {
  const r = await dialog.showMessageBox(win, {
    type: 'question',
    buttons: ['Speichern', 'Nicht speichern', 'Abbrechen'],
    defaultId: 0,
    cancelId: 2,
    title: 'pub-editor',
    message: `Möchten Sie die Änderungen an „${name}“ speichern?`,
  });
  return r.response;
});

ipcMain.handle('list-fonts', () => data.listFonts());

ipcMain.handle('load-data', async () => {
  const r = await dialog.showOpenDialog(win, {
    properties: ['openFile'],
    filters: [
      { name: 'Datenquellen', extensions: ['xlsx', 'csv', 'txt', 'mdb', 'accdb'] },
    ],
  });
  if (r.canceled || !r.filePaths.length) return null;
  return data.loadTables(r.filePaths[0]);
});

ipcMain.handle('app-version', () => app.getVersion());

ipcMain.on('set-title', (_e, t) => win && win.setTitle(t));

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
