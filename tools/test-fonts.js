// Headless check of the Google Fonts integration (Linux, Electron >= 33):
//   xvfb-run -a electron --no-sandbox tools/test-fonts.js [out-dir]
// Starts Publitor with a temporary userData folder, checks the font picker,
// that text renders with a bundled Google font and that printToPDF embeds it,
// then runs "Alle Google Fonts herunterladen" against a local mock of the
// GitHub tree API / raw files (built from app/fonts-bundle) incl. cancel/resume.
const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');

const APP = path.join(__dirname, '..', 'app');
const BUNDLE = path.join(APP, 'fonts-bundle');
const outArg = process.argv.slice(1).filter((a) => !a.startsWith('-') && path.resolve(a) !== __filename).pop();
const OUT = path.resolve(outArg || fs.mkdtempSync(path.join(os.tmpdir(), 'publitor-fonts-')));
fs.mkdirSync(OUT, { recursive: true });

// --- mock GitHub: tree of three families (one broken) served from the bundle
const MOCK = [['ofl', 'lobster'], ['ofl', 'abrilfatface'], ['ofl', 'pacifico']];
const tree = [];
for (const [lic, dir] of MOCK) {
  const d = path.join(BUNDLE, lic, dir);
  if (!fs.existsSync(d)) continue;
  for (const f of fs.readdirSync(d)) tree.push({ path: `${lic}/${dir}/${f}`, type: 'blob', size: fs.statSync(path.join(d, f)).size });
}
// A family that is not in the bundle: Lobster files under another name.
const mockMeta = Buffer.from(fs.readFileSync(path.join(BUNDLE, 'ofl', 'lobster', 'METADATA.pb'), 'utf8').replace(/^name: "Lobster"/m, 'name: "Lobster Mock"'));
const virtual = { 'ofl/lobstermock/METADATA.pb': mockMeta };
for (const f of fs.readdirSync(path.join(BUNDLE, 'ofl', 'lobster'))) if (f !== 'METADATA.pb') virtual['ofl/lobstermock/' + f] = fs.readFileSync(path.join(BUNDLE, 'ofl', 'lobster', f));
for (const [p, b] of Object.entries(virtual)) tree.push({ path: p, type: 'blob', size: b.length });
tree.push({ path: 'ofl/broken/METADATA.pb', type: 'blob', size: 60 }, { path: 'ofl/broken/Broken-Regular.ttf', type: 'blob', size: 10 });
let slow = false;
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  if (u === '/tree') { res.end(JSON.stringify({ truncated: false, tree })); return; }
  const rel = u.replace(/^\/raw\//, '');
  if (virtual[rel]) { setTimeout(() => res.end(virtual[rel]), slow ? 400 : 0); return; }
  const file = path.join(BUNDLE, ...rel.split('/'));
  if (rel.includes('..') || !fs.existsSync(file)) { res.statusCode = 404; res.end(); return; }
  setTimeout(() => res.end(fs.readFileSync(file)), slow ? 400 : 0);
});

server.listen(0, '127.0.0.1', () => {
  const base = `http://127.0.0.1:${server.address().port}`;
  process.env.PUBLITOR_FONTS_TREE_URL = base + '/tree';
  process.env.PUBLITOR_FONTS_RAW_BASE = base + '/raw';
  start();
});

function start() {
  const { app, BrowserWindow } = require('electron');
  app.setPath('appData', path.join(OUT, 'appdata'));
  require(path.join(APP, 'main.js'));
  const results = [];
  const check = (name, ok, info) => { results.push({ name, ok: !!ok, info }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (info !== undefined ? ' — ' + (typeof info === 'string' ? info : JSON.stringify(info)) : '')); };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  app.on('browser-window-created', (_e, win) => win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    try {
      await wait(1500);
      const picker = await js(`(() => { const s = document.querySelector('#font-family');
        return { groups: [...s.querySelectorAll('optgroup')].map(g => g.label + ':' + g.children.length), hasLobster: [...s.options].some(o => o.value === 'Lobster') }; })()`);
      check('picker has Google group and Lobster', picker.hasLobster && picker.groups.some((g) => g.startsWith('Google Fonts (mitgeliefert)')), picker.groups);

      // Text box with Lobster and Calibri (Calibri -> Carlito substitute).
      await js(`window.FONT_SUBSTITUTES = { Calibri: 'Carlito' };
        (async () => { await window.pubEditor.loadGoogleFonts();
        const st = window.pubEditor.state;
        st.doc.pages[0].objects.push({ id: 't1', type: 'text', x: 40, y: 40, w: 500, h: 200, pad: [3,3,3,3], valign: 'top',
          html: "<p><span style=\\"font-family:'Lobster';font-size:36pt\\">Lobster Hamburgefonts</span></p><p><span style=\\"font-family:'Calibri';font-size:24pt\\">Calibri ersetzt</span></p>" });
        window.pubEditor.gotoPage(0); })()`);
      await wait(500);
      const render = await js(`(async () => { await document.fonts.ready;
        const faces = [...document.fonts].filter(f => /Lobster|Calibri/.test(f.family)).map(f => f.family + ' ' + f.weight + ' ' + f.style + ':' + f.status);
        return { faces, lobster: document.fonts.check("36px 'Lobster'"), calibriCss: document.querySelector('#google-fonts-css').textContent.includes("font-family:'Calibri'") }; })()`);
      check('Lobster face loaded from pubfont://', render.faces.some((f) => /Lobster.*:loaded/.test(f)), render.faces);
      check('Calibri substitute @font-face generated', render.calibriCss);
      check('Calibri substitute face loaded', render.faces.some((f) => /Calibri.*:loaded/.test(f)));

      const shot = await win.webContents.capturePage();
      fs.writeFileSync(path.join(OUT, 'editor.png'), shot.toPNG());
      const first = await js(`(() => { const f = window.pubEditor.preparePrint(false); return { w: f.w, h: f.h }; })()`);
      await wait(300);
      const pdf = await win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, pageSize: { width: first.w / 72, height: first.h / 72 }, margins: { marginType: 'none' } });
      fs.writeFileSync(path.join(OUT, 'test.pdf'), pdf);
      check('PDF written', pdf.length > 1000, path.join(OUT, 'test.pdf'));

      // Batch-convert case: a font used only in #print-root (never on screen).
      const first2 = await js(`(async () => { const st = window.pubEditor.state; const saved = st.doc;
        st.doc = JSON.parse(JSON.stringify(saved)); st.doc.pages[0].objects = [{ id: 'p1', type: 'text', x: 40, y: 40, w: 500, h: 100, pad: [3,3,3,3], valign: 'top',
          html: "<p><span style=\\"font-family:'Pacifico';font-size:30pt\\">Nur im Druck</span></p>" }];
        const f = window.pubEditor.preparePrint(false); st.doc = saved;
        if (window.pubEditor.loadPrintFonts) await window.pubEditor.loadPrintFonts();
        return { w: f.w, h: f.h }; })()`);
      const pdf2 = await win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, pageSize: { width: first2.w / 72, height: first2.h / 72 }, margins: { marginType: 'none' } });
      fs.writeFileSync(path.join(OUT, 'print-only.pdf'), pdf2);
      check('font used only in print output is embedded', pdf2.includes('Pacifico'), path.join(OUT, 'print-only.pdf'));

      // Protocol safety.
      const { net } = require('electron');
      const trav = await Promise.all(['pubfont://bundle/../main.js', 'pubfont://bundle/%2e%2e/%2e%2e/main.js', 'pubfont://bundle/..%2f..%2fmain.js', 'pubfont://bundle/fonts.json', 'pubfont://bundle/ofl/lobster/Lobster-Regular.ttf']
        .map((u) => net.fetch(u).then((r) => r.status, (e) => 'err:' + e.message)));
      trav.reverse();
      check('pubfont:// serves fonts only, no traversal', trav[0] === 200 && trav.slice(1).every((s) => s !== 200), trav);

      // Downloader: start, cancel early, then resume to the end.
      const prog = [];
      const origSend = win.webContents.send.bind(win.webContents);
      win.webContents.send = (ch, p) => { if (ch === 'font-download-progress') prog.push(p); return origSend(ch, p); };
      slow = true;
      const pending = js('window.api.downloadAllFonts()');
      await wait(700);
      await js('window.api.cancelFontDownload()');
      const r1 = await pending;
      check('download can be cancelled', r1.phase === 'cancelled', { phase: r1.phase, done: r1.familiesDone });
      slow = false;
      const r2 = await js('window.api.downloadAllFonts()');
      check('download finishes, broken family counted as failed', r2.phase === 'done' && r2.failed === 1 && r2.familiesTotal === 5, r2);
      check('progress events received', prog.length > 2, prog.length);
      const man = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'google-fonts', 'fonts.json'), 'utf8'));
      check('user fonts.json written', man.families.length >= 2, man.families.map((f) => f.family + ' ' + f.files.map((x) => x.weight).join('/')));
      const r3 = await js('window.api.downloadAllFonts()');
      check('resume skips existing files', r3.phase === 'done' && r3.bytesDone >= r3.bytesTotal * 0.9, { bytesDone: r3.bytesDone, bytesTotal: r3.bytesTotal });
      const fl = await js('window.api.getFonts().then(r => r.families.filter(f => f.source === "user").map(f => f.family))');
      check('only families missing from the bundle count as downloaded', fl.length === 1 && fl[0] === 'Lobster Mock', fl);
      const grp = await js(`window.pubEditor.loadGoogleFonts().then(() => [...document.querySelectorAll('#font-family optgroup')].map(g => g.label + ':' + g.children.length))`);
      check('picker refreshed without restart', grp.includes('Google Fonts (heruntergeladen):1'), grp);

      // UI: ribbon button -> confirm dialog -> progress -> cancel -> result.
      slow = true;
      const snap = async (n) => fs.writeFileSync(path.join(OUT, n), (await win.webContents.capturePage()).toPNG());
      await js(`document.querySelector('[data-cmd="google-fonts"]').click()`);
      await wait(300); await snap('ui-confirm.png');
      const t1 = await js(`document.querySelector('#dialog h2').textContent + ' | ' + document.querySelector('#dialog .body').textContent.includes('1\u00a0GB')`);
      check('confirm dialog shows size estimate', /true$/.test(t1), t1);
      fs.rmSync(path.join(app.getPath('userData'), 'google-fonts', 'ofl', 'pacifico'), { recursive: true, force: true });
      await js(`document.querySelector('#dialog .buttons button.primary').click()`);
      await wait(600); await snap('ui-progress.png');
      const t2 = await js(`document.querySelector('#dialog .body').textContent`);
      check('progress dialog shows families/MB', /von \d+ Schriftfamilien/.test(t2), t2);
      await js(`[...document.querySelectorAll('#dialog .buttons button')].pop().click()`);
      await wait(1500); await snap('ui-result.png');
      const t3 = await js(`document.querySelector('#dialog h2').textContent + ' | ' + document.querySelector('#dialog .body').textContent`);
      check('result dialog after cancel', /Abgebrochen/.test(t3), t3);
    } catch (e) {
      check('exception', false, e.stack);
    }
    fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1));
    console.log('Output in ' + OUT);
    app.exit(results.every((r) => r.ok) ? 0 : 1);
  }));
}
