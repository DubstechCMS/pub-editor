// Mail merge from a CSV file, fields in a text box, record navigation,
// catalog (several records per sheet) as PDF, merge PDF, undo of merge settings.
const path = require('path');
const fs = require('fs');

module.exports = (scenario, { L }) => {
  const { js, check, sleep } = L;

  scenario('merge', async ({ win, OUT }) => {
    await js(win, `C['zoom-100'](); return 1;`);
    const csv = path.join(OUT, 'adressen.csv');
    const names = ['Anna Arndt', 'Bernd Brandt', 'Clara Cordes', 'Dieter Dahl', 'Eva Ernst', 'Frank Fuchs', 'Gabi Graf', 'Hans Hahn', 'Ina Imhof', 'Jörg Jung'];
    fs.writeFileSync(csv, 'Name;Ort\n' + names.map((n, i) => `${n};Ort ${i + 1}`).join('\n') + '\n', 'utf8');

    // text box in the top left corner
    await L.ribbon(win, 'tool-text');
    const a = await L.pagePt(win, 30, 30), b = await L.pagePt(win, 260, 120);
    await L.dragAt(win, a.x, a.y, b.x, b.y);
    await L.type(win, 'Hallo ');
    // data source
    L.dialogs.open.push(csv);
    await js(win, `$('#ribbon-tabs .tab[data-tab="mail"]').click(); return 1;`);
    await L.ribbon(win, 'merge-load');
    check('data source loaded', await L.waitFor(win, `return !!(S.doc.merge && S.doc.merge.rows && S.doc.merge.rows.length === 10)`));
    // insert the Name field while the box is still being edited
    const editing = await js(win, `return S.editing`);
    await js(win, `const s = $('#merge-field'); s.value = 'Name'; s.dispatchEvent(new Event('change', { bubbles: true })); return 1;`);
    await L.key(win, 'Escape');
    const box = await js(win, `const o = S.doc.pages[0].objects.find((x) => x.type === 'text'); return { id: o.id, html: o.html, ed: ${JSON.stringify(editing)} };`);
    check('field inserted into the text box', /data-field="Name"/.test(box.html), box);
    await sleep(200);
    check('preview shows record 1', await js(win, `return /Anna Arndt/.test($('#current-page').textContent)`), await js(win, `return $('#current-page').textContent`));
    await L.ribbon(win, 'merge-next');
    check('next record shows record 2', await js(win, `return /Bernd Brandt/.test($('#current-page').textContent)`));
    await L.ribbon(win, 'merge-prev');

    // merge PDF: one page per record
    const mpdf = path.join(OUT, 'serienbrief.pdf');
    L.dialogs.save.push(mpdf);
    await L.ribbon(win, 'merge-pdf');
    await L.dialogButton(win, 'Speichern');
    await L.waitFor(win, `return /PDF gespeichert/.test($('#status-msg').textContent)`, 20000);
    const mi = fs.existsSync(mpdf) && L.pdfInfo(mpdf);
    check('merge PDF has 10 pages', mi && mi.pages === 10, mi);

    // catalog: 2 columns x 4 rows per A4 sheet -> 10 records on 2 sheets
    const before = await js(win, `return JSON.stringify(S.doc.catalog || null)`);
    await L.ribbon(win, 'merge-catalog');
    check('catalog dialog open', await L.dialogOpen(win));
    await js(win, `const set = (id, v) => { const e = $('#' + id); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }; set('cg-rows', 4); set('cg-cols', 2); set('cg-mt', 10); set('cg-ml', 10); set('cg-gx', 5); set('cg-gy', 5); $('#cg-auto').click(); return 1;`);
    const info = await js(win, `return $('#cg-info').textContent`);
    check('catalog preview: 8 per sheet, 2 sheets', /8 pro Bogen/.test(info) && /2 Bögen/.test(info), info);
    const cpdf = path.join(OUT, 'katalog.pdf');
    L.dialogs.save.push(cpdf);
    await L.dialogButton(win, 'Als PDF …');
    // catalog output may show its own options dialog
    if (await L.dialogOpen(win)) await L.dialogButton(win, await js(win, `return $$('#dialog .buttons button')[0].textContent.trim()`));
    for (let i = 0; i < 100 && !fs.existsSync(cpdf); i++) await sleep(200);
    const ci = fs.existsSync(cpdf) && L.pdfInfo(cpdf);
    check('catalog PDF has 2 A4 sheets', ci && ci.pages === 2 && Math.abs(ci.w - 595) < 3, ci);
    check('editor shows the page again after the catalog PDF', await js(win, `return !!$('#current-page') && /Anna Arndt/.test($('#current-page').textContent)`));

    // undo brings back the merge settings after "Seriendruck aufheben"
    await L.key(win, 'Z', ['ctrl']);
    check('undo removes the catalog settings', await js(win, `return JSON.stringify(S.doc.catalog || null)`) === before, await js(win, `return S.doc.catalog`));
    await L.key(win, 'Y', ['ctrl']);
    await L.ribbon(win, 'merge-clear');
    check('merge cleared', await js(win, `return !S.doc.merge`));
    await L.key(win, 'Z', ['ctrl']);
    check('undo brings the data source back', await js(win, `return !!(S.doc.merge && S.doc.merge.rows.length === 10)`));
    check('preview after undo shows a record', await L.waitFor(win, `return /Anna Arndt/.test($('#current-page').textContent)`, 1000));
  });
};
