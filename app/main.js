// Publitor main process: window, file dialogs, .pub import via pub2json,
// PDF export and printing.
const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const data = require('./data');
const updater = require('./updater');
const fonts = require('./fonts');
const PubAssets = require('./renderer/assets.js');

// pubfont:// serves the bundled and downloaded Google Fonts (see fonts.js).
fonts.registerScheme();

let win;

function pub2jsonPath() {
  const exe = process.platform === 'win32' ? 'pub2json.exe' : 'pub2json';
  const candidates = [
    path.join(process.resourcesPath || '', 'bin', exe),
    path.join(__dirname, 'bin', exe),
  ];
  return candidates.find((p) => fs.existsSync(p)) || candidates[1];
}

// ---- picture store (1.8) ----
// Every picture of the open document(s) once, by content id (see
// renderer/assets.js). The renderer sends its document without pictures when
// saving; the file is put together here, off the editor's thread.
const assetStore = new Map();
function storeAssets(assets) {
  for (const [id, data] of Object.entries(assets || {})) if (typeof data === 'string' && data) assetStore.set(id, data);
}

// Writes body (a document's JSON without "assets") plus the pictures ids
// to file, through a temporary file. Returns { missing } when the store lacks
// a picture (the renderer then sends it and tries again).
async function writeDoc(file, body, ids) {
  const missing = (ids || []).filter((id) => !assetStore.has(id));
  if (missing.length) return { missing };
  const tmp = file + '.tmp';
  const fh = await fs.promises.open(tmp, 'w');
  try {
    const close = body.lastIndexOf('}');
    const head = body.slice(0, close).replace(/\s+$/, '');
    await fh.write(head + (head.endsWith('{') ? '' : ',') + '"assets":{');
    let first = true;
    for (const id of ids || []) {
      const data = assetStore.get(id);
      // base64 data URLs need no escaping: write them as they are
      await fh.write((first ? '' : ',') + JSON.stringify(id) + ':');
      if (/["\\\u0000-\u001f]/.test(data)) await fh.write(JSON.stringify(data));
      else { await fh.write('"'); await fh.write(data); await fh.write('"'); }
      first = false;
    }
    await fh.write('}}');
  } finally { await fh.close(); }
  try { await fs.promises.rename(tmp, file); } catch (_) { await fs.promises.copyFile(tmp, file); await fs.promises.rm(tmp, { force: true }); }
  return { ok: true };
}

// Copy to a temporary ASCII-only path first: the converter opens files with
// the C runtime, which cannot handle every Unicode file name on Windows.
// The JSON is read from the converter's output as it is written; pictures go
// to the store once and the events refer to them by id.
function convertPub(file) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pub-editor-'));
  const src = path.join(dir, 'in.pub');
  fs.copyFileSync(file, src);
  const cleanup = () => fs.rmSync(dir, { recursive: true, force: true });
  return new Promise((resolve, reject) => {
    const chunks = [];
    let failed = false;
    const child = spawn(pub2jsonPath(), [src], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    child.stdout.on('data', (c) => chunks.push(c));
    child.on('error', () => { failed = true; });
    child.on('close', (code) => {
      try {
        if (failed || code !== 0) throw new Error('Die Datei konnte nicht gelesen werden.');
        const buf = Buffer.concat(chunks);
        chunks.length = 0;
        const { events, assets } = PubAssets.normalizeEvents(JSON.parse(buf.toString('utf8')));
        storeAssets(assets);
        resolve({ events, assets });
      } catch (e) {
        reject(e instanceof SyntaxError ? new Error('Die Datei konnte nicht gelesen werden.') : e);
      } finally {
        cleanup();
      }
    });
  });
}

// A saved document with its pictures under content ids, pictures in the store.
function readDocText(text) {
  const doc = PubAssets.normalizeDoc(JSON.parse(text));
  storeAssets(doc.assets);
  return doc;
}

const recentFile = () => path.join(app.getPath('userData'), 'recent.json');

function recentList() {
  try { return JSON.parse(fs.readFileSync(recentFile(), 'utf8')).filter((p) => fs.existsSync(p)); } catch (_) { return []; }
}

function recentAdd(p) {
  const list = [p, ...recentList().filter((x) => x !== p)].slice(0, 12);
  try { fs.writeFileSync(recentFile(), JSON.stringify(list)); } catch (_) { /* not important */ }
}

async function loadPath(file) {
  recentAdd(file);
  const ext = path.extname(file).toLowerCase();
  if (ext === '.pub') {
    const { events, assets } = await convertPub(file);
    return { kind: 'pub', path: file, name: path.basename(file), events, assets };
  }
  const text = await fs.promises.readFile(file, 'utf8');
  return { kind: 'doc', path: file, name: path.basename(file), doc: readDocText(text) };
}

function walkPubs(dir, recursive, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (recursive && !e.name.startsWith('.')) walkPubs(p, recursive, out); }
    else if (/\.pub$/i.test(e.name)) out.push(p);
  }
  return out;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    title: 'Publitor',
    backgroundColor: '#e9e9e9',
    icon: path.join(__dirname, 'renderer', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), spellcheck: true },
  });
  // German spell checking in text boxes, with suggestions on right click.
  try { win.webContents.session.setSpellCheckerLanguages(['de-DE']); } catch (e) { /* Windows uses the system languages */ }
  win.webContents.on('context-menu', (event, params) => {
    if (!params.isEditable) return;
    const items = [];
    for (const s of params.dictionarySuggestions.slice(0, 6)) items.push({ label: s, click: () => win.webContents.replaceMisspelling(s) });
    if (params.misspelledWord) {
      if (!items.length) items.push({ label: 'Keine Vorschläge', enabled: false });
      items.push({ type: 'separator' }, { label: 'Zum Wörterbuch hinzufügen', click: () => win.webContents.session.addWordToSpellCheckerDictionary(params.misspelledWord) }, { type: 'separator' });
    }
    // paragraph and text dialogs of the text being edited (run in the renderer)
    const run = (cmd) => () => win.webContents.send('run-command', cmd);
    items.push({ label: 'Ausschneiden', role: 'cut' }, { label: 'Kopieren', role: 'copy' }, { label: 'Einfügen', role: 'paste' },
      { label: 'Nur Text einfügen', accelerator: 'CmdOrCtrl+Shift+V', click: () => win.webContents.send('run-command', 'tf-paste-plain:' + clipboard.readText()) });
    items.push({ type: 'separator' }, { label: 'Absatz …', click: run('para-dialog') }, { label: 'Tabstopps …', click: run('tabs-dialog') },
      { label: 'Aufzählungszeichen und Nummerierung …', click: run('bullets-dialog') });
    items.push({ type: 'separator' }, { label: 'Schriftart …', click: run('tf-font-dialog') },
      { label: params.linkURL ? 'Link bearbeiten …' : 'Link einfügen …', accelerator: 'CmdOrCtrl+K', click: run('tf-link') });
    if (params.linkURL) items.push({ label: 'Link entfernen', click: run('tf-unlink') });
    Menu.buildFromTemplate(items).popup({ window: win });
  });
  Menu.setApplicationMenu(null);
  // Links inside documents never replace the editor page.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  let closing = false;
  win.on('close', async (e) => {
    if (closing) return;
    e.preventDefault();
    let ok = true;
    try { ok = await win.webContents.executeJavaScript('window.pubEditor ? window.pubEditor.confirmUnsaved() : true'); } catch (_) { ok = true; }
    if (ok) { closing = true; win.close(); }
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.once('did-finish-load', () => setTimeout(() => updater.check(win, false), 3000));
  const fileArg = process.argv.slice(1).find((a) => /\.(pub|pbe)$/i.test(a));
  if (fileArg) win.webContents.once('did-finish-load', () => win.webContents.send('open-request', fileArg));
}

ipcMain.handle('open-file', async () => {
  const r = await dialog.showOpenDialog(win, {
    properties: ['openFile'],
    filters: [
      { name: 'Alle unterstützten Dateien', extensions: ['pub', 'pbe'] },
      { name: 'Publisher-Dateien', extensions: ['pub'] },
      { name: 'Publitor-Dokumente', extensions: ['pbe'] },
    ],
  });
  if (r.canceled || !r.filePaths.length) return null;
  return loadPath(r.filePaths[0]);
});

ipcMain.handle('open-path', (_e, p) => loadPath(p));

ipcMain.handle('pick-folder', async (_e, title) => {
  const r = await dialog.showOpenDialog(win, { title, properties: ['openDirectory', 'createDirectory'] });
  return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
});

ipcMain.handle('list-pubs', (_e, dir, recursive) => walkPubs(dir, recursive).sort());

ipcMain.handle('convert-pub', (_e, file) => convertPub(file));

// Output path for a batch conversion: next to the source, or mirrored
// below outDir relative to baseDir.
ipcMain.handle('batch-target', (_e, src, baseDir, outDir, ext) => {
  const rel = path.relative(baseDir, src);
  const target = outDir ? path.join(outDir, rel) : src;
  const out = target.replace(/\.pub$/i, ext);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  return out;
});

ipcMain.handle('write-text', (_e, file, data) => { fs.writeFileSync(file, data, 'utf8'); return true; });

ipcMain.handle('pdf-to-file', async (_e, file, widthIn, heightIn) => {
  const pdf = await win.webContents.printToPDF({
    printBackground: true, preferCSSPageSize: true,
    pageSize: { width: widthIn, height: heightIn }, margins: { marginType: 'none' },
  });
  fs.writeFileSync(file, pdf);
  return true;
});

ipcMain.handle('show-folder', (_e, p) => shell.openPath(p));

// Pictures the renderer added (inserted, pasted, from templates or blocks).
ipcMain.handle('asset-put', (_e, list) => { storeAssets(list); return true; });
// Keep only the pictures the renderer still uses (after opening another document).
ipcMain.handle('asset-retain', (_e, ids) => {
  const keep = new Set(ids || []);
  for (const id of [...assetStore.keys()]) if (!keep.has(id)) assetStore.delete(id);
  return assetStore.size;
});
async function askSavePath() {
  const r = await dialog.showSaveDialog(win, { filters: [{ name: 'Publitor-Dokument', extensions: ['pbe'] }] });
  return r.canceled || !r.filePath ? null : r.filePath;
}
// body: the document without pictures; ids: the pictures it uses.
ipcMain.handle('save-doc', async (_e, body, ids, current) => {
  const target = current || await askSavePath();
  if (!target) return null;
  const r = await writeDoc(target, body, ids);
  if (r.missing) return { missing: r.missing, path: target };
  recentAdd(target);
  return { path: target, name: path.basename(target) };
});

ipcMain.handle('save-file', async (_e, data, current) => {
  let target = current;
  if (!target) {
    const r = await dialog.showSaveDialog(win, {
      filters: [{ name: 'Publitor-Dokument', extensions: ['pbe'] }],
    });
    if (r.canceled || !r.filePath) return null;
    target = r.filePath;
  }
  fs.writeFileSync(target, data, 'utf8');
  recentAdd(target);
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
    title: 'Publitor',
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
ipcMain.handle('recent-list', () => recentList());

// Crash recovery: unsaved work is copied here every minute and removed
// again when the document is saved or closed on purpose.
const recoveryDir = () => path.join(app.getPath('userData'), 'recovery');
const safeId = (id) => String(id).replace(/[^a-z0-9_-]/gi, '');
ipcMain.handle('recovery-write', (_e, id, meta, data) => {
  fs.mkdirSync(recoveryDir(), { recursive: true });
  const base = path.join(recoveryDir(), safeId(id));
  fs.writeFileSync(base + '.tmp', data, 'utf8');
  fs.renameSync(base + '.tmp', base + '.pbe');
  fs.writeFileSync(base + '.json', JSON.stringify({ ...meta, time: Date.now() }), 'utf8');
  return true;
});
ipcMain.handle('recovery-write-doc', async (_e, id, meta, body, ids) => {
  fs.mkdirSync(recoveryDir(), { recursive: true });
  const base = path.join(recoveryDir(), safeId(id));
  const r = await writeDoc(base + '.pbe', body, ids);
  if (r.missing) return { missing: r.missing };
  await fs.promises.writeFile(base + '.json', JSON.stringify({ ...meta, time: Date.now() }), 'utf8');
  return true;
});
ipcMain.handle('recovery-clear', (_e, id) => {
  const base = path.join(recoveryDir(), safeId(id));
  for (const ext of ['.pbe', '.json', '.tmp']) fs.rmSync(base + ext, { force: true });
  return true;
});
ipcMain.handle('recovery-list', () => {
  try {
    return fs.readdirSync(recoveryDir()).filter((f) => f.endsWith('.json')).map((f) => {
      const id = f.slice(0, -5);
      try { return { id, ...JSON.parse(fs.readFileSync(path.join(recoveryDir(), f), 'utf8')) }; } catch (_) { return null; }
    }).filter((m) => m && fs.existsSync(path.join(recoveryDir(), m.id + '.pbe'))).sort((a, b) => b.time - a.time);
  } catch (_) { return []; }
});
ipcMain.handle('recovery-load', (_e, id) => fs.readFileSync(path.join(recoveryDir(), safeId(id) + '.pbe'), 'utf8'));
ipcMain.handle('recovery-load-doc', async (_e, id) => readDocText(await fs.promises.readFile(path.join(recoveryDir(), safeId(id) + '.pbe'), 'utf8')));
ipcMain.handle('check-updates', () => updater.check(win, true));

ipcMain.on('set-title', (_e, t) => win && win.setTitle(t));

// Publishing (1.6): building blocks are kept per computer in userData;
// text files (address lists as CSV) are saved through a save dialog.
const blocksFile = () => path.join(app.getPath('userData'), 'bausteine.json');
ipcMain.handle('blocks-load', () => {
  try { const v = JSON.parse(fs.readFileSync(blocksFile(), 'utf8')); return Array.isArray(v) ? v : []; } catch (_) { return []; }
});
ipcMain.handle('blocks-save', (_e, list) => {
  fs.mkdirSync(path.dirname(blocksFile()), { recursive: true });
  fs.writeFileSync(blocksFile() + '.tmp', JSON.stringify(list || []), 'utf8');
  fs.renameSync(blocksFile() + '.tmp', blocksFile());
  return true;
});
ipcMain.handle('save-text-as', async (_e, suggestedName, data, filterName, ext) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: suggestedName, filters: [{ name: filterName || ext, extensions: [ext] }] });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, data, 'utf8');
  return r.filePath;
});

// Pages and templates (1.7): own templates are .pbe files in userData/vorlagen.
const tplDir = () => path.join(app.getPath('userData'), 'vorlagen');
const tplFile = (id) => path.join(tplDir(), String(id).replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+/, '') + '.pbe');
ipcMain.handle('tpl-list', () => {
  try {
    return fs.readdirSync(tplDir()).filter((f) => /\.pbe$/i.test(f)).map((f) => {
      const st = fs.statSync(path.join(tplDir(), f));
      return { id: f.replace(/\.pbe$/i, ''), name: f.replace(/\.pbe$/i, ''), time: st.mtimeMs };
    }).sort((a, b) => b.time - a.time);
  } catch (_) { return []; }
});
ipcMain.handle('tpl-load', (_e, id) => fs.readFileSync(tplFile(id), 'utf8'));
ipcMain.handle('tpl-save-doc', async (_e, name, body, ids) => {
  fs.mkdirSync(tplDir(), { recursive: true });
  const f = tplFile(name);
  const r = await writeDoc(f, body, ids);
  return r.missing ? { missing: r.missing } : path.basename(f, '.pbe');
});
ipcMain.handle('tpl-save', (_e, name, data) => {
  fs.mkdirSync(tplDir(), { recursive: true });
  const f = tplFile(name);
  fs.writeFileSync(f + '.tmp', data, 'utf8');
  fs.renameSync(f + '.tmp', f);
  return path.basename(f, '.pbe');
});
ipcMain.handle('tpl-delete', (_e, id) => { try { fs.unlinkSync(tplFile(id)); return true; } catch (_) { return false; } });

// Keep the settings folder from before the rename (recent files, backups).
app.setPath('userData', path.join(app.getPath('appData'), 'pub-editor'));

// One window only: opening another file hands it to the running program.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    const f = argv.slice(1).find((a) => /\.(pub|pbe)$/i.test(a));
    if (f) win.webContents.send('open-request', f);
  });
  app.whenReady().then(() => { fonts.setupProtocol(); createWindow(); });
}
app.on('window-all-closed', () => app.quit());
