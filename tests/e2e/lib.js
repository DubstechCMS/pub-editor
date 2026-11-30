// Helpers for the Publitor end-to-end test (runs in Electron's main process).
// Drives the real app: ribbon clicks and keys go in as real input events
// (webContents.sendInputEvent); state is read through window.pubEditor.
'use strict';
const { BrowserWindow, dialog } = require('electron');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- file dialogs: answered from queues the test fills ----
const dialogs = { save: [], open: [], box: [], seen: [], printed: [] };
function stubDialogs() {
  dialog.showSaveDialog = async (_w, o) => { dialogs.seen.push(['save', (o || _w || {}).defaultPath]); const p = dialogs.save.shift(); return p ? { canceled: false, filePath: p } : { canceled: true }; };
  dialog.showOpenDialog = async () => { dialogs.seen.push(['open']); const p = dialogs.open.shift(); return p ? { canceled: false, filePaths: [p] } : { canceled: true, filePaths: [] }; };
  // "Möchten Sie die Änderungen speichern?" -> 1 = Nicht speichern (unless queued)
  dialog.showMessageBox = async (_w, o) => { dialogs.seen.push(['box', (o || _w || {}).message]); return { response: dialogs.box.length ? dialogs.box.shift() : 1 }; };
}

// ---- results ----
const results = [];
let section = '';
function setSection(s) { section = s; console.log('\n== ' + s); }
function check(name, cond, extra) {
  results.push({ section, name, ok: !!cond, extra });
  console.log((cond ? '  ok   ' : '  FAIL ') + name + (!cond && extra !== undefined ? ' -> ' + JSON.stringify(extra).slice(0, 600) : ''));
  return !!cond;
}

// ---- windows ----
const errors = new Map(); // webContents id -> [messages]
function watch(win) {
  const id = win.webContents.id;
  errors.set(id, []);
  win.webContents.on('console-message', (_e, level, message, line, source) => {
    if (level >= 2 && !/Electron Security Warning|Autofill\./.test(message)) errors.get(id).push(`${message} (${String(source).split('/').pop()}:${line})`);
  });
  win.webContents.on('render-process-gone', (_e, d) => { if (d.reason !== 'killed') errors.get(id).push('renderer gone: ' + d.reason); });
}
function takeErrors(win) { const l = errors.get(win.webContents.id) || []; const c = l.slice(); l.length = 0; return c; }

function waitWindow(pred = () => true, timeout = 15000) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const tick = async () => {
      for (const w of BrowserWindow.getAllWindows()) {
        if (w.__e2eReady && pred(w)) return resolve(w);
      }
      if (Date.now() - t0 > timeout) return reject(new Error('no window'));
      setTimeout(tick, 100);
    };
    tick();
  });
}

// Run code in the renderer; E = window.pubEditor, S = its state, C = commands.
async function js(win, code) {
  const wrapped = `(async () => { const E = window.pubEditor, S = E.state, C = E.commands, $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => [...(r || document).querySelectorAll(s)]; ${code} })()
    .then((v) => ({ v }), (e) => ({ err: String(e && e.stack || e) }))`;
  const r = await win.webContents.executeJavaScript(wrapped, true);
  if (r && r.err) throw new Error('renderer: ' + r.err);
  return r ? r.v : undefined;
}

// ---- real input ----
const MOD = { ctrl: 'control', shift: 'shift', alt: 'alt' };
async function key(win, keyCode, mods = []) {
  const modifiers = mods.map((m) => MOD[m] || m);
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
  if (keyCode.length === 1 && !mods.includes('ctrl') && !mods.includes('alt')) win.webContents.sendInputEvent({ type: 'char', keyCode, modifiers });
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
  await sleep(60);
}
async function type(win, text) {
  for (const ch of text) {
    if (ch === '\n') { await key(win, 'Return'); continue; }
    win.webContents.sendInputEvent({ type: 'char', keyCode: ch });
  }
  await sleep(80);
}
async function mouseAt(win, x, y, opts = {}) {
  const modifiers = (opts.mods || []).map((m) => MOD[m] || m);
  const button = opts.button || 'left';
  x = Math.round(x); y = Math.round(y);
  win.webContents.sendInputEvent({ type: 'mouseMove', x, y, modifiers });
  win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button, clickCount: 1, modifiers });
  win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button, clickCount: 1, modifiers });
  if (opts.double) {
    win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button, clickCount: 2, modifiers });
    win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button, clickCount: 2, modifiers });
  }
  await sleep(opts.wait || 120);
}
async function dragAt(win, x0, y0, x1, y1, mods = []) {
  const modifiers = mods.map((m) => MOD[m] || m);
  win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(x0), y: Math.round(y0), modifiers });
  win.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(x0), y: Math.round(y0), button: 'left', clickCount: 1, modifiers });
  for (let i = 1; i <= 10; i++) {
    win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(x0 + (x1 - x0) * i / 10), y: Math.round(y0 + (y1 - y0) * i / 10), button: 'left', modifiers });
    await sleep(15);
  }
  win.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(x1), y: Math.round(y1), button: 'left', clickCount: 1, modifiers });
  await sleep(150);
}
// Center of the first visible element matching sel (null if none).
async function rectOf(win, sel) {
  return js(win, `const e = $$(${JSON.stringify(sel)}).find((x) => x.offsetParent || x.getClientRects().length); if (!e) return null; e.scrollIntoView({ block: 'nearest', inline: 'nearest' }); const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width, h: b.height, l: b.left, t: b.top };`);
}
async function click(win, sel, opts) {
  const r = await rectOf(win, sel);
  if (!r) throw new Error('not visible: ' + sel);
  await mouseAt(win, r.x, r.y, opts);
  return r;
}
// Ribbon: open the tab that holds the command and press its button.
async function ribbon(win, cmd, opts) {
  if (!await js(win, `return !!$('.panel [data-cmd="${cmd}"]')`)) { // Datei (backstage)
    if (await js(win, `return $('#backstage').hidden`)) await click(win, '#ribbon-tabs .tab.file');
    return click(win, `#backstage [data-cmd="${cmd}"]`, opts);
  }
  const tab = await js(win, `const b = $$('.panel [data-cmd="${cmd}"]')[0]; const p = b && b.closest('.panel'); return p && !p.classList.contains('active') ? p.dataset.panel : null;`);
  if (tab) await click(win, `.tab[data-tab="${tab}"]`);
  return click(win, `.panel.active [data-cmd="${cmd}"]`, opts);
}
// Point of the current page in window coordinates (x, y in pt).
async function pagePt(win, x, y) {
  return js(win, `const b = $("#current-page").getBoundingClientRect(), k = b.width / S.doc.pages[S.page].w; return { x: b.left + ${x} * k, y: b.top + ${y} * k };`);
}
// Dialog helpers
const dialogOpen = (win) => js(win, `return !$('#dialog-backdrop').hidden`);
async function dialogButton(win, label) {
  const ok = await js(win, `const b = $$('#dialog .buttons button').find((x) => x.textContent.trim() === ${JSON.stringify(label)}); if (!b) return false; return true;`);
  if (!ok) throw new Error('dialog button not found: ' + label + ' in ' + await js(win, `return $('#dialog h2').textContent + ' / ' + $$('#dialog .buttons button').map((x) => x.textContent).join('|')`));
  const r = await js(win, `const b = $$('#dialog .buttons button').find((x) => x.textContent.trim() === ${JSON.stringify(label)}); const q = b.getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 2 };`);
  await mouseAt(win, r.x, r.y);
}
async function waitFor(win, cond, timeout = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await js(win, cond)) return true;
    await sleep(100);
  }
  return false;
}

// Document as comparable JSON (pages, masters and the snapshot keys).
const DOC_STATE = `(() => { const d = S.doc; return JSON.stringify({ pages: d.pages, master: d.master || null, masters: d.masters || null, guides: d.guides || null, layout: d.layout || null, styles: d.styles || null, meta: d.meta || null, scheme: d.scheme || null, pageNum: d.pageNum || null }); })()`;
const docState = (win) => js(win, `return ${DOC_STATE};`);

// A test picture (PNG) with a colour gradient.
function makePng(file, w = 240, h = 160) {
  const { nativeImage } = require('electron');
  const buf = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    buf[i] = Math.round(255 * x / w); buf[i + 1] = Math.round(255 * y / h); buf[i + 2] = 160; buf[i + 3] = 255; // BGRA
  }
  require('fs').writeFileSync(file, nativeImage.createFromBitmap(buf, { width: w, height: h }).toPNG());
  return file;
}
// Pages of a PDF file and the size of the first one (pt).
function pdfInfo(file) {
  const s = require('fs').readFileSync(file).toString('latin1');
  const pages = (s.match(/\/Type\s*\/Page[^s]/g) || []).length;
  const mb = /\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/.exec(s);
  return { pages, w: mb ? +mb[3] - +mb[1] : 0, h: mb ? +mb[4] - +mb[2] : 0, bytes: s.length };
}

module.exports = { makePng, pdfInfo,  sleep, dialogs, stubDialogs, results, setSection, check, watch, takeErrors, waitWindow, js, key, type, mouseAt, dragAt, rectOf, click, ribbon, pagePt, dialogOpen, dialogButton, waitFor, docState };
