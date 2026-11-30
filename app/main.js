// Publitor main process: window, file dialogs, .pub import via pub2json,
// PDF export and printing.
const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');
const data = require('./data');
const updater = require('./updater');
const fonts = require('./fonts');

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
    return { kind: 'pub', path: file, name: path.basename(file), events: await convertPub(file) };
  }
  const text = fs.readFileSync(file, 'utf8');
  return { kind: 'doc', path: file, name: path.basename(file), doc: JSON.parse(text) };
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
    if (firstWin === win) firstWin = [...windows][0] || null;
    broadcastWindows();
  });
  win.on('page-title-updated', () => setTimeout(broadcastWindows, 0));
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
  return loadPath(r.filePaths[0]);
});

ipcMain.handle('open-path', (_e, p) => loadPath(p));

ipcMain.handle('pick-folder', async (_e, title) => {
  const r = await dialog.showOpenDialog(winOf(_e), { title, properties: ['openDirectory', 'createDirectory'] });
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
  const pdf = await winOf(_e).webContents.printToPDF({
    printBackground: true, preferCSSPageSize: true,
    pageSize: { width: widthIn, height: heightIn }, margins: { marginType: 'none' },
  });
  fs.writeFileSync(file, pdf);
  return true;
});

ipcMain.handle('show-folder', (_e, p) => shell.openPath(p));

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
