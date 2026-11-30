// Publitor end-to-end test. Start with tests/e2e/run.sh (see README.md).
// Loads the real app (app/main.js) in this Electron main process, stubs the
// native file dialogs and drives the renderer windows.
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const { app, BrowserWindow } = require('electron');
const L = require('./lib');
const { js, check, sleep } = L;

const APPMAIN = process.env.APPMAIN || path.join(__dirname, '..', '..', 'app', 'main.js');
const OUT = process.env.E2E_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'publitor-e2e-'));
fs.mkdirSync(OUT, { recursive: true });
const ONLY = (process.env.E2E_ONLY || '').split(',').filter(Boolean);
const PUB_DIR = process.env.E2E_PUB_DIR || ''; // optional folder with real .pub files

L.stubDialogs();
app.on('browser-window-created', (_e, win) => {
  L.watch(win);
  win.webContents.on('did-finish-load', () => setTimeout(() => { win.__e2eReady = true; }, 1500));
});

const scenarios = [];
const scenario = (name, fn) => scenarios.push({ name, fn });
// E2E_EXTRA: another folder with scenario files (e.g. local experiments)
for (const dir of [path.join(__dirname, 'scenarios'), process.env.E2E_EXTRA].filter(Boolean)) {
  for (const f of fs.readdirSync(dir).sort()) if (f.endsWith('.js')) require(path.join(dir, f))(scenario, { OUT, PUB_DIR, L });
}

// A fresh editor in the first window: reload it (no recovery copies left).
async function reset(win) {
  fs.rmSync(path.join(app.getPath('userData'), 'recovery'), { recursive: true, force: true });
  win.__e2eReady = false;
  win.webContents.reload();
  await L.waitWindow((w) => w === win);
  await L.sleep(300);
  win.setContentSize(1500, 950);
}
L.reset = reset;

async function main() {
  const win = await L.waitWindow();
  win.setSize(1500, 950);
  await sleep(500);
  const ctx = { win, OUT, PUB_DIR };
  for (const s of scenarios) {
    if (ONLY.length && !ONLY.includes(s.name)) continue;
    L.setSection(s.name);
    const t0 = Date.now();
    try {
      await s.fn(ctx);
    } catch (e) {
      check('scenario ran without exception', false, e.stack);
    }
    for (const w of BrowserWindow.getAllWindows()) {
      if (w.isDestroyed()) continue;
      const errs = L.takeErrors(w);
      check(`no console errors (window ${w.id})`, !errs.length, errs);
      const st = await js(w, `return $('#status-msg') ? $('#status-msg').textContent : ''`).catch(() => '');
      check(`no internal error in status bar (window ${w.id})`, !/Interner Fehler/.test(st), st);
    }
    console.log(`  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    // back to one clean window for the next scenario
    for (const w of BrowserWindow.getAllWindows()) if (w !== ctx.win && !w.isDestroyed()) { w.destroy(); }
    await reset(ctx.win);
  }
  const failed = L.results.filter((r) => !r.ok);
  console.log(`\n${L.results.length - failed.length} passed, ${failed.length} failed. Output in ${OUT}`);
  for (const f of failed) console.log(`  FAIL [${f.section}] ${f.name}`);
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(L.results, null, 1));
  app.exit(failed.length ? 1 : 0);
}

app.whenReady().then(() => main().catch((e) => { console.error(e); app.exit(2); }));
setTimeout(() => { console.error('E2E TIMEOUT'); app.exit(3); }, +(process.env.E2E_TIMEOUT || 900000));
require(APPMAIN);
// Printing opens the system dialog: print to a PDF file in OUT instead.
const { ipcMain } = require('electron');
let prints = 0;
ipcMain.removeHandler('print');
ipcMain.handle('print', async (e) => {
  const pdf = await e.sender.printToPDF({ printBackground: true, preferCSSPageSize: true, margins: { marginType: 'none' } });
  const f = path.join(OUT, `print-${++prints}.pdf`);
  fs.writeFileSync(f, pdf);
  L.dialogs.printed.push(f);
  return true;
});
