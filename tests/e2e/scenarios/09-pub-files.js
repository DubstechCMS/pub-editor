// Real Publisher files (only with E2E_PUB_DIR, nothing is copied into the
// repository): open through the main process, edit, undo/redo, save as .pbe,
// reopen and compare. E2E_PUB_MAX limits the number of files (default 6).
const path = require('path');
const fs = require('fs');

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (/\.pub$/i.test(e.name)) out.push(p);
  }
  return out;
}

module.exports = (scenario, { L, PUB_DIR, OUT }) => {
  if (!PUB_DIR) return;
  const { js, check, sleep } = L;
  const all = walk(PUB_DIR).sort();
  const max = +(process.env.E2E_PUB_MAX || 6);
  const step = Math.max(1, Math.floor(all.length / max));
  const files = all.filter((_f, i) => i % step === 0).slice(0, max);

  files.forEach((file, n) => scenario(`pub-${n + 1}`, async ({ win }) => {
    const name = path.basename(file);
    console.log('  file #' + (n + 1)); // no file names in logs
    L.dialogs.open.push(file);
    await L.key(win, 'O', ['ctrl']);
    await L.waitFor(win, `return (/\\.pbe$/.test(S.name) && S.name !== 'Unbenannt.pbe') || /fehlgeschlagen/.test($('#status-msg').textContent)`, 60000);
    const failed = await js(win, `return /fehlgeschlagen/.test($('#status-msg').textContent) ? $('#status-msg').textContent : null`);
    if (failed) { check('unreadable file reported in the status bar', /Datei/.test(failed), failed); return; }
    const ok = await js(win, `return S.name !== 'Unbenannt.pbe'`);
    check('opened', ok, await js(win, `return $('#status-msg').textContent`));
    if (!ok) return;
    await sleep(800);
    const loaded = await L.docState(win);
    const info = await js(win, `return { pages: S.doc.pages.length, objs: S.doc.pages.reduce((a, p) => a + p.objects.length, 0), imgs: $$('#current-page img').filter((i) => i.complete && !i.naturalWidth).length }`);
    check('has pages and objects', info.pages > 0 && info.objs > 0, info);
    check('no broken pictures on page 1', info.imgs === 0, info);
    // edit: type into the first text box, move the first object, change page
    const tid = await js(win, `const o = S.doc.pages[0].objects.find((x) => x.type === 'text' && !x.locked && !x.wordart && $('#current-page .obj[data-id="' + x.id + '"]')); return o && o.id;`);
    if (tid) {
      await js(win, `E.select(${JSON.stringify(tid)}); return 1;`);
      await L.key(win, 'F2');
      await L.key(win, 'End', ['ctrl']);
      await L.type(win, ' Test');
      await L.key(win, 'Escape');
      check('text edited', await js(win, `return /Test/.test(JSON.stringify(S.doc.pages[0]))`));
    }
    const oid = await js(win, `const o = S.doc.pages[0].objects.find((x) => !x.locked && $('#current-page .obj[data-id="' + x.id + '"]')); return o && o.id;`);
    if (oid) { await js(win, `E.select(${JSON.stringify(oid)}); document.activeElement.blur(); return 1;`); await L.key(win, 'Right', ['shift']); await L.key(win, 'Down'); }
    await js(win, `E.select(null); return 1;`);
    const edited = await L.docState(win);
    let k = 0;
    while (k < 20 && await js(win, `return S.undo.length`) > 0) { await L.key(win, 'Z', ['ctrl']); k++; }
    check(`undo (${k}) restores the imported document`, (await L.docState(win)) === loaded);
    for (let i = 0; i < k; i++) await L.key(win, 'Y', ['ctrl']);
    check('redo restores the edits', (await L.docState(win)) === edited);
    // save and reopen in a second window
    const out = path.join(OUT, `pub-${n + 1}.pbe`);
    L.dialogs.save.push(out);
    await L.key(win, 'S', ['ctrl']);
    check('saved', await L.waitFor(win, `return !S.dirty`, 30000) && fs.existsSync(out));
    L.dialogs.open.push(out);
    await L.key(win, 'O', ['ctrl']);
    const w2 = await L.waitWindow((w) => w !== win, 30000).catch(() => null);
    if (w2) {
      await L.waitFor(w2, `return S.name === ${JSON.stringify(path.basename(out))}`, 30000);
      check('reopened .pbe equals the edited document', (await L.docState(w2)) === edited);
      check('reopened: no broken pictures', await L.waitFor(w2, `return $$('#current-page img').every((i) => i.complete && i.naturalWidth > 0)`, 8000));
      // PDF of the reopened document
      const pdf = path.join(OUT, `pub-${n + 1}.pdf`);
      L.dialogs.save.push(pdf);
      await js(w2, `C['export-pdf'](); return 1;`);
      await sleep(300);
      await L.dialogButton(w2, 'Speichern');
      await L.waitFor(w2, `return /PDF gespeichert/.test($('#status-msg').textContent)`, 60000);
      const pi = fs.existsSync(pdf) && L.pdfInfo(pdf);
      check('PDF with one page per page', pi && pi.pages === info.pages, { pi, pages: info.pages });
      w2.destroy();
    } else check('reopen window', false);
    void name;
  }));
};
