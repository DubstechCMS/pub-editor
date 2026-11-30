// A four-page document: linked text boxes across pages, a picture with text
// wrap, header/footer with page numbers on the master page, two-page view,
// undo/redo of all of it, save and reopen, PDF, Druckerei-PDF, booklet print.
const path = require('path');
const fs = require('fs');

module.exports = (scenario, { L }) => {
  const { js, check, sleep } = L;
  const LONG = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. ';

  async function drawBox(win, tool, x0, y0, x1, y1) {
    await L.ribbon(win, tool);
    const a = await L.pagePt(win, x0, y0), b = await L.pagePt(win, x1, y1);
    await L.dragAt(win, a.x, a.y, b.x, b.y);
  }
  const last = (win) => js(win, `const o = S.doc.pages[S.page].objects; return o[o.length - 1];`);

  scenario('booklet', async (ctx) => {
    const { win, OUT } = ctx;
    await js(win, `C['zoom-100'](); return 1;`);
    const start = await L.docState(win);
    // three more pages
    for (let i = 0; i < 3; i++) await L.ribbon(win, 'add-page');
    check('four pages', await js(win, `return S.doc.pages.length`) === 4);
    await js(win, `E.gotoPage(0); C['zoom-100'](); return 1;`);
    await sleep(200);

    // text box on page 1 with a lot of text
    await drawBox(win, 'tool-text', 60, 80, 300, 300);
    const t1 = await last(win);
    check('text box drawn and in edit mode', t1 && t1.type === 'text' && await js(win, `return S.editing === ${JSON.stringify(t1.id)}`));
    await L.type(win, LONG.repeat(3) + '\n' + LONG.repeat(6));
    await L.key(win, 'Escape');
    // second box on page 2
    await js(win, `E.gotoPage(1); return 1;`);
    await sleep(150);
    await drawBox(win, 'tool-text', 60, 80, 300, 400);
    await L.key(win, 'Escape');
    const t2 = await last(win);
    // link: select box 1, Verknüpfen, click box 2
    await js(win, `E.gotoPage(0); return 1;`);
    await sleep(150);
    await L.click(win, `#current-page .obj[data-id="${t1.id}"]`);
    await L.ribbon(win, 'link-text');
    check('link mode on', await js(win, `return S.flowLink === ${JSON.stringify(t1.id)}`));
    await js(win, `E.gotoPage(1); return 1;`);
    await sleep(150);
    await L.click(win, `#current-page .obj[data-id="${t2.id}"]`);
    const lk = await js(win, `const a = S.doc.pages[0].objects.find((x) => x.id === ${JSON.stringify(t1.id)}); return { next: a.next, mode: S.flowLink };`);
    check('boxes linked', lk.next === t2.id && !lk.mode, lk);
    await sleep(300);
    check('text continues in the second box', await js(win, `const d = $('#current-page .obj[data-id="${t2.id}"] .content'); return !!d && /Lorem/.test(d.textContent);`));

    // picture onto page 1 over the text, wrap square
    await js(win, `E.gotoPage(0); return 1;`);
    await sleep(150);
    L.dialogs.open.push(L.makePng(path.join(OUT, 'pic.png')));
    await L.ribbon(win, 'insert-image');
    await L.waitFor(win, `return S.doc.pages[0].objects.some((x) => x.type === 'image')`);
    const img = await js(win, `return S.doc.pages[0].objects.find((x) => x.type === 'image')`);
    check('picture inserted', !!img);
    // move it over the text box
    await js(win, `const o = S.doc.pages[0].objects.find((x) => x.type === 'image'); E.select(o.id); return 1;`);
    const ir = await L.rectOf(win, `#current-page .obj[data-id="${img.id}"]`);
    const target = await L.pagePt(win, 120, 150);
    await L.dragAt(win, ir.x, ir.y, target.x, target.y);
    await L.ribbon(win, 'wrap-menu');
    const items = await js(win, `return $$('#ctx-menu button').map((b) => b.textContent.trim());`);
    check('wrap menu shows options', items.length > 3, items);
    const sq = await js(win, `const b = $$('#ctx-menu button').find((x) => /Quadrat|Rechteck|Passend/.test(x.textContent)); if (!b) return null; const q = b.getBoundingClientRect(); return { x: q.left + 10, y: q.top + q.height / 2 };`);
    if (sq) await L.mouseAt(win, sq.x, sq.y);
    await sleep(300);
    const wr = await js(win, `const o = S.doc.pages[0].objects.find((x) => x.type === 'image'); return { wrap: o.wrap, sp: $$('#current-page .obj[data-id="${t1.id}"] .flow-sp').length + $$('#current-page .obj[data-id="${t1.id}"] [class*="wrap"]').length };`);
    check('picture wraps text', wr.wrap && wr.wrap !== 'none' && wr.sp > 0, wr);

    // header/footer with page numbers (master page)
    await L.ribbon(win, 'pg-headfoot');
    check('Kopf- und Fußzeile dialog open', await L.dialogOpen(win));
    await js(win, `$('#pg-hf-h').value = 'Vereinsheft'; $('#pg-hf-f').value = 'Seite {Seite} von {Seiten}'; return 1;`);
    await L.dialogButton(win, 'OK');
    await js(win, `E.gotoPage(2); return 1;`);
    await sleep(200);
    const foot = await js(win, `return $('#current-page').textContent`);
    check('footer shows "Seite 3 von 4" on page 3', /Seite\s*3\s*von\s*4/.test(foot), foot.slice(-200));
    check('header shows on page 3', /Vereinsheft/.test(foot));

    // two-page view: pages 2|3 side by side, clicking the neighbour edits it
    await L.ribbon(win, 'lv-spread');
    await sleep(300);
    const sp = await js(win, `return { pages: $$('#canvas .page').length, cur: S.page }`);
    check('two-page view shows two pages', sp.pages >= 2, sp);
    const nb = await js(win, `const p = $$('#canvas .page').find((x) => x.id !== 'current-page'); if (!p) return null; const q = p.getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height * 0.6 };`);
    if (nb) { await L.mouseAt(win, nb.x, nb.y); await sleep(200); }
    check('click on the neighbour page switches to it', await js(win, `return S.page`) === 1, await js(win, `return S.page`));
    // draw on the left page of the spread
    await drawBox(win, 'tool-rect', 40, 420, 140, 500);
    check('rectangle drawn on page 2 in two-page view', await js(win, `return S.doc.pages[1].objects.some((x) => x.type === 'rect' || x.type === 'shape')`));
    await L.ribbon(win, 'lv-spread');

    const end = await L.docState(win);
    // undo everything, compare, redo everything, compare
    let n = 0;
    await L.key(win, 'Escape');
    while (n < 100 && await js(win, `return S.undo.length`) > 0) { await L.key(win, 'Z', ['ctrl']); n++; }
    const back = await L.docState(win);
    check(`undo (${n} steps) restores the empty document`, back === start, diffAt(start, back));
    for (let i = 0; i < n; i++) await L.key(win, 'Y', ['ctrl']);
    const fwd = await L.docState(win);
    check('redo restores the booklet exactly', fwd === end, diffAt(end, fwd));

    // save as .pbe, reopen (goes to a new window, this one has a file now)
    const file = path.join(OUT, 'heft.pbe');
    L.dialogs.save.push(file);
    await L.key(win, 'S', ['ctrl']);
    await L.waitFor(win, `return !S.dirty`);
    check('saved', fs.existsSync(file) && await js(win, `return !S.dirty && /heft\\.pbe$/.test(S.path || '')`));
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    check('file has the picture once', Object.keys(saved.assets || {}).length === 1, Object.keys(saved.assets || {}));
    L.dialogs.open.push(file);
    await L.key(win, 'O', ['ctrl']);
    const w2 = await L.waitWindow((w) => w !== win).catch(() => null);
    check('reopen opens a second window', !!w2);
    if (w2) {
      await L.waitFor(w2, `return /heft/.test(S.name)`);
      const re = await L.docState(w2);
      check('reopened document equals the saved one', re === end, diffAt(end, re));
      check('reopened picture visible', await L.waitFor(w2, `const i = $('#current-page img'); return !!i && i.naturalWidth > 0`));
      w2.destroy();
    }

    // PDF export
    const pdf = path.join(OUT, 'heft.pdf');
    L.dialogs.save.push(pdf);
    await L.ribbon(win, 'export-pdf');
    check('PDF options dialog', await L.dialogOpen(win));
    await L.dialogButton(win, 'Speichern');
    await L.waitFor(win, `return /PDF gespeichert/.test($('#status-msg').textContent)`, 20000);
    const pi = fs.existsSync(pdf) && L.pdfInfo(pdf);
    check('PDF has 4 A4 pages', pi && pi.pages === 4 && Math.abs(pi.w - 595) < 3 && Math.abs(pi.h - 842) < 3, pi);

    // Druckerei-PDF: bleed 3 mm and crop marks make the page larger
    const press = path.join(OUT, 'heft-druck.pdf');
    L.dialogs.save.push(press);
    await L.ribbon(win, 'pdf-press');
    await L.dialogButton(win, 'Speichern');
    await L.waitFor(win, `return /Druckerei/.test($('#status-msg').textContent)`, 20000);
    const pp = fs.existsSync(press) && L.pdfInfo(press);
    check('Druckerei-PDF: 4 pages larger than A4', pp && pp.pages === 4 && pp.w > 600 && pp.h > 850, pp);
    check('editor back to normal after press PDF', await js(win, `return !document.body.classList.contains('printing') && $$('#current-page').length === 1`));

    // booklet print: 4 pages on 2 sheets of double width
    const nPrinted = L.dialogs.printed.length;
    await L.ribbon(win, 'print');
    await js(win, `const s = $('#o-pg-imp'); s.value = 'booklet'; s.dispatchEvent(new Event('change', { bubbles: true })); return 1;`);
    await L.dialogButton(win, 'Drucken');
    await L.waitFor(win, `return true`);
    for (let i = 0; i < 50 && L.dialogs.printed.length === nPrinted; i++) await sleep(200);
    const bf = L.dialogs.printed[nPrinted];
    const bi = bf && L.pdfInfo(bf);
    check('booklet: 2 sheets of double page width', bi && bi.pages === 2 && Math.abs(bi.w - 2 * 595) < 6, bi);
    check('document unchanged by printing', (await L.docState(win)) === end);
  });

  function diffAt(a, b) {
    if (a === b) return null;
    let i = 0; while (i < a.length && a[i] === b[i]) i++;
    return { at: i, a: a.slice(Math.max(0, i - 150), i + 250), b: b.slice(Math.max(0, i - 150), i + 250) };
  }
};
