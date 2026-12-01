// A new, empty document built from scratch: every ribbon command runs in
// every selection state (nothing, text box, text being edited, picture, shape,
// table). Dialogs are confirmed with their first button, menus are closed.
// No command may throw or log an error.
const path = require('path');

module.exports = (scenario, { L, OUT }) => {
  const { js, check, sleep } = L;
  // commands that leave the app, need the network or open other windows
  const SKIP = new Set(['new', 'open', 'save-as', 'check-updates', 'batch-convert', 'google-fonts', 'pdf-email', 'help', 'pol-new-window', 'backstage-close', 'about', 'shortcuts', 'print', 'merge-print', 'merge-load']);

  async function drawBox(win, tool, x0, y0, x1, y1) {
    await L.ribbon(win, tool);
    const a = await L.pagePt(win, x0, y0), b = await L.pagePt(win, x1, y1);
    await L.dragAt(win, a.x, a.y, b.x, b.y);
  }

  async function settle(win) {
    // confirm a dialog (first button), close menus and pickers, stop editing tools
    for (let i = 0; i < 4; i++) {
      await sleep(120);
      const st = await js(win, `return { dlg: !$('#dialog-backdrop').hidden, menu: !!$('#ctx-menu:not([hidden])') && $('#ctx-menu').getClientRects().length > 0 }`);
      if (st.dlg) {
        if (i < 2) await js(win, `const b = $('#dialog .buttons button'); if (b) b.click(); return 1;`);
        else await L.key(win, 'Escape');
        continue;
      }
      if (st.menu) { await L.key(win, 'Escape'); continue; }
      break;
    }
    await js(win, `if (S.tool && S.tool !== 'select' && C['tool-select']) C['tool-select'](); return 1;`).catch(() => {});
  }

  scenario('every-command', async ({ win }) => {
    await js(win, `C['zoom-page'](); return 1;`);
    // build the content by hand, like a user
    await drawBox(win, 'tool-text', 40, 40, 300, 160);
    await L.type(win, 'Hallo Welt, das ist ein Test mit etwas Text.');
    await L.key(win, 'Escape');
    await drawBox(win, 'tool-rect', 320, 40, 450, 140);
    L.dialogs.open.push(L.makePng(path.join(OUT, 'cmd-pic.png')));
    await js(win, `E.select(null); return 1;`);
    await L.ribbon(win, 'insert-image');
    await L.waitFor(win, `return S.doc.pages[0].objects.some((x) => x.type === 'image')`);
    await js(win, `E.select(null); return 1;`);
    await L.ribbon(win, 'table-insert');
    await js(win, `$('#tb-rows').value = 3; $('#tb-cols').value = 3; return 1;`);
    await L.dialogButton(win, 'OK');
    await sleep(150);
    await L.type(win, 'A1');
    await L.key(win, 'Escape');
    const ids = await js(win, `const o = S.doc.pages[0].objects; const f = (t) => (o.find(t) || {}).id; return {
      text: f((x) => x.type === 'text' && /Hallo/.test(x.html)), shape: f((x) => x.type === 'rect' || x.type === 'shape'),
      image: f((x) => x.type === 'image'), table: f((x) => x.type === 'table') };`);
    check('text, shape, picture and table created from scratch', ids.text && ids.shape && ids.image && ids.table, ids);
    const snapshot = await js(win, `return JSON.stringify(S.doc)`);
    const cmds = await js(win, `return [...new Set($$('#ribbon [data-cmd]').map((b) => b.dataset.cmd))]`);

    const states = {
      none: `E.select(null);`,
      text: `E.select(${JSON.stringify(ids.text)});`,
      editing: `E.select(${JSON.stringify(ids.text)}); E.startEditing(${JSON.stringify(ids.text)}); const c = $('#current-page .obj.editing .content') || $('.obj.editing .content'); const r = document.createRange(); r.selectNodeContents(c); const s = getSelection(); s.removeAllRanges(); s.addRange(r);`,
      shape: `E.select(${JSON.stringify(ids.shape)});`,
      image: `E.select(${JSON.stringify(ids.image)});`,
      table: `E.select(${JSON.stringify(ids.table)});`,
    };
    const bad = [];
    const only = (process.env.E2E_STATES || '').split(',').filter(Boolean);
    for (const [sname, setup] of Object.entries(states)) {
      if (only.length && !only.includes(sname)) continue;
      for (const cmd of cmds) {
        if (SKIP.has(cmd)) continue;
        // a fresh copy of the content for every command
        await js(win, `if (S.editing) E.finishEditing(); const d = JSON.parse(${JSON.stringify(snapshot)}); S.doc.pages = d.pages; S.editMaster = false; S.page = 0; E.gotoPage(0); return 1;`);
        await js(win, `${setup} return 1;`).catch((e) => bad.push(`${sname}/${cmd}: setup ${e.message}`));
        L.takeErrors(win);
        const err = await js(win, `try { const r = C[${JSON.stringify(cmd)}](); if (r && r.then) { window.__cmdErr = null; r.catch((e) => { window.__cmdErr = String(e && e.stack || e); }); } return null; } catch (e) { return String(e && e.stack || e); }`);
        await settle(win);
        const late = await js(win, `const e = window.__cmdErr; window.__cmdErr = null; return e;`);
        const errs = L.takeErrors(win);
        if (err || late || errs.length) bad.push(`${sname}/${cmd}: ${err || late || errs.join(' | ')}`.slice(0, 400));
      }
    }
    await js(win, `if (S.editing) E.finishEditing(); return 1;`);
    check('every command runs in every selection state without an error', !bad.length, bad);
    if (bad.length) console.log(bad.join('\n'));
  });
};
