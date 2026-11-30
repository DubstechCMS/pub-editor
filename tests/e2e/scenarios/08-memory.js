// 200 edits of different kinds: memory, DOM size and listeners stay bounded.
module.exports = (scenario, { L }) => {
  const { js, check, sleep } = L;

  const metrics = async (win) => {
    const pid = win.webContents.getOSProcessId();
    const m = require('electron').app.getAppMetrics().find((x) => x.pid === pid);
    const r = await js(win, `return { nodes: document.getElementsByTagName('*').length, heap: performance.memory ? performance.memory.usedJSHeapSize : 0, undo: S.undo.length, menus: $$('#ctx-menu, #fx-shape-menu, #lv-menu, #scheme-menu').length }`);
    return { ...r, ws: m ? m.memory.workingSetSize : 0 };
  };

  async function edits(win, n) {
    for (let i = 0; i < n; i++) {
      const o = await js(win, `const p = S.doc.pages[S.page].objects; return p.length ? p[i % p.length].id : null;`.replace('i %', `${i} %`));
      if (i % 25 === 0) {
        await js(win, `C['add-page'](); return 1;`);
        await L.ribbon(win, 'tool-text');
        const a = await L.pagePt(win, 40 + (i % 5) * 20, 40), b = await L.pagePt(win, 300, 140);
        await L.dragAt(win, a.x, a.y, b.x, b.y);
        await L.type(win, 'Text ' + i);
        await L.key(win, 'Escape');
      } else if (o && i % 10 === 0) {
        await js(win, `E.select(${JSON.stringify(o)}); return 1;`);
        await L.ribbon(win, 'format-object');
        await sleep(50);
        if (await L.dialogOpen(win)) await L.key(win, 'Escape');
      } else if (o && i % 7 === 0) {
        await js(win, `E.select(${JSON.stringify(o)}); return 1;`);
        const r = await L.rectOf(win, `#current-page .obj[data-id="${o}"]`);
        if (r) { await L.mouseAt(win, r.x, r.y, { button: 'right' }); await L.key(win, 'Escape'); }
      } else if (o) {
        await js(win, `E.select(${JSON.stringify(o)}); document.activeElement.blur(); return 1;`);
        await L.key(win, ['Right', 'Down', 'Left', 'Up'][i % 4]);
      }
      if (i % 50 === 49) { await L.key(win, 'Z', ['ctrl']); await L.key(win, 'Y', ['ctrl']); }
    }
  }

  scenario('memory', async ({ win }) => {
    await js(win, `C['zoom-100'](); return 1;`);
    await edits(win, 40); // warm up
    await sleep(500);
    const m0 = await metrics(win);
    const t0 = Date.now();
    await edits(win, 200);
    const dt = (Date.now() - t0) / 200;
    await sleep(800);
    const m1 = await metrics(win);
    console.log('  memory', JSON.stringify({ m0, m1, msPerEdit: Math.round(dt) }));
    check('undo history is capped at 100 steps', m1.undo <= 100, m1.undo);
    check('no left-over menus', m1.menus === 0 || m1.menus === (await js(win, `return $$('#fx-shape-menu[hidden], #lv-menu[hidden]').length`)), m1.menus);
    check('DOM size bounded (< 3x after 200 edits)', m1.nodes < m0.nodes * 3 + 2000, { before: m0.nodes, after: m1.nodes });
    check('working set growth below 250 MB', !m0.ws || m1.ws - m0.ws < 250 * 1024, { before: m0.ws, after: m1.ws });
  });
};
