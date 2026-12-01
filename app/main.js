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
// Pictures each window still needs (by webContents id); the store keeps the
// union, so one window opening another document never drops another's pictures.
const assetOwners = new Map();
const ownerOf = (e) => (e && e.sender ? e.sender.id : 0);
function storeAssets(assets, owner = 0) {
  let set = assetOwners.get(owner);
  if (!set) assetOwners.set(owner, set = new Set());
  for (const [id, data] of Object.entries(assets || {})) if (typeof data === 'string' && data) { assetStore.set(id, data); set.add(id); }
}
function pruneAssetStore() {
  const keep = new Set();
  for (const set of assetOwners.values()) for (const id of set) keep.add(id);
  for (const id of [...assetStore.keys()]) if (!keep.has(id)) assetStore.delete(id);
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
function convertPub(file, owner) {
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
        storeAssets(assets, owner);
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
function readDocText(text, owner) {
  const doc = PubAssets.normalizeDoc(JSON.parse(text));
  storeAssets(doc.assets, owner);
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

async function loadPath(file, owner) {
  recentAdd(file);
  const ext = path.extname(file).toLowerCase();
  if (ext === '.pub') {
    const { events, assets } = await convertPub(file, owner);
    return { kind: 'pub', path: file, name: path.basename(file), events, assets };
  }
  const text = await fs.promises.readFile(file, 'utf8');
  return { kind: 'doc', path: file, name: path.basename(file), doc: readDocText(text, owner) };
}

function walkPubs(dir, recursive, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (recursive && !e.name.startsWith('.')) walkPubs(p, recursive, out); }
    else if (/\.pub$/i.test(e.name)) out.push(p);
  }
  return out;
}

// Several windows (1.8): one BrowserWindow per document. opts.file opens a
// file after loading, opts.doc = { json, name } a new document (template).
const windows = new Set();
let firstWin = null;
const winOf = (e) => (e && e.sender && BrowserWindow.fromWebContents(e.sender)) || BrowserWindow.getFocusedWindow() || firstWin;

function createWindow(opts = {}) {
  const first = !firstWin;
  const focused = BrowserWindow.getFocusedWindow();
  const pos = focused && !first ? focused.getPosition() : null;
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    ...(pos ? { x: pos[0] + 28, y: pos[1] + 28 } : {}),
    title: 'Publitor',
    backgroundColor: '#e9e9e9',
    icon: path.join(__dirname, 'renderer', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), spellcheck: true },
  });
  windows.add(win);
  if (first) firstWin = win;
  // German spell checking in text boxes, with suggestions on right click.
  try { if (first) win.webContents.session.setSpellCheckerLanguages(['de-DE']); } catch (e) { /* Windows uses the system languages */ }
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
    items.push({ type: 'separator' }, { label: 'Synonyme …', accelerator: 'Shift+F7', click: run('pol-thesaurus') });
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
  const wcId = win.webContents.id;
  win.on('closed', () => {
    windows.delete(win);
    liveDocs.delete(wcId);
    assetOwners.delete(wcId);
    pruneAssetStore();
    if (firstWin === win) firstWin = [...windows][0] || null;
    broadcastWindows();
  });
  win.on('page-title-updated', () => setTimeout(broadcastWindows, 0));
  // The editor crashed: start it again; it offers the last automatic copy.
  win.webContents.on('render-process-gone', (_e, d) => {
    liveDocs.delete(wcId);
    if (d.reason === 'clean-exit' || win.isDestroyed()) return;
    setTimeout(() => { if (!win.isDestroyed()) win.loadFile(path.join(__dirname, 'renderer', 'index.html')); }, 500);
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'), first ? {} : { query: { w: '2' } });
  if (first) win.webContents.once('did-finish-load', () => setTimeout(() => updater.check(win, false), 3000));
  const fileArg = opts.file || (first ? process.argv.slice(1).find((a) => /\.(pub|pbe)$/i.test(a)) : null);
  if (fileArg) win.webContents.once('did-finish-load', () => win.webContents.send('open-request', fileArg));
  if (opts.doc) win.webContents.once('did-finish-load', () => win.webContents.send('open-doc', opts.doc));
  win.webContents.once('did-finish-load', broadcastWindows);
  return win;
}

// Window list for "Ansicht > Fenster" (sent to every window when it changes).
function windowList() {
  return [...windows].filter((w) => !w.isDestroyed()).map((w) => ({ id: w.id, title: w.getTitle() }));
}
function broadcastWindows() {
  const list = windowList();
  for (const w of windows) if (!w.isDestroyed()) w.webContents.send('windows-changed', list);
}
ipcMain.handle('win-list', (e) => ({ list: windowList(), self: winOf(e) ? winOf(e).id : null }));
ipcMain.handle('win-focus', (_e, id) => {
  const w = BrowserWindow.fromId(id);
  if (!w) return false;
  if (w.isMinimized()) w.restore();
  w.show(); w.focus();
  return true;
});
// req: { dialog: true } | { path } | { doc: { json, name } } | {} (empty document)
ipcMain.handle('win-open', async (e, req) => {
  req = req || {};
  let file = req.path || null;
  if (req.dialog) {
    const r = await dialog.showOpenDialog(winOf(e), { properties: ['openFile'], filters: OPEN_FILTERS });
    if (r.canceled || !r.filePaths.length) return false;
    file = r.filePaths[0];
  }
  createWindow(file ? { file } : req.doc ? { doc: req.doc } : {});
  return true;
});

// Objects copied in one window can be pasted in another: the JSON goes to
// the system clipboard as HTML with a marker (plus plain text), and the
// last copy is also kept here in case the HTML flavour gets lost.
let lastClip = null;
const CLIP_MARK = 'data-publitor-clip="';
ipcMain.handle('clip-write', (_e, json, text) => {
  lastClip = { json, text: text || '' };
  const b64 = Buffer.from(json, 'utf8').toString('base64');
  try { clipboard.write({ text: text || '', html: `<meta charset="utf-8"><span ${CLIP_MARK}${b64}"></span>` }); } catch (_) { clipboard.writeText(text || ''); }
  return true;
});
ipcMain.handle('clip-read', () => {
  try {
    const html = clipboard.readHTML() || '';
    const i = html.indexOf(CLIP_MARK);
    if (i >= 0) {
      const b64 = html.slice(i + CLIP_MARK.length, html.indexOf('"', i + CLIP_MARK.length));
      return Buffer.from(b64, 'base64').toString('utf8');
    }
    if (lastClip && clipboard.readText() === lastClip.text && !clipboard.availableFormats().some((f) => f.startsWith('image/'))) return lastClip.json;
  } catch (_) { /* clipboard not available */ }
  return null;
});
// Spelling language of the document (the session is shared by all windows).
ipcMain.handle('spell-set', (e, lang) => {
  try { winOf(e).webContents.session.setSpellCheckerLanguages([lang || 'de-DE']); } catch (_) { /* Windows: system languages */ }
  return true;
});
ipcMain.handle('spell-add', (e, w) => {
  try { winOf(e).webContents.session.addWordToSpellCheckerDictionary(String(w)); } catch (_) { /* ignore */ }
  return true;
});
ipcMain.handle('thesaurus-load', () => {
  try { return fs.readFileSync(path.join(__dirname, 'renderer', 'thesaurus', 'openthesaurus.txt'), 'utf8'); } catch (_) { return null; }
});

const OPEN_FILTERS = [
  { name: 'Alle unterstützten Dateien', extensions: ['pub', 'pbe'] },
  { name: 'Publisher-Dateien', extensions: ['pub'] },
  { name: 'Publitor-Dokumente', extensions: ['pbe'] },
];

ipcMain.handle('open-file', async (e) => {
  const r = await dialog.showOpenDialog(winOf(e), { properties: ['openFile'], filters: OPEN_FILTERS });
  if (r.canceled || !r.filePaths.length) return null;
  return loadPath(r.filePaths[0], ownerOf(e));
});

ipcMain.handle('open-path', (_e, p) => loadPath(p, ownerOf(_e)));

ipcMain.handle('pick-folder', async (_e, title) => {
  const r = await dialog.showOpenDialog(winOf(_e), { title, properties: ['openDirectory', 'createDirectory'] });
  return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
});

ipcMain.handle('list-pubs', (_e, dir, recursive) => walkPubs(dir, recursive).sort());

ipcMain.handle('convert-pub', (_e, file) => convertPub(file, ownerOf(_e)));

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
  const pdf = await winOf(_e).webContents.printToPDF({
    printBackground: true, preferCSSPageSize: true,
    pageSize: { width: widthIn, height: heightIn }, margins: { marginType: 'none' },
  });
  fs.writeFileSync(file, pdf);
  return true;
});

ipcMain.handle('show-folder', (_e, p) => shell.openPath(p));

// Pictures the renderer added (inserted, pasted, from templates or blocks).
ipcMain.handle('asset-put', (_e, list) => { storeAssets(list, ownerOf(_e)); return true; });
// Keep only the pictures the renderer still uses (after opening another document).
ipcMain.handle('asset-retain', (_e, ids) => {
  assetOwners.set(ownerOf(_e), new Set(ids || []));
  pruneAssetStore();
  return assetStore.size;
});
async function askSavePath(e) {
  const r = await dialog.showSaveDialog(winOf(e), { filters: [{ name: 'Publitor-Dokument', extensions: ['pbe'] }] });
  return r.canceled || !r.filePath ? null : r.filePath;
}
// body: the document without pictures; ids: the pictures it uses.
ipcMain.handle('save-doc', async (_e, body, ids, current) => {
  const target = current || await askSavePath(_e);
  if (!target) return null;
  const r = await writeDoc(target, body, ids);
  if (r.missing) return { missing: r.missing, path: target };
  recentAdd(target);
  return { path: target, name: path.basename(target) };
});

ipcMain.handle('save-file', async (_e, data, current) => {
  let target = current;
  if (!target) {
    const r = await dialog.showSaveDialog(winOf(_e), {
      filters: [{ name: 'Publitor-Dokument', extensions: ['pbe'] }],
    });
    if (r.canceled || !r.filePath) return null;
    target = r.filePath;
  }
  fs.writeFileSync(target, data, 'utf8');
  recentAdd(target);
  return { path: target, name: path.basename(target) };
});

ipcMain.handle('pick-image', async (_e) => {
  const r = await dialog.showOpenDialog(winOf(_e), {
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
  const win = winOf(_e);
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

ipcMain.handle('print', (_e) => new Promise((resolve) => {
  winOf(_e).webContents.print({ printBackground: true }, (ok) => resolve(ok));
}));

ipcMain.handle('ask-save', async (_e, name) => {
  const r = await dialog.showMessageBox(winOf(_e), {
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

ipcMain.handle('load-data', async (_e) => {
  const r = await dialog.showOpenDialog(winOf(_e), {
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
// Documents open in a window right now (webContents id -> doc id): their
// copies are not offered for recovery by another window.
const liveDocs = new Map();
ipcMain.handle('recovery-write', (_e, id, meta, data) => {
  liveDocs.set(_e.sender.id, safeId(id));
  fs.mkdirSync(recoveryDir(), { recursive: true });
  const base = path.join(recoveryDir(), safeId(id));
  fs.writeFileSync(base + '.tmp', data, 'utf8');
  fs.renameSync(base + '.tmp', base + '.pbe');
  fs.writeFileSync(base + '.json', JSON.stringify({ ...meta, time: Date.now() }), 'utf8');
  return true;
});
ipcMain.handle('recovery-write-doc', async (_e, id, meta, body, ids) => {
  liveDocs.set(_e.sender.id, safeId(id));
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
    }).filter((m) => m && ![...liveDocs.values()].includes(m.id) && fs.existsSync(path.join(recoveryDir(), m.id + '.pbe'))).sort((a, b) => b.time - a.time);
  } catch (_) { return []; }
});
ipcMain.handle('recovery-load', (_e, id) => fs.readFileSync(path.join(recoveryDir(), safeId(id) + '.pbe'), 'utf8'));
ipcMain.handle('recovery-load-doc', async (_e, id) => readDocText(await fs.promises.readFile(path.join(recoveryDir(), safeId(id) + '.pbe'), 'utf8'), ownerOf(_e)));
ipcMain.handle('check-updates', (_e) => updater.check(winOf(_e), true));

ipcMain.on('set-title', (_e, t) => { const w = winOf(_e); if (w) w.setTitle(t); });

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
  const r = await dialog.showSaveDialog(winOf(_e), { defaultPath: suggestedName, filters: [{ name: filterName || ext, extensions: [ext] }] });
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

// One program: opening another file hands it to the running program, which
// shows it in an unused window or a new one.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', async (_e, argv) => {
    const f = argv.slice(1).find((a) => /\.(pub|pbe)$/i.test(a));
    let target = null;
    for (const w of windows) {
      if (w.isDestroyed()) continue;
      let pristine = false;
      try { pristine = await w.webContents.executeJavaScript('window.pubEditor && window.pubEditor.isPristine ? window.pubEditor.isPristine() : false'); } catch (_) { /* busy */ }
      if (pristine) { target = w; break; }
    }
    if (!target && f) { createWindow({ file: f }); return; }
    target = target || firstWin;
    if (!target) { createWindow(f ? { file: f } : {}); return; }
    if (target.isMinimized()) target.restore();
    target.focus();
    if (f) target.webContents.send('open-request', f);
  });
  app.whenReady().then(() => { fonts.setupProtocol(); createWindow(); });
}
app.on('window-all-closed', () => app.quit());
