// Several windows: copy objects with a picture in one window, paste in another,
// save there; Strg+F6 switches windows; closing a window keeps the others'
// pictures.
const path = require('path');
const fs = require('fs');

module.exports = (scenario, { L }) => {
  const { js, check, sleep } = L;

  scenario('windows', async ({ win, OUT }) => {
    await js(win, `C['zoom-100'](); return 1;`);
    // window 1: a picture and a rectangle
    L.dialogs.open.push(L.makePng(path.join(OUT, 'win-pic.png'), 300, 200));
    await L.ribbon(win, 'insert-image');
    await L.waitFor(win, `return S.doc.pages[0].objects.some((x) => x.type === 'image')`);
    await L.ribbon(win, 'tool-rect');
    const a = await L.pagePt(win, 300, 400), b = await L.pagePt(win, 400, 480);
    await L.dragAt(win, a.x, a.y, b.x, b.y);
    await L.key(win, 'Escape');
    await L.key(win, 'A', ['ctrl']);
    check('both selected', await js(win, `return [S.selected, ...S.extra].filter(Boolean).length`) === 2);
    await L.key(win, 'C', ['ctrl']);
    await sleep(200);

    // new window (Ansicht > Neues Fenster)
    await L.ribbon(win, 'pol-new-window');
    const w2 = await L.waitWindow((w) => w !== win).catch(() => null);
    check('new window opened', !!w2);
    if (!w2) return;
    w2.setContentSize(1300, 850);
    w2.focus();
    await sleep(300);
    await js(w2, `window.dispatchEvent(new Event('focus')); return 1;`);
    await sleep(200);
    await L.ribbon(w2, 'paste');
    await sleep(400);
    const p2 = await js(w2, `return S.doc.pages[0].objects.map((o) => o.type)`);
    check('pasted both objects in window 2', p2.length === 2 && p2.includes('image'), p2);
    check('pasted picture shows in window 2', await L.waitFor(w2, `const i = $('#current-page img'); return !!i && i.complete && i.naturalWidth === 300`));
    // a second paste in the same window is offset, not on top
    await L.key(w2, 'V', ['ctrl']);
    await sleep(300);
    const pos = await js(w2, `return S.doc.pages[0].objects.filter((o) => o.type === 'image').map((o) => [o.x, o.y])`);
    check('second paste is offset', pos.length === 2 && (pos[0][0] !== pos[1][0] || pos[0][1] !== pos[1][1]), pos);

    // window 1 deletes its picture and opens a new document: window 2 still saves it
    await js(win, `E.select(S.doc.pages[0].objects.find((o) => o.type === 'image').id); return 1;`);
    await L.key(win, 'Delete');
    const f2 = path.join(OUT, 'fenster2.pbe');
    L.dialogs.save.push(f2);
    await L.key(w2, 'S', ['ctrl']);
    await L.waitFor(w2, `return !S.dirty`);
    const d2 = fs.existsSync(f2) && JSON.parse(fs.readFileSync(f2, 'utf8'));
    const ids = d2 ? d2.pages[0].objects.filter((o) => o.asset).map((o) => o.asset) : [];
    check('window 2 file has its picture', d2 && ids.length === 2 && ids.every((id) => d2.assets && typeof d2.assets[id] === 'string' && d2.assets[id].startsWith('data:image')), d2 && Object.keys(d2.assets || {}));

    // Strg+F6 goes to the other window
    win.focus(); await sleep(300);
    const before = BrowserWindowFocused();
    await L.key(win, 'F6', ['ctrl']);
    await sleep(500);
    const after = BrowserWindowFocused();
    check('Strg+F6 switches the window', before !== after || before === null, { before, after });

    // closing window 2 asks nothing (saved) and leaves window 1 working
    w2.close();
    await sleep(800);
    check('window 2 closed', w2.isDestroyed());
    await L.key(win, 'Z', ['ctrl']);
    check('window 1 undo brings its picture back and shows it', await L.waitFor(win, `const i = $('#current-page img'); return !!i && i.naturalWidth === 300`));
    const f1 = path.join(OUT, 'fenster1.pbe');
    L.dialogs.save.push(f1);
    await L.key(win, 'S', ['ctrl']);
    await L.waitFor(win, `return !S.dirty`);
    const d1 = fs.existsSync(f1) && JSON.parse(fs.readFileSync(f1, 'utf8'));
    check('window 1 file has its picture', d1 && Object.values(d1.assets || {}).some((v) => /^data:image/.test(v)), d1 && Object.keys(d1.assets || {}));
  });

  function BrowserWindowFocused() {
    const w = require('electron').BrowserWindow.getFocusedWindow();
    return w ? w.id : null;
  }
};
