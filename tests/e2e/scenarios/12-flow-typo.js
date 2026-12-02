// 1.11: Weiter/Zurück in linked text boxes (also across pages) and the
// Typografie menu (ligatures, figures, stylistic sets) as in Publisher.
module.exports = (scenario, { L }) => {
  const { js, check, sleep } = L;
  async function drawBox(win, tool, x0, y0, x1, y1) {
    await L.ribbon(win, tool);
    const a = await L.pagePt(win, x0, y0), b = await L.pagePt(win, x1, y1);
    await L.dragAt(win, a.x, a.y, b.x, b.y);
  }
  async function menuClick(win, re) {
    const r = await js(win, `const b = $$('#ctx-menu button').find((x) => ${re}.test(x.textContent)); if (!b) return null; const q = b.getBoundingClientRect(); return { x: q.left + 10, y: q.top + q.height / 2 };`);
    if (r) await L.mouseAt(win, r.x, r.y);
    return !!r;
  }

  scenario('flow-typo', async ({ win }) => {
    await js(win, `C['zoom-page'](); return 1;`);
    await drawBox(win, 'tool-text', 40, 40, 260, 90);
    await L.type(win, 'Erster Kasten 1234567890 mit Text, der weiterlaufen soll, weil er nicht in das kleine Feld passt. '.repeat(3));
    await L.key(win, 'Escape');
    await drawBox(win, 'tool-text', 300, 40, 520, 200);
    await L.key(win, 'Escape');
    const [a, b] = await js(win, `return S.doc.pages[0].objects.filter((x) => x.type === 'text').map((x) => x.id)`);
    // the second box goes to a new page; link a -> b
    await js(win, `C['add-page'](); return 1;`);
    await sleep(200);
    await js(win, `const p0 = S.doc.pages[0], o = p0.objects.find((x) => x.id === ${JSON.stringify(b)}); p0.objects.splice(p0.objects.indexOf(o), 1); S.doc.pages[1].objects.push(o); E.gotoPage(0); E.select(${JSON.stringify(a)}); return 1;`);
    await L.ribbon(win, 'link-text');
    await js(win, `E.gotoPage(1); return 1;`);
    await sleep(200);
    const bx = await L.rectOf(win, `#current-page .obj[data-id="${b}"]`);
    await L.mouseAt(win, bx.x, bx.y, { wait: 300 });
    check('boxes linked across pages', await js(win, `return S.doc.pages[0].objects.find((x) => x.id === ${JSON.stringify(a)}).next`) === b);
    await js(win, `E.gotoPage(0); E.select(${JSON.stringify(a)}); return 1;`);
    await L.ribbon(win, 'flow-next');
    check('Weiter goes to the next box on the next page', await js(win, `return S.page === 1 && S.selected === ${JSON.stringify(b)}`), await js(win, `return [S.page, S.selected]`));
    await L.ribbon(win, 'flow-prev');
    check('Zurück goes back to the first box', await js(win, `return S.page === 0 && S.selected === ${JSON.stringify(a)}`), await js(win, `return [S.page, S.selected]`));
    await L.ribbon(win, 'flow-prev');
    check('Zurück at the first box says so', /erste Feld/.test(await js(win, `return $('#status-msg').textContent`)));

    // --- Typografie ---
    await js(win, `E.select(${JSON.stringify(a)}); return 1;`);
    await L.click(win, '#ribbon-tabs .tab[data-tab="format"]');
    await L.ribbon(win, 'typo-menu');
    check('Typografie menu lists ligatures, figures and style sets', await js(win, `const t = $$('#ctx-menu button').map((x) => x.textContent).join('|'); return /Ligaturen/.test(t) && /Mediävalziffern/.test(t) && /Stil-Set 3/.test(t)`));
    await menuClick(win, '/^Ligaturen/');
    await sleep(150);
    const h1 = await js(win, `return S.doc.pages[0].objects.find((x) => x.id === ${JSON.stringify(a)}).html`);
    check('ligatures switched off for the box', /font-variant-ligatures:\s*no-common-ligatures/.test(h1), h1.slice(0, 300));
    await L.ribbon(win, 'typo-menu');
    await menuClick(win, '/Mediävalziffern/');
    await sleep(150);
    await L.ribbon(win, 'typo-menu');
    await menuClick(win, '/Tabellenziffern/');
    await sleep(150);
    const h2 = await js(win, `return S.doc.pages[0].objects.find((x) => x.id === ${JSON.stringify(a)}).html`);
    check('old-style and tabular figures stored together', /font-feature-settings:/.test(h2) && /onum/.test(h2) && /tnum/.test(h2), h2.slice(0, 300));
    await L.ribbon(win, 'typo-menu');
    check('menu shows the active settings', await js(win, `const b = $$('#ctx-menu button'); const on = (re) => { const x = b.find((y) => re.test(y.textContent)); return x && /✓/.test(x.textContent); }; return !on(/^Ligaturen/) && on(/Mediävalziffern/) && on(/Tabellenziffern/)`));
    await menuClick(win, '/Stil-Set 2/');
    await sleep(150);
    const h3 = await js(win, `return S.doc.pages[0].objects.find((x) => x.id === ${JSON.stringify(a)}).html`);
    check('style set added, figures kept', /ss02/.test(h3) && /onum/.test(h3), h3.slice(0, 300));
    await js(win, `C.undo(); return 1;`);
    check('undo removes the style set', !/ss02/.test(await js(win, `return S.doc.pages[0].objects.find((x) => x.id === ${JSON.stringify(a)}).html`)));

    // --- Punkte bearbeiten ---
    await js(win, `E.gotoPage(0); return 1;`);
    await drawBox(win, 'tool-rect', 60, 400, 200, 500);
    const r = await js(win, `return S.doc.pages[0].objects.filter((x) => x.type === 'shape' || x.type === 'rect').pop().id`);
    const getObj = () => js(win, `return JSON.parse(JSON.stringify(S.doc.pages[0].objects.find((x) => x.id === ${JSON.stringify(r)})))`);
    const handles = () => js(win, `return $$('#pt-edit .pt-h').length`);
    const o0 = await getObj();
    await L.click(win, '#ribbon-tabs .tab[data-tab="format"]');
    await L.ribbon(win, 'edit-points');
    check('rectangle shows four point handles', await handles() === 4, [await handles(), o0.d, await js(win, `return [$('#status-msg').textContent, S.selected, JSON.stringify(S.ptEdit && S.ptEdit.id)]`)]);
    // drag the bottom-right corner 40 px right and down
    const hs = await js(win, `return $$('#pt-edit .pt-h').map((h) => { const q = h.getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 2 }; })`);
    const br = hs.reduce((p, q) => (q.x + q.y > p.x + p.y ? q : p));
    await L.dragAt(win, br.x, br.y, br.x + 40, br.y + 40);
    await sleep(200);
    const o1 = await getObj();
    check('dragging a point reshapes the form and grows its box', o1.d !== o0.d && o1.w > o0.w + 10 && o1.h > o0.h + 10 && Math.abs(o1.x - o0.x) < 0.5, { before: o0, after: o1 });
    check('still editing points after the drag', await handles() === 4);
    // double-click on the top edge adds a point
    const top = await js(win, `const o = S.doc.pages[0].objects.find((x) => x.id === ${JSON.stringify(r)}); const p = $('#current-page').getBoundingClientRect(); const z = p.width / S.doc.pages[0].w; return { x: p.left + (o.x + o.w * 0.4) * z, y: p.top + o.y * z };`);
    await L.mouseAt(win, top.x, top.y, { double: true, wait: 250 });
    check('double-click on the outline adds a point', await handles() === 5, await handles());
    await L.key(win, 'Delete');
    await sleep(150);
    check('Entf deletes the new point', await handles() === 4, await handles());
    await L.key(win, 'Escape');
    check('Esc ends point editing, the form stays', await js(win, `return !$('#pt-edit') && !!S.doc.pages[0].objects.find((x) => x.id === ${JSON.stringify(r)})`));
    // an ellipse (arcs) becomes curves with handles
    await drawBox(win, 'tool-ellipse', 260, 400, 380, 480);
    await L.ribbon(win, 'edit-points');
    check('ellipse gets point handles', await handles() >= 4, await handles());
    await L.key(win, 'Escape');
  });
};
