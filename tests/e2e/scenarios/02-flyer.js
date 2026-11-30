// Flyer from a template: edit text, styles, WordArt with shape and shadow,
// grouping, a table, then a long undo/redo walk back to the exact start.
module.exports = (scenario, { L }) => {
  const { js, check, sleep } = L;

  scenario('flyer', async ({ win }) => {
    // Datei > template gallery > Flyer A5
    await L.click(win, '#ribbon-tabs .tab.file');
    check('backstage opens', await js(win, `return !$('#backstage').hidden`));
    await L.click(win, '#template-gallery button.tpl:has(b)', {});
    // the first template may be a blank one: pick "Flyer A5" by name
    if (!await js(win, `return /Flyer A5/.test(S.name)`)) {
      await L.click(win, '#ribbon-tabs .tab.file');
      const r = await js(win, `const b = $$('#template-gallery button.tpl').find((x) => /^Flyer A5/.test(x.textContent.trim()) || (x.querySelector('b') && x.querySelector('b').textContent === 'Flyer A5')); if (!b) return null; b.scrollIntoView(); const q = b.getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 2 };`);
      check('Flyer A5 in the gallery', !!r);
      if (r) await L.mouseAt(win, r.x, r.y, { wait: 400 });
    }
    // a template opened on a non-empty document goes to a new window; we start empty
    check('flyer loaded in this window', await js(win, `return /Flyer A5/.test(S.name) && S.doc.pages[0].objects.length > 5`), await js(win, `return S.name`));
    const start = await L.docState(win);

    // edit the title: double click, select all, type
    const title = await js(win, `const o = S.doc.pages[0].objects.find((x) => x.type === 'text' && /Ihre Veranstaltung/.test(x.html)); return o && o.id;`);
    const tb = await L.rectOf(win, `#current-page .obj[data-id="${title}"]`);
    await L.mouseAt(win, tb.x, tb.y, { double: true, wait: 250 });
    check('double click edits the title', await js(win, `return S.editing === ${JSON.stringify(title)}`), await js(win, `return S.editing`));
    await L.key(win, 'A', ['ctrl']);
    await L.type(win, 'Sommerfest 2026');
    await L.key(win, 'Escape');
    const t1 = await js(win, `const o = S.doc.pages[0].objects.find((x) => x.id === ${JSON.stringify(title)}); return { html: o.html, editing: S.editing };`);
    check('title text changed', /Sommerfest 2026/.test(t1.html) && !/Ihre Veranstaltung/.test(t1.html) && !t1.editing, t1);

    // paragraph style from the style list (Formatvorlage) on the description
    const desc = await js(win, `return S.doc.pages[0].objects.find((x) => x.type === 'text' && /Beschreiben Sie/.test(x.html)).id`);
    await L.click(win, `#current-page .obj[data-id="${desc}"]`);
    await js(win, `const s = $('#tf-style'); const o = [...s.options].find((x) => x.value === 'Zitat' || x.textContent === 'Zitat'); s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); return 1;`);
    await sleep(100);
    check('style applied to the paragraphs', await js(win, `return /data-style="Zitat"/.test(S.doc.pages[0].objects.find((x) => x.id === ${JSON.stringify(desc)}).html)`));

    // WordArt: Einfügen > WordArt, type text, OK
    await L.ribbon(win, 'insert-wordart');
    check('WordArt dialog open', await L.dialogOpen(win));
    await js(win, `$('#wa-text').focus(); $('#wa-text').select(); return 1;`);
    await L.type(win, 'Willkommen');
    await L.dialogButton(win, 'OK');
    const wa = await js(win, `const o = S.doc.pages[0].objects.find((x) => x.wordart); return o ? { id: o.id, shape: o.wordart.shape, sel: S.selected } : null;`);
    check('WordArt inserted and selected', wa && wa.sel === wa.id, wa);
    // shape from the WordArt tab, shadow from the shadow list
    await js(win, `const s = $('#wa-shape'); s.value = [...s.options].find((x) => x.value !== s.value && x.value !== 'plain-text').value; s.dispatchEvent(new Event('change', { bubbles: true })); return 1;`);
    await js(win, `const s = $('.panel.active .fx-shadow') || $('#fx-shadow'); s.value = [...s.options].find((x) => x.value && x.value !== 'none').value; s.dispatchEvent(new Event('change', { bubbles: true })); return 1;`);
    const wa2 = await js(win, `const o = S.doc.pages[0].objects.find((x) => x.id === ${JSON.stringify(wa && wa.id)}); return { shape: o.wordart.shape, shadow: o.shadow || o.wordart.shadow || null };`);
    check('WordArt shape changed', wa2.shape !== wa.shape, wa2);
    check('WordArt has a shadow', !!wa2.shadow, wa2);

    // Edit the WordArt text again: Backspace in the dialog's text field must
    // edit the text, not delete the selected WordArt behind the dialog.
    await L.ribbon(win, 'wa-edit');
    check('WordArt edit dialog open', await L.dialogOpen(win));
    await js(win, `const t = $('#wa-text'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); return 1;`);
    await L.key(win, 'Backspace');
    await L.key(win, 'Backspace');
    const inDlg = await js(win, `return { v: $('#wa-text') && $('#wa-text').value, still: !!S.doc.pages[0].objects.find((x) => x.wordart) }`);
    check('Backspace in a dialog text field keeps the object', inDlg.still, inDlg);
    check('Backspace in a dialog text field edits the text', inDlg.v === 'Willkomm', inDlg);
    // Ctrl+Z in a dialog field must not undo the document behind the dialog
    const before = await L.docState(win);
    await L.key(win, 'Z', ['ctrl']);
    check('Strg+Z in a dialog leaves the document alone', (await L.docState(win)) === before);
    await L.type(win, 'en!');
    await L.dialogButton(win, 'OK');
    check('WordArt text edited', await js(win, `return /Willkomm[a-z]*!/.test(S.doc.pages[0].objects.find((x) => x.wordart).html)`), await js(win, `return S.doc.pages[0].objects.find((x) => x.wordart).html`));

    // group WordArt + first rectangle with shift-click and Strg+Umschalt+G
    const rect = await js(win, `return S.doc.pages[0].objects.find((x) => x.type === 'rect' || x.type === 'shape').id`);
    const waEl = await L.rectOf(win, `#current-page .obj[data-id="${wa.id}"]`);
    await L.mouseAt(win, waEl.x, waEl.y);
    const rEl = await L.rectOf(win, `#current-page .obj[data-id="${rect}"]`);
    await L.mouseAt(win, rEl.l + 6, rEl.t + 6, { mods: ['shift'] });
    check('two objects selected', await js(win, `return [S.selected, ...S.extra].filter(Boolean).length`) === 2, await js(win, `return [S.selected, ...S.extra]`));
    await L.key(win, 'G', ['ctrl', 'shift']);
    check('Strg+Umschalt+G groups', await js(win, `const p = S.doc.pages[0].objects; const a = p.find((x) => x.id === ${JSON.stringify(wa.id)}), b = p.find((x) => x.id === ${JSON.stringify(rect)}); return !!a.group && a.group === b.group;`));
    check('Strg+Umschalt+G does not open "Gehe zu Seite"', !await L.dialogOpen(win));
    await L.key(win, 'G', ['ctrl', 'shift']);
    check('Strg+Umschalt+G again ungroups', await js(win, `return !S.doc.pages[0].objects.find((x) => x.id === ${JSON.stringify(wa.id)}).group`));
    await L.key(win, 'G', ['ctrl']);
    const gd = await L.dialogOpen(win);
    check('Strg+G opens "Gehe zu Seite"', gd);
    if (gd) await L.key(win, 'Escape');
    check('dialog closed by Escape', !await L.dialogOpen(win));

    // table: Einfügen > Tabelle 2x3, type in cells with Tab
    await js(win, `E.select(null); return 1;`);
    await L.ribbon(win, 'table-insert');
    await js(win, `$('#tb-rows').value = 2; $('#tb-cols').value = 3; return 1;`);
    await L.dialogButton(win, 'OK');
    await sleep(150);
    await L.type(win, 'A1');
    await L.key(win, 'Tab');
    await L.type(win, 'B1');
    await L.key(win, 'Escape');
    await L.key(win, 'Escape');
    const tbl = await js(win, `const o = S.doc.pages[0].objects.find((x) => x.type === 'table'); return o ? { id: o.id, cells: JSON.stringify(o.cells || o.rows || o) } : null;`);
    check('table created with typed cells', tbl && /A1/.test(tbl.cells) && /B1/.test(tbl.cells), tbl);
    // insert a row below via the ribbon (Tabellenlayout tab)
    if (tbl) {
      await L.click(win, `#current-page .obj[data-id="${tbl.id}"]`);
      await L.ribbon(win, 'table-row-below');
      check('row inserted', await js(win, `const o = S.doc.pages[0].objects.find((x) => x.type === 'table'); return (o.rows ? o.rows.length : o.cells.length) === 3;`), await js(win, `const o = S.doc.pages[0].objects.find((x) => x.type === 'table'); return Object.keys(o)`));
    }

    // long undo walk: everything back to the template, then redo forward
    const end = await L.docState(win);
    let n = 0;
    while (n < 60 && await js(win, `return S.undo.length`) > 0) { await L.key(win, 'Z', ['ctrl']); n++; }
    const back = await L.docState(win);
    check(`undo (${n} steps) restores the template exactly`, back === start, diff(start, back));
    for (let i = 0; i < n; i++) await L.key(win, 'Y', ['ctrl']);
    const fwd = await L.docState(win);
    check('redo restores the final state exactly', fwd === end, diff(end, fwd));
  });

  function diff(a, b) {
    if (a === b) return null;
    let i = 0; while (i < a.length && a[i] === b[i]) i++;
    return { at: i, a: a.slice(Math.max(0, i - 120), i + 200), b: b.slice(Math.max(0, i - 120), i + 200) };
  }
};
