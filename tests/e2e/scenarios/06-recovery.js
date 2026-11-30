// Autosave while typing, renderer crash, recovery on the next start.
const path = require('path');
const fs = require('fs');

module.exports = (scenario, { L }) => {
  const { js, check, sleep } = L;

  scenario('recovery', async ({ win, OUT }) => {
    const { app } = require('electron');
    const recDir = path.join(app.getPath('userData'), 'recovery');
    await js(win, `C['zoom-100'](); return 1;`);
    L.dialogs.open.push(L.makePng(path.join(OUT, 'rec-pic.png')));
    await L.ribbon(win, 'insert-image');
    await L.waitFor(win, `return S.doc.pages[0].objects.some((x) => x.type === 'image')`);
    await L.ribbon(win, 'tool-text');
    const a = await L.pagePt(win, 40, 300), b = await L.pagePt(win, 400, 380);
    await L.dragAt(win, a.x, a.y, b.x, b.y);
    await L.type(win, 'Ungespeicherter Text');
    // the minute timer fires while the box is still in edit mode
    await js(win, `await E.autoSave(); return 1;`);
    check('still editing after autosave', await js(win, `return !!S.editing`));
    const files = fs.existsSync(recDir) ? fs.readdirSync(recDir) : [];
    check('recovery copy written', files.some((f) => f.endsWith('.pbe')) && files.some((f) => f.endsWith('.json')), files);
    const rec = files.find((f) => f.endsWith('.pbe'));
    const recDoc = rec && JSON.parse(fs.readFileSync(path.join(recDir, rec), 'utf8'));
    check('recovery copy has the typed text and the picture', recDoc && /Ungespeicherter Text/.test(JSON.stringify(recDoc.pages)) && Object.keys(recDoc.assets || {}).length === 1, recDoc && Object.keys(recDoc));
    await L.key(win, 'Escape');
    const want = await L.docState(win);

    // a second window with its own unsaved, autosaved document must not be
    // offered for recovery while it is open
    await L.ribbon(win, 'pol-new-window');
    const w2 = await L.waitWindow((w) => w !== win);
    await js(w2, `C['tool-rect'](); S.doc.pages[0].objects.push({ id: 'zz1', type: 'rect', x: 10, y: 10, w: 50, h: 50, fill: '#ff0000' }); E.checkpoint(); await E.autoSave(); return 1;`);
    // the editor crashes: the window starts again by itself
    win.__e2eReady = false;
    win.webContents.forcefullyCrashRenderer();
    await sleep(300);
    L.takeErrors(win);
    const back = await L.waitWindow((w) => w === win, 10000).then(() => true, () => false);
    check('crashed window starts again', back);
    if (!back) return;
    const offered = await L.waitFor(win, `return !$('#dialog-backdrop').hidden && /Nicht gespeicherte Arbeit/.test($('#dialog h2').textContent)`, 5000);
    check('recovery offered after the crash', offered);
    if (!offered) return;
    await L.dialogButton(win, 'Wiederherstellen');
    await sleep(500);
    check('only the crashed document is offered', !await L.dialogOpen(win), await js(win, `return $('#dialog .body').textContent`));
    w2.close(); // "Nicht speichern": its copy goes away too
    for (let i = 0; i < 30 && !w2.isDestroyed(); i++) await sleep(100);
    const got = await L.docState(win);
    check('recovered document equals the state before the crash', got === want, { got: got.slice(0, 300), want: want.slice(0, 300) });
    check('recovered picture shows', await L.waitFor(win, `const i = $('#current-page img'); return !!i && i.naturalWidth > 0`));
    check('recovered document counts as unsaved', await js(win, `return S.dirty`));
    // save: the recovery copy goes away
    const f = path.join(OUT, 'gerettet.pbe');
    L.dialogs.save.push(f);
    await L.key(win, 'S', ['ctrl']);
    await L.waitFor(win, `return !S.dirty`);
    await sleep(300);
    const left = fs.existsSync(recDir) ? fs.readdirSync(recDir) : [];
    check('recovery copy removed after saving', !left.length, left);
    const saved = JSON.parse(fs.readFileSync(f, 'utf8'));
    check('saved file has the picture', Object.keys(saved.assets || {}).length === 1);
  });
};
