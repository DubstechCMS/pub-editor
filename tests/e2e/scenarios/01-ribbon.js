// Every ribbon button has a command; every ribbon tab opens; layout fits.
module.exports = (scenario, { L }) => {
  const { js, check } = L;

  scenario('ribbon', async ({ win }) => {
    const missing = await js(win, `return [...new Set($$('[data-cmd]').map((b) => b.dataset.cmd))].filter((c) => typeof C[c] !== 'function');`);
    check('every [data-cmd] has a command', !missing.length, missing);
    const tabs = await js(win, `return $$('#ribbon-tabs .tab').filter((t) => !t.hidden && !t.classList.contains('file')).map((t) => t.dataset.tab);`);
    for (const t of tabs) {
      await L.click(win, `#ribbon-tabs .tab[data-tab="${t}"]`);
      const ok = await js(win, `return !!$('.panel.active[data-panel="${t}"]');`);
      check(`tab ${t} opens its panel`, ok);
    }
    await L.click(win, '#ribbon-tabs .tab[data-tab="home"]');
    // layout at two common screen sizes: ribbon fits, page is visible
    for (const [w, h] of [[1280, 720], [1920, 1080]]) {
      win.setContentSize(w, h);
      await L.sleep(400);
      for (const t of tabs) {
        await js(win, `$('#ribbon-tabs .tab[data-tab="${t}"]').click(); return 1;`);
        await L.sleep(30);
        const r = await js(win, `const p = $('.panel.active'); const vw = document.documentElement.clientWidth;
          const off = $$('button, select, input', p).filter((b) => b.getClientRects().length && b.getBoundingClientRect().right > vw + 1 && getComputedStyle(b).visibility !== 'hidden').map((b) => b.dataset.cmd || b.id || b.title);
          return { off, scroll: document.documentElement.scrollWidth > vw + 1, canvas: $('#canvas-wrap').getBoundingClientRect().height, bottom: Math.max(...$$('#canvas-wrap, #statusbar, #status-msg').filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect().bottom)), ih: innerHeight };`);
        check(`${w}x${h} tab ${t}: no button outside the window`, !r.off.length && !r.scroll, r);
        if (t === 'home') check(`${w}x${h}: canvas has room`, r.canvas > h * 0.35, r.canvas);
        if (t === 'home') check(`${w}x${h}: canvas and status bar inside the window`, r.bottom <= r.ih + 1, r);
      }
    }
    await js(win, `$('#ribbon-tabs .tab[data-tab="home"]').click(); return 1;`);
    win.setContentSize(1500, 950);
    await L.sleep(300);
  });
};
