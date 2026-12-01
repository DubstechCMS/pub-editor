// 1.10 functions found missing in the side-by-side walk through Publisher's
// ribbon: colour menu, format painter, case, clear formatting, select menu,
// text direction and columns, picture fit/fill/caption/compress, size boxes,
// shape styles, view switches, address block, greeting line, recipients.
const path = require('path');

module.exports = (scenario, { L, OUT }) => {
  const { js, check, sleep } = L;
  async function drawBox(win, tool, x0, y0, x1, y1) {
    await L.ribbon(win, tool);
    const a = await L.pagePt(win, x0, y0), b = await L.pagePt(win, x1, y1);
    await L.dragAt(win, a.x, a.y, b.x, b.y);
  }
  const obj = (win, id) => js(win, `return JSON.parse(JSON.stringify(S.doc.pages[0].objects.find((x) => x.id === ${JSON.stringify(id)}) || null))`);
  async function menuClick(win, re) {
    const r = await js(win, `const b = $$('#ctx-menu button').find((x) => ${re}.test(x.textContent)); if (!b) return null; const q = b.getBoundingClientRect(); return { x: q.left + 10, y: q.top + q.height / 2 };`);
    if (r) await L.mouseAt(win, r.x, r.y);
    return !!r;
  }

  scenario('publisher-parity', async ({ win }) => {
    await js(win, `C['zoom-page'](); return 1;`);
    await drawBox(win, 'tool-rect', 40, 300, 160, 380);
    await drawBox(win, 'tool-rect', 200, 300, 320, 380);
    const [r1, r2] = await js(win, `return S.doc.pages[0].objects.filter((x) => x.type === 'rect' || x.type === 'shape').map((x) => x.id)`);
    check('two shapes drawn', r1 && r2);

    // --- colour menu on the fill colour (Start) ---
    await js(win, `E.select(${JSON.stringify(r1)}); return 1;`);
    await L.click(win, '#ribbon-tabs .tab[data-tab="home"]');
    await L.click(win, '#fill-color');
    const menu = await js(win, `const m = $('#color-menu'); return m ? { sw: $$('.cm-sw', m).length, acts: $$('.cm-act', m).map((b) => b.textContent.trim()) } : null;`);
    check('colour menu opens instead of the system picker', menu && menu.sw >= 52 && menu.acts.some((a) => /Weitere Farben/.test(a)) && menu.acts.some((a) => /Keine Füllung/.test(a)), menu);
    await L.click(win, '#color-menu .cm-row .cm-sw[data-c="#00b050"]');
    check('standard colour applied to the fill', (await obj(win, r1)).fill === '#00b050', await obj(win, r1));
    // more colours: CMYK 0/100/100/0 = red
    await L.click(win, '#fill-color');
    check('recent colours listed', await js(win, `return $$('#color-menu .cm-h').some((h) => /Zuletzt/.test(h.textContent))`));
    const more = await js(win, `const b = $$('#color-menu .cm-act').find((x) => /Weitere/.test(x.textContent)); const q = b.getBoundingClientRect(); return { x: q.left + 20, y: q.top + q.height / 2 };`);
    await L.mouseAt(win, more.x, more.y);
    check('Farben dialog open', await L.dialogOpen(win));
    await js(win, `const s = $('#mc-model'); s.value = 'cmyk'; s.dispatchEvent(new Event('change')); const v = $$('#mc-vals input'); [0, 100, 100, 0].forEach((x, i) => { v[i].value = x; }); v[0].dispatchEvent(new Event('input', { bubbles: true })); return 1;`);
    check('CMYK converts to hex', await js(win, `return $('#mc-hex').value`) === '#FF0000', await js(win, `return $('#mc-hex').value`));
    await L.dialogButton(win, 'OK');
    check('CMYK colour applied', (await obj(win, r1)).fill === '#ff0000', (await obj(win, r1)).fill);

    // --- format painter: object ---
    await js(win, `E.select(${JSON.stringify(r1)}); return 1;`);
    await L.ribbon(win, 'format-painter');
    check('painter on', await js(win, `return document.body.classList.contains('painter')`));
    const b2 = await L.rectOf(win, `#current-page .obj[data-id="${r2}"]`);
    await L.mouseAt(win, b2.x, b2.y, { wait: 250 });
    check('format painter copies the fill', (await obj(win, r2)).fill === '#ff0000' && !await js(win, `return document.body.classList.contains('painter')`), await obj(win, r2));

    // --- shape styles, size boxes ---
    await js(win, `E.select(${JSON.stringify(r2)}); return 1;`);
    await L.ribbon(win, 'shape-styles');
    check('shape styles gallery', await js(win, `return $$('#color-menu .ss-sw').length`) >= 20);
    await L.click(win, '#color-menu .ss-sw:nth-child(5)');
    const st = await obj(win, r2);
    check('shape style sets fill and shadow', st.shadow && st.fill !== '#ff0000', st);
    await L.ribbon(win, 'shape-styles');
    await L.key(win, 'Escape');
    await js(win, `const i = $('#size-w'); i.value = '5'; i.dispatchEvent(new Event('change')); return 1;`);
    check('width box sets 5 cm', Math.abs((await obj(win, r2)).w - 5 * 72 / 2.54) < 0.01, (await obj(win, r2)).w);
    check('height box shows the height', await js(win, `return $('#size-h').value`) === ((await obj(win, r2)).h / (72 / 2.54)).toFixed(2).replace('.', ','));

    // --- text: case, clear formatting, direction, columns ---
    await drawBox(win, 'tool-text', 40, 40, 300, 160);
    await L.type(win, 'hallo welt. das ist publitor.');
    await L.key(win, 'Escape');
    const t = await js(win, `return S.doc.pages[0].objects.find((x) => x.type === 'text').id`);
    await js(win, `E.select(${JSON.stringify(t)}); return 1;`);
    await L.ribbon(win, 'case-menu');
    await menuClick(win, /Satzanfang/);
    check('sentence case', /Hallo welt\. Das ist publitor\./.test((await obj(win, t)).html), (await obj(win, t)).html);
    await L.ribbon(win, 'case-menu');
    await menuClick(win, /GROSS/);
    check('upper case', /HALLO WELT\. DAS IST PUBLITOR\./.test((await obj(win, t)).html), (await obj(win, t)).html);
    await L.ribbon(win, 'bold');
    check('bold set', /font-weight|<b>/.test((await obj(win, t)).html));
    await L.ribbon(win, 'clear-format');
    check('clear formatting removes bold', !/font-weight:\s*(bold|700)|<b>/.test((await obj(win, t)).html), (await obj(win, t)).html);
    await L.ribbon(win, 'text-dir');
    check('text direction vertical', (await obj(win, t)).vertical === true && await js(win, `return getComputedStyle($('#current-page .obj[data-id="${t}"] .content')).writingMode`) === 'vertical-rl');
    await L.ribbon(win, 'text-dir');
    check('text direction back', !(await obj(win, t)).vertical);
    await L.ribbon(win, 'text-cols');
    await menuClick(win, /^2 Spalten/);
    check('two text columns', (await obj(win, t)).cols === 2);

    // --- select menu ---
    await L.ribbon(win, 'select-menu');
    await menuClick(win, /Alle Formen/);
    check('select menu: all shapes', (await js(win, `return [S.selected, ...S.extra].filter(Boolean).length`)) === 2);

    // --- picture: fit, fill, reset, caption, compress ---
    await js(win, `E.select(null); return 1;`);
    L.dialogs.open.push(L.makePng(path.join(OUT, 'par-big.png'), 2400, 1200));
    await L.ribbon(win, 'insert-image');
    await L.waitFor(win, `return S.doc.pages[0].objects.some((x) => x.type === 'image')`);
    await sleep(400);
    const im = await js(win, `const o = S.doc.pages[0].objects.find((x) => x.type === 'image'); o.w = 100; o.h = 100; o.x = 300; o.y = 450; E.select(o.id); E.gotoPage(0); E.select(o.id); return o.id;`);
    await sleep(300);
    await L.ribbon(win, 'img-fill');
    const cf = (await obj(win, im)).crop;
    check('Ausfüllen crops the sides', cf && Math.abs(cf.l - 0.25) < 0.01 && cf.t === 0, cf);
    await L.ribbon(win, 'img-fit');
    const cfit = (await obj(win, im)).crop;
    check('Einpassen pads top and bottom', cfit && cfit.t < 0 && Math.abs(cfit.t + 0.5) < 0.01, cfit);
    await L.ribbon(win, 'img-crop-reset');
    const rs = await obj(win, im);
    check('Zuschnitt löschen: no crop, frame in picture proportion', !rs.crop && Math.abs(rs.h - 50) < 0.5, rs);
    await L.ribbon(win, 'img-caption');
    await sleep(150);
    await L.key(win, 'Escape');
    const cap = await js(win, `const i = S.doc.pages[0].objects.find((x) => x.id === ${JSON.stringify(im)}); const c = S.doc.pages[0].objects.find((x) => x.type === 'text' && /Beschriftung/.test(x.html)); return c ? { g: c.group, ig: i.group, y: c.y, iy: i.y + i.h } : null;`);
    check('caption below the picture, grouped', cap && cap.g && cap.g === cap.ig && cap.y > cap.iy, cap);
    const before = await js(win, `const o = S.doc.pages[0].objects.find((x) => x.id === ${JSON.stringify(im)}); return o.asset`);
    await js(win, `E.select(${JSON.stringify(im)}); return 1;`);
    const pc = js(win, `await C['img-compress'](); return 1;`);
    await sleep(300);
    await js(win, `$('#ic-dpi').value = '150'; return 1;`);
    await L.dialogButton(win, 'Komprimieren');
    await pc;
    const after = await js(win, `const o = S.doc.pages[0].objects.find((x) => x.id === ${JSON.stringify(im)}); const d = E.assets.data(o.asset) || S.doc.assets[o.asset] || ''; const img = new Image(); img.src = d; await img.decode(); return { asset: o.asset, w: img.naturalWidth };`);
    check('picture compressed to about 150 dpi', after.asset !== before && after.w < 400 && after.w > 150, after);

    // --- view switches, snapping, graphics manager ---
    await L.ribbon(win, 'view-pages');
    check('Seitennavigation hidden', await js(win, `return $('#pages-pane').hidden`));
    await L.ribbon(win, 'view-pages');
    check('Seitennavigation back', !await js(win, `return $('#pages-pane').hidden`));
    await L.ribbon(win, 'snap-objects');
    check('snap to objects off', await js(win, `return localStorage.getItem('view-snap-objects')`) === '0');
    await L.ribbon(win, 'snap-objects');
    const gm = js(win, `await C['graphics-manager'](); return 1;`);
    await sleep(500);
    check('Grafik-Manager lists the picture', await js(win, `return $$('#dialog .gm-row').length`) === 1);
    await L.dialogButton(win, 'Schließen');
    await gm;

    // --- mail merge: recipients, address block, greeting ---
    await js(win, `S.doc.merge = { name: 'Test', columns: ['Vorname', 'Nachname', 'Straße', 'PLZ', 'Ort'], rows: [
      { Vorname: 'Anna', Nachname: 'Muster', Straße: 'Weg 1', PLZ: '59075', Ort: 'Hamm' },
      { Vorname: 'Ben', Nachname: 'Beispiel', Straße: 'Allee 2', PLZ: '59368', Ort: 'Werne' },
      { Vorname: 'Cara', Nachname: 'Test', Straße: 'Platz 3', PLZ: '48317', Ort: 'Drensteinfurt' } ] }; return 1;`);
    const rc = js(win, `await C['merge-recipients'](); return 1;`);
    await sleep(300);
    await js(win, `$$('#dialog tbody input')[1].click(); return 1;`);
    check('recipient count shown', /2 von 3/.test(await js(win, `return $('#rc-count').textContent`)));
    await L.dialogButton(win, 'OK');
    await rc;
    check('excluded recipient left out', await js(win, `return JSON.stringify(S.doc.merge.exclude)`) === '[1]');
    await js(win, `E.select(${JSON.stringify(t)}); E.startEditing(${JSON.stringify(t)}); return 1;`);
    const ab = js(win, `await C['merge-addrblock'](); return 1;`);
    await sleep(300);
    check('address block finds the columns', await js(win, `return $('#ab-vor').value + '|' + $('#ab-plz').value + '|' + $('#ab-ort').value`) === 'Vorname|PLZ|Ort');
    await L.dialogButton(win, 'Einfügen');
    await ab;
    const gl = js(win, `await C['merge-greeting'](); return 1;`);
    await sleep(300);
    await js(win, `$('#gl-hello').value = 'Liebe(r)'; return 1;`);
    await L.dialogButton(win, 'Einfügen');
    await gl;
    await L.key(win, 'Escape');
    const html = (await obj(win, t)).html;
    check('address block and greeting inserted as fields', /data-field="Straße"/.test(html) && /data-field="Ort"/.test(html) && /Liebe\(r\)/.test(html), html);

    // --- spelling dialog runs (the dictionary may be missing on the test machine) ---
    const sp = js(win, `await C['spell-dialog'](); return 1;`);
    await sleep(600);
    for (let i = 0; i < 20 && await L.dialogOpen(win); i++) { await L.key(win, 'Escape'); await sleep(150); }
    await sp;
    check('spelling dialog finishes', !await L.dialogOpen(win));
  });
};
