// Publitor: page canvas, selection, text editing, ribbon commands.
(function () {
  'use strict';

  const PX = 96 / 72; // CSS px per point
  const api = window.api || null;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  const FONTS = ['Arial', 'Arial Black', 'Bradley Hand ITC', 'Calibri', 'Cambria', 'Comic Sans MS', 'Constantia',
    'Courier New', 'Georgia', 'Impact', 'Segoe UI', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana'];
  const SIZES = [6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48, 54, 60, 72, 96];
  // Shape gallery: each returns an SVG path for a w × h box.
  const SHAPES = {
    rect: { name: 'Rechteck', d: (w, h) => `M0,0 L${w},0 L${w},${h} L0,${h} Z` },
    round: { name: 'Abgerundetes Rechteck', d: (w, h) => { const r = Math.min(w, h) * 0.15; return `M${r},0 L${w - r},0 Q${w},0 ${w},${r} L${w},${h - r} Q${w},${h} ${w - r},${h} L${r},${h} Q0,${h} 0,${h - r} L0,${r} Q0,0 ${r},0 Z`; } },
    ellipse: { name: 'Ellipse', d: (w, h) => `M0,${h / 2} A${w / 2},${h / 2} 0 1 0 ${w},${h / 2} A${w / 2},${h / 2} 0 1 0 0,${h / 2} Z` },
    triangle: { name: 'Dreieck', d: (w, h) => `M${w / 2},0 L${w},${h} L0,${h} Z` },
    diamond: { name: 'Raute', d: (w, h) => `M${w / 2},0 L${w},${h / 2} L${w / 2},${h} L0,${h / 2} Z` },
    star: { name: 'Stern', d: (w, h) => { let d = ''; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5; const r = i % 2 ? 0.4 : 1; d += `${i ? 'L' : 'M'}${(w / 2 + Math.cos(a) * r * w / 2).toFixed(2)},${(h / 2 + Math.sin(a) * r * h / 2 + h * 0.05).toFixed(2)} `; } return d + 'Z'; } },
    heart: { name: 'Herz', d: (w, h) => `M${w / 2},${h} C${w * 0.1},${h * 0.7} 0,${h * 0.45} 0,${h * 0.28} C0,${h * 0.05} ${w * 0.3},0 ${w / 2},${h * 0.2} C${w * 0.7},0 ${w},${h * 0.05} ${w},${h * 0.28} C${w},${h * 0.45} ${w * 0.9},${h * 0.7} ${w / 2},${h} Z` },
    arrow: { name: 'Pfeil', d: (w, h) => `M0,${h * 0.3} L${w * 0.6},${h * 0.3} L${w * 0.6},0 L${w},${h / 2} L${w * 0.6},${h} L${w * 0.6},${h * 0.7} L0,${h * 0.7} Z` },
    bubble: { name: 'Sprechblase', d: (w, h) => `M0,0 L${w},0 L${w},${h * 0.75} L${w * 0.4},${h * 0.75} L${w * 0.2},${h} L${w * 0.25},${h * 0.75} L0,${h * 0.75} Z` },
  };

  const PAGE_SIZES = { a4: [595.3, 841.9], a5: [419.5, 595.3], a6: [297.6, 419.5] };

  const state = {
    doc: null,
    page: 0,
    selected: null,
    editing: null,
    zoom: 1,
    path: null,
    name: 'Unbenannt.pbe',
    dirty: false,
    undo: [],
    redo: [],
    tool: null,
    clipboard: null,
    extra: [],
    preview: false,
    record: 0,
    systemFonts: [],
    googleFonts: [],
  };

  // ---------- document helpers ----------

  function newDoc() {
    return { format: 'pub-editor', version: 1, pages: [{ w: 595.3, h: 841.9, objects: [] }], masters: [], assets: {} };
  }

  let idCounter = 1;
  function freshId() {
    let id;
    do { id = 'n' + (idCounter++); } while (findObj(id));
    return id;
  }

  function findObj(id) {
    if (!state.doc) return null;
    for (const p of allPages()) for (const o of p.objects) if (o.id === id) return o;
    return null;
  }

  function allPages() {
    return state.doc.master ? state.doc.pages.concat([state.doc.master]) : state.doc.pages;
  }

  // While the master page is being edited it stands in for the current page.
  function curPage() {
    if (state.editMaster && state.doc.master) {
      const pg = state.doc.pages[state.page];
      state.doc.master.w = pg.w; state.doc.master.h = pg.h;
      return state.doc.master;
    }
    return state.doc.pages[state.page];
  }

  // Move inline image data into a shared asset table so undo snapshots stay small.
  function extractAssets(doc) {
    doc.assets = doc.assets || {};
    const bySrc = new Map(Object.entries(doc.assets).map(([k, v]) => [v, k]));
    let n = Object.keys(doc.assets).length + 1;
    for (const p of doc.pages.concat(doc.masters || [])) {
      for (const o of p.objects) {
        if (o.type === 'image' && o.src) {
          let key = bySrc.get(o.src);
          if (!key) { key = 'img' + (n++); doc.assets[key] = o.src; bySrc.set(o.src, key); }
          o.asset = key;
          delete o.src;
        }
      }
    }
    return doc;
  }

  function snapshot() {
    return JSON.stringify({ pages: state.doc.pages, masters: state.doc.masters, master: state.doc.master || null, guides: state.doc.guides || null });
  }

  function checkpoint() {
    state.undo.push(snapshot());
    if (state.undo.length > 100) state.undo.shift();
    state.redo = [];
    state.dirty = true;
    updateTitle();
  }

  function restore(snap) {
    const s = JSON.parse(snap);
    state.doc.pages = s.pages;
    state.doc.masters = s.masters;
    state.doc.master = s.master || undefined;
    state.doc.guides = s.guides || undefined;
    state.page = Math.min(state.page, state.doc.pages.length - 1);
    if (state.selected && !findObj(state.selected)) state.selected = null;
    state.editing = null;
    renderAll();
  }

  function undo() {
    if (state.editing) finishEditing();
    if (!state.undo.length) return;
    state.redo.push(snapshot());
    restore(state.undo.pop());
  }

  function redo() {
    if (!state.redo.length) return;
    state.undo.push(snapshot());
    restore(state.redo.pop());
  }

  // ---------- rendering ----------

  function el(tag, cls, parent) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (parent) parent.appendChild(e);
    return e;
  }

  const SVGNS = 'http://www.w3.org/2000/svg';

  function renderObj(o, assets) {
    const d = el('div', 'obj ' + o.type);
    d.dataset.id = o.id;
    placeObj(d, o);
    if (o.type === 'shape') {
      const svg = document.createElementNS(SVGNS, 'svg');
      svg.setAttribute('viewBox', `0 0 ${o.vw || 1} ${o.vh || 1}`);
      svg.setAttribute('preserveAspectRatio', 'none');
      const path = document.createElementNS(SVGNS, 'path');
      path.setAttribute('d', o.d);
      path.setAttribute('fill', o.fill || 'none');
      path.setAttribute('stroke', o.stroke || 'none');
      path.setAttribute('stroke-width', (o.strokeWidth || 0) * PX);
      path.setAttribute('vector-effect', 'non-scaling-stroke');
      const dash = dashArray(o);
      if (dash) path.setAttribute('stroke-dasharray', dash);
      if (o.opacity !== undefined && o.opacity < 1) path.setAttribute('opacity', o.opacity);
      svg.appendChild(path);
      d.appendChild(svg);
    } else if (o.type === 'image') {
      const img = el('img', null, d);
      img.src = (assets && assets[o.asset]) || o.src || '';
      img.draggable = false;
      placeImage(img, o);
    } else if (o.type === 'text') {
      if (o.fill && o.fill !== 'none') d.style.background = o.fill;
      d.style.padding = (o.pad || [3.6, 3.6, 3.6, 3.6]).map((v) => v * PX + 'px').join(' ');
      d.style.justifyContent = o.valign === 'middle' ? 'center' : o.valign === 'bottom' ? 'flex-end' : 'flex-start';
      const c = el('div', 'content', d);
      c.innerHTML = o.html || '<p><br></p>';
    }
    if (o.type !== 'shape' && o.stroke && o.stroke !== 'none' && o.strokeWidth) {
      const svg = document.createElementNS(SVGNS, 'svg');
      svg.setAttribute('class', 'border');
      const r = document.createElementNS(SVGNS, 'rect');
      const sw = o.strokeWidth * PX;
      r.setAttribute('x', sw / 2); r.setAttribute('y', sw / 2);
      r.setAttribute('width', `calc(100% - ${sw}px)`); r.setAttribute('height', `calc(100% - ${sw}px)`);
      r.style.width = `calc(100% - ${sw}px)`; r.style.height = `calc(100% - ${sw}px)`;
      r.setAttribute('fill', 'none'); r.setAttribute('stroke', o.stroke); r.setAttribute('stroke-width', sw);
      const dash = dashArray(o);
      if (dash) r.setAttribute('stroke-dasharray', dash);
      svg.appendChild(r);
      d.appendChild(svg);
    }
    return d;
  }

  function dashArray(o) {
    const w = (o.strokeWidth || 1) * PX;
    if (o.dash === 'dash') return `${w * 4} ${w * 2}`;
    if (o.dash === 'dot') return `${w} ${w * 1.5}`;
    if (o.dash === 'dashdot') return `${w * 4} ${w * 1.5} ${w} ${w * 1.5}`;
    return '';
  }

  function placeObj(d, o) {
    d.style.left = o.x * PX + 'px';
    d.style.top = o.y * PX + 'px';
    d.style.width = Math.max(o.w, 0.5) * PX + 'px';
    d.style.height = Math.max(o.h, 0.5) * PX + 'px';
    const a = objAngle(o);
    d.style.transform = a ? `rotate(${a}deg)` : '';
  }

  function objAngle(o) {
    return ((o.angle || 0) + (o.type !== 'image' ? (o.rot || 0) : 0)) % 360;
  }

  function placeImage(img, o) {
    const rot = o.rot || 0;
    const c = o.crop;
    if (c && !rot) {
      const fw = 1 - c.l - c.r, fh = 1 - c.t - c.b;
      img.style.width = o.w / fw * PX + 'px';
      img.style.height = o.h / fh * PX + 'px';
      img.style.left = -c.l * o.w / fw * PX + 'px';
      img.style.top = -c.t * o.h / fh * PX + 'px';
      img.style.transform = '';
      img.parentElement && (img.parentElement.style.overflow = 'hidden');
      return;
    }
    if (rot === 90 || rot === 270) {
      img.style.width = o.h * PX + 'px';
      img.style.height = o.w * PX + 'px';
      img.style.left = (o.w - o.h) / 2 * PX + 'px';
      img.style.top = (o.h - o.w) / 2 * PX + 'px';
    } else {
      img.style.width = '100%'; img.style.height = '100%'; img.style.left = '0'; img.style.top = '0';
    }
    img.style.transform = rot ? `rotate(${rot}deg)` : '';
  }

  function renderPage(page, zoom, interactive) {
    const p = el('div', 'page' + (interactive ? ' interactive' : ''));
    p.style.width = page.w * PX * zoom + 'px';
    p.style.height = page.h * PX * zoom + 'px';
    const inner = el('div', 'inner', p);
    inner.style.transform = `scale(${zoom})`;
    if (interactive) {
      const g = el('div', 'guides', inner);
      const m = 36;
      Object.assign(g.style, { left: m * PX + 'px', top: m * PX + 'px', width: (page.w - 2 * m) * PX + 'px', height: (page.h - 2 * m) * PX + 'px' });
    }
    if (interactive && state.doc.guides) {
      for (const [axis, list] of Object.entries(state.doc.guides)) {
        list.forEach((v, i) => {
          const gl = el('div', 'ruler-guide ' + axis, p);
          gl.dataset.axis = axis; gl.dataset.index = i;
          if (axis === 'x') gl.style.left = v * PX * zoom + 'px'; else gl.style.top = v * PX * zoom + 'px';
        });
      }
    }
    const master = state.doc.master;
    if (master && page !== master && !page.noMaster) {
      for (const o of master.objects) {
        const d = renderObj(o, state.doc.assets);
        d.classList.add('from-master');
        inner.appendChild(d);
      }
    }
    for (const o of page.objects) inner.appendChild(renderObj(o, state.doc.assets));
    return p;
  }

  // Lay out tab characters so that text lines up at the paragraph's tab stops.
  function layoutTabs(root) {
    for (const p of $$('p', root)) {
      const tabs = $$('.tab', p);
      if (!tabs.length) continue;
      p.style.position = 'relative';
      const stops = (p.dataset.tabs || '').split(' ').filter(Boolean).map((v) => parseFloat(v) * PX);
      for (const t of tabs) t.style.width = '0px';
      const base = p.getBoundingClientRect().left;
      const scale = p.getBoundingClientRect().width / (p.offsetWidth || 1) || 1;
      for (const t of tabs) {
        const pos = (t.getBoundingClientRect().left - base) / scale;
        let stop = stops.find((s) => s > pos + 1);
        if (stop === undefined) {
          const step = 36 * PX;
          stop = (Math.floor((pos + 1) / step) + 1) * step;
        }
        t.style.width = Math.max(stop - pos, 1) + 'px';
        // A tab that pushes the following text onto the next line collapses,
        // which matches how the original program treats a tab past the edge.
        const next = nextTextPos(t);
        if (next && next.top >= t.getBoundingClientRect().bottom - 1) t.style.width = '0px';
      }
    }
  }

  // Screen box of the first visible character after node (null if none).
  function nextTextPos(node) {
    const w = document.createTreeWalker(node.closest('p'), NodeFilter.SHOW_TEXT);
    w.currentNode = node.lastChild || node;
    let tn;
    while ((tn = w.nextNode())) {
      if (node.contains(tn) || !tn.data.length) continue;
      const r = document.createRange();
      r.setStart(tn, 0); r.setEnd(tn, 1);
      const rect = r.getClientRects()[0];
      if (rect) return rect;
    }
    return null;
  }

  // ---------- mail merge ----------

  function mergeRows() {
    const m = state.doc && state.doc.merge;
    return m && m.rows ? m.rows : [];
  }

  // Field names in document order (first occurrence).
  function docFields() {
    const names = [];
    for (const p of allPages()) for (const o of p.objects) {
      if (o.type !== 'text') continue;
      for (const m of (o.html || '').matchAll(/data-field="([^"]*)"/g)) {
        const n = m[1].replace(/&quot;/g, '"');
        if (!names.includes(n) && !n.startsWith('#')) names.push(n);
      }
    }
    return names;
  }

  function fillFields(root, record) {
    for (const f of $$('.field', root)) {
      const name = f.dataset.field;
      if (name.startsWith('#')) { if (!record) f.textContent = name === '#Seite' ? '#' : '##'; continue; }
      f.textContent = record ? (record[name] ?? '') : `«${name}»`;
    }
  }

  function fillPageNumbers(root, n, total) {
    for (const f of $$('.field[data-field="#Seite"]', root)) f.textContent = String(n);
    for (const f of $$('.field[data-field="#Seiten"]', root)) f.textContent = String(total);
  }

  function placeholderHtml(c) {
    const clone = c.cloneNode(true);
    fillFields(clone, null);
    return clone.innerHTML;
  }

  function previewRecord() {
    const rows = mergeRows();
    return state.preview && rows.length ? rows[Math.min(state.record, rows.length - 1)] : null;
  }

  function updateMergeUi() {
    const m = state.doc && state.doc.merge;
    const rows = mergeRows();
    $('#merge-source').textContent = m ? `${m.name} (${rows.length} Datensätze)` : 'Keine Datenquelle';
    $('#merge-record').textContent = rows.length ? `${Math.min(state.record, rows.length - 1) + 1} / ${rows.length}` : '–';
    $('#merge-preview-btn').classList.toggle('on', state.preview);
    document.body.classList.toggle('merge-preview', state.preview);
    const sel = $('#merge-field');
    const cols = new Set([...(m ? m.columns : []), ...(state.doc ? docFields() : [])]);
    sel.innerHTML = '<option value="">Feld einfügen …</option>';
    for (const c of cols) sel.add(new Option(c, c));
  }

  function renderCanvas() {
    const canvas = $('#canvas');
    canvas.innerHTML = '';
    if (!state.doc) return;
    const page = curPage();
    const p = renderPage(page, state.zoom, true);
    p.id = 'current-page';
    canvas.appendChild(p);
    const sel = el('div', null, p); sel.id = 'selection'; sel.hidden = true;
    for (const h of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) { const hd = el('div', 'h', sel); hd.dataset.h = h; }
    el('div', 'rot', sel).title = 'Drehen (Umschalt: in 15°-Schritten)';
    el('div', 'snap-line x', p).hidden = true;
    el('div', 'snap-line y', p).hidden = true;
    fillFields(p, previewRecord());
    if (!state.editMaster) fillPageNumbers(p, state.page + 1, state.doc.pages.length);
    document.body.classList.toggle('editing-master', !!state.editMaster);
    $('#master-btn').classList.toggle('on', !!state.editMaster);
    layoutTabs(p);
    updateSelection();
    updateMergeUi();
    requestAnimationFrame(drawRulers);
    $('#status-page').textContent = `Seite ${state.page + 1} von ${state.doc.pages.length}`;
  }

  let thumbTimer = null;
  function renderThumbs(now) {
    clearTimeout(thumbTimer);
    const run = () => {
      const box = $('#thumbs');
      box.innerHTML = '';
      state.doc.pages.forEach((page, i) => {
        const t = el('div', 'thumb' + (i === state.page ? ' active' : ''), box);
        const frame = el('div', 'frame', t);
        const scale = 110 / (page.w * PX);
        const mini = el('div', 'mini', frame);
        mini.style.width = page.w * PX * scale + 'px';
        mini.style.height = page.h * PX * scale + 'px';
        const rp = renderPage(page, scale, false);
        fillFields(rp, previewRecord());
        fillPageNumbers(rp, i + 1, state.doc.pages.length);
        mini.appendChild(rp);
        el('div', null, t).textContent = i + 1;
        t.addEventListener('click', () => gotoPage(i));
        layoutTabs(mini);
      });
    };
    if (now) run(); else thumbTimer = setTimeout(run, 250);
  }

  function renderAll() {
    renderCanvas();
    renderThumbs(true);
    updateTitle();
  }

  function objEl(id) { return $(`#current-page .obj[data-id="${id}"]`); }

  function updateSelection() {
    const sel = $('#selection');
    if (!sel) return;
    const objs = selObjs();
    if (!objs.length) { sel.hidden = true; $('#status-pos').textContent = ''; updateRibbonState(); return; }
    const o = objs.length === 1 ? objs[0] : bboxOf(objs);
    const z = state.zoom * PX;
    sel.hidden = false;
    sel.classList.toggle('editing', state.editing === objs[0].id);
    sel.classList.toggle('multi', objs.length > 1);
    Object.assign(sel.style, { left: o.x * z + 'px', top: o.y * z + 'px', width: Math.max(o.w, 0.5) * z + 'px', height: Math.max(o.h, 0.5) * z + 'px' });
    const a = objs.length === 1 ? objAngle(o) : 0;
    sel.style.transform = a ? `rotate(${a}deg)` : '';
    const pos = { nw: [0, 0], n: [50, 0], ne: [100, 0], e: [100, 50], se: [100, 100], s: [50, 100], sw: [0, 100], w: [0, 50] };
    for (const h of $$('.h', sel)) { const [x, y] = pos[h.dataset.h]; h.style.left = x + '%'; h.style.top = y + '%'; }
    $('#status-pos').textContent = `${(o.x / 72 * 2.54).toFixed(2)} × ${(o.y / 72 * 2.54).toFixed(2)} cm   ${(o.w / 72 * 2.54).toFixed(2)} × ${(o.h / 72 * 2.54).toFixed(2)} cm` + (objs.length > 1 ? `   (${objs.length} Objekte)` : '');
    updateRibbonState();
    drawRulers();
  }

  function updateTitle() {
    const t = `${state.dirty ? '• ' : ''}${state.name} – Publitor`;
    $('#doc-title').textContent = t;
    document.title = t;
    if (api) api.setTitle(t);
  }

  function setZoom(z) {
    state.zoom = Math.max(0.2, Math.min(4, z));
    $('#zoom').value = Math.round(state.zoom * 100);
    $('#zoom-label').textContent = Math.round(state.zoom * 100) + ' %';
    if (state.editing) finishEditing();
    renderCanvas();
  }

  function zoomToPage() {
    const wrap = $('#canvas-wrap');
    const pg = curPage();
    setZoom(Math.min((wrap.clientWidth - 60) / (pg.w * PX), (wrap.clientHeight - 60) / (pg.h * PX)));
  }

  function zoomToWidth() {
    const wrap = $('#canvas-wrap');
    setZoom((wrap.clientWidth - 80) / (curPage().w * PX));
  }

  function gotoPage(i) {
    if (state.editing) finishEditing();
    state.page = i;
    state.selected = null;
    renderCanvas();
    $$('.thumb').forEach((t, j) => t.classList.toggle('active', j === i));
  }

  // ---------- loading and saving ----------

  function newDocId() { return 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  function clearRecovery() {
    if (api && state.docId) api.recoveryClear(state.docId).catch(() => {});
  }

  async function autoSave() {
    if (!api || !state.doc || !state.dirty || state.autoSaving) return;
    state.autoSaving = true;
    try {
      if (state.editing) {
        // keep the box in edit mode; save its current text into the copy
        const o = findObj(state.editing), d = objEl(state.editing);
        if (o && d) o.html = placeholderHtml($('.content', d));
      }
      await api.recoveryWrite(state.docId, { name: state.name, path: state.path }, JSON.stringify(state.doc));
    } catch (_) { /* best effort */ }
    state.autoSaving = false;
  }

  async function offerRecovery() {
    if (!api) return;
    const list = await api.recoveryList().catch(() => []);
    for (const m of list) {
      const when = new Date(m.time).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
      const r = await dialog('Nicht gespeicherte Arbeit gefunden',
        `<p>„${escHtml(m.name || 'Unbenannt')}“ wurde zuletzt am ${when} automatisch gesichert, aber nicht gespeichert.</p><p>Möchten Sie diesen Stand wiederherstellen?</p>`,
        ['Wiederherstellen', 'Verwerfen', 'Später']);
      if (r === 2) return;
      if (r === 1) { await api.recoveryClear(m.id); continue; }
      const text = await api.recoveryLoad(m.id);
      loadDoc(JSON.parse(text), m.name, m.path || null);
      state.docId = m.id; // keep the copy until the user saves
      state.dirty = true;
      updateTitle();
      status('Wiederhergestellt. Bitte speichern.');
      return;
    }
  }

  function loadDoc(doc, name, path) {
    clearRecovery();
    state.docId = newDocId();
    state.doc = extractAssets(doc);
    state.page = 0;
    state.selected = null;
    state.editing = null;
    state.undo = [];
    state.redo = [];
    state.dirty = false;
    state.editMaster = false;
    state.name = name || 'Unbenannt.pbe';
    state.path = path || null;
    collectFonts();
    renderAll();
    requestAnimationFrame(zoomToPage);
  }

  function loadResult(r) {
    if (!r) return;
    if (r.kind === 'pub') {
      const doc = PubImporter.convert(r.events, r.name);
      loadDoc(doc, r.name.replace(/\.pub$/i, '.pbe'), null);
      status(`${r.name} wurde importiert.`);
    } else {
      loadDoc(r.doc, r.name, r.path);
    }
  }

  async function openFile() {
    hideBackstage();
    if (!(await confirmUnsaved())) return;
    if (api) {
      try { loadResult(await api.openFile()); } catch (e) { status('Öffnen fehlgeschlagen: ' + e.message); }
    } else {
      $('#file-input').click();
    }
  }

  function serialize() {
    if (state.editing) finishEditing();
    return JSON.stringify(state.doc);
  }

  async function save(asNew) {
    hideBackstage();
    const data = serialize();
    if (api) {
      const r = await api.saveFile(data, asNew ? null : state.path);
      if (!r) return false;
      state.path = r.path; state.name = r.name;
    } else {
      const a = el('a');
      a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
      a.download = state.name;
      a.click();
    }
    state.dirty = false;
    clearRecovery();
    updateTitle();
    status('Gespeichert.');
    return true;
  }

  // Ask before throwing away unsaved changes. Resolves true when it is ok to continue.
  async function confirmUnsaved() {
    if (state.editing) finishEditing();
    if (!state.dirty) return true;
    let choice;
    if (api) choice = await api.askSave(state.name);
    else choice = await dialog('Änderungen speichern?', `<p>Möchten Sie die Änderungen an „${escHtml(state.name)}“ speichern?</p>`,
      ['Speichern', 'Nicht speichern', 'Abbrechen']);
    if (choice === 0) return save(false);
    if (choice === 1) clearRecovery();
    return choice === 1;
  }

  // merge: print the whole document once per data record.
  // opts: { merge, pages: 'all'|'current'|[from,to], nup: { sheet: [w,h] pt, fill, gap, marks } }
  function preparePrint(merge, opts = {}) {
    if (state.editing) finishEditing();
    const root = $('#print-root');
    root.innerHTML = '';
    const records = merge ? mergeRows() : [previewRecord()];
    const total = state.doc.pages.length;
    let idx = state.doc.pages.map((_p, i) => i);
    if (opts.pages === 'current') idx = [state.page];
    else if (Array.isArray(opts.pages)) idx = idx.filter((i) => i >= opts.pages[0] - 1 && i <= opts.pages[1] - 1);
    const rendered = [];
    for (const rec of records) {
      for (const i of idx) {
        const page = state.doc.pages[i];
        const pg = renderPage(page, 1, false);
        fillFields(pg, rec);
        fillPageNumbers(pg, i + 1, total);
        rendered.push({ el: pg, w: page.w, h: page.h });
      }
    }
    let first = state.doc.pages[idx[0] || 0];
    if (opts.nup && rendered.length) {
      first = impose(root, rendered, opts.nup);
    } else {
      for (const r of rendered) root.appendChild(r.el);
    }
    let st = $('#page-size-style');
    if (!st) { st = el('style', null, document.head); st.id = 'page-size-style'; }
    st.textContent = `@page { size: ${first.w}pt ${first.h}pt; margin: 0; }`;
    root.style.display = 'block';
    layoutTabs(root);
    root.style.display = '';
    return first;
  }

  // How many w × h items fit on a sheet (both orientations are tried).
  function nupLayout(w, h, sheet, gap) {
    const margin = 14; // ~5 mm printer margin
    let best = null;
    for (const [W, H] of [[sheet[0], sheet[1]], [sheet[1], sheet[0]]]) {
      const cols = Math.max(1, Math.floor((W - 2 * margin + gap) / (w + gap)));
      const rows = Math.max(1, Math.floor((H - 2 * margin + gap) / (h + gap)));
      if (!best || cols * rows > best.cols * best.rows) best = { W, H, cols, rows };
    }
    return best;
  }

  // Put several pages on each printed sheet, optionally with crop marks.
  function impose(root, items, nup) {
    const { w, h } = items[0];
    const gap = nup.gap || 0;
    const L = nupLayout(w, h, nup.sheet, gap);
    const per = L.cols * L.rows;
    const gridW = L.cols * w + (L.cols - 1) * gap, gridH = L.rows * h + (L.rows - 1) * gap;
    const ox = (L.W - gridW) / 2, oy = (L.H - gridH) / 2;
    let list = items;
    if (nup.fill) list = items.flatMap((it) => Array.from({ length: per }, (_x, k) => (k === 0 ? it : { ...it, el: it.el.cloneNode(true) })));
    for (let s = 0; s < list.length; s += per) {
      const sheet = el('div', 'page sheet', root);
      sheet.style.width = L.W * PX + 'px';
      sheet.style.height = L.H * PX + 'px';
      list.slice(s, s + per).forEach((it, k) => {
        const c = k % L.cols, r = Math.floor(k / L.cols);
        it.el.style.position = 'absolute';
        it.el.style.left = (ox + c * (w + gap)) * PX + 'px';
        it.el.style.top = (oy + r * (h + gap)) * PX + 'px';
        it.el.style.breakAfter = 'auto';
        sheet.appendChild(it.el);
      });
      if (nup.marks) {
        const len = 14, off = 3;
        const xs = [], ys = [];
        for (let c = 0; c < L.cols; c++) xs.push(ox + c * (w + gap), ox + c * (w + gap) + w);
        for (let r = 0; r < L.rows; r++) ys.push(oy + r * (h + gap), oy + r * (h + gap) + h);
        const mark = (x, y, mw, mh) => { const m = el('div', 'crop-mark', sheet); Object.assign(m.style, { left: x * PX + 'px', top: y * PX + 'px', width: mw * PX + 'px', height: mh * PX + 'px' }); };
        for (const x of new Set(xs)) { mark(x, oy - off - len, 0, len); mark(x, oy + gridH + off, 0, len); }
        for (const y of new Set(ys)) { mark(ox - off - len, y, len, 0); mark(ox + gridW + off, y, len, 0); }
      }
    }
    return { w: L.W, h: L.H };
  }

  const SHEETS = { A4: [595.3, 841.9], A3: [841.9, 1190.6], A5: [419.5, 595.3] };

  // Print / PDF dialog with page range, mail merge and several-per-sheet options.
  async function outputDialog(kind, merge) {
    hideBackstage();
    if (state.editing) finishEditing();
    const rows = mergeRows();
    const pg = state.doc.pages[0];
    const small = pg.w < 400 && pg.h < 560;
    const lay = nupLayout(pg.w, pg.h, SHEETS.A4, 0);
    const r = await dialog(kind === 'pdf' ? 'Als PDF speichern' : 'Drucken', `
      <label>Seiten <select id="o-pages"><option value="all">alle (${state.doc.pages.length})</option><option value="current">aktuelle Seite</option><option value="range">von – bis</option></select></label>
      <label id="o-range-row" style="display:none">von <input id="o-from" type="number" min="1" value="1" style="width:60px"> bis <input id="o-to" type="number" min="1" value="${state.doc.pages.length}" style="width:60px"></label>
      <label>Seriendruck <select id="o-merge"${rows.length ? '' : ' disabled'}><option value="0">nein</option><option value="1"${merge ? ' selected' : ''}>ja, ${rows.length} Datensätze</option></select></label>
      <label>Mehrere pro Blatt <select id="o-nup"><option value="0">nein</option><option value="1"${small ? ' selected' : ''}>ja</option></select></label>
      <div id="o-nup-opts">
        <label>Blattgröße <select id="o-sheet"><option>A4</option><option>A3</option><option>A5</option></select></label>
        <label>Jede Seite <select id="o-fill"><option value="0">einmal</option><option value="1">Blatt füllen (Kopien)</option></select></label>
        <label>Abstand (mm) <input id="o-gap" type="number" min="0" step="0.5" value="0"></label>
        <label>Schnittmarken <input id="o-marks" type="checkbox" checked style="width:auto"></label>
        <div class="hint" id="o-info"></div>
      </div>`, [kind === 'pdf' ? 'Speichern' : 'Drucken', 'Abbrechen'], (b) => {
      const upd = () => {
        $('#o-range-row').style.display = $('#o-pages').value === 'range' ? '' : 'none';
        $('#o-nup-opts').style.display = $('#o-nup').value === '1' ? '' : 'none';
        const L = nupLayout(pg.w, pg.h, SHEETS[$('#o-sheet').value], +$('#o-gap').value / 25.4 * 72);
        $('#o-info').textContent = `${L.cols * L.rows} pro Blatt (${L.cols} × ${L.rows}), Blatt ${L.W > L.H ? 'quer' : 'hoch'}`;
      };
      b.addEventListener('change', upd); b.addEventListener('input', upd); upd();
    });
    void lay;
    if (r !== 0) return null;
    const pv = $('#o-pages').value;
    return {
      merge: $('#o-merge').value === '1' && rows.length > 0,
      pages: pv === 'range' ? [+$('#o-from').value, +$('#o-to').value] : pv,
      nup: $('#o-nup').value === '1' ? { sheet: SHEETS[$('#o-sheet').value], fill: $('#o-fill').value === '1', gap: +$('#o-gap').value / 25.4 * 72, marks: $('#o-marks').checked } : null,
    };
  }

  // #print-root is hidden on screen, so fonts used only there are not loaded
  // yet. Load them before printing, or the PDF would miss them (font-display:
  // block even hides the text while a font loads).
  async function loadPrintFonts() {
    if (!document.fonts) return;
    const root = $('#print-root');
    if (!root) return;
    const want = new Set();
    for (const e of root.querySelectorAll('*')) {
      if (!e.firstChild || e.firstChild.nodeType !== 3) continue;
      const cs = getComputedStyle(e);
      want.add(`${cs.fontStyle} ${cs.fontWeight} 16px ${cs.fontFamily}`);
    }
    const sample = root.textContent.slice(0, 2000) || 'a';
    await Promise.race([
      Promise.all([...want].map((f) => document.fonts.load(f, sample).catch(() => null))).then(() => document.fonts.ready),
      new Promise((r) => setTimeout(r, 10000)),
    ]);
  }

  async function exportPdf(merge) {
    hideBackstage();
    if (merge === true && !mergeRows().length) { status('Bitte zuerst eine Datenquelle oder Nummerierung festlegen.'); return; }
    const o = await outputDialog('pdf', merge === true);
    if (!o) return;
    const first = preparePrint(o.merge, o);
    await loadPrintFonts();
    if (api) {
      const out = await api.exportPdf({ suggestedName: state.name.replace(/\.pbe$/i, '') + '.pdf', widthIn: first.w / 72, heightIn: first.h / 72 });
      if (out) status('PDF gespeichert: ' + out);
    } else {
      window.print();
    }
  }

  async function print(merge) {
    hideBackstage();
    if (merge === true && !mergeRows().length) { status('Bitte zuerst eine Datenquelle oder Nummerierung festlegen.'); return; }
    const o = await outputDialog('print', merge === true);
    if (!o) return;
    preparePrint(o.merge, o);
    await loadPrintFonts();
    if (api) await api.print(); else window.print();
  }

  // ---------- selection and mouse interaction ----------

  function toPagePt(ev) {
    const r = $('#current-page').getBoundingClientRect();
    return { x: (ev.clientX - r.left) / (state.zoom * PX), y: (ev.clientY - r.top) / (state.zoom * PX) };
  }

  function select(id) {
    if (state.editing && state.editing !== id) finishEditing();
    state.selected = id;
    state.extra = [];
    updateSelection();
  }

  function selObjs() {
    if (!state.doc) return [];
    const page = curPage().objects;
    return [state.selected, ...state.extra].filter(Boolean).map(findObj).filter((o) => o && page.includes(o));
  }

  function setSelection(ids) {
    if (state.editing) finishEditing();
    state.selected = ids[0] || null;
    state.extra = ids.slice(1);
    updateSelection();
  }

  function toggleSelect(id) {
    const ids = selObjs().map((o) => o.id);
    const i = ids.indexOf(id);
    if (i >= 0) ids.splice(i, 1); else ids.push(id);
    setSelection(ids);
  }

  function bboxOf(objs) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const o of objs) {
      x0 = Math.min(x0, o.x); y0 = Math.min(y0, o.y);
      x1 = Math.max(x1, o.x + o.w); y1 = Math.max(y1, o.y + o.h);
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  // ---------- snapping ----------

  function snapTargets(exclude) {
    const pg = curPage();
    const xs = [0, pg.w / 2, pg.w, 36, pg.w - 36];
    const ys = [0, pg.h / 2, pg.h, 36, pg.h - 36];
    const g = state.doc.guides || {};
    xs.push(...(g.x || [])); ys.push(...(g.y || []));
    for (const o of pg.objects) {
      if (exclude.includes(o)) continue;
      xs.push(o.x, o.x + o.w / 2, o.x + o.w);
      ys.push(o.y, o.y + o.h / 2, o.y + o.h);
    }
    return { xs, ys };
  }

  // Best snap offset for any of the given positions (null if none is close).
  function snapAxis(positions, targets) {
    const th = 5 / (state.zoom * PX);
    let best = null;
    for (const p of positions) for (const t of targets) {
      const d = t - p;
      if (Math.abs(d) <= th && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, at: t };
    }
    return best;
  }

  function showSnap(sx, sy) {
    const z = state.zoom * PX;
    const lx = $('#current-page .snap-line.x'), ly = $('#current-page .snap-line.y');
    if (lx) { lx.hidden = !sx; if (sx) lx.style.left = sx.at * z + 'px'; }
    if (ly) { ly.hidden = !sy; if (sy) ly.style.top = sy.at * z + 'px'; }
  }

  function startEditing(o, ev) {
    const d = objEl(o.id);
    if (!d) return;
    state.selected = o.id;
    state.editing = o.id;
    state.editStart = o.html;
    state.editSnap = snapshot();
    d.classList.add('editing');
    const c = $('.content', d);
    c.contentEditable = 'true';
    c.focus();
    document.execCommand('styleWithCSS', false, true);
    if (ev && document.caretRangeFromPoint) {
      const r = document.caretRangeFromPoint(ev.clientX, ev.clientY);
      if (r && c.contains(r.startContainer)) {
        const s = getSelection(); s.removeAllRanges(); s.addRange(r);
      }
    }
    updateSelection();
  }

  function finishEditing() {
    const id = state.editing;
    if (!id) return;
    const o = findObj(id);
    const d = objEl(id);
    state.editing = null;
    if (o && d) {
      const c = $('.content', d);
      c.contentEditable = 'false';
      d.classList.remove('editing');
      const html = placeholderHtml(c);
      if (html !== state.editStart) {
        state.undo.push(state.editSnap);
        state.redo = [];
        o.html = html;
        state.dirty = true;
        updateTitle();
        renderThumbs();
      }
    }
    getSelection().removeAllRanges();
    updateSelection();
  }

  let drag = null;

  function onMouseDown(ev) {
    if (ev.button !== 0) return;
    const page = ev.target.closest('#current-page');
    const handle = ev.target.closest('#selection .h');
    const rotHandle = ev.target.closest('#selection .rot');
    const guide = ev.target.closest('.ruler-guide');
    const objDiv = ev.target.closest('#current-page .obj');
    if (!page) {
      if (ev.target.closest('#canvas-wrap')) { finishEditing(); select(null); }
      return;
    }
    const pt = toPagePt(ev);
    if (state.tool) {
      ev.preventDefault();
      finishEditing();
      drag = { mode: 'create', start: pt, tool: state.tool };
      const rb = el('div', null, page); rb.id = 'rubber';
      return;
    }
    if (guide) {
      ev.preventDefault();
      drag = { mode: 'guide', axis: guide.dataset.axis, index: +guide.dataset.index, moved: false };
      return;
    }
    if (rotHandle) {
      ev.preventDefault();
      const o = findObj(state.selected);
      drag = { mode: 'rotate', o, orig: { angle: o.angle || 0 }, moved: false };
      return;
    }
    if (handle) {
      ev.preventDefault();
      const o = findObj(state.selected);
      drag = { mode: 'resize', h: handle.dataset.h, start: pt, orig: { ...o }, o, moved: false };
      return;
    }
    if (objDiv) {
      const o = findObj(objDiv.dataset.id);
      if (state.editing === o.id) return; // let the caret move
      ev.preventDefault();
      if (ev.shiftKey || ev.ctrlKey || ev.metaKey) { toggleSelect(o.id); return; }
      if (!selObjs().includes(o)) select(o.id);
      const objs = selObjs();
      drag = { mode: 'move', start: pt, objs, origs: objs.map((x) => ({ x: x.x, y: x.y })), moved: false };
      return;
    }
    finishEditing();
    select(null);
    ev.preventDefault();
    drag = { mode: 'marquee', start: pt };
    const rb = el('div', null, page); rb.id = 'rubber';
  }

  function onMouseMove(ev) {
    if (!drag) return;
    const pt = toPagePt(ev);
    const st = drag.start || pt;
    let dx = pt.x - st.x, dy = pt.y - st.y;
    if (drag.mode === 'guide') {
      if (!drag.moved) { checkpoint(); drag.moved = true; }
      const v = drag.axis === 'x' ? pt.x : pt.y;
      state.doc.guides[drag.axis][drag.index] = v;
      const gl = $(`#current-page .ruler-guide[data-axis="${drag.axis}"][data-index="${drag.index}"]`);
      if (gl) { if (drag.axis === 'x') gl.style.left = v * state.zoom * PX + 'px'; else gl.style.top = v * state.zoom * PX + 'px'; }
      $('#status-pos').textContent = `Hilfslinie ${(v / 72 * 2.54).toFixed(2)} cm`;
      return;
    }
    if (drag.mode === 'rotate') {
      const o = drag.o;
      const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
      let a = Math.atan2(pt.y - cy, pt.x - cx) * 180 / Math.PI + 90 - (o.type !== 'image' ? (o.rot || 0) : 0);
      a = ((a % 360) + 360) % 360;
      if (ev.shiftKey) a = Math.round(a / 15) * 15;
      else for (const t of [0, 90, 180, 270, 360]) if (Math.abs(a - t) < 3) a = t;
      if (!drag.moved) { checkpoint(); drag.moved = true; }
      o.angle = a % 360;
      placeObj(objEl(o.id), o);
      updateSelection();
      $('#status-pos').textContent = `Drehung ${Math.round(o.angle)}°`;
      return;
    }
    if (drag.mode === 'create' || drag.mode === 'marquee') {
      const z = state.zoom * PX;
      const rb = $('#rubber');
      Object.assign(rb.style, {
        left: Math.min(pt.x, drag.start.x) * z + 'px', top: Math.min(pt.y, drag.start.y) * z + 'px',
        width: Math.abs(dx) * z + 'px', height: Math.abs(dy) * z + 'px',
      });
      return;
    }
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 1.5 / state.zoom) return;
    if (!drag.moved) { checkpoint(); drag.moved = true; }
    const snapOn = !ev.altKey;
    if (drag.mode === 'move') {
      const objs = drag.objs;
      if (snapOn) {
        const moved = objs.map((o, i) => ({ x: drag.origs[i].x + dx, y: drag.origs[i].y + dy, w: o.w, h: o.h }));
        const b = bboxOf(moved);
        const t = snapTargets(objs);
        const sx = snapAxis([b.x, b.x + b.w / 2, b.x + b.w], t.xs);
        const sy = snapAxis([b.y, b.y + b.h / 2, b.y + b.h], t.ys);
        if (sx) dx += sx.d;
        if (sy) dy += sy.d;
        showSnap(sx, sy);
      }
      objs.forEach((o, i) => {
        o.x = drag.origs[i].x + dx; o.y = drag.origs[i].y + dy;
        placeObj(objEl(o.id), o);
      });
      updateSelection();
      return;
    }
    const o = drag.o;
    {
      const g = drag.orig, h = drag.h;
      const ang = objAngle(g) * Math.PI / 180;
      if (ang) { // drag in the object's own (rotated) frame
        const c = Math.cos(-ang), s2 = Math.sin(-ang);
        [dx, dy] = [dx * c - dy * s2, dx * s2 + dy * c];
      }
      let x0 = g.x, y0 = g.y, x1 = g.x + g.w, y1 = g.y + g.h;
      if (h.includes('w')) x0 += dx;
      if (h.includes('e')) x1 += dx;
      if (h.includes('n')) y0 += dy;
      if (h.includes('s')) y1 += dy;
      if (snapOn && !ang) {
        const t = snapTargets([o]);
        const sx = snapAxis([h.includes('w') ? x0 : h.includes('e') ? x1 : NaN], t.xs);
        const sy = snapAxis([h.includes('n') ? y0 : h.includes('s') ? y1 : NaN], t.ys);
        if (sx) { if (h.includes('w')) x0 += sx.d; else x1 += sx.d; }
        if (sy) { if (h.includes('n')) y0 += sy.d; else y1 += sy.d; }
        showSnap(sx, sy);
      }
      if (ev.shiftKey && h.length === 2 && g.w && g.h) {
        const ratio = g.w / g.h;
        const w = Math.abs(x1 - x0), hh = Math.abs(y1 - y0);
        if (w / ratio > hh) { const nh = w / ratio; if (h.includes('n')) y0 = y1 - nh; else y1 = y0 + nh; }
        else { const nw = hh * ratio; if (h.includes('w')) x0 = x1 - nw; else x1 = x0 + nw; }
      }
      o.x = Math.min(x0, x1); o.y = Math.min(y0, y1); o.w = Math.abs(x1 - x0); o.h = Math.abs(y1 - y0);
    }
    const d = objEl(o.id);
    placeObj(d, o);
    if (o.type === 'image') placeImage($('img', d), o);
    if (o.type === 'text' && drag.mode === 'resize') layoutTabs(d);
    updateSelection();
  }

  function onMouseUp(ev) {
    if (!drag) return;
    const dd = drag;
    drag = null;
    showSnap(null, null);
    if (dd.mode === 'guide') {
      const pg = curPage();
      const v = state.doc.guides[dd.axis][dd.index];
      if (v < 0 || v > (dd.axis === 'x' ? pg.w : pg.h)) state.doc.guides[dd.axis].splice(dd.index, 1);
      renderCanvas();
      return;
    }
    if (dd.mode === 'marquee') {
      const rb = $('#rubber'); if (rb) rb.remove();
      const pt = toPagePt(ev);
      const x0 = Math.min(pt.x, dd.start.x), y0 = Math.min(pt.y, dd.start.y);
      const x1 = Math.max(pt.x, dd.start.x), y1 = Math.max(pt.y, dd.start.y);
      if (x1 - x0 < 2 && y1 - y0 < 2) return;
      const ids = curPage().objects.filter((o) => o.x >= x0 && o.y >= y0 && o.x + o.w <= x1 && o.y + o.h <= y1).map((o) => o.id);
      setSelection(ids);
      return;
    }
    if (dd.mode === 'create') {
      const rb = $('#rubber'); if (rb) rb.remove();
      const pt = toPagePt(ev);
      let x = Math.min(pt.x, dd.start.x), y = Math.min(pt.y, dd.start.y);
      let w = Math.abs(pt.x - dd.start.x), h = Math.abs(pt.y - dd.start.y);
      if (dd.tool !== 'line' && (w < 4 || h < 4)) { w = dd.tool === 'text' ? 180 : 100; h = dd.tool === 'text' ? 40 : 100; }
      checkpoint();
      let o;
      if (dd.tool === 'text') {
        o = { id: freshId(), type: 'text', x, y, w, h, pad: [3.6, 3.6, 3.6, 3.6], valign: 'top', html: `<p><span style="font-family:'Calibri';font-size:11pt;color:#000000"><br></span></p>` };
      } else if (dd.tool === 'line') {
        const x0 = dd.start.x - x, y0 = dd.start.y - y, x1 = pt.x - x, y1 = pt.y - y;
        o = { id: freshId(), type: 'shape', x, y, w: Math.max(w, 0.5), h: Math.max(h, 0.5), vw: Math.max(w, 0.5), vh: Math.max(h, 0.5), d: `M${x0},${y0} L${x1},${y1}`, fill: 'none', stroke: '#000000', strokeWidth: 1 };
      } else if (SHAPES[dd.tool]) {
        o = { id: freshId(), type: 'shape', x, y, w, h, vw: w, vh: h, d: SHAPES[dd.tool].d(w, h), fill: '#dce6f1', stroke: '#2d4a6b', strokeWidth: 1 };
      } else if (dd.tool === 'ellipse') {
        o = { id: freshId(), type: 'shape', x, y, w, h, vw: w, vh: h, d: `M0,${h / 2} A${w / 2},${h / 2} 0 1 0 ${w},${h / 2} A${w / 2},${h / 2} 0 1 0 0,${h / 2} Z`, fill: '#dce6f1', stroke: '#2d4a6b', strokeWidth: 1 };
      } else {
        o = { id: freshId(), type: 'shape', x, y, w, h, vw: w, vh: h, d: `M0,0 L${w},0 L${w},${h} L0,${h} Z`, fill: '#dce6f1', stroke: '#2d4a6b', strokeWidth: 1 };
      }
      curPage().objects.push(o);
      setTool(null);
      state.selected = o.id;
      renderCanvas();
      renderThumbs();
      if (o.type === 'text') startEditing(o);
      return;
    }
    if (dd.moved) renderThumbs();
  }

  function onDblClick(ev) {
    const objDiv = ev.target.closest('#current-page .obj.text');
    if (!objDiv || state.tool) return;
    const o = findObj(objDiv.dataset.id);
    if (state.editing !== o.id) startEditing(o, ev);
  }

  function setTool(t) {
    state.tool = t;
    document.body.classList.toggle('tool-active', !!t);
    $$('[data-cmd^="tool-"]').forEach((b) => b.classList.toggle('on', b.dataset.cmd === 'tool-' + t));
  }

  // ---------- formatting ----------

  // Run fn with the whole text of the selected text box selected, so that the
  // same editing commands work for "box selected" and "text selected".
  function withText(fn) {
    const o = state.selected && findObj(state.selected);
    if (!o || o.type !== 'text') return false;
    if (state.editing === o.id) {
      fn($('.content', objEl(o.id)));
      layoutTabs(objEl(o.id));
      return true;
    }
    checkpoint();
    const d = objEl(o.id);
    const c = $('.content', d);
    c.contentEditable = 'true';
    c.focus();
    document.execCommand('styleWithCSS', false, true);
    const r = document.createRange(); r.selectNodeContents(c);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    fn(c);
    c.contentEditable = 'false';
    s.removeAllRanges();
    o.html = placeholderHtml(c);
    fillFields(c, previewRecord());
    layoutTabs(d);
    renderThumbs();
    return true;
  }

  function exec(cmd, val) { return withText(() => document.execCommand(cmd, false, val)); }

  function setFontSize(pt) {
    withText((c) => {
      document.execCommand('fontSize', false, '7');
      for (const e of $$('[style]', c)) if (e.style.fontSize === 'xxx-large' || e.style.fontSize === '-webkit-xxx-large') e.style.fontSize = pt + 'pt';
      for (const f of $$('font[size="7"]', c)) { const s = el('span'); s.style.fontSize = pt + 'pt'; s.innerHTML = f.innerHTML; f.replaceWith(s); }
    });
  }

  function currentFontSize() {
    const o = state.selected && findObj(state.selected);
    if (!o || o.type !== 'text') return null;
    let node = state.editing === o.id && getSelection().anchorNode;
    if (!node || !objEl(o.id).contains(node)) node = $('.content span', objEl(o.id)) || $('.content', objEl(o.id));
    if (node.nodeType === 3) node = node.parentElement;
    const cs = getComputedStyle(node);
    return { size: parseFloat(cs.fontSize) / PX, family: cs.fontFamily.split(',')[0].replace(/["']/g, '').trim() };
  }

  function updateRibbonState() {
    const f = currentFontSize();
    if (!f) return;
    const fam = $('#font-family');
    if (![...fam.options].some((op) => op.value === f.family)) fam.add(new Option(f.family, f.family));
    fam.value = f.family;
    const size = Math.round(f.size * 2) / 2;
    const fs = $('#font-size');
    if (![...fs.options].some((op) => +op.value === size)) fs.add(new Option(size, size));
    fs.value = size;
  }

  // Font picker: groups "Im Dokument", Google Fonts (bundled/downloaded)
  // and "System". Each family is listed once, in the first group it fits.
  function docFonts() {
    const set = new Set();
    if (state.doc) for (const p of state.doc.pages.concat(state.doc.masters || [])) for (const o of (p.objects || [])) {
      if (o.type === 'text') for (const m of (o.html || '').matchAll(/font-family:\s*(?:&quot;|["'])?([^;'"&,]+)/g)) set.add(m[1].trim());
    }
    return set;
  }

  function collectFonts() {
    const fam = $('#font-family');
    const keep = fam.value;
    const seen = new Set();
    const groups = [
      ['Im Dokument', [...docFonts()], true],
      ['Google Fonts (mitgeliefert)', state.googleFonts.filter((f) => f.source === 'bundle').map((f) => f.family), true],
      // Up to ~1700 families: no preview font, or opening the list would load all of them.
      ['Google Fonts (heruntergeladen)', state.googleFonts.filter((f) => f.source === 'user').map((f) => f.family), false],
      ['System', FONTS.concat(state.systemFonts), true],
    ];
    fam.innerHTML = '';
    for (const [label, list, preview] of groups) {
      const names = [...new Set(list)].filter((f) => f && !seen.has(f.toLowerCase())).sort((a, b) => a.localeCompare(b, 'de'));
      if (!names.length) continue;
      const g = document.createElement('optgroup');
      g.label = label;
      for (const f of names) {
        seen.add(f.toLowerCase());
        const op = new Option(f, f);
        if (preview) op.style.fontFamily = `'${f}'`;
        g.appendChild(op);
      }
      fam.appendChild(g);
    }
    fam.value = keep && seen.has(keep.toLowerCase()) ? keep : 'Calibri';
  }

  // ---------- Google Fonts (offline, served by pubfont://) ----------

  const cssStr = (s) => "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";

  // Office fonts missing on this computer render with a metric-compatible
  // substitute (window.FONT_SUBSTITUTES, e.g. Calibri -> Carlito). A real
  // installed font still wins through local().
  function substituteCss() {
    const subs = window.FONT_SUBSTITUTES;
    if (!subs || typeof subs !== 'object') return '';
    const installed = new Set(state.systemFonts.map((f) => f.toLowerCase()));
    const byName = new Map(state.googleFonts.map((f) => [f.family.toLowerCase(), f]));
    let css = '';
    for (const [office, sub] of Object.entries(subs)) {
      const g = byName.get(String(sub).toLowerCase());
      if (!g || installed.has(office.toLowerCase()) || byName.has(office.toLowerCase())) continue;
      for (const x of g.files) {
        const w = parseInt(x.weight, 10) || 400;
        const suffix = [w >= 600 ? 'Bold' : '', x.style === 'italic' ? 'Italic' : ''].filter(Boolean).join(' ');
        const local = w === 400 || w === 700 || /\s/.test(x.weight) ? `local(${cssStr(suffix ? office + ' ' + suffix : office)}), ` : '';
        css += `@font-face{font-family:${cssStr(office)};src:${local}url("${x.url}") format("truetype");font-style:${x.style};font-weight:${x.weight};font-display:block}\n`;
      }
    }
    return css;
  }

  function applyFontCss(css) {
    let st = $('#google-fonts-css');
    if (!st) { st = document.createElement('style'); st.id = 'google-fonts-css'; document.head.appendChild(st); }
    if (css !== undefined) st.dataset.base = css;
    st.textContent = (st.dataset.base || '') + '\n' + substituteCss();
  }

  async function loadGoogleFonts() {
    if (!api || !api.getFonts) return;
    try {
      const r = await api.getFonts();
      state.googleFonts = r.families || [];
      applyFontCss(r.css || '');
      collectFonts();
      updateRibbonState();
    } catch (e) { /* no fonts available */ }
  }

  const mb = (n) => (n / 1048576).toLocaleString('de-DE', { maximumFractionDigits: 0 }) + ' MB';
  const fontDl = { running: false, shown: false };

  function showFontProgress(p) {
    if (p) fontDl.last = p;
    p = fontDl.last || { phase: 'list' };
    const btn = $('[data-cmd="google-fonts"]');
    const text = p.phase === 'list' ? 'Liste der Schriften wird geladen …'
      : `${p.familiesDone} von ${p.familiesTotal} Schriftfamilien · ${mb(p.bytesDone)} von ${mb(p.bytesTotal)}`;
    if (btn) btn.title = fontDl.running ? 'Google Fonts: ' + text : 'Alle Google Fonts herunterladen';
    if (!fontDl.shown) { if (fontDl.running) $('#status-msg').textContent = 'Google Fonts: ' + text; return; }
    const pct = p.bytesTotal ? Math.min(100, p.bytesDone / p.bytesTotal * 100) : 0;
    $('#dialog .body').innerHTML = `<p>${escHtml(text)}</p><progress max="100" value="${pct.toFixed(1)}" style="width:100%"></progress>` +
      `<p class="hint">${p.current ? escHtml(p.current) : ''}${p.failed ? ` · ${p.failed} fehlgeschlagen` : ''}</p>`;
  }

  function openFontProgress() {
    const bd = $('#dialog-backdrop');
    $('#dialog h2').textContent = 'Google Fonts herunterladen';
    const bar = $('#dialog .buttons');
    bar.innerHTML = '';
    const hide = el('button', null, bar); hide.textContent = 'Im Hintergrund';
    const stop = el('button', null, bar); stop.textContent = 'Abbrechen';
    hide.addEventListener('click', () => { fontDl.shown = false; bd.hidden = true; showFontProgress(); });
    stop.addEventListener('click', () => { stop.disabled = true; stop.textContent = 'Wird abgebrochen …'; api.cancelFontDownload(); });
    fontDl.shown = true;
    bd.hidden = false;
    showFontProgress();
  }

  async function downloadGoogleFonts() {
    if (!api || !api.downloadAllFonts) { status('Nur in der Desktop-Version verfügbar.'); return; }
    if (fontDl.running) { openFontProgress(); return; }
    const r = await dialog('Alle Google Fonts herunterladen', `
      <p>Publitor lädt alle frei verfügbaren Google Fonts (etwa 1&nbsp;700 Schriftfamilien) von GitHub herunter.</p>
      <p>Der Download ist <b>ca. 1&nbsp;GB</b> groß und kann je nach Verbindung längere Zeit dauern. Er kann abgebrochen und später fortgesetzt werden; bereits geladene Schriften bleiben erhalten.</p>
      <p class="hint">Danach sind die Schriften ohne Internet verfügbar und werden in PDF-Dateien eingebettet.</p>`,
    ['Herunterladen', 'Abbrechen']);
    if (r !== 0) return;
    fontDl.running = true;
    fontDl.last = null;
    openFontProgress();
    let res;
    try { res = await api.downloadAllFonts(); } catch (e) { res = { phase: 'error', error: e.message }; }
    fontDl.running = false;
    if (fontDl.shown) { fontDl.shown = false; $('#dialog-backdrop').hidden = true; }
    showFontProgress();
    $('#status-msg').textContent = '';
    await loadGoogleFonts();
    renderAll();
    const n = state.googleFonts.filter((f) => f.source === 'user').length;
    const msg = res.phase === 'done' ? `<p>Fertig: ${n} Schriftfamilien sind jetzt verfügbar.</p>`
      : res.phase === 'cancelled' ? `<p>Abgebrochen. ${n} Schriftfamilien sind bereits verfügbar; ein erneuter Start setzt den Download fort.</p>`
        : `<p>Der Download ist fehlgeschlagen${res.error ? ': ' + escHtml(res.error) : ''}.</p><p>${n} Schriftfamilien sind verfügbar. Ein erneuter Start setzt den Download fort.</p>`;
    await dialog('Google Fonts', msg + (res.failed ? `<p class="hint">${res.failed} Schriftfamilien konnten nicht geladen werden.</p>` : ''), ['OK']);
  }

  function applyColor(kind, color) {
    const o = state.selected && findObj(state.selected);
    if (!o) return;
    if (kind === 'fill' || kind === 'line') {
      checkpoint();
      for (const x of selObjs()) {
        if (kind === 'fill' && x.type !== 'image') x.fill = color;
        if (kind === 'line') { x.stroke = color; if (!x.strokeWidth) x.strokeWidth = 1; }
      }
      renderCanvas(); renderThumbs();
    }
  }

  // ---------- commands ----------

  function deleteSelected() {
    const sel = selObjs();
    if (!sel.length || state.editing) return;
    checkpoint();
    const objs = curPage().objects;
    for (const o of sel) objs.splice(objs.indexOf(o), 1);
    state.selected = null; state.extra = [];
    renderCanvas(); renderThumbs();
  }

  function copySelected(cut) {
    const sel = selObjs();
    if (!sel.length || state.editing) return false;
    state.clipboard = JSON.stringify(sel);
    state.pasteCount = 0;
    if (cut) deleteSelected();
    return true;
  }

  function pasteObj() {
    if (!state.clipboard || state.editing) return false;
    checkpoint();
    const list = JSON.parse(state.clipboard);
    state.pasteCount = (state.pasteCount || 0) + 1;
    const ids = [];
    for (const o of list) {
      o.id = freshId(); o.x += 10 * state.pasteCount; o.y += 10 * state.pasteCount;
      curPage().objects.push(o);
      ids.push(o.id);
    }
    renderCanvas(); renderThumbs();
    setSelection(ids);
    return true;
  }

  function duplicateSelected() {
    const sel = selObjs();
    if (!sel.length || state.editing) return false;
    checkpoint();
    const ids = [];
    for (const src of sel) {
      const o = JSON.parse(JSON.stringify(src));
      o.id = freshId(); o.x += 10; o.y += 10;
      curPage().objects.push(o);
      ids.push(o.id);
    }
    renderCanvas(); renderThumbs();
    setSelection(ids);
    return true;
  }

  const SHORTCUTS = [
    ['Strg+N', 'Neues Dokument'], ['Strg+O', 'Öffnen'], ['Strg+S', 'Speichern'], ['Strg+Umschalt+S', 'Speichern unter'],
    ['Strg+P', 'Drucken'], ['Strg+Z / Strg+Y', 'Rückgängig / Wiederholen'],
    ['Strg+C / X / V', 'Kopieren / Ausschneiden / Einfügen'], ['Strg+D', 'Duplizieren'], ['Strg+A', 'Alles auf der Seite markieren'],
    ['Entf', 'Markierte Objekte löschen'], ['Pfeiltasten', 'Verschieben (mit Umschalt: in großen Schritten)'],
    ['F2 oder Doppelklick', 'Text bearbeiten'], ['Esc', 'Bearbeiten beenden / Auswahl aufheben'],
    ['Strg+B / I / U', 'Fett / Kursiv / Unterstrichen'], ['Tab (im Text)', 'Tabulator'],
    ['Umschalt+Klick', 'Mehrere Objekte markieren'], ['Alt beim Ziehen', 'Ohne Einrasten verschieben'],
    ['Strg + / Strg − / Strg+0', 'Vergrößern / Verkleinern / Ganze Seite'], ['Strg+Mausrad', 'Zoomen'],
    ['Bild auf / Bild ab', 'Vorherige / nächste Seite'], ['F1', 'Diese Übersicht'],
  ];

  function showShortcuts() {
    const rows = SHORTCUTS.map(([k, v]) => `<tr><td><kbd>${k}</kbd></td><td>${v}</td></tr>`).join('');
    dialog('Tastenkürzel', `<table class="shortcuts">${rows}</table>`, ['Schließen']);
  }

  async function showAbout() {
    hideBackstage();
    let v = '';
    try { if (api) v = await api.version(); } catch (e) { /* ignore */ }
    dialog('Über Publitor', `
      <p style="display:flex;gap:14px;align-items:center"><img src="icon.png" width="56" height="56" alt=""><span><b>Publitor</b>${v ? ' · Version ' + v : ''}<br>Freies Layoutprogramm, öffnet .pub-Dateien.</span></p>
      <p>Quellcode und Updates: <code>github.com/DubstechCMS/pub-editor</code></p>
      <p>Lizenz: PolyForm Shield 1.0.0. Kostenlos nutzen und weitergeben erlaubt, Verkauf als konkurrierendes Produkt nicht.</p>
      <p class="hint">Das Öffnen von .pub-Dateien nutzt libmspub (MPL 2.0) und librevenge. Kein Microsoft-Code. „Publisher“ ist eine Marke von Microsoft; dieses Programm steht in keiner Verbindung dazu.</p>`, ['OK']);
  }

  function reorder(front) {
    const sel = selObjs();
    if (!sel.length) return;
    checkpoint();
    const objs = curPage().objects;
    const ordered = objs.filter((o) => sel.includes(o));
    for (const o of ordered) objs.splice(objs.indexOf(o), 1);
    if (front) objs.push(...ordered); else objs.unshift(...ordered);
    renderCanvas(); renderThumbs();
  }

  // Align selected objects to each other, or a single object to the page margins.
  function align(how) {
    const sel = selObjs();
    if (!sel.length) return;
    checkpoint();
    const pg = curPage();
    const ref = sel.length > 1 ? bboxOf(sel) : { x: 36, y: 36, w: pg.w - 72, h: pg.h - 72 };
    if (how === 'dist-h' || how === 'dist-v') {
      const hz = how === 'dist-h';
      const objs = [...sel].sort((a, b) => hz ? a.x - b.x : a.y - b.y);
      if (objs.length < 3) { status('Zum Verteilen mindestens drei Objekte auswählen.'); return; }
      const total = objs.reduce((s2, o) => s2 + (hz ? o.w : o.h), 0);
      const gap = ((hz ? ref.w : ref.h) - total) / (objs.length - 1);
      let pos = hz ? ref.x : ref.y;
      for (const o of objs) { if (hz) { o.x = pos; pos += o.w + gap; } else { o.y = pos; pos += o.h + gap; } }
    } else {
      for (const o of sel) {
        if (how === 'left') o.x = ref.x;
        if (how === 'center') o.x = ref.x + (ref.w - o.w) / 2;
        if (how === 'right') o.x = ref.x + ref.w - o.w;
        if (how === 'top') o.y = ref.y;
        if (how === 'middle') o.y = ref.y + (ref.h - o.h) / 2;
        if (how === 'bottom') o.y = ref.y + ref.h - o.h;
      }
    }
    renderCanvas(); renderThumbs();
  }

  function rotateBy(deg) {
    const sel = selObjs();
    if (!sel.length) return;
    checkpoint();
    for (const o of sel) o.angle = (((o.angle || 0) + deg) % 360 + 360) % 360;
    renderCanvas(); renderThumbs();
  }

  function flip(axis) {
    const sel = selObjs().filter((o) => o.type === 'shape');
    if (!sel.length) { status('Spiegeln geht bei Formen und Linien.'); return; }
    checkpoint();
    for (const o of sel) {
      o.d = o.d.replace(/(-?[0-9.]+(?:e-?\d+)?),(-?[0-9.]+(?:e-?\d+)?)/g, (_m, x, y) =>
        axis === 'h' ? `${+((o.vw || 1) - parseFloat(x)).toFixed(3)},${y}` : `${x},${+((o.vh || 1) - parseFloat(y)).toFixed(3)}`);
      // arcs keep their sweep only when mirrored on both axes; flip the sweep flag
      o.d = o.d.replace(/A([^A-Za-z]*?) (\d) (\d) (\d) /g, (_m, r, rot, large, sweep) => `A${r} ${rot} ${large} ${sweep === '1' ? 0 : 1} `);
    }
    renderCanvas(); renderThumbs();
  }

  // ---------- rulers ----------

  function drawRulers() {
    const page = $('#current-page');
    for (const id of ['ruler-h', 'ruler-v']) {
      const cv = $('#' + id);
      if (!cv) continue;
      const horiz = id === 'ruler-h';
      const rect = cv.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      cv.width = Math.round(rect.width * dpr); cv.height = Math.round(rect.height * dpr);
      const ctx = cv.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#f7f7f7'; ctx.fillRect(0, 0, rect.width, rect.height);
      if (!page || !state.doc) continue;
      const pr = page.getBoundingClientRect();
      const origin = horiz ? pr.left - rect.left : pr.top - rect.top;
      const len = (horiz ? curPage().w : curPage().h) * PX * state.zoom;
      const cm = 72 / 2.54 * PX * state.zoom;
      ctx.fillStyle = '#fff';
      if (horiz) ctx.fillRect(origin, 0, len, rect.height); else ctx.fillRect(0, origin, rect.width, len);
      ctx.strokeStyle = '#888'; ctx.fillStyle = '#555'; ctx.font = '9px sans-serif';
      const step = cm < 18 ? 2 : 1;
      const size = horiz ? rect.width : rect.height;
      const startI = Math.floor(-origin / cm) - 1, endI = Math.ceil((size - origin) / cm) + 1;
      ctx.beginPath();
      for (let i = startI; i <= endI; i++) {
        const pos = origin + i * cm;
        for (let k = 1; k < 10 && cm > 40; k++) { // millimetres
          const q = pos + k * cm / 10;
          const l = k === 5 ? 6 : 3;
          if (horiz) { ctx.moveTo(q + .5, rect.height); ctx.lineTo(q + .5, rect.height - l); } else { ctx.moveTo(rect.width, q + .5); ctx.lineTo(rect.width - l, q + .5); }
        }
        if (cm <= 40) {
          const q = pos + cm / 2;
          if (horiz) { ctx.moveTo(q + .5, rect.height); ctx.lineTo(q + .5, rect.height - 4); } else { ctx.moveTo(rect.width, q + .5); ctx.lineTo(rect.width - 4, q + .5); }
        }
        if (horiz) { ctx.moveTo(pos + .5, rect.height); ctx.lineTo(pos + .5, rect.height - 9); } else { ctx.moveTo(rect.width, pos + .5); ctx.lineTo(rect.width - 9, pos + .5); }
        if (i % step === 0) {
          if (horiz) ctx.fillText(String(i), pos + 2, 9);
          else { ctx.save(); ctx.translate(9, pos + 2); ctx.rotate(Math.PI / 2); ctx.fillText(String(i), 0, 0); ctx.restore(); }
        }
      }
      ctx.stroke();
      // highlight the selection
      const objs = selObjs();
      if (objs.length) {
        const b = bboxOf(objs);
        ctx.fillStyle = 'rgba(43,123,214,.25)';
        const z = PX * state.zoom;
        if (horiz) ctx.fillRect(origin + b.x * z, 0, b.w * z, rect.height); else ctx.fillRect(0, origin + b.y * z, rect.width, b.h * z);
      }
    }
  }

  function startGuideFromRuler(ev, axis) {
    if (!state.doc) return;
    ev.preventDefault();
    checkpoint();
    state.doc.guides = state.doc.guides || { x: [], y: [] };
    state.doc.guides[axis].push(-1000);
    renderCanvas();
    drag = { mode: 'guide', axis, index: state.doc.guides[axis].length - 1, moved: true };
  }

  function addImage(src) {
    const img = new Image();
    img.onload = () => {
      const pg = curPage();
      let w = img.naturalWidth * 0.75, h = img.naturalHeight * 0.75;
      const max = Math.min(pg.w, pg.h) * 0.6;
      if (w > max || h > max) { const s = max / Math.max(w, h); w *= s; h *= s; }
      checkpoint();
      const key = 'img' + (Object.keys(state.doc.assets).length + 1) + '_' + Date.now();
      state.doc.assets[key] = src;
      const o = { id: freshId(), type: 'image', x: (pg.w - w) / 2, y: (pg.h - h) / 2, w, h, asset: key, rot: 0 };
      pg.objects.push(o);
      state.selected = o.id;
      renderCanvas(); renderThumbs();
    };
    img.src = src;
  }

  async function insertImage() {
    if (api) { const src = await api.pickImage(); if (src) addImage(src); } else $('#image-input').click();
  }

  const SIZE_PRESETS = [
    ['A3', 297, 420], ['A4', 210, 297], ['A5', 148, 210], ['A6 / Postkarte', 105, 148],
    ['DIN lang (Flyer)', 99, 210], ['Visitenkarte', 85, 55], ['Eintrittskarte', 210, 74],
    ['Quadrat 15 cm', 150, 150], ['US Letter', 215.9, 279.4],
  ];

  async function pageSizeDialog() {
    const pg = curPage();
    const mm = (pt) => (pt / 72 * 25.4).toFixed(1);
    const opts = SIZE_PRESETS.map(([n, w, h], i) => `<option value="${i}">${n} (${w} × ${h} mm)</option>`).join('');
    const r = await dialog('Seitengröße', `
      <label>Vorlage <select id="ps-preset"><option value="">Eigene Größe</option>${opts}</select></label>
      <label>Breite (mm) <input id="ps-w" type="number" step="0.1" value="${mm(pg.w)}"></label>
      <label>Höhe (mm) <input id="ps-h" type="number" step="0.1" value="${mm(pg.h)}"></label>
      <label>Für <select id="ps-scope"><option value="all">alle Seiten</option><option value="one">nur diese Seite</option></select></label>
      <div class="hint">Objekte behalten ihre Position.</div>`, ['OK', 'Abbrechen'], (b) => {
      $('#ps-preset', b).addEventListener('change', (e) => {
        const p = SIZE_PRESETS[+e.target.value]; if (!p) return;
        const land = pg.w > pg.h && p[1] < p[2];
        $('#ps-w').value = land ? p[2] : p[1]; $('#ps-h').value = land ? p[1] : p[2];
      });
    });
    if (r !== 0) return;
    const w = +$('#ps-w').value / 25.4 * 72, h = +$('#ps-h').value / 25.4 * 72;
    if (!(w > 10 && h > 10)) return;
    checkpoint();
    const targets = $('#ps-scope').value === 'one' ? [state.doc.pages[state.page]] : state.doc.pages;
    for (const p of targets) { p.w = w; p.h = h; }
    renderAll(); zoomToPage();
  }

  function toggleMaster() {
    if (state.editing) finishEditing();
    if (!state.doc.master) { checkpoint(); state.doc.master = { w: curPage().w, h: curPage().h, objects: [] }; }
    state.editMaster = !state.editMaster;
    state.selected = null; state.extra = [];
    renderAll();
    status(state.editMaster ? 'Masterseite: Alles hier erscheint auf jeder Seite.' : 'Zurück zu den Seiten.');
  }

  function insertPageNumber() {
    const o = state.selected && findObj(state.selected);
    if (o && o.type === 'text') { insertField('#Seite'); return; }
    // no text box selected: put a page number box at the bottom centre
    checkpoint();
    const pg = curPage();
    const t = { id: freshId(), type: 'text', x: pg.w / 2 - 40, y: pg.h - 30, w: 80, h: 18, pad: [0, 0, 0, 0], valign: 'middle',
      html: `<p style="text-align:center"><span style="font-family:'Calibri';font-size:10pt">Seite <span class="field" contenteditable="false" data-field="#Seite">#</span></span></p>` };
    pg.objects.push(t);
    state.selected = t.id; state.extra = [];
    renderAll();
  }

  function toggleNoMaster() {
    if (state.editMaster) return;
    checkpoint();
    const pg = state.doc.pages[state.page];
    pg.noMaster = !pg.noMaster;
    renderAll();
    status(pg.noMaster ? 'Masterseite auf dieser Seite ausgeblendet.' : 'Masterseite auf dieser Seite eingeblendet.');
  }

  async function newFromTemplate(key) {
    hideBackstage();
    if (!(await confirmUnsaved())) return;
    const t = window.PubTemplates && window.PubTemplates[key];
    if (!t) return;
    loadDoc(t.make(), t.name + '.pbe', null);
  }

  // ---------- batch conversion of old .pub files ----------

  async function batchConvert() {
    hideBackstage();
    if (!api) { status('Die Massenumwandlung gibt es nur im installierten Programm.'); return; }
    const src = await api.pickFolder('Ordner mit .pub-Dateien wählen');
    if (!src) return;
    const r = await dialog('Mehrere Dateien umwandeln', `
      <p>Ordner: <b>${escHtml(src)}</b></p>
      <label>Unterordner einbeziehen <input id="b-rec" type="checkbox" checked style="width:auto"></label>
      <label>Als Publitor-Dokument (.pbe) <input id="b-pbe" type="checkbox" checked style="width:auto"></label>
      <label>Als PDF <input id="b-pdf" type="checkbox" style="width:auto"></label>
      <label>Speichern <select id="b-where"><option value="same">neben den Originalen</option><option value="other">in einem anderen Ordner …</option></select></label>
      <div class="hint">Die Originaldateien werden nicht verändert. Vorhandene Dateien mit gleichem Namen werden überschrieben.</div>`,
    ['Umwandeln', 'Abbrechen']);
    if (r !== 0) return;
    const opts = { rec: $('#b-rec').checked, pbe: $('#b-pbe').checked, pdf: $('#b-pdf').checked, where: $('#b-where').value };
    if (!opts.pbe && !opts.pdf) return;
    let out = null;
    if (opts.where === 'other') { out = await api.pickFolder('Zielordner wählen'); if (!out) return; }
    const files = await api.listPubs(src, opts.rec);
    if (!files.length) { status('In diesem Ordner gibt es keine .pub-Dateien.'); return; }
    const saved = { doc: state.doc, preview: state.preview };
    const failed = [];
    let done = 0;
    const bd = $('#dialog-backdrop');
    $('#dialog h2').textContent = 'Umwandeln …';
    $('#dialog .buttons').innerHTML = '';
    const stop = el('button', null, $('#dialog .buttons')); stop.textContent = 'Abbrechen';
    let cancelled = false;
    stop.addEventListener('click', () => { cancelled = true; });
    bd.hidden = false;
    for (const f of files) {
      if (cancelled) break;
      $('#dialog .body').innerHTML = `<p>${done + 1} von ${files.length}</p><p class="hint">${escHtml(f)}</p><progress max="${files.length}" value="${done}" style="width:100%"></progress>`;
      try {
        const events = await api.convertPub(f);
        const d = extractAssets(PubImporter.convert(events, f.split(/[\\/]/).pop()));
        if (opts.pbe) await api.writeText(await api.batchTarget(f, src, out, '.pbe'), JSON.stringify(d));
        if (opts.pdf) {
          state.doc = d; state.preview = false;
          const first = preparePrint(false);
          await loadPrintFonts();
          await api.pdfToFile(await api.batchTarget(f, src, out, '.pdf'), first.w / 72, first.h / 72);
        }
      } catch (e) {
        failed.push(f);
      }
      done++;
    }
    state.doc = saved.doc; state.preview = saved.preview;
    $('#print-root').innerHTML = '';
    bd.hidden = true;
    const ok = done - failed.length;
    const list = failed.length ? `<p>Nicht lesbar (${failed.length}):</p><div class="hint" style="max-height:160px;overflow:auto">${failed.map(escHtml).join('<br>')}</div>` : '';
    const res = await dialog('Umwandlung fertig', `<p>${ok} von ${files.length} Dateien umgewandelt${cancelled ? ' (abgebrochen)' : ''}.</p>${list}`, ['Ordner öffnen', 'Schließen']);
    if (res === 0) api.showFolder(out || src);
  }

  function setPageSize(key) {
    checkpoint();
    const [w, h] = PAGE_SIZES[key];
    for (const p of state.doc.pages) { const land = p.w > p.h; p.w = land ? h : w; p.h = land ? w : h; }
    renderAll(); zoomToPage();
  }

  const commands = {
    new: async () => { hideBackstage(); if (await confirmUnsaved()) loadDoc(newDoc(), 'Unbenannt.pbe', null); },
    open: openFile,
    save: () => save(false),
    'save-as': () => save(true),
    'export-pdf': () => exportPdf(false),
    print: () => print(false),
    'merge-numbers': mergeNumbers,
    'merge-load': mergeLoad,
    'merge-clear': () => { if (!state.doc.merge) return; checkpoint(); delete state.doc.merge; state.preview = false; renderCanvas(); },
    'merge-preview': () => { state.preview = !state.preview; renderCanvas(); renderThumbs(); },
    'merge-prev': () => { if (state.record > 0) { state.record--; state.preview = true; renderCanvas(); } },
    'merge-next': () => { if (state.record < mergeRows().length - 1) { state.record++; state.preview = true; renderCanvas(); } },
    'merge-pdf': () => exportPdf(true),
    'merge-print': () => print(true),
    undo, redo,
    'backstage-close': hideBackstage,
    cut: () => { if (!copySelected(true)) document.execCommand('cut'); },
    copy: () => { if (!copySelected(false)) document.execCommand('copy'); },
    paste: () => { if (!pasteObj()) document.execCommand('paste'); },
    delete: deleteSelected,
    bold: () => exec('bold'),
    italic: () => exec('italic'),
    underline: () => exec('underline'),
    strike: () => exec('strikeThrough'),
    superscript: () => exec('superscript'),
    subscript: () => exec('subscript'),
    grow: () => { const f = currentFontSize(); if (f) setFontSize(SIZES.find((s) => s > f.size + 0.1) || f.size + 12); updateRibbonState(); },
    shrink: () => { const f = currentFontSize(); if (f) setFontSize([...SIZES].reverse().find((s) => s < f.size - 0.1) || Math.max(1, f.size - 1)); updateRibbonState(); },
    'align-left': () => exec('justifyLeft'),
    'align-center': () => exec('justifyCenter'),
    'align-right': () => exec('justifyRight'),
    'align-justify': () => exec('justifyFull'),
    'valign-top': () => setValign('top'),
    'valign-middle': () => setValign('middle'),
    'valign-bottom': () => setValign('bottom'),
    'tool-text': () => setTool(state.tool === 'text' ? null : 'text'),
    'tool-rect': () => setTool(state.tool === 'rect' ? null : 'rect'),
    'tool-ellipse': () => setTool(state.tool === 'ellipse' ? null : 'ellipse'),
    'tool-line': () => setTool(state.tool === 'line' ? null : 'line'),
    'insert-image': insertImage,
    'align-obj-left': () => align('left'),
    'align-obj-center': () => align('center'),
    'align-obj-right': () => align('right'),
    'align-obj-top': () => align('top'),
    'align-obj-middle': () => align('middle'),
    'align-obj-bottom': () => align('bottom'),
    'dist-h': () => align('dist-h'),
    'dist-v': () => align('dist-v'),
    'rotate-left': () => rotateBy(-90),
    'rotate-right': () => rotateBy(90),
    'flip-h': () => flip('h'),
    'flip-v': () => flip('v'),
    'toggle-rulers': () => { document.body.classList.toggle('hide-rulers'); requestAnimationFrame(drawRulers); },
    front: () => reorder(true),
    back: () => reorder(false),
    'no-fill': () => applyColor('fill', 'none'),
    'shapes-menu': () => showShapeMenu($('[data-cmd="shapes-menu"]')),
    'bullets': () => exec('insertUnorderedList'),
    'numbering': () => exec('insertOrderedList'),
    'indent': () => exec('indent'),
    'outdent': () => exec('outdent'),
    'fit-text': fitText,
    'replace-image': replaceImage,
    'crop-image': cropImage,
    'no-line': () => setLine('strokeWidth', 0),
    'add-page': () => { checkpoint(); const p = curPage(); state.doc.pages.splice(state.page + 1, 0, { w: p.w, h: p.h, objects: [] }); state.page++; renderAll(); },
    'dup-page': () => {
      checkpoint();
      const copy = JSON.parse(JSON.stringify(curPage()));
      for (const o of copy.objects) o.id = freshId() + '_' + o.id;
      state.doc.pages.splice(state.page + 1, 0, copy); state.page++; renderAll();
    },
    'page-size': pageSizeDialog,
    'google-fonts': downloadGoogleFonts,
    'batch-convert': batchConvert,
    duplicate: duplicateSelected,
    shortcuts: () => { hideBackstage(); showShortcuts(); },
    about: showAbout,
    'check-updates': () => { hideBackstage(); if (api) api.checkUpdates(); else status('Updates gibt es nur im installierten Programm.'); },
    'edit-master': toggleMaster,
    'no-master': toggleNoMaster,
    'page-number': insertPageNumber,
    'size-a4': () => setPageSize('a4'),
    'size-a5': () => setPageSize('a5'),
    'size-a6': () => setPageSize('a6'),
    orient: () => { checkpoint(); for (const p of state.doc.pages) [p.w, p.h] = [p.h, p.w]; renderAll(); zoomToPage(); },
    'zoom-page': zoomToPage,
    'zoom-width': zoomToWidth,
    'zoom-100': () => setZoom(1),
    'zoom-in': () => setZoom(state.zoom * 1.1),
    'zoom-out': () => setZoom(state.zoom / 1.1),
  };

  function escHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // Small modal dialog. Resolves with the index of the pressed button
  // (the last button and Escape count as cancel).
  function dialog(title, bodyHtml, buttons, onOpen) {
    return new Promise((resolve) => {
      const bd = $('#dialog-backdrop');
      $('#dialog h2').textContent = title;
      $('#dialog .body').innerHTML = bodyHtml;
      const bar = $('#dialog .buttons');
      bar.innerHTML = '';
      const close = (i) => { bd.hidden = true; window.removeEventListener('keydown', onKey, true); resolve(i); };
      const onKey = (e) => {
        if (e.key === 'Escape') { e.stopPropagation(); close(buttons.length - 1); }
        if (e.key === 'Enter' && e.target.tagName !== 'SELECT') { e.stopPropagation(); e.preventDefault(); close(0); }
      };
      buttons.forEach((b, i) => {
        const btn = el('button', i === 0 ? 'primary' : '', bar);
        btn.textContent = b;
        btn.addEventListener('click', () => close(i));
      });
      window.addEventListener('keydown', onKey, true);
      bd.hidden = false;
      if (onOpen) onOpen($('#dialog .body'));
      const first = $('#dialog .body input, #dialog .body select') || $('#dialog .buttons button');
      if (first) first.focus();
    });
  }

  function setMerge(m) {
    checkpoint();
    state.doc.merge = m;
    state.record = 0;
    state.preview = true;
    renderCanvas();
    renderThumbs();
    status(`${m.rows.length} Datensätze bereit.`);
  }

  // Numbering for tickets: every field in the document gets the next number,
  // so a sheet with fields «1er» … «0er» gets ten consecutive numbers.
  async function mergeNumbers() {
    let fields = docFields();
    if (!fields.length) fields = ['Nummer'];
    const body = `
      <label>Erste Nummer <input id="n-from" type="number" value="1"></label>
      <label>Letzte Nummer <input id="n-to" type="number" value="100"></label>
      <label>Stellen (z. B. 3 → 001) <input id="n-digits" type="number" min="1" max="8" value="3"></label>
      <label>Text davor <input id="n-prefix" type="text" value=""></label>
      <div class="hint">${fields.length > 1 ? `Felder pro Durchgang: ${fields.map(escHtml).join(', ')}. Jedes Feld bekommt die nächste Nummer.` : `Die Nummer wird in das Feld «${escHtml(fields[0])}» eingesetzt. Fügen Sie es bei Bedarf über „Feld einfügen“ ein.`}</div>`;
    let vals;
    const r = await dialog('Nummerierung', body, ['OK', 'Abbrechen'], () => {});
    if (r !== 0) return;
    vals = { from: +$('#n-from').value, to: +$('#n-to').value, digits: +$('#n-digits').value || 1, prefix: $('#n-prefix').value };
    if (!(vals.to >= vals.from)) { status('Die letzte Nummer muss größer sein als die erste.'); return; }
    const rows = [];
    let n = vals.from;
    while (n <= vals.to) {
      const row = {};
      for (const f of fields) {
        row[f] = n <= vals.to ? vals.prefix + String(n).padStart(vals.digits, '0') : '';
        n++;
      }
      rows.push(row);
    }
    setMerge({ type: 'numbers', name: `Nummern ${vals.from}–${vals.to}`, columns: fields, rows, settings: vals });
  }

  async function mergeLoad() {
    let res;
    if (api) {
      try { res = await api.loadData(); } catch (e) { status('Datenquelle konnte nicht gelesen werden: ' + e.message); return; }
    } else {
      res = await new Promise((resolve) => {
        const inp = $('#data-input');
        inp.onchange = async () => {
          const f = inp.files[0]; inp.value = '';
          if (!f) return resolve(null);
          const text = await f.text();
          const rows = text.split(/\r?\n/).filter(Boolean).map((l) => l.split(/[;,\t]/));
          const cols = rows[0];
          resolve({ name: f.name, tables: [{ name: f.name, columns: cols, rows: rows.slice(1).map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i] || '']))) }] });
        };
        inp.click();
      });
    }
    if (!res) return;
    let table = res.tables.filter((t) => t.rows.length)[0] || res.tables[0];
    if (!table) { status('Die Datei enthält keine Daten.'); return; }
    if (res.tables.length > 1) {
      const opts = res.tables.map((t, i) => `<option value="${i}">${escHtml(t.name)} (${t.rows.length})</option>`).join('');
      const r = await dialog('Tabelle wählen', `<label>Tabelle <select id="t-pick">${opts}</select></label>`, ['OK', 'Abbrechen'], (b) => { $('select', b).value = res.tables.indexOf(table); });
      if (r !== 0) return;
      table = res.tables[+$('#t-pick').value];
    }
    setMerge({ type: 'table', name: res.name + (res.tables.length > 1 ? ' – ' + table.name : ''), columns: table.columns, rows: table.rows });
    const missing = docFields().filter((f) => !table.columns.includes(f));
    if (missing.length) status('Diese Felder fehlen in der Datenquelle: ' + missing.join(', '));
  }

  function insertField(name) {
    const o = state.selected && findObj(state.selected);
    if (!o || o.type !== 'text') { status('Bitte zuerst in ein Textfeld klicken.'); return; }
    if (state.editing === o.id) {
      const c = $('.content', objEl(o.id));
      c.focus();
      if (state.lastRange && c.contains(state.lastRange.startContainer)) {
        const s = getSelection(); s.removeAllRanges(); s.addRange(state.lastRange);
      }
    } else {
      startEditing(o);
      const c = $('.content', objEl(o.id));
      const r = document.createRange(); r.selectNodeContents(c); r.collapse(false);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    }
    document.execCommand('insertHTML', false, `<span class="field" contenteditable="false" data-field="${escHtml(name)}">«${escHtml(name)}»</span>&#8203;`);
    fillFields(objEl(o.id), previewRecord());
  }

  // Paragraphs touched by the current text selection (all when the box is selected).
  function selectedParas(c) {
    const sel = getSelection();
    const ps = $$('p, li', c);
    if (!sel.rangeCount) return ps;
    const r = sel.getRangeAt(0);
    const hit = ps.filter((p) => r.intersectsNode(p));
    return hit.length ? hit : ps;
  }

  function setParaStyle(prop, value) {
    withText((c) => { for (const p of selectedParas(c)) p.style[prop] = value; });
  }

  function setLine(prop, value) {
    const sel = selObjs();
    if (!sel.length) return;
    checkpoint();
    for (const o of sel) {
      if (prop === 'strokeWidth') {
        o.strokeWidth = value;
        if (value && (!o.stroke || o.stroke === 'none')) o.stroke = '#000000';
        if (!value) o.stroke = 'none';
      } else o[prop] = value;
    }
    renderCanvas(); renderThumbs();
  }

  // Shrink or grow all text in the box so that it fills the box height.
  function fitText() {
    const o = state.selected && findObj(state.selected);
    if (!o || o.type !== 'text') { status('Bitte ein Textfeld auswählen.'); return; }
    if (state.editing) finishEditing();
    checkpoint();
    const d = objEl(o.id);
    const c = $('.content', d);
    const sized = [c, ...$$('[style*="font-size"]', c)];
    const base = sized.map((e) => parseFloat(getComputedStyle(e).fontSize));
    const avail = (o.h - (o.pad ? o.pad[0] + o.pad[2] : 7.2)) * PX;
    const apply = (f) => { sized.forEach((e, i) => { e.style.fontSize = (base[i] * f / PX).toFixed(2) + 'pt'; }); layoutTabs(d); };
    let lo = 0.1, hi = 5;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      apply(mid);
      if (c.scrollHeight <= avail) lo = mid; else hi = mid;
    }
    apply(lo);
    c.style.fontSize = '';
    o.html = placeholderHtml(c);
    renderCanvas(); renderThumbs();
  }

  async function replaceImage() {
    const o = state.selected && findObj(state.selected);
    if (!o || o.type !== 'image') { status('Bitte ein Bild auswählen.'); return; }
    let src = null;
    if (api) src = await api.pickImage();
    else src = await new Promise((resolve) => {
      const inp = $('#image-input');
      const old = inp.onchange;
      inp.onchange = (e) => { const f = e.target.files[0]; inp.onchange = old; if (!f) return resolve(null); const r = new FileReader(); r.onload = () => resolve(r.result); r.readAsDataURL(f); };
      inp.click();
    });
    if (!src) return;
    const img = new Image();
    img.onload = () => {
      checkpoint();
      const key = 'img' + Date.now();
      state.doc.assets[key] = src;
      o.asset = key; o.rot = 0; delete o.crop; delete o.src;
      o.h = o.w * img.naturalHeight / img.naturalWidth;
      renderCanvas(); renderThumbs();
    };
    img.src = src;
  }

  async function cropImage() {
    const o = state.selected && findObj(state.selected);
    if (!o || o.type !== 'image') { status('Bitte ein Bild auswählen.'); return; }
    if (o.rot) { status('Gedrehte Bilder aus alten Dateien können noch nicht zugeschnitten werden.'); return; }
    const c = o.crop || { l: 0, t: 0, r: 0, b: 0 };
    const f = (k, label) => `<label>${label} (%) <input id="c-${k}" type="number" min="0" max="90" value="${Math.round(c[k] * 100)}"></label>`;
    const r = await dialog('Bild zuschneiden', f('l', 'Links') + f('t', 'Oben') + f('r', 'Rechts') + f('b', 'Unten') +
      '<div class="hint">Gibt an, wie viel vom Bild an jeder Seite weggeschnitten wird.</div>', ['OK', 'Zurücksetzen', 'Abbrechen']);
    if (r === 2) return;
    checkpoint();
    // keep the visible scale: the box shrinks or grows with the crop
    const fullW = o.w / (1 - c.l - c.r), fullH = o.h / (1 - c.t - c.b);
    const n = r === 1 ? { l: 0, t: 0, r: 0, b: 0 } : Object.fromEntries(['l', 't', 'r', 'b'].map((k) => [k, Math.min(0.9, Math.max(0, (+$('#c-' + k).value || 0) / 100))]));
    if (n.l + n.r > 0.95) n.r = 0.95 - n.l;
    if (n.t + n.b > 0.95) n.b = 0.95 - n.t;
    o.x += (n.l - c.l) * fullW; o.y += (n.t - c.t) * fullH;
    o.w = fullW * (1 - n.l - n.r); o.h = fullH * (1 - n.t - n.b);
    if (n.l || n.t || n.r || n.b) o.crop = n; else delete o.crop;
    renderCanvas(); renderThumbs();
  }

  function showShapeMenu(btn) {
    let m = $('#shape-menu');
    if (!m) {
      m = el('div', null, document.body); m.id = 'shape-menu';
      for (const [k, v] of Object.entries(SHAPES)) {
        const b = el('button', null, m);
        b.title = v.name;
        b.innerHTML = `<svg viewBox="-2 -2 28 28" width="28" height="28"><path d="${v.d(24, 24)}" fill="#dce6f1" stroke="#2d4a6b" stroke-width="1.5"/></svg>`;
        b.addEventListener('click', () => { m.hidden = true; setTool(k); });
      }
      const lb = el('button', null, m);
      lb.title = 'Linie';
      lb.innerHTML = '<svg viewBox="0 0 24 24" width="28" height="28"><path d="M3 21L21 3" stroke="#2d4a6b" stroke-width="2"/></svg>';
      lb.addEventListener('click', () => { m.hidden = true; setTool('line'); });
      document.addEventListener('mousedown', (e) => { if (!e.target.closest('#shape-menu') && !e.target.closest('[data-cmd="shapes-menu"]')) m.hidden = true; });
    }
    const r = btn.getBoundingClientRect();
    m.style.left = r.left + 'px'; m.style.top = r.bottom + 2 + 'px';
    m.hidden = false;
  }

  function setValign(v) {
    const o = state.selected && findObj(state.selected);
    if (!o || o.type !== 'text') return;
    if (state.editing) finishEditing();
    checkpoint();
    o.valign = v;
    renderCanvas(); renderThumbs();
  }

  function deletePage() {
    if (state.doc.pages.length < 2) return;
    checkpoint();
    state.doc.pages.splice(state.page, 1);
    state.page = Math.max(0, state.page - 1);
    renderAll();
  }

  function showBackstage() { $('#backstage').hidden = false; renderGallery(); renderRecent(); }

  async function renderRecent() {
    const box = $('#recent-list');
    if (!box || !api) return;
    const list = await api.recentList();
    box.innerHTML = list.length ? '' : '<p class="hint">Noch keine Dateien geöffnet.</p>';
    for (const p of list) {
      const b = el('button', 'recent', box);
      const name = p.split(/[\\/]/).pop();
      b.innerHTML = `<b>${escHtml(name)}</b><span>${escHtml(p)}</span>`;
      b.addEventListener('click', async () => {
        hideBackstage();
        if (!(await confirmUnsaved())) return;
        try { loadResult(await api.openPath(p)); } catch (e) { status('Öffnen fehlgeschlagen: ' + e.message); }
      });
    }
  }

  function renderGallery() {
    const box = $('#template-gallery');
    if (!box || box.dataset.done || !window.PubTemplates) return;
    box.dataset.done = '1';
    const saved = state.doc;
    for (const [key, t] of Object.entries(window.PubTemplates)) {
      const b = el('button', 'tpl', box);
      const d = t.make();
      state.doc = d;
      const pg = d.pages[0];
      const scale = Math.min(150 / (pg.w * PX), 120 / (pg.h * PX));
      const mini = el('div', 'mini', b);
      mini.style.width = pg.w * PX * scale + 'px';
      mini.style.height = pg.h * PX * scale + 'px';
      const rp = renderPage(pg, scale, false);
      fillFields(rp, null);
      mini.appendChild(rp);
      el('b', null, b).textContent = t.name;
      el('span', null, b).textContent = t.size;
      b.addEventListener('click', () => newFromTemplate(key));
    }
    state.doc = saved;
  }
  function hideBackstage() { $('#backstage').hidden = true; }

  let statusTimer;
  function status(msg) {
    $('#status-msg').textContent = msg;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => { $('#status-msg').textContent = ''; }, 6000);
  }

  // ---------- wiring ----------

  function init() {
    const fs = $('#font-size');
    for (const s of SIZES) fs.add(new Option(s, s));
    fs.value = 11;
    collectFonts();

    document.addEventListener('mousedown', (ev) => {
      const b = ev.target.closest('#ribbon button, #titlebar button');
      if (b) ev.preventDefault(); // keep the text selection while formatting
    });
    document.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-cmd]');
      if (b && commands[b.dataset.cmd]) commands[b.dataset.cmd]();
    });
    $$('#ribbon-tabs .tab').forEach((t) => t.addEventListener('click', () => {
      if (t.dataset.tab === 'file') { showBackstage(); return; }
      $$('#ribbon-tabs .tab').forEach((x) => x.classList.toggle('active', x === t));
      $$('#ribbon .panel').forEach((p) => p.classList.toggle('active', p.dataset.panel === t.dataset.tab));
    }));

    $('#merge-field').addEventListener('change', (e) => { const v = e.target.value; e.target.value = ''; if (v) insertField(v); });
    if (api) {
      api.listFonts().then((f) => { state.systemFonts = f || []; applyFontCss(); collectFonts(); updateRibbonState(); }).catch(() => {});
      loadGoogleFonts();
      if (api.onFontDownloadProgress) api.onFontDownloadProgress((p) => showFontProgress(p));
      api.version().then((v) => { $('#app-version').textContent = 'Version ' + v; }).catch(() => {});
    }
    $('#font-family').addEventListener('change', (e) => { exec('fontName', e.target.value); });
    fs.addEventListener('change', (e) => setFontSize(parseFloat(e.target.value)));
    $('#font-color').addEventListener('input', (e) => exec('foreColor', e.target.value));
    $('#line-spacing').addEventListener('change', (e) => { if (e.target.value) setParaStyle('lineHeight', e.target.value); e.target.value = ''; });
    $('#para-after').addEventListener('change', (e) => { if (e.target.value !== '') setParaStyle('marginBottom', e.target.value + 'pt'); e.target.value = ''; });
    $('#line-width').addEventListener('change', (e) => { if (e.target.value !== '') setLine('strokeWidth', +e.target.value); e.target.value = ''; });
    $('#line-dash').addEventListener('change', (e) => { if (e.target.value) setLine('dash', e.target.value); e.target.value = ''; });
    $('#fill-color').addEventListener('input', (e) => applyColor('fill', e.target.value));
    $('#fill-color2').addEventListener('input', (e) => applyColor('fill', e.target.value));
    $('#line-color2').addEventListener('input', (e) => applyColor('line', e.target.value));
    $('#line-color').addEventListener('input', (e) => applyColor('line', e.target.value));
    $('#show-guides').addEventListener('change', (e) => document.body.classList.toggle('hide-guides', !e.target.checked));
    $('#show-boundaries').addEventListener('change', (e) => document.body.classList.toggle('show-boundaries', e.target.checked));
    $('#zoom').addEventListener('input', (e) => setZoom(e.target.value / 100));

    const wrap = $('#canvas-wrap');
    wrap.addEventListener('scroll', () => drawRulers());
    window.addEventListener('resize', () => drawRulers());
    $('#ruler-h').addEventListener('mousedown', (e) => startGuideFromRuler(e, 'y'));
    $('#ruler-v').addEventListener('mousedown', (e) => startGuideFromRuler(e, 'x'));
    wrap.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    wrap.addEventListener('dblclick', onDblClick);
    wrap.addEventListener('wheel', (e) => { if (e.ctrlKey) { e.preventDefault(); setZoom(state.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); } }, { passive: false });
    wrap.addEventListener('input', (e) => { const d = e.target.closest('.obj'); if (d) layoutTabs(d); });
    document.addEventListener('selectionchange', () => {
      if (!state.editing) return;
      const sel = getSelection();
      const d = objEl(state.editing);
      if (sel.rangeCount && d && d.contains(sel.anchorNode)) state.lastRange = sel.getRangeAt(0).cloneRange();
      updateRibbonState();
    });

    $('#thumbs').addEventListener('contextmenu', (e) => { e.preventDefault(); if (state.doc.pages.length > 1 && confirm('Diese Seite löschen?')) deletePage(); });

    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && k === 's') { e.preventDefault(); save(e.shiftKey); return; }
      if (ctrl && k === 'o') { e.preventDefault(); openFile(); return; }
      if (ctrl && k === 'p') { e.preventDefault(); print(); return; }
      if (ctrl && k === 'n') { e.preventDefault(); commands.new(); return; }
      if (e.key === 'F1') { e.preventDefault(); showShortcuts(); return; }
      if (ctrl && (e.key === '+' || e.key === '=')) { e.preventDefault(); setZoom(state.zoom * 1.2); return; }
      if (ctrl && (e.key === '-' || e.key === '_')) { e.preventDefault(); setZoom(state.zoom / 1.2); return; }
      if (ctrl && e.key === '0') { e.preventDefault(); zoomToPage(); return; }
      if (ctrl && k === 'z' && !state.editing) { e.preventDefault(); undo(); return; }
      if (ctrl && k === 'y' && !state.editing) { e.preventDefault(); redo(); return; }
      if (e.key === 'Escape') { if (state.tool) setTool(null); else if (state.editing) finishEditing(); else select(null); hideBackstage(); return; }
      if (state.editing) {
        if (e.key === 'Tab') { e.preventDefault(); document.execCommand('insertHTML', false, '<span class="tab">\t</span>'); layoutTabs(objEl(state.editing)); }
        return;
      }
      if (e.target.closest('input, select')) return;
      if (ctrl && k === 'c') { if (copySelected(false)) e.preventDefault(); return; }
      if (ctrl && k === 'x') { if (copySelected(true)) e.preventDefault(); return; }
      if (ctrl && k === 'v') { if (pasteObj()) e.preventDefault(); return; }
      if (ctrl && k === 'd') { e.preventDefault(); duplicateSelected(); return; }
      if (ctrl && k === 'b') { e.preventDefault(); commands.bold(); return; }
      if (ctrl && k === 'i') { e.preventDefault(); commands.italic(); return; }
      if (ctrl && k === 'u') { e.preventDefault(); commands.underline(); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelected(); return; }
      const o = state.selected && findObj(state.selected);
      const step = e.shiftKey ? 10 : 1;
      const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (o && moves[e.key]) {
        e.preventDefault();
        checkpoint();
        for (const x of selObjs()) { x.x += moves[e.key][0]; x.y += moves[e.key][1]; placeObj(objEl(x.id), x); }
        updateSelection(); renderThumbs(); drawRulers();
        return;
      }
      if (ctrl && k === 'a') { e.preventDefault(); setSelection(curPage().objects.map((x) => x.id)); return; }
      if (e.key === 'F2' && o && o.type === 'text') startEditing(o);
      if (e.key === 'PageDown' && state.page < state.doc.pages.length - 1) gotoPage(state.page + 1);
      if (e.key === 'PageUp' && state.page > 0) gotoPage(state.page - 1);
    });

    $('#file-input').addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      const data = JSON.parse(await f.text());
      if (Array.isArray(data)) loadDoc(PubImporter.convert(data, f.name), f.name.replace(/\.json$/i, '.pbe'));
      else loadDoc(data, f.name);
      e.target.value = '';
    });
    $('#image-input').addEventListener('change', (e) => {
      const f = e.target.files[0]; if (!f) return;
      const r = new FileReader(); r.onload = () => addImage(r.result); r.readAsDataURL(f);
      e.target.value = '';
    });
    window.addEventListener('resize', () => renderThumbs());

    // Drop .pub/.pbe files or pictures onto the window.
    window.addEventListener('dragover', (e) => { e.preventDefault(); });
    window.addEventListener('drop', async (e) => {
      e.preventDefault();
      const f = e.dataTransfer.files[0];
      if (!f) return;
      if (/\.(pub|pbe)$/i.test(f.name) && api) {
        if (!(await confirmUnsaved())) return;
        try { loadResult(await api.openPath(api.pathForFile(f))); } catch (err) { status('Öffnen fehlgeschlagen: ' + err.message); }
      } else if (f.type.startsWith('image/')) {
        const r = new FileReader(); r.onload = () => addImage(r.result); r.readAsDataURL(f);
      }
    });

    if (api) api.onOpenRequest(async (p) => { try { loadResult(await api.openPath(p)); } catch (err) { status('Öffnen fehlgeschlagen: ' + err.message); } });

    loadDoc(newDoc(), 'Unbenannt.pbe', null);

    setInterval(autoSave, 60000);
    setTimeout(offerRecovery, 800);
    window.addEventListener('error', (e) => status('Interner Fehler: ' + (e.message || e)));
    window.addEventListener('unhandledrejection', (e) => status('Interner Fehler: ' + ((e.reason && e.reason.message) || e.reason)));

    // Text widths change when a font finishes loading: redo the tab layout.
    const relayout = () => { if ($('#current-page')) layoutTabs($('#current-page')); renderThumbs(); };
    if (document.fonts) { document.fonts.addEventListener('loadingdone', relayout); document.fonts.ready.then(relayout); }

    // Browser preview / tests: index.html#load=<pub2json output or .pbe>
    const m = /#load=(.+)$/.exec(location.hash);
    if (m) {
      fetch(decodeURIComponent(m[1])).then((r) => r.json()).then((data) => {
        const name = decodeURIComponent(m[1]).split('/').pop();
        if (Array.isArray(data)) loadDoc(PubImporter.convert(data, name), name.replace(/\.json$/i, '.pbe'));
        else loadDoc(data, name);
        document.body.dataset.loaded = '1';
      });
    }
  }

  window.pubEditor = { state, commands, confirmUnsaved, startEditing: (id) => startEditing(findObj(id)), select, finishEditing, gotoPage, setZoom, newFromTemplate, preparePrint, extractAssets, autoSave, loadGoogleFonts, collectFonts, loadPrintFonts };
  init();
})();
