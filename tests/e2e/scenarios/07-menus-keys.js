// Keyboard shortcuts of the different feature areas, and every context menu
// item on every kind of object: no exceptions, every change is one undo step
// and undo restores the exact state.
const path = require('path');
const fs = require('fs');

// A test document with one object of each kind (generated, no user files).
function testDoc(pngDataUrl) {
  const P = (t, size = 12) => `<p><span style="font-family:'Calibri';font-size:${size}pt;color:#000000">${t}</span></p>`;
  const rect = (id, x, y, w, h, fill, extra = {}) => ({ id, type: 'shape', x, y, w, h, vw: w, vh: h, d: `M0,0 L${w},0 L${w},${h} L0,${h} Z`, fill, stroke: '#000000', strokeWidth: 1, ...extra });
  const ln = { c: '#000000', w: 0.75 };
  const table = { id: 'tb', type: 'table', x: 300, y: 60, w: 240, h: 60, cols: [80, 80, 80], rows: [30, 30],
    cells: [[{ html: P('A1') }, { html: P('B1') }, { html: P('C1') }], [{ html: P('A2') }, { html: P('B2') }, { html: P('C2') }]],
    borders: { h: Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => ({ ...ln }))), v: Array.from({ length: 4 }, () => Array.from({ length: 2 }, () => ({ ...ln }))) }, pad: [2, 4, 2, 4] };
  return {
    format: 'pub-editor', version: 1, assets: { pic1: pngDataUrl },
    masters: [], master: { w: 595.3, h: 841.9, objects: [{ id: 'mh', type: 'text', hf: 'header', x: 36, y: 20, w: 523, h: 16, pad: [0, 0, 0, 0], valign: 'top', html: P('Kopfzeile <span class="field" contenteditable="false" data-field="#Seite">1</span>', 9) }] },
    pages: [{ w: 595.3, h: 841.9, objects: [
      { id: 'tx', type: 'text', x: 40, y: 60, w: 220, h: 120, pad: [3.6, 3.6, 3.6, 3.6], valign: 'top', html: P('Erster Absatz mit etwas Text.') + P('Zweiter Absatz.'), next: 'tx2' },
      { id: 'tx2', type: 'text', x: 40, y: 200, w: 220, h: 60, pad: [3.6, 3.6, 3.6, 3.6], valign: 'top' },
      rect('sh', 300, 200, 120, 80, '#9dc3e6'),
      { id: 'im', type: 'image', x: 40, y: 300, w: 180, h: 120, asset: 'pic1' },
      table,
      { id: 'wa', type: 'text', x: 300, y: 320, w: 220, h: 70, pad: [0, 0, 0, 0], valign: 'middle', html: P('WordArt', 36), wordart: { shape: 'arch-up-curve', fill: '#1f4e79', fit: true } },
      rect('g1', 60, 480, 80, 60, '#f4b183', { group: 'gA' }),
      rect('g2', 160, 480, 80, 60, '#a9d18e', { group: 'gA' }),
      { id: 'ln', type: 'shape', x: 300, y: 480, w: 200, h: 0.5, vw: 200, vh: 0.5, d: 'M0,0 L200,0', fill: 'none', stroke: '#c00000', strokeWidth: 2 },
    ] }, { w: 595.3, h: 841.9, objects: [] }],
  };
}

module.exports = (scenario, { L }) => {
  const { js, check, sleep } = L;

  async function loadTest(win, file) {
    win.webContents.send('open-request', file);
    await L.waitFor(win, `return S.name === 'menutest.pbe' && S.doc.pages[0].objects.length === 10 && !S.undo.length`);
    // loadDoc zooms to the page on the next frame: zoom to 100 % after that
    await js(win, `await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); E.gotoPage(0); C['zoom-100'](); return 1;`);
    await sleep(150);
  }
  async function closeAll(win) {
    for (let i = 0; i < 4; i++) {
      const open = await js(win, `return !!$('#ctx-menu') || !$('#dialog-backdrop').hidden || (!!$('#find-panel') && !$('#find-panel').hidden) || !!S.editing || !!S.flowLink || !!S.tool || $$('#fx-shape-menu, #lv-menu').some((m) => !m.hidden) || !!$('#scheme-menu')`);
      if (!open) break;
      if (await L.dialogOpen(win)) await js(win, `$$('#dialog .buttons button').pop().click(); return 1;`);
      else await L.key(win, 'Escape');
      await sleep(80);
    }
  }

  scenario('keys', async ({ win, OUT }) => {
    const png = fs.readFileSync(L.makePng(path.join(OUT, 'menu.png'), 120, 80)).toString('base64');
    const file = path.join(OUT, 'menutest.pbe');
    fs.writeFileSync(file, JSON.stringify(testDoc('data:image/png;base64,' + png)));
    await loadTest(win, file);
    const base = await L.docState(win);

    // F2 on a text box edits it, F2 on a shape edits its text
    await L.click(win, '#current-page .obj[data-id="tx"]');
    await L.key(win, 'F2');
    check('F2 edits the selected text box', await js(win, `return S.editing === 'tx'`));
    await L.key(win, 'Escape');
    await L.click(win, '#current-page .obj[data-id="sh"]');
    await L.key(win, 'F2');
    check('F2 on a shape writes into the shape', await js(win, `return S.editing === 'sh'`));
    await L.key(win, 'Escape'); await L.key(win, 'Escape');
    // Strg+K: link dialog for selected text; Escape closes it
    await L.mouseAt(win, ...Object.values(await L.rectOf(win, '#current-page .obj[data-id="tx"]')).slice(0, 2), { double: true });
    await L.key(win, 'A', ['ctrl']);
    await L.key(win, 'K', ['ctrl']);
    check('Strg+K opens the link dialog while editing', await L.dialogOpen(win) && /Link|Hyperlink/i.test(await js(win, `return $('#dialog h2').textContent`)));
    await L.key(win, 'Escape');
    check('Escape closes the link dialog', !await L.dialogOpen(win));
    check('text box still in edit mode after the dialog', await js(win, `return S.editing === 'tx'`));
    await L.key(win, 'Escape');
    // Umschalt+F7 thesaurus, F1 shortcuts; Strg+G cannot stack a second dialog
    await L.click(win, '#current-page .obj[data-id="tx"]');
    await L.key(win, 'F7', ['shift']);
    check('Umschalt+F7 opens the thesaurus', await L.dialogOpen(win));
    await L.key(win, 'G', ['ctrl']);
    check('Strg+G over an open dialog does not replace it', !/Gehe zu Seite/.test(await js(win, `return $('#dialog h2').textContent`)));
    await L.key(win, 'Escape');
    check('Escape closes the thesaurus', !await L.dialogOpen(win));
    await L.key(win, 'F1');
    await new Promise((r) => setTimeout(r, 800)); // F1 opens the help panel (1.9)
    check('F1 opens the help', await js(win, `const h = document.getElementById('help-panel'); return !!h && !h.hidden`));
    const sc = await js(win, `const f = document.querySelector('#help-panel iframe'); return f && f.contentDocument ? f.contentDocument.body.textContent : ''`);
    check('shortcut list names Strg+G and Strg+Umschalt+G', /Strg\+G/.test(sc) && /Strg\+Umschalt\+G/.test(sc), sc.slice(0, 400));
    await L.key(win, 'Escape');
    // Alt+F10 selection pane
    const pane = await js(win, `return !!S.obPane`); // remembered from earlier runs
    await L.key(win, 'F10', ['alt']);
    check('Alt+F10 toggles the selection pane', await js(win, `return !!S.obPane && !$('#ob-pane').hidden`) !== pane);
    await L.key(win, 'F10', ['alt']);
    check('Alt+F10 toggles it back', await js(win, `return !!S.obPane`) === pane);
    // Strg+F find panel
    await L.key(win, 'F', ['ctrl']);
    check('Strg+F opens the find panel', await js(win, `return !$('#find-panel').hidden`));
    await L.type(win, 'Absatz');
    await L.key(win, 'Z', ['ctrl']);
    check('Strg+Z in the find field leaves the document alone', (await L.docState(win)) === base);
    await L.key(win, 'Escape');
    // Bild ab / Bild auf
    await js(win, `E.select(null); document.activeElement.blur(); return 1;`);
    await L.key(win, 'PageDown');
    check('Bild ab goes to page 2', await js(win, `return S.page`) === 1);
    await L.key(win, 'PageUp');
    // arrows move, Strg+D duplicates, Entf deletes: three undo steps back to base
    await L.click(win, '#current-page .obj[data-id="sh"]');
    await L.key(win, 'Right', ['shift']);
    await L.key(win, 'D', ['ctrl']);
    await L.key(win, 'Delete');
    await L.key(win, 'Z', ['ctrl']); await L.key(win, 'Z', ['ctrl']); await L.key(win, 'Z', ['ctrl']);
    check('move, duplicate, delete undone exactly', (await L.docState(win)) === base);
    // Strg+B on a selected (not edited) text box, then undo
    await L.click(win, '#current-page .obj[data-id="tx"]');
    await L.key(win, 'B', ['ctrl']);
    check('Strg+B makes the box bold', await js(win, `return /bold|font-weight/.test(S.doc.pages[0].objects.find((o) => o.id === 'tx').html)`));
    await L.key(win, 'Z', ['ctrl']);
    check('undo of Strg+B', (await L.docState(win)) === base, null);
  });

  scenario('menus', async ({ win, OUT }) => {
    const png = fs.readFileSync(L.makePng(path.join(OUT, 'menu.png'), 120, 80)).toString('base64');
    const file = path.join(OUT, 'menutest.pbe');
    fs.writeFileSync(file, JSON.stringify(testDoc('data:image/png;base64,' + png)));
    win.setContentSize(1280, 720); // the menus must work on small screens
    await loadTest(win, file);
    const base = await L.docState(win);
    const targets = ['tx', 'sh', 'im', 'tb', 'wa', 'g1', 'ln', null];
    const problems = [];
    let lastMiss = null;
    let total = 0;
    for (const t of targets) {
      const sel = t ? `#current-page .obj[data-id="${t}"]` : '#current-page';
      const openMenu = async () => {
        await js(win, `E.select(null); return 1;`);
        // page: an empty spot (120, 650 pt) scrolled into the middle of the view
        const r = t ? await L.rectOf(win, sel) : await js(win, `const w = $('#canvas-wrap'), b = $('#current-page').getBoundingClientRect(), wb = w.getBoundingClientRect();
          w.scrollTop += b.top + 650 * (b.width / S.doc.pages[0].w) - (wb.top + wb.height / 2); const b2 = $('#current-page').getBoundingClientRect(); return { x: b2.left + 120 * b2.width / S.doc.pages[0].w, y: b2.top + 650 * b2.width / S.doc.pages[0].w };`);
        const x = r.x, y = r.y;
        await sleep(150); // a scroll of the canvas closes context menus: let it happen first
        if (t) await L.mouseAt(win, x, y); // select first (a group: whole group)
        await L.mouseAt(win, x, y, { button: 'right' });
        const m = await js(win, `const m = $('#ctx-menu'); if (!m) return null; const q = m.getBoundingClientRect(); return { fits: q.top >= 0 && q.bottom <= innerHeight, items: $$('#ctx-menu button').map((b) => ({ label: b.textContent, off: b.disabled })) };`);
        if (m && !m.fits && !problems.some((p) => p.t === t && p.err === 'menu taller than the window')) problems.push({ t, err: 'menu taller than the window' });
        if (!m) lastMiss = await js(win, `const e = document.elementFromPoint(${x}, ${y}); return [${x}, ${y}, e && (e.tagName + '#' + e.id + '.' + e.className), S.tool, S.editing, S.page, innerWidth, innerHeight]`);
        return m && m.items;
      };
      const items = await openMenu();
      if (!items) { problems.push({ t, err: 'no context menu', at: lastMiss }); continue; }
      await closeAll(win);
      for (let i = 0; i < items.length; i++) {
        if (items[i].off) continue;
        const label = items[i].label;
        const now = await openMenu();
        if (!now || !now[i] || now[i].label !== label) { problems.push({ t, label, err: 'menu changed', now: now && now.map((x) => x.label), dbg: await js(win, `return [S.page, S.doc.pages.length, S.undo.length, S.editing, S.tool, document.activeElement.tagName, $('#dialog-backdrop').hidden, $('#status-msg').textContent]`) }); continue; }
        const u0 = await js(win, `return S.undo.length`);
        const b = await js(win, `const b = $$('#ctx-menu button')[${i}]; b.scrollIntoView({ block: 'nearest' }); const q = b.getBoundingClientRect(); return { x: q.left + 12, y: q.top + q.height / 2 };`);
        await L.mouseAt(win, b.x, b.y, { wait: 250 });
        total++;
        await closeAll(win);
        const errs = L.takeErrors(win);
        const st = await js(win, `return $('#status-msg').textContent`);
        if (errs.length || /Interner Fehler/.test(st)) problems.push({ t, label, err: errs.concat(st) });
        const changed = (await L.docState(win)) !== base;
        const u1 = await js(win, `return S.undo.length`);
        if (changed && u1 === u0) problems.push({ t, label, err: 'changed the document without an undo step' });
        if (changed && u1 > u0) {
          for (let k = u1; k > u0; k--) await L.key(win, 'Z', ['ctrl']);
          if ((await L.docState(win)) !== base) problems.push({ t, label, err: 'undo does not restore the document' });
        }
        if (await js(win, `return S.page`) !== 0 || (await L.docState(win)) !== base) await loadTest(win, file);
      }
    }
    fs.writeFileSync(path.join(OUT, 'menu-problems.json'), JSON.stringify(problems, null, 1));
    check(`context menus: ${total} items ran cleanly`, !problems.length, problems);
  });
};
module.exports.testDoc = testDoc;
