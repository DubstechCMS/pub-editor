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
    return state.doc.pages.concat(state.doc.master ? [state.doc.master] : [], state.doc.masters || []); // 1.7: extra masters
  }

  // While the master page is being edited it stands in for the current page.
  function curPage() {
    if (state.editMaster && state.doc.master) {
      const pg = state.doc.pages[state.page], m = pgEditTarget(); // 1.7: master being edited
      m.w = pg.w; m.h = pg.h;
      return m;
    }
    return state.doc.pages[state.page];
  }

  // ---------- pictures (1.8) ----------
  // doc.assets holds every picture once ({ content id: data URL }, see
  // assets.js); objects refer to it with o.asset. The DOM gets blob: URLs
  // (a smaller screen copy of very large pictures, full size for print), the
  // main process gets each picture once and writes it when saving.
  const PA = window.PubAssets;
  const assetsSent = new Set(); // ids the main process has

  // Bring a document's pictures into the shared table (content ids; inline
  // pictures of older files moved there) and register them for display.
  function extractAssets(doc, fromMain) {
    const fresh = convertMetafiles(doc);
    PA.normalizeDoc(doc);
    for (const [id, data] of Object.entries(doc.assets)) { PA.register(id, data); if (fromMain && !fresh.has(data)) assetsSent.add(id); }
    return doc;
  }

  // WMF/EMF clip art (older Publisher files) becomes SVG, which the browser
  // can show and print; also for .pbe files saved before 1.9.1. The objects
  // get the SVG inline and normalizeDoc() stores it under its own id.
  function convertMetafiles(doc) {
    const fresh = new Set();
    const conv = PubImporter.metafileToSvg;
    const assets = doc && doc.assets;
    if (!conv || !assets) return fresh;
    const repl = {};
    for (const [k, v] of Object.entries(assets)) {
      const svg = typeof v === 'string' && conv(v);
      if (svg) { repl[k] = svg; fresh.add(svg); }
    }
    if (!Object.keys(repl).length) return fresh;
    const pages = (doc.pages || []).concat(doc.masters || [], doc.master ? [doc.master] : []);
    for (const p of pages) {
      for (const o of p.objects || []) if (o.asset && repl[o.asset]) { o.src = repl[o.asset]; delete o.asset; }
      if (p.bg && p.bg.asset && repl[p.bg.asset]) { p.bg.src = repl[p.bg.asset]; delete p.bg.asset; }
    }
    for (const k of Object.keys(repl)) delete assets[k];
    return fresh;
  }

  // Store a picture (data URL) in the current document, returns its id.
  function storeAsset(src) {
    const id = PA.put(src);
    const assets = state.doc.assets = state.doc.assets || {};
    if (!assets[id]) assets[id] = PA.data(id) || src;
    return id;
  }

  // Data URL of a picture (for building blocks, checks, the picture size).
  function assetData(id) { return (state.doc && state.doc.assets && state.doc.assets[id]) || PA.data(id) || ''; }

  // Pictures drawn now are for thumbnails / previews ('thumb') or the screen.
  let renderTier = 'screen';
  function asThumb(fn) {
    const old = renderTier;
    renderTier = 'thumb';
    try { return fn(); } finally { renderTier = old; }
  }

  // URL to show the picture of image object o (tier: see PubAssets.url).
  function imgUrl(o, assets, tier = renderTier) {
    if (o.asset) {
      if (!PA.has(o.asset)) { const d = (assets && assets[o.asset]) || assetData(o.asset); if (d) PA.register(o.asset, d); }
      return PA.url(o.asset, tier) || '';
    }
    if (o.src && /^data:/i.test(o.src)) return PA.url(PA.put(o.src), tier);
    return o.src || '';
  }

  // A smaller copy of a large picture is ready: use it on screen.
  PA.onCopy((id, tier, url) => {
    const fits = (e) => !e.closest('#print-root') && (e.dataset.tier || 'screen') === tier;
    for (const im of document.querySelectorAll(`img[data-asset="${id}"]`)) if (fits(im)) im.src = url;
    for (const d of document.querySelectorAll(`.page-bg[data-asset="${id}"]`)) if (fits(d)) d.style.backgroundImage = `url("${url}")`;
  });

  // Objects copied from another document bring their pictures along.
  function adoptAssets(objs) {
    for (const o of objs) if (o && o.asset && !(state.doc.assets || {})[o.asset] && PA.data(o.asset)) storeAsset(PA.data(o.asset));
  }

  // Forget pictures of documents no longer open (unless still on the clipboard).
  function pruneAssets() {
    const keep = new Set(Object.keys(state.doc.assets || {}));
    if (state.clipboard) for (const id of PA.usedIds(state.clipboard)) if (PA.has(id)) keep.add(id);
    PA.prune(keep);
    for (const id of [...assetsSent]) if (!keep.has(id)) assetsSent.delete(id);
    if (api && api.assetRetain) api.assetRetain([...keep]).then(() => {}, () => {});
  }

  // Send pictures the main process does not have yet.
  async function syncAssets(ids) {
    if (!api || !api.assetPut) return;
    const add = {};
    let n = 0;
    for (const id of ids) if (!assetsSent.has(id)) { const d = assetData(id); if (d) { add[id] = d; n++; } }
    if (!n) return;
    await api.assetPut(add);
    for (const id of Object.keys(add)) assetsSent.add(id);
  }

  // The document as JSON without pictures, and the pictures it uses.
  function docBody(doc) {
    const { assets, ...rest } = doc; // eslint-disable-line no-unused-vars
    const body = JSON.stringify(rest);
    return { body, ids: PA.usedIds(body).filter((id) => assetData(id)) };
  }

  // The whole file in one string (browser version, templates in localStorage).
  function docFile(doc) {
    const { body, ids } = docBody(doc);
    const a = {};
    for (const id of ids) a[id] = assetData(id);
    return body.replace(/\}\s*$/, '') + (body.trim() === '{}' ? '' : ',') + '"assets":' + JSON.stringify(a) + '}';
  }

  // Save body + pictures through the main process (send missing pictures once).
  async function writeWithAssets(send, ids) {
    await syncAssets(ids);
    let r = await send();
    if (r && r.missing) {
      for (const id of r.missing) assetsSent.delete(id);
      await syncAssets(r.missing);
      r = await send(r.path);
    }
    return r;
  }

  // ---------- undo ----------
  // A snapshot keeps every page as its own JSON string. Pages that did not
  // change between two snapshots share one string, so 100 undo steps of a
  // large document cost little more than one copy; undo parses and redraws
  // only the pages that differ. Pictures are not part of snapshots.
  // merge (data source) and catalog: "Seriendruck aufheben", a new data
  // source and the catalog settings are undone like any other change.
  const SNAP_KEYS = ['guides', 'layout', 'styles', 'meta', 'scheme', 'pageNum', 'merge', 'catalog'];

  function snapshot() {
    const prev = state.undo.length ? state.undo[state.undo.length - 1] : null;
    const share = (str, old) => (old !== undefined && old === str ? old : str);
    const pages = state.doc.pages.map((p, i) => { const j = JSON.stringify(p); return prev ? share(j, prev.pages[i]) : j; });
    const masters = (state.doc.masters || []).map((p, i) => { const j = JSON.stringify(p); return prev && prev.masters ? share(j, prev.masters[i]) : j; });
    const master = state.doc.master ? JSON.stringify(state.doc.master) : null;
    const rest = {};
    for (const k of SNAP_KEYS) rest[k] = state.doc[k] || null;
    const r = JSON.stringify(rest);
    return { pages, masters: state.doc.masters ? masters : null, master: prev && prev.master === master ? prev.master : master, rest: prev && prev.rest === r ? prev.rest : r };
  }

  function checkpoint() {
    state.undo.push(snapshot());
    if (state.undo.length > 100) state.undo.shift();
    state.redo = [];
    state.dirty = true;
    updateTitle();
  }

  function restore(snap) {
    const cur = snapshot();
    const changed = new Set();
    state.doc.pages = snap.pages.map((j, i) => {
      if (cur.pages[i] === j && state.doc.pages[i]) return state.doc.pages[i];
      changed.add(i);
      return JSON.parse(j);
    });
    const mastersSame = snap.masters && cur.masters && snap.masters.length === cur.masters.length && snap.masters.every((j, i) => j === cur.masters[i]);
    if (!mastersSame) state.doc.masters = snap.masters ? snap.masters.map((j) => JSON.parse(j)) : undefined;
    const masterSame = snap.master === cur.master;
    if (!masterSame) state.doc.master = snap.master ? JSON.parse(snap.master) : undefined;
    if (snap.rest !== cur.rest) {
      const s = JSON.parse(snap.rest);
      const hadMerge = !!state.doc.merge;
      for (const k of SNAP_KEYS) state.doc[k] = s[k] || undefined;
      if (state.doc.merge && !hadMerge) state.preview = true;
    }
    state.page = Math.min(state.page, state.doc.pages.length - 1);
    if (state.selected && !findObj(state.selected)) state.selected = null;
    state.editing = null;
    renderAll();
    return { changed, all: !mastersSame || !masterSame || snap.rest !== cur.rest || snap.pages.length !== cur.pages.length };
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
      if (o.asset) { img.dataset.asset = o.asset; if (renderTier === 'thumb') img.dataset.tier = 'thumb'; }
      const u = imgUrl(o, assets);
      if (u) img.src = u;
      img.draggable = false;
      placeImage(img, o);
      applyImageAdjust(img, o);
    } else if (o.type === 'text') {
      if (o.fill && o.fill !== 'none') d.style.background = o.fill;
      d.style.padding = (o.pad || [3.6, 3.6, 3.6, 3.6]).map((v) => v * PX + 'px').join(' ');
      d.style.justifyContent = o.valign === 'middle' ? 'center' : o.valign === 'bottom' ? 'flex-end' : 'flex-start';
      const c = el('div', 'content', d);
      c.innerHTML = o.html || '<p><br></p>';
      if (o.vertical) { c.style.writingMode = 'vertical-rl'; c.style.height = '100%'; } // 1.10: Textrichtung
      if (o.cols > 1) {
        // Text flows into the next column at the bottom of the frame.
        Object.assign(c.style, { columnCount: o.cols, columnGap: (o.colGap || 0) * PX + 'px', columnFill: 'auto', height: '100%' });
      }
    } else if (o.type === 'table') {
      renderTable(d, o);
    }
    applyEffects(d, o);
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
    lvDecorate(d, o);
    obDecorate(d, o);
    return d;
  }

  function dashArray(o) {
    const lv = lvDash(o);
    if (lv !== null) return lv;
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
    renderPageBg(inner, page);
    if (interactive) renderLayoutGuides(inner, page);
    if (interactive && state.doc.guides) {
      for (const [axis, list] of Object.entries(state.doc.guides)) {
        list.forEach((v, i) => {
          const gl = el('div', 'ruler-guide ' + axis, p);
          gl.dataset.axis = axis; gl.dataset.index = i;
          if (axis === 'x') gl.style.left = v * PX * zoom + 'px'; else gl.style.top = v * PX * zoom + 'px';
        });
      }
    }
    const master = pgMasterFor(page); // 1.7: per-page master, two-page masters, "Keine"
    if (master && page !== master) {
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
  // data-tabs holds tokens like "200.0r." : position in pt from the left edge
  // of the text area, alignment (l/r/c/d, default left) and a leader character.
  function parseTabStops(p) {
    return (p.dataset.tabs || '').split(' ').filter(Boolean).map((tok) => {
      const m = /^(-?[0-9.]+)([lrcd]?)(.?)$/.exec(tok) || [tok, tok, '', ''];
      return { pos: parseFloat(m[1]) * PX, align: m[2] || 'l', leader: m[3] || '' };
    }).filter((s) => !isNaN(s.pos)).sort((a, b) => a.pos - b.pos);
  }

  // Width of the content between a tab and the next tab (or the paragraph
  // end) on the tab's line; for decimal tabs only up to the decimal separator.
  function tabSegmentWidth(t, decimal) {
    const p = t.closest('p');
    const r = document.createRange();
    r.setStartAfter(t);
    const next = $$('.tab', p).find((x) => x !== t && (t.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING));
    if (next) r.setEndBefore(next); else r.setEnd(p, p.childNodes.length);
    if (decimal) {
      const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      let tn;
      while ((tn = w.nextNode())) {
        if (!r.intersectsNode(tn) || t.contains(tn)) continue;
        const i = tn.data.search(/[,.]/);
        if (i >= 0) { r.setEnd(tn, i); break; }
      }
    }
    const rects = [...r.getClientRects()].filter((x) => x.width > 0);
    if (!rects.length) return 0;
    const top = rects[0].top;
    const line = rects.filter((x) => Math.abs(x.top - top) < 2);
    return Math.max(...line.map((x) => x.right)) - Math.min(...line.map((x) => x.left));
  }

  function layoutTabs(root) {
    for (const p of $$('p', root)) {
      const tabs = $$('.tab', p);
      if (!tabs.length) continue;
      p.style.position = 'relative';
      const cs = getComputedStyle(p);
      const indent = parseFloat(cs.marginLeft) || 0;
      const right = indent + p.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
      // Publisher ignores tab stops beyond the text box's right edge and uses
      // the default stops instead (e.g. a footer style copied into a narrower box).
      const stops = parseTabStops(p).filter((s) => s.pos <= right + 0.5);
      // A hanging indent acts as an extra left stop (bullets, numbering).
      if ((parseFloat(cs.textIndent) || 0) < 0 && !stops.some((s) => Math.abs(s.pos - indent) < 1)) {
        stops.push({ pos: indent, align: 'l', leader: '' });
        stops.sort((a, b) => a.pos - b.pos);
      }
      for (const t of tabs) { t.style.width = '0px'; t.removeAttribute('data-leader'); }
      const scale = p.getBoundingClientRect().width / (p.offsetWidth || 1) || 1;
      // Tab positions count from the text area, not from the indented edge.
      const base = p.getBoundingClientRect().left - indent * scale;
      for (const t of tabs) {
        const pos = (t.getBoundingClientRect().left - base) / scale;
        let stop = stops.find((s) => s.pos > pos + 0.25);
        if (stop === undefined) {
          // Default stops: every 1.27 cm, or the document's own interval (imported files).
          const step = ((state.doc && state.doc.defaultTab) || 36) * PX;
          stop = { pos: (Math.floor((pos + 0.25) / step) + 1) * step, align: 'l', leader: '' };
        }
        let width = stop.pos - pos;
        if (stop.align !== 'l') {
          const seg = tabSegmentWidth(t, stop.align === 'd') / scale;
          width -= stop.align === 'c' ? seg / 2 : seg;
        }
        // A stop past the right edge ends the tab at the edge, so the tab
        // does not drag the word before it onto the next line.
        if (pos + width > right) width = right - pos;
        t.style.width = Math.max(width, 1) + 'px';
        if (stop.leader) t.setAttribute('data-leader', stop.leader);
        // A tab that pushes the following text onto the next line collapses,
        // which matches how the original program treats a tab past the edge.
        const next = nextTextPos(t);
        if (next && next.top >= t.getBoundingClientRect().bottom - 1) { t.style.width = '0px'; t.removeAttribute('data-leader'); }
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
    if (!m || !m.rows) return [];
    // 1.10: recipients left out in "Empfängerliste bearbeiten"
    if (m.exclude && m.exclude.length) { const ex = new Set(m.exclude); return m.rows.filter((_, i) => !ex.has(i)); }
    return m.rows;
  }

  // Field names in document order (first occurrence).
  function docFields() {
    const names = [];
    for (const p of allPages()) for (const o of p.objects) {
      if (o.type !== 'text' && o.type !== 'table') continue;
      for (const m of objHtml(o).matchAll(/data-field="([^"]*)"/g)) {
        const n = m[1].replace(/&quot;/g, '"');
        if (!names.includes(n) && !n.startsWith('#') && !n.startsWith('@')) names.push(n);
      }
    }
    return names;
  }

  function fillFields(root, record) {
    for (const f of $$('.field', root)) {
      const name = f.dataset.field;
      if (name.startsWith('@')) { fillCompanyField(f, name); continue; }
      if (name.startsWith('#')) { if (!record) f.textContent = pgFieldPlaceholder(name, f); continue; }
      f.textContent = record ? (record[name] ?? '') : `«${name}»`;
    }
  }

  function fillPageNumbers(root, n, total) {
    if (pgFillNumbers(root, n, total)) return; // 1.7: number format, start, date, file name
    for (const f of $$('.field[data-field="#Seite"]', root)) f.textContent = String(n);
    for (const f of $$('.field[data-field="#Seiten"]', root)) f.textContent = String(total);
  }

  function placeholderHtml(c) {
    const clone = c.cloneNode(true);
    fillFields(clone, null);
    flowCleanClone(clone, c);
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
    // The page is rebuilt from the model: keep what is being typed (e.g. a
    // data source loaded or a dialog applied while a text box is in edit mode).
    if (state.editing && objEl(state.editing)) finishEditing();
    const canvas = $('#canvas');
    canvas.innerHTML = '';
    if (!state.doc) return;
    const page = curPage();
    const p = renderPage(page, state.zoom, true);
    p.id = 'current-page';
    canvas.appendChild(p);
    lvSpreadCanvas(canvas, p);
    polMasterPair(canvas, p); // 1.8: two-page master halves side by side
    const sel = el('div', null, p); sel.id = 'selection'; sel.hidden = true;
    for (const h of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) { const hd = el('div', 'h', sel); hd.dataset.h = h; }
    el('div', 'rot', sel).title = 'Drehen (Umschalt: in 15°-Schritten)';
    el('div', 'snap-line x', p).hidden = true;
    el('div', 'snap-line y', p).hidden = true;
    fillFields(p, previewRecord());
    if (!state.editMaster) fillPageNumbers(p, state.page + 1, state.doc.pages.length);
    document.body.classList.toggle('editing-master', !!state.editMaster);
    $('#master-btn').classList.toggle('on', !!state.editMaster);
    layoutFlow(p, previewRecord());
    layoutTabs(p);
    polBaselineApply(canvas); // 1.8
    markOverflow(p);
    updateSelection();
    updateMergeUi();
    requestAnimationFrame(drawRulers);
    $('#status-page').textContent = `Seite ${state.page + 1} von ${state.doc.pages.length}`;
  }

  // Page thumbnails (1.8): a thumbnail is redrawn only when its page (or
  // something every page shows: master pages, styles, the preview record …)
  // changed, and only when it is scrolled into view.
  let thumbTimer = null;
  let thumbCache = []; // per page index: { sig, t }
  let thumbObserver = null;

  function thumbGlobalSig() {
    const d = state.doc;
    let company = '';
    try { company = localStorage.getItem(COMPANY_KEY) || ''; } catch (_) { /* no storage */ }
    return JSON.stringify([d.master || null, d.masters || null, d.styles || null, d.scheme || null, d.pageNum || null, d.layout || null,
      d.defaultTab || null, previewRecord() || null, d.pages.length, company]);
  }

  function drawThumb(t) {
    const job = t._thumb;
    if (!job || job.done) return;
    job.done = true;
    const { page, i } = job;
    const mini = $('.mini', t);
    mini.innerHTML = '';
    const scale = 110 / (page.w * PX);
    const rp = asThumb(() => renderPage(page, scale, false));
    fillFields(rp, previewRecord());
    fillPageNumbers(rp, i + 1, state.doc.pages.length);
    mini.appendChild(rp);
    layoutFlow(rp, previewRecord());
    layoutTabs(mini);
  }

  function renderThumbs(now, force) {
    clearTimeout(thumbTimer);
    const run = () => {
      if (!state.doc) return;
      const box = $('#thumbs');
      if (force) thumbCache = [];
      if (!thumbObserver && typeof IntersectionObserver === 'function') {
        thumbObserver = new IntersectionObserver((ents) => {
          for (const e of ents) if (e.isIntersecting) { thumbObserver.unobserve(e.target); drawThumb(e.target); }
        }, { root: $('#pages-pane'), rootMargin: '400px 0px' });
      }
      const g = thumbGlobalSig();
      const list = [];
      const fresh = [];
      state.doc.pages.forEach((page, i) => {
        const sig = g + '|' + i + '|' + JSON.stringify(page);
        const c = thumbCache[i];
        if (c && c.sig === sig && c.page === page) { c.t.classList.toggle('active', i === state.page); list.push(c.t); return; }
        const t = el('div', 'thumb' + (i === state.page ? ' active' : ''));
        const frame = el('div', 'frame', t);
        const scale = 110 / (page.w * PX);
        const mini = el('div', 'mini', frame);
        mini.style.width = page.w * PX * scale + 'px';
        mini.style.height = page.h * PX * scale + 'px';
        el('div', null, t).textContent = i + 1;
        t.addEventListener('click', () => gotoPage(i));
        t._thumb = { page, i, done: false };
        thumbCache[i] = { sig, t, page };
        list.push(t);
        fresh.push(t);
      });
      thumbCache.length = state.doc.pages.length;
      const kids = box.children;
      const same = kids.length === list.length && list.every((t, i) => kids[i] === t);
      if (!same) box.replaceChildren(...list);
      if (!fresh.length) return;
      // draw what is visible now, the rest when it is scrolled into view
      const pane = $('#pages-pane');
      const r = pane ? pane.getBoundingClientRect() : null;
      for (const t of fresh) {
        const b = t.getBoundingClientRect();
        const visible = !thumbObserver || !r || !r.height || (b.bottom >= r.top - 400 && b.top <= r.bottom + 400);
        if (visible && r && r.height) drawThumb(t);
        else if (thumbObserver) thumbObserver.observe(t);
        else drawThumb(t);
      }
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
    flowSchedule();
    const sel = $('#selection');
    if (!sel) return;
    const objs = selObjs();
    if (!objs.length) { sel.hidden = true; $('#status-pos').textContent = ''; groupTableSync(); updateRibbonState(); return; }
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
    groupTableSync();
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
    setZoom(Math.min((wrap.clientWidth - 60) / (pg.w * PX * lvViewPages()), (wrap.clientHeight - 60) / (pg.h * PX)));
  }

  function zoomToWidth() {
    const wrap = $('#canvas-wrap');
    setZoom((wrap.clientWidth - 80) / (curPage().w * PX * lvViewPages()));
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
        if (o && d && !flowSetHtml(o, placeholderHtml($('.content', d)))) o.html = placeholderHtml($('.content', d));
      }
      // 1.8: only the pages are serialized here; the main process adds the
      // pictures and writes the file.
      const { body, ids } = docBody(state.doc);
      const meta = { name: state.name, path: state.path };
      if (api.recoveryWriteDoc) await writeWithAssets(() => api.recoveryWriteDoc(state.docId, meta, body, ids), ids);
      else await api.recoveryWrite(state.docId, meta, docFile(state.doc));
    } catch (_) { /* best effort */ }
    state.autoSaving = false;
  }

  async function offerRecovery() {
    if (!api || polSecondWindow()) return; // 1.8: the first window offers recovery
    const list = await api.recoveryList().catch(() => []);
    for (const m of list) {
      const when = new Date(m.time).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
      const r = await dialog('Nicht gespeicherte Arbeit gefunden',
        `<p>„${escHtml(m.name || 'Unbenannt')}“ wurde zuletzt am ${when} automatisch gesichert, aber nicht gespeichert.</p><p>Möchten Sie diesen Stand wiederherstellen?</p>`,
        ['Wiederherstellen', 'Verwerfen', 'Später']);
      if (r === 2) return;
      if (r === 1) { await api.recoveryClear(m.id); continue; }
      if (api.recoveryLoadDoc) loadDoc(await api.recoveryLoadDoc(m.id), m.name, m.path || null, true);
      else loadDoc(JSON.parse(await api.recoveryLoad(m.id)), m.name, m.path || null);
      state.docId = m.id; // keep the copy until the user saves
      state.dirty = true;
      updateTitle();
      status('Wiederhergestellt. Bitte speichern.');
      return;
    }
  }

  // fromMain: the main process already has the document's pictures.
  function loadDoc(doc, name, path, fromMain) {
    clearRecovery();
    state.docId = newDocId();
    state.doc = extractAssets(doc, fromMain);
    pruneAssets();
    thumbCache = [];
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
    polDocLoaded(); // 1.8
  }

  function loadResult(r) {
    if (!r) return;
    if (r.kind === 'pub') {
      const doc = PubImporter.convert(r.events, r.name, r.assets);
      loadDoc(doc, r.name.replace(/\.pub$/i, '.pbe'), null, true);
      status(`${r.name} wurde importiert.`);
    } else {
      loadDoc(r.doc, r.name, r.path, true);
    }
  }

  async function openFile() {
    hideBackstage();
    if (polOpenInNewWindow({ dialog: true })) return; // 1.8: new window
    if (!(await confirmUnsaved())) return;
    if (api) {
      try { loadResult(await api.openFile()); } catch (e) { status('Öffnen fehlgeschlagen: ' + e.message); }
    } else {
      $('#file-input').click();
    }
  }

  function serialize() {
    if (state.editing) finishEditing();
    return docFile(state.doc);
  }

  async function save(asNew) {
    hideBackstage();
    if (state.editing) finishEditing();
    if (api && api.saveDoc) {
      // 1.8: the pages go to the main process, which adds the pictures it
      // already has and writes the file without blocking the editor.
      const { body, ids } = docBody(state.doc);
      const r = await writeWithAssets((p) => api.saveDoc(body, ids, p || (asNew ? null : state.path)), ids);
      if (!r || r.missing) { if (r) status('Speichern fehlgeschlagen.'); return false; }
      state.path = r.path; state.name = r.name;
    } else if (api) {
      const r = await api.saveFile(serialize(), asNew ? null : state.path);
      if (!r) return false;
      state.path = r.path; state.name = r.name;
    } else {
      const data = serialize();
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
        layoutFlow(pg, rec);
        rendered.push({ el: pg, w: page.w, h: page.h });
      }
    }
    let first = state.doc.pages[idx[0] || 0];
    if (opts.booklet && rendered.length) {
      first = pgImpose(root, rendered, opts.booklet); // 1.7: booklet / folded card
    } else if (opts.nup && rendered.length) {
      first = impose(root, rendered, opts.nup);
    } else {
      for (const r of rendered) root.appendChild(r.el);
    }
    let st = $('#page-size-style');
    if (!st) { st = el('style', null, document.head); st.id = 'page-size-style'; }
    st.textContent = `@page { size: ${first.w}pt ${first.h}pt; margin: 0; }`;
    root.style.display = 'block';
    flowFix(root);
    layoutTabs(root);
    polBaselineApply(root); // 1.8
    clipOverflowAll(root);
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
      ${pgPrintOptsHtml()}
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
      booklet: pgPrintOptsRead(),
      nup: $('#o-nup').value === '1' && !pgPrintOptsRead() ? { sheet: SHEETS[$('#o-sheet').value], fill: $('#o-fill').value === '1', gap: +$('#o-gap').value / 25.4 * 72, marks: $('#o-marks').checked } : null,
    };
  }

  // #print-root is hidden on screen, so fonts used only there are not loaded
  // yet. Load them before printing, or the PDF would miss them (font-display:
  // block even hides the text while a font loads).
  // Print and PDF use the pictures in full size (the screen may show smaller
  // copies of very large pictures); wait until they are decoded.
  function printFullRes(root) {
    for (const im of root.querySelectorAll('img[data-asset]')) {
      const full = PA.url(im.dataset.asset, true);
      delete im.dataset.tier;
      if (full && im.getAttribute('src') !== full && !/^data:/.test(im.getAttribute('src') || '')) im.src = full;
    }
    for (const d of root.querySelectorAll('.page-bg[data-asset]')) {
      const full = PA.url(d.dataset.asset, true);
      delete d.dataset.tier;
      if (full) d.style.backgroundImage = `url("${full}")`;
    }
  }

  async function printImagesReady(root) {
    const imgs = [...root.querySelectorAll('img')];
    if (!imgs.length) return;
    await Promise.race([
      Promise.all(imgs.map((im) => (im.decode ? im.decode().catch(() => null) : null))),
      new Promise((r) => setTimeout(r, 15000)),
    ]);
  }

  async function loadPrintFonts() {
    const root = $('#print-root');
    if (!root) return;
    printFullRes(root);
    await printImagesReady(root);
    if (!document.fonts) return;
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
    const untitle = tfPrintTitle();
    try {
      if (api) {
        const out = await api.exportPdf({ suggestedName: state.name.replace(/\.pbe$/i, '') + '.pdf', widthIn: first.w / 72, heightIn: first.h / 72 });
        if (out) status('PDF gespeichert: ' + out);
      } else {
        window.print();
      }
    } finally { untitle(); }
  }

  async function print(merge) {
    hideBackstage();
    if (merge === true && !mergeRows().length) { status('Bitte zuerst eine Datenquelle oder Nummerierung festlegen.'); return; }
    const o = await outputDialog('print', merge === true);
    if (!o) return;
    preparePrint(o.merge, o);
    await loadPrintFonts();
    const untitle = tfPrintTitle();
    try { if (api) await api.print(); else window.print(); } finally { untitle(); }
  }

  // ---------- selection and mouse interaction ----------

  function toPagePt(ev) {
    const r = $('#current-page').getBoundingClientRect();
    return { x: (ev.clientX - r.left) / (state.zoom * PX), y: (ev.clientY - r.top) / (state.zoom * PX) };
  }

  function select(id) {
    if (state.editing && state.editing !== id) finishEditing();
    state.selected = id;
    state.extra = groupExtra(id);
    updateSelection();
  }

  function selObjs() {
    if (!state.doc) return [];
    const page = curPage().objects;
    return [state.selected, ...state.extra].filter(Boolean).map(findObj).filter((o) => o && page.includes(o));
  }

  function setSelection(ids) {
    if (state.editing) finishEditing();
    ids = expandGroups(ids);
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
    const xs = [], ys = [];
    // 1.10: Seitenentwurf › Ausrichten an Führungslinien / Objekten
    if (viewPref('snap-guides', true)) {
      const lg = layoutLines(pg);
      xs.push(0, pg.w / 2, pg.w, ...lg.xs);
      ys.push(0, pg.h / 2, pg.h, ...lg.ys);
      const g = state.doc.guides || {};
      xs.push(...(g.x || [])); ys.push(...(g.y || []));
    }
    if (viewPref('snap-objects', true)) for (const o of pg.objects) {
      if (exclude.includes(o) || o.hidden) continue;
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
    obSnapShown(sx, sy);
  }

  function startEditing(o, ev) {
    if (wordArtEditHook(o)) return;
    const d = objEl(o.id);
    if (!d) return;
    state.selected = o.id;
    state.extra = [];
    state.editing = o.id;
    state.editStart = o.html;
    state.editSnap = snapshot();
    flowStartEdit(o);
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
    if (o && o.type === 'table') { finishCellEdit(o); return; }
    const d = objEl(id);
    state.editing = null;
    const fresh = state.obFresh;
    state.obFresh = null;
    if (o && d) {
      const c = $('.content', d);
      c.contentEditable = 'false';
      d.classList.remove('editing');
      const html = placeholderHtml(c);
      if (fresh && fresh.id === id && !hasText(html)) {
        // F2 / double click on a shape and nothing typed: the shape stays without text
        delete o.html;
        if (fresh.valign === undefined) delete o.valign;
        d.replaceWith(renderObj(o, state.doc.assets));
      } else if (flowCommit(o, html)) { /* linked text box */ } else if (html !== state.editStart) {
        state.undo.push(state.editSnap);
        if (state.undo.length > 100) state.undo.shift();
        state.redo = [];
        o.html = html;
        applyAutofit(o);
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
    if ((rotHandle || handle) && groupHandleDown(ev, pt, handle, rotHandle)) return;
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
      if (tableMouseDown(ev, objDiv, pt)) return;
      const o = findObj(objDiv.dataset.id);
      if (state.editing === o.id) return; // let the caret move
      ev.preventDefault();
      if (ev.shiftKey || ev.ctrlKey || ev.metaKey) { toggleSelect(o.id); return; }
      // a click on a member of the selected group picks just that member (on mouse up)
      const child = o.group && selGroup() === o.group ? o.id : null;
      if (!selObjs().includes(o)) select(o.id);
      const objs = selObjs();
      drag = { mode: 'move', start: pt, objs, origs: objs.map((x) => ({ x: x.x, y: x.y })), moved: false, child };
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
    if (TABLE_DRAGS[drag.mode]) { tableDragMove(ev, pt); return; }
    if (drag.mode === 'gresize' || drag.mode === 'grotate') { groupDragMove(ev, pt); return; }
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
    if (TABLE_DRAGS[dd.mode]) { tableDragUp(dd, ev); return; }
    if (dd.mode === 'gresize' || dd.mode === 'grotate') { if (dd.moved) { renderCanvas(); renderThumbs(); } return; }
    if (dd.mode === 'move' && dd.child && !dd.moved) { state.selected = dd.child; state.extra = []; updateSelection(); return; }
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
      const ids = curPage().objects.filter((o) => !o.locked && !o.hidden && o.x >= x0 && o.y >= y0 && o.x + o.w <= x1 && o.y + o.h <= y1).map((o) => o.id);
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
        o = { id: freshId(), type: 'shape', x, y, w, h, vw: w, vh: h, d: SHAPES[dd.tool].d(w, h), fill: SHAPES[dd.tool].open ? 'none' : '#dce6f1', stroke: '#2d4a6b', strokeWidth: 1 };
      } else if (dd.tool === 'ellipse') {
        o = { id: freshId(), type: 'shape', x, y, w, h, vw: w, vh: h, d: `M0,${h / 2} A${w / 2},${h / 2} 0 1 0 ${w},${h / 2} A${w / 2},${h / 2} 0 1 0 0,${h / 2} Z`, fill: '#dce6f1', stroke: '#2d4a6b', strokeWidth: 1 };
      } else {
        o = { id: freshId(), type: 'shape', x, y, w, h, vw: w, vh: h, d: `M0,0 L${w},0 L${w},${h} L0,${h} Z`, fill: '#dce6f1', stroke: '#2d4a6b', strokeWidth: 1 };
      }
      if (SHAPES[dd.tool] && o.type === 'shape') o.shape = dd.tool;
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
    if (tableDblClick(ev)) return;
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
    if (o && o.type === 'table') return tableWithText(o, fn);
    if (!o || (o.type !== 'text' && !obShapeText(o))) return false;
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
    const html = placeholderHtml(c);
    if (!flowSetHtml(o, html)) o.html = html;
    fillFields(c, previewRecord());
    layoutTabs(d);
    applyAutofit(o);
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
    if (!o || (o.type !== 'text' && o.type !== 'table' && !obShapeText(o)) || !objEl(o.id)) return null;
    let node = state.editing === o.id && getSelection().anchorNode;
    if (!node || !objEl(o.id).contains(node)) node = $('.content span', objEl(o.id)) || $('.content', objEl(o.id));
    if (node.nodeType === 3) node = node.parentElement;
    const cs = getComputedStyle(node);
    return { size: parseFloat(cs.fontSize) / PX, family: cs.fontFamily.split(',')[0].replace(/["']/g, '').trim() };
  }

  function updateRibbonState() {
    paritySync();
    obSync();
    effectsSync();
    tfSync();
    syncAutofitUi();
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
      if (o.type === 'text' || o.type === 'table') for (const m of objHtml(o).matchAll(/font-family:\s*(?:&quot;|["'])?([^;'"&,]+)/g)) set.add(m[1].trim());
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
    for (const o of sel) { flowDetach(o); objs.splice(objs.indexOf(o), 1); }
    state.selected = null; state.extra = [];
    renderCanvas(); renderThumbs();
  }

  function copySelected(cut) {
    const sel = selObjs();
    if (!sel.length || state.editing) return false;
    state.clipboard = JSON.stringify(sel.map(flowCopy));
    state.pasteCount = 0;
    shareClipboard(sel);
    if (cut) deleteSelected();
    return true;
  }

  function pasteObj() {
    if (!state.clipboard || state.editing) return false;
    checkpoint();
    const list = JSON.parse(state.clipboard);
    adoptAssets(list);
    state.pasteCount = (state.pasteCount || 0) + 1;
    const ids = [];
    for (const o of list) {
      o.id = freshId(); o.x += 10 * state.pasteCount; o.y += 10 * state.pasteCount;
      curPage().objects.push(o);
      ids.push(o.id);
    }
    remapGroups(ids.map(findObj));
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
      const o = flowCopy(src);
      o.id = freshId(); o.x += 10; o.y += 10;
      curPage().objects.push(o);
      ids.push(o.id);
    }
    remapGroups(ids.map(findObj));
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
    ['Bild auf / Bild ab', 'Vorherige / nächste Seite'], ['Strg+F / Strg+H', 'Suchen / Ersetzen'],
    ['Strg+Umschalt+G', 'Gruppieren / Gruppierung aufheben'], ['Tab / Umschalt+Tab (in Tabelle)', 'Nächste / vorherige Zelle'],
    ['Rechtsklick', 'Kontextmenü für Objekt, Text oder Seite'], ['F1', 'Diese Übersicht'],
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
      <p style="display:flex;gap:14px;align-items:center"><img src="icon.png" width="56" height="56" alt=""><span><b>Publitor</b>${v ? ' · Version ' + v : ''}<br>Kostenloses Layoutprogramm (DTP), öffnet und bearbeitet .pub-Dateien.</span></p>
      <p>Von DubstechCMS. Quellcode und Updates: <code>github.com/DubstechCMS/pub-editor</code></p>
      <p>Lizenz: PolyForm Shield 1.0.0. Kostenlos nutzen und weitergeben erlaubt, Verkauf als konkurrierendes Produkt nicht.</p>
      <p class="hint">Das Öffnen von .pub-Dateien nutzt libmspub (MPL 2.0) und librevenge. Mitgelieferte Schriften: Google Fonts (OFL, Apache, UFL). Synonyme: OpenThesaurus (LGPL). Silbentrennung: hyph-utf8 (MIT). WMF/EMF: rtf.js (MIT). Einzelheiten in der Hilfe (F1).</p>
      <p class="hint">Kein Microsoft-Code. „Publisher“ ist eine Marke von Microsoft; dieses Programm steht in keiner Verbindung dazu.</p>`, ['OK']);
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
    if (!sel.length || alignUnits(how)) return;
    checkpoint();
    const pg = curPage();
    const ref = obAlignRef() || (sel.length > 1 ? bboxOf(sel) : layoutLines(pg).box);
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
    if (!sel.length || rotateGroupBy(deg)) return;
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
      if (horiz) drawRulerTabs(ctx, origin, rect.height);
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
      const key = storeAsset(src);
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
    const t = window.PubTemplates && window.PubTemplates[key];
    if (t && polOpenInNewWindow(() => ({ doc: { json: JSON.stringify(t.make()), name: t.name + '.pbe' } }))) return; // 1.8
    if (!(await confirmUnsaved())) return;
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
        const conv = await api.convertPub(f);
        const d = extractAssets(Array.isArray(conv) ? PubImporter.convert(conv, f.split(/[\\/]/).pop())
          : PubImporter.convert(conv.events, f.split(/[\\/]/).pop(), conv.assets));
        if (opts.pbe) await api.writeText(await api.batchTarget(f, src, out, '.pbe'), docFile(d));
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
    pruneAssets();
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
    new: async () => { hideBackstage(); if (polOpenInNewWindow({})) return; if (await confirmUnsaved()) loadDoc(newDoc(), 'Unbenannt.pbe', null); },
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
    paste: () => { if (state.editing || !document.execCommand('paste')) pasteObj(); },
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
      // a fresh body element: listeners an earlier dialog added to its body
      // (input/change handlers) must not run for this one
      const oldBody = $('#dialog .body');
      oldBody.replaceWith(oldBody.cloneNode(false));
      $('#dialog .body').innerHTML = bodyHtml;
      const bar = $('#dialog .buttons');
      bar.innerHTML = '';
      const close = (i) => { bd.hidden = true; window.removeEventListener('keydown', onKey, true); resolve(i); };
      const onKey = (e) => {
        if (e.key === 'Escape') { e.stopPropagation(); close(buttons.length - 1); }
        if (e.key === 'Enter' && e.target.tagName !== 'SELECT' && e.target.tagName !== 'TEXTAREA') { e.stopPropagation(); e.preventDefault(); close(0); }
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

  function insertField(name, fmt) {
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
    const fa = fmt ? ` data-fmt="${+fmt}"` : '';
    document.execCommand('insertHTML', false, `<span class="field" contenteditable="false" data-field="${escHtml(name)}"${fa}>«${escHtml(name)}»</span>&#8203;`);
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
    scaleText(o, objEl(o.id), 'best');
    renderCanvas(); renderThumbs();
  }

  // Scale every font size in the box by one factor so the text fits its height.
  // mode 'best': grow or shrink to fill the box; 'shrink': only shrink when it overflows.
  function scaleText(o, d, mode) {
    const c = $('.content', d);
    const pad = o.pad || [3.6, 3.6, 3.6, 3.6];
    const avail = (o.h - pad[0] - pad[2]) * PX;
    if (mode === 'shrink' && c.scrollHeight <= avail + 0.5) return false;
    // blocks without their own size carry the scaled default size, so it is saved too
    const blocks = $$(':scope > *', c).filter((e) => !e.style.fontSize);
    const sized = [...blocks, ...$$('[style*="font-size"]', c)];
    const base = sized.map((e) => parseFloat(getComputedStyle(e).fontSize));
    const apply = (f) => { sized.forEach((e, i) => { e.style.fontSize = (base[i] * f / PX).toFixed(2) + 'pt'; }); layoutTabs(d); };
    let lo = 0.1, hi = mode === 'shrink' ? 1 : 5;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      apply(mid);
      if (c.scrollHeight <= avail) lo = mid; else hi = mid;
    }
    apply(lo);
    o.html = placeholderHtml(c);
    return true;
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
      o.asset = storeAsset(src); o.rot = 0; delete o.crop; delete o.src;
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
    if (o && o.type === 'table') { tableValign(v); return; }
    if (!o || (o.type !== 'text' && !obShapeText(o))) return;
    if (state.editing) finishEditing();
    checkpoint();
    o.valign = v;
    renderCanvas(); renderThumbs();
  }

  function deletePage() {
    if (state.doc.pages.length < 2) return;
    checkpoint();
    state.doc.pages[state.page].objects.forEach(flowDetach);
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
        if (polOpenInNewWindow({ path: p })) return; // 1.8
        if (!(await confirmUnsaved())) return;
        try { loadResult(await api.openPath(p)); } catch (e) { status('Öffnen fehlgeschlagen: ' + e.message); }
      });
    }
  }

  function renderGallery() {
    const box = $('#template-gallery');
    if (pgGallery(box)) return; // 1.7: categories, live thumbnails, own templates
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
      const rp = asThumb(() => renderPage(pg, scale, false));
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

  // ---------- context menu, find & replace, object format dialog, text tools ----------

  const AUTOFIT = [['none', 'Nicht automatisch anpassen'], ['shrink', 'Text bei Überlauf verkleinern'], ['grow', 'Textfeld an Text anpassen'], ['best', 'Text an Feld anpassen']];

  function selectedText() {
    const o = state.selected && findObj(state.selected);
    return o && o.type === 'text' ? o : null;
  }

  // Keep a text box's size or text in line with its "automatisch anpassen" setting.
  function applyAutofit(o) {
    if (o && o.type === 'shape') return polShapeAutofit(o); // 1.8
    if (!o || o.type !== 'text' || !o.autofit || o.autofit === 'none' || isChained(o)) return false;
    const d = objEl(o.id);
    if (!d) return false;
    if (o.autofit === 'grow') return growBox(o, d);
    return scaleText(o, d, o.autofit);
  }

  function growBox(o, d) {
    const c = $('.content', d);
    const pad = o.pad || [3.6, 3.6, 3.6, 3.6];
    const h = Math.max(c.scrollHeight / PX + pad[0] + pad[2], 6);
    if (Math.abs(h - o.h) < 0.25) return false;
    o.h = h;
    placeObj(d, o);
    updateSelection();
    return true;
  }

  function setAutofit(mode) {
    const o = selectedText() || polShapeSel(); // 1.8: shapes too
    if (!o) { status('Bitte ein Textfeld auswählen.'); return; }
    if (state.editing) finishEditing();
    checkpoint();
    if (mode === 'none') delete o.autofit; else o.autofit = mode;
    applyAutofit(o);
    renderCanvas(); renderThumbs();
    status(AUTOFIT.find((a) => a[0] === mode)[1] + '.');
  }

  // Like Publisher, text fits while the baseline of its last line is inside
  // the frame: descenders, the spacing below the last line and its space
  // after may stick out. Returns that baseline in px from the content top
  // (a zero-size marker behind the last character sits on the baseline; the
  // glyph box of script fonts is much taller than the line), Infinity when
  // unknown.
  function lastBaseline(c) {
    const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
    let last = null, n;
    while ((n = w.nextNode())) if (n.data.trim()) last = n;
    if (!last) return 0;
    const box = c.getBoundingClientRect();
    if (!box.width || !c.offsetWidth) return Infinity;
    const m = document.createElement('span');
    m.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
    last.parentNode.insertBefore(m, last.nextSibling);
    let y = m.getBoundingClientRect().bottom;
    m.remove();
    const scale = box.width / c.offsetWidth;
    // Publisher puts the extra line spacing above the text (see clipOverflow).
    const r = document.createRange();
    r.setStart(last, Math.max(0, last.data.length - 1)); r.setEnd(last, last.data.length);
    const h = (r.getClientRects()[0] || {}).height || 0;
    const lh = parseFloat(getComputedStyle(last.parentElement).lineHeight) || 0;
    if (h) y += Math.max(0, (lh * scale - h) / 2);
    return (y - box.top) / scale;
  }

  // Publisher does not show a line whose baseline is below the text area
  // (compared with Publisher 2016: the extra line spacing goes above the
  // text, so the baseline sits one descent above the bottom of the line
  // box). Clip the content from the first line that does not fit; the lines
  // before it stay. lim: px from the content top, null = show all. While a
  // frame is edited all text shows (styles.css).
  function clipOverflow(d, c, lim) {
    c.style.clipPath = '';
    if (lim === null || d.style.transform) return;
    const box = c.getBoundingClientRect();
    const scale = c.offsetWidth ? box.width / c.offsetWidth : 0;
    if (!scale) return;
    let cut = 0, hidden = false;
    const r = document.createRange();
    for (const p of $$('p', c)) {
      const lh = parseFloat(getComputedStyle(p).lineHeight) || 0;
      const lines = []; // [top, bottom, baseline] in px from the content top
      const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = w.nextNode())) {
        if (!n.data.trim()) continue;
        r.selectNodeContents(n);
        for (const b of r.getClientRects()) {
          if (!b.height) continue;
          const top = (b.top - box.top) / scale, bottom = (b.bottom - box.top) / scale, h = b.height / scale;
          const base = bottom + Math.max(0, (lh - h) / 2) - h * 0.22;
          const line = lines.find((x) => Math.abs(x[0] - top) < h / 2 || (top < x[1] && bottom > x[0]));
          if (line) { line[1] = Math.max(line[1], bottom); line[2] = Math.max(line[2], base); } else lines.push([top, bottom, base]);
        }
      }
      for (const [, bottom, base] of lines) {
        // the box's first line always shows: with a substitute font (e.g. a
        // script font) it may be taller than the original
        if (hidden || (base > lim && cut > 0)) { hidden = true; break; }
        cut = Math.max(cut, bottom);
      }
      if (hidden) break;
    }
    const y = cut.toFixed(1) + 'px', far = '10000px';
    if (hidden) c.style.clipPath = `polygon(-${far} -${far}, ${far} -${far}, ${far} ${y}, -${far} ${y})`;
  }

  // The same for a rendered print root (no model needed).
  function clipOverflowAll(root) {
    for (const d of $$('.obj.text', root)) {
      const c = $('.content', d);
      if (!c || c.style.columnCount || d.classList.contains('wordart-svg')) continue;
      const cs = getComputedStyle(d);
      const lim = d.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) + 2;
      clipOverflow(d, c, c.scrollHeight > lim && lastBaseline(c) > lim ? lim : null);
    }
  }

  // Mark text boxes whose text does not fit (shown on screen only).
  function markOverflow(root) {
    if (!root) return;
    const list = root.matches && root.matches('.obj.text') ? [root] : $$('.obj.text', root);
    for (const d of list) {
      const o = findObj(d.dataset.id);
      const c = $('.content', d);
      if (!o || !c) continue;
      const pad = o.pad || [3.6, 3.6, 3.6, 3.6];
      const lim = (o.h - pad[0] - pad[2]) * PX + 2;
      const over = c.scrollHeight > lim && (o.cols > 1 || lastBaseline(c) > lim);
      clipOverflow(d, c, over && !(o.cols > 1) && !o.wordart ? lim : null);
      d.classList.toggle('overflow', over);
      d.title = over ? 'Der Text passt nicht in das Textfeld. Feld vergrößern oder „Text automatisch anpassen“ wählen.' : '';
    }
    polShapeOverflow(root); // 1.8
  }

  // Put a plain-text version of copied objects on the system clipboard, so the
  // next paste can tell whether it still holds our objects.
  function shareClipboard(sel) {
    state.clipText = null;
    const text = sel.filter((o) => o.type === 'text').map((o) => parseHtml(o.html).content.textContent.replace(/\u200b/g, '')).join('\n') || 'Publitor-Objekte';
    if (polClipShare(sel, text)) return; // 1.8: also for other windows
    try {
      if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => { state.clipText = text; }, () => {});
    } catch (_) { /* clipboard not available */ }
  }

  // Paste outside of text editing: our own objects, or a picture or text copied
  // in another program (a picture becomes an image, text a new text box).
  function onPaste(e) {
    if (!state.doc || state.editing || (e.target.closest && e.target.closest('input, textarea, select, [contenteditable="true"]'))) return;
    if (!$('#dialog-backdrop').hidden) return;
    if (polPaste(e)) return; // 1.8: objects from other windows
    const cd = e.clipboardData;
    const items = cd ? [...cd.items] : [];
    const img = items.find((i) => i.kind === 'file' && i.type.startsWith('image/'));
    const text = cd ? cd.getData('text/plain') : '';
    e.preventDefault();
    if (state.clipboard && !img && (!state.clipText || text === state.clipText || !text)) { pasteObj(); return; }
    if (img) {
      const r = new FileReader();
      r.onload = () => addImage(r.result);
      r.readAsDataURL(img.getAsFile());
      return;
    }
    if (text && text.trim()) pasteTextBox(text);
    else if (state.clipboard) pasteObj();
  }

  function pasteTextBox(text) {
    const pg = curPage();
    const lines = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
    const html = lines.map((l) => `<p><span style="font-family:'Calibri';font-size:11pt;color:#000000">${l ? escHtml(l).replace(/\t/g, '<span class="tab">\t</span>') : '<br>'}</span></p>`).join('');
    const w = Math.min(pg.w - 72, 360);
    checkpoint();
    const o = { id: freshId(), type: 'text', x: (pg.w - w) / 2, y: pg.h / 3, w, h: 40, pad: [3.6, 3.6, 3.6, 3.6], valign: 'top', html, autofit: 'grow' };
    pg.objects.push(o);
    renderCanvas();
    applyAutofit(o);
    delete o.autofit;
    setSelection([o.id]);
    renderThumbs();
    status('Text als neues Textfeld eingefügt.');
  }

  function syncAutofitUi() {
    for (const o of selObjs()) if (o.type === 'text') markOverflow(objEl(o.id));
    const s = $('#autofit');
    if (!s) return;
    const o = selectedText() || polShapeSel(); // 1.8
    s.disabled = !o;
    s.value = (o && o.autofit) || 'none';
  }

  // Put the caret back where it was before a dialog or ribbon control took the focus.
  function restoreEditRange() {
    if (!state.editing) return;
    const c = $('.content', objEl(state.editing));
    if (!c) return;
    c.focus();
    if (state.lastRange && c.contains(state.lastRange.startContainer)) {
      const s = getSelection(); s.removeAllRanges(); s.addRange(state.lastRange);
    }
  }

  // Wrap the text inside range in spans (or reuse a span that holds exactly
  // that text) and hand each one to fn. Returns the touched elements.
  function styleTextRange(c, r, fn) {
    const nodes = [];
    const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) if (n.data.length && r.intersectsNode(n) && !n.parentElement.closest('.tab')) nodes.push(n);
    const out = [];
    for (let t of nodes) {
      const start = t === r.startContainer ? r.startOffset : 0;
      const end = t === r.endContainer ? r.endOffset : t.data.length;
      if (start >= end) continue;
      if (end < t.data.length) t.splitText(end);
      if (start > 0) t = t.splitText(start);
      const field = t.parentElement.closest('.field');
      let target;
      if (field) target = field;
      else if (t.parentElement.tagName === 'SPAN' && t.parentElement.childNodes.length === 1 && t.parentElement !== c) target = t.parentElement;
      else { target = el('span'); t.replaceWith(target); target.appendChild(t); }
      if (!out.includes(target)) { fn(target); out.push(target); }
    }
    return out;
  }

  function setCharSpacing(pt) {
    const o = selectedText();
    if (!o) { status('Bitte ein Textfeld auswählen.'); return; }
    restoreEditRange();
    if (state.editing && getSelection().isCollapsed) { status('Bitte zuerst Text markieren.'); return; }
    withText((c) => {
      const s = getSelection();
      if (!s.rangeCount) return;
      const touched = styleTextRange(c, s.getRangeAt(0), (e) => {
        for (const x of $$('[style*="letter-spacing"]', e)) x.style.letterSpacing = '';
        e.style.letterSpacing = pt ? pt + 'pt' : '';
        if (!pt && parseFloat(getComputedStyle(e).letterSpacing)) e.style.letterSpacing = '0pt';
      });
      if (state.editing && touched.length) {
        const r = document.createRange();
        r.setStartBefore(touched[0]); r.setEndAfter(touched[touched.length - 1]);
        s.removeAllRanges(); s.addRange(r);
      }
    });
  }

  async function charSpacingDialog() {
    const saved = state.lastRange;
    const r = await dialog('Zeichenabstand', `
      <label>Abstand (pt) <input id="cs-pt" type="number" step="0.1" value="0"></label>
      <div class="hint">Positive Werte sperren die markierten Zeichen, negative rücken sie zusammen.</div>`, ['OK', 'Abbrechen']);
    if (r !== 0) return;
    state.lastRange = saved;
    setCharSpacing(+$('#cs-pt').value || 0);
  }

  // Enlarged first letter that spans several lines.
  function setDropCap(p, lines) {
    for (const s of $$('span.dropcap', p)) s.replaceWith(...s.childNodes);
    p.normalize();
    if (!lines) return;
    const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement.closest('.field, .tab') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    let t;
    while ((t = w.nextNode()) && !/\S/.test(t.data));
    if (!t) return;
    const i = t.data.search(/\S/);
    if (i > 0) t = t.splitText(i);
    if (t.data.length > 1) t.splitText(1);
    const cs = getComputedStyle(t.parentElement);
    const fs = parseFloat(cs.fontSize);
    const lh = cs.lineHeight === 'normal' ? fs * 1.2 : parseFloat(cs.lineHeight);
    // cap height (≈0.7 em) reaches from the top of line 1 to the baseline of the last line
    const size = ((lines - 1) * lh + 0.7 * fs) / 0.7;
    const s = el('span', 'dropcap');
    s.dataset.lines = lines;
    Object.assign(s.style, {
      float: 'left', fontSize: (size / PX).toFixed(2) + 'pt', lineHeight: (lines * lh / PX * 0.98).toFixed(2) + 'pt',
      marginRight: (fs * 0.15 / PX).toFixed(2) + 'pt',
    });
    t.replaceWith(s);
    s.appendChild(t);
  }

  async function dropCapDialog() {
    const o = selectedText();
    if (!o) { status('Bitte ein Textfeld auswählen.'); return; }
    const saved = state.lastRange;
    const r = await dialog('Initial', `
      <label>Höhe in Zeilen <select id="dc-lines"><option>2</option><option selected>3</option><option>4</option><option>5</option></select></label>
      <div class="hint">Vergrößert den ersten Buchstaben des Absatzes. Beim Bearbeiten gilt es für die markierten Absätze, sonst für den ersten Absatz im Textfeld.</div>`,
    ['OK', 'Initial entfernen', 'Abbrechen']);
    if (r === 2) return;
    const lines = r === 0 ? +$('#dc-lines').value : 0;
    const editing = state.editing === o.id;
    state.lastRange = saved;
    restoreEditRange();
    withText((c) => {
      const paras = editing ? selectedParas(c) : $$('p, li', c).filter((p) => /\S/.test(p.textContent)).slice(0, 1);
      for (const p of paras) setDropCap(p, lines);
    });
  }

  // Insert plain text at the caret of the selected text box.
  function insertTextAtCaret(text) {
    const o = selectedText();
    if (!o) { status('Bitte zuerst in ein Textfeld klicken.'); return; }
    if (state.editing === o.id) restoreEditRange();
    else {
      startEditing(o);
      const c = $('.content', objEl(o.id));
      const r = document.createRange(); r.selectNodeContents(c); r.collapse(false);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    }
    document.execCommand('insertText', false, text);
  }

  const SYMBOLS = '€ £ $ ¢ © ® ™ § ¶ ° ± × ÷ ≈ ≠ ≤ ≥ ‰ ½ ¼ ¾ ² ³ µ • · – — „ “ ” ‚ ‘ ’ » « › ‹ … † ✓ ✔ ✗ ✘ ☐ ☑ ☒ ○ ● □ ■ ◆ ◇ ▶ ► ★ ☆ ♥ ♦ ♣ ♠ ✿ ❀ ☀ ☁ ☂ ☎ ✆ ✉ ✂ ✎ ✏ ⌚ ♪ ♫ → ← ↑ ↓ ↔ ⇒ ⇐ ⇔ ➔ ➜ α β γ δ π Σ Ω ∞ √ ∑'.split(' ');

  async function symbolDialog() {
    if (!selectedText()) { status('Bitte zuerst in ein Textfeld klicken.'); return; }
    const saved = state.lastRange;
    let pick = null;
    const r = await dialog('Symbol einfügen', `<div class="symbol-grid">${SYMBOLS.map((s) => `<button type="button" data-sym="${s}" title="U+${s.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}">${s}</button>`).join('')}</div>
      <div class="hint">Ein Klick fügt das Zeichen an der Schreibmarke ein.</div>`, ['Abbrechen'], (b) => {
      b.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-sym]');
        if (!btn) return;
        pick = btn.dataset.sym;
        $('#dialog .buttons button').click();
      });
    });
    void r;
    if (!pick) return;
    state.lastRange = saved;
    insertTextAtCaret(pick);
  }

  function dateFormats(d) {
    const f = (o) => d.toLocaleString('de-DE', o);
    const p = (n) => String(n).padStart(2, '0');
    return [
      f({ day: '2-digit', month: '2-digit', year: 'numeric' }),
      f({ day: 'numeric', month: 'long', year: 'numeric' }),
      f({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
      f({ day: '2-digit', month: '2-digit', year: '2-digit' }),
      `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`,
      f({ month: 'long', year: 'numeric' }),
      f({ hour: '2-digit', minute: '2-digit' }) + ' Uhr',
      f({ day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
    ];
  }

  async function dateDialog() {
    if (!selectedText()) { status('Bitte zuerst in ein Textfeld klicken.'); return; }
    const saved = state.lastRange;
    const list = dateFormats(new Date());
    const r = await dialog('Datum und Uhrzeit', `
      <label>Format <select id="dt-format" size="8" style="height:auto">${list.map((t, i) => `<option value="${i}"${i ? '' : ' selected'}>${escHtml(t)}</option>`).join('')}</select></label>
      <label>Automatisch aktualisieren <input id="dt-auto" type="checkbox" style="width:auto"></label>
      <div class="hint">Mit Häkchen zeigt das Feld beim Öffnen und Drucken immer das aktuelle Datum (wie in Publisher), sonst wird das heutige Datum als normaler Text eingefügt.</div>`, ['Einfügen', 'Abbrechen']);
    if (r !== 0) return;
    state.lastRange = saved;
    const i = +$('#dt-format').value || 0;
    if ($('#dt-auto').checked) insertField('#Datum', i);
    else insertTextAtCaret(list[i]);
  }

  // ---- arrange ----

  function overlaps(a, b) { return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; }

  // One step forward/backward: past the next object that overlaps (or the neighbour).
  function reorderStep(dir) {
    const sel = selObjs();
    if (!sel.length) return;
    checkpoint();
    const a = curPage().objects;
    const move = (i) => {
      const o = a[i];
      let j = i + dir;
      while (j >= 0 && j < a.length && (sel.includes(a[j]) || !overlaps(o, a[j]))) j += dir;
      if (j < 0 || j >= a.length) {
        j = i + dir;
        if (j < 0 || j >= a.length || sel.includes(a[j])) return;
      }
      a.splice(i, 1);
      a.splice(j, 0, o);
    };
    if (dir > 0) { for (let i = a.length - 2; i >= 0; i--) if (sel.includes(a[i])) move(i); } else { for (let i = 1; i < a.length; i++) if (sel.includes(a[i])) move(i); }
    renderCanvas(); renderThumbs();
  }

  function movePage(dir) {
    const i = state.page, j = i + dir;
    if (state.editMaster || j < 0 || j >= state.doc.pages.length) return;
    checkpoint();
    const p = state.doc.pages;
    [p[i], p[j]] = [p[j], p[i]];
    state.page = j;
    renderAll();
  }

  // ---- object format dialog ----

  function toHex(c, dflt) {
    if (!c || c === 'none') return dflt;
    if (/^#[0-9a-f]{6}$/i.test(c)) return c.toLowerCase();
    if (/^#[0-9a-f]{3}$/i.test(c)) return '#' + c.slice(1).split('').map((x) => x + x).join('').toLowerCase();
    const m = /rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(c);
    if (m) return '#' + m.slice(1, 4).map((v) => (+v).toString(16).padStart(2, '0')).join('');
    return dflt;
  }

  function objKindName(o) {
    return o.type === 'text' ? (o.wordart ? 'WordArt' : 'Textfeld') : o.type === 'image' ? 'Bild' : o.type === 'table' ? 'Tabelle' : 'Form';
  }

  async function formatObjectDialog() {
    const sel = selObjs();
    if (!sel.length) { status('Bitte zuerst ein Objekt auswählen.'); return; }
    if (state.editing) finishEditing();
    const o = sel[0];
    const one = sel.length === 1;
    const cm = (v) => (v / 72 * 2.54).toFixed(2);
    const num = (id, label, val, step = '0.01', extra = '') => `<label>${label} <input id="${id}" type="number" step="${step}" value="${val}"${extra}></label>`;
    const canFill = sel.some((x) => x.type !== 'image');
    const text = one && o.type === 'text' ? o : null;
    const pad = (text && text.pad) || [3.6, 3.6, 3.6, 3.6];
    const dash = o.dash || 'solid';
    let body = '<div class="fmt">';
    if (one) {
      body += `<h3>Größe und Position (cm)</h3><div class="fmt-row">${num('f-x', 'Links', cm(o.x))}${num('f-y', 'Oben', cm(o.y))}</div>
        <div class="fmt-row">${num('f-w', 'Breite', cm(o.w), '0.01', ' min="0.01"')}${num('f-h', 'Höhe', cm(o.h), '0.01', ' min="0.01"')}</div>
        <div class="fmt-row">${num('f-angle', 'Drehung (°)', Math.round(objAngle(o) * 10) / 10, '1')}<label class="check"><input id="f-ratio" type="checkbox"> Seitenverhältnis sperren</label></div>`;
    }
    if (canFill) {
      body += `<h3>Füllung</h3><div class="fmt-row"><label>Farbe <input id="f-fill" type="color" value="${toHex(o.fill, '#ffffff')}"></label>
        <label class="check"><input id="f-nofill" type="checkbox"${!o.fill || o.fill === 'none' ? ' checked' : ''}> Keine Füllung</label></div>`;
    }
    const hasLine = o.stroke && o.stroke !== 'none' && o.strokeWidth;
    body += `<h3>Linie</h3><div class="fmt-row"><label>Farbe <input id="f-stroke" type="color" value="${toHex(o.stroke, '#000000')}"></label>
      ${num('f-sw', 'Stärke (pt)', hasLine ? o.strokeWidth : 0, '0.25', ' min="0"')}</div>
      <div class="fmt-row"><label>Strichart <select id="f-dash">${LV_DASHES.map(([v, n]) => `<option value="${v}"${v === dash ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div>`;
    if (text) {
      body += `<h3>Textfeld</h3><div class="fmt-row">${num('f-pl', 'Rand links', cm(pad[3]))}${num('f-pr', 'rechts', cm(pad[1]))}</div>
        <div class="fmt-row">${num('f-pt', 'Rand oben', cm(pad[0]))}${num('f-pb', 'unten', cm(pad[2]))}</div>
        <div class="fmt-row"><label>Vertikal <select id="f-valign"><option value="top">oben</option><option value="middle">mittig</option><option value="bottom">unten</option></select></label></div>
        <div class="fmt-row"><label>Automatisch anpassen <select id="f-autofit">${AUTOFIT.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></label></div>`;
    }
    body += effectsDialogHtml(sel);
    body += lvDialogHtml(sel);
    body += flowFormatHtml(sel);
    body += '</div>' + (one ? '' : `<div class="hint">${sel.length} Objekte markiert: nur geänderte Felder werden übernommen.</div>`);
    const touched = new Set();
    const r = await dialog(one ? objKindName(o) + ' formatieren' : 'Objekte formatieren', body, ['OK', 'Abbrechen'], (b) => {
      if (text) { $('#f-valign', b).value = text.valign || 'top'; $('#f-autofit', b).value = text.autofit || 'none'; }
      const mark = (e) => { if (e.target.id) touched.add(e.target.id); };
      b.addEventListener('input', mark); b.addEventListener('change', mark);
      const ratio = one && o.h ? o.w / o.h : 1;
      b.addEventListener('input', (e) => {
        if (!$('#f-ratio', b) || !$('#f-ratio', b).checked) return;
        if (e.target.id === 'f-w') { $('#f-h', b).value = (+e.target.value / ratio).toFixed(2); touched.add('f-h'); }
        if (e.target.id === 'f-h') { $('#f-w', b).value = (+e.target.value * ratio).toFixed(2); touched.add('f-w'); }
      });
      if ($('#f-fill', b)) $('#f-fill', b).addEventListener('input', () => { $('#f-nofill', b).checked = false; touched.add('f-nofill'); });
      effectsDialogOpen(b);
    });
    if (r !== 0 || !touched.size) return;
    const val = (id) => +$('#' + id).value;
    const pt = (id) => val(id) / 2.54 * 72;
    checkpoint();
    if (one) {
      if (touched.has('f-x')) o.x = pt('f-x');
      if (touched.has('f-y')) o.y = pt('f-y');
      for (const [id, k] of [['f-w', 'w'], ['f-h', 'h']]) {
        if (!touched.has(id) || !(val(id) > 0)) continue;
        const nv = pt(id);
        if (o.type === 'shape' && o[k]) { // shapes keep their path; scale the view box instead of the drawing
          const vk = k === 'w' ? 'vw' : 'vh';
          o[vk] = o[vk] || o[k];
        }
        o[k] = nv;
      }
      if (touched.has('f-angle')) o.angle = (((val('f-angle') - (o.type !== 'image' ? (o.rot || 0) : 0)) % 360) + 360) % 360;
    }
    for (const x of sel) {
      if (x.type !== 'image' && (touched.has('f-fill') || touched.has('f-nofill'))) x.fill = $('#f-nofill').checked ? 'none' : $('#f-fill').value;
      if (touched.has('f-stroke')) { x.stroke = $('#f-stroke').value; if (!x.strokeWidth) x.strokeWidth = 1; }
      if (touched.has('f-sw')) {
        x.strokeWidth = Math.max(0, val('f-sw'));
        if (x.strokeWidth && (!x.stroke || x.stroke === 'none')) x.stroke = $('#f-stroke').value;
        if (!x.strokeWidth) x.stroke = 'none';
      }
      if (touched.has('f-dash')) x.dash = $('#f-dash').value;
    }
    effectsDialogApply(sel, touched);
    lvDialogApply(sel, touched);
    if (text) {
      const np = [...pad];
      for (const [id, i] of [['f-pt', 0], ['f-pr', 1], ['f-pb', 2], ['f-pl', 3]]) if (touched.has(id)) np[i] = Math.max(0, pt(id));
      text.pad = np;
      if (touched.has('f-valign')) text.valign = $('#f-valign').value;
      if (touched.has('f-autofit')) { const v = $('#f-autofit').value; if (v === 'none') delete text.autofit; else text.autofit = v; }
    }
    flowFormatApply(sel, touched);
    renderCanvas();
    if (text && applyAutofit(text)) renderCanvas();
    renderThumbs();
  }

  // ---- context menus ----

  function hideContextMenu() { const m = $('#ctx-menu'); if (m) m.remove(); }

  // Dropdown of the split buttons "Ebene nach vorne ▾" / "Ebene nach hinten ▾".
  function layerMenu(front, cmd) {
    const btn = $(`.panel.active [data-cmd="${cmd}"]`) || $(`[data-cmd="${cmd}"]`);
    const r = btn.parentElement.getBoundingClientRect();
    const none = !selObjs().length;
    const items = front
      ? [{ label: 'Eine Ebene nach vorne', run: () => reorderStep(1), disabled: none }, { label: 'In den Vordergrund', run: () => reorder(true), disabled: none }]
      : [{ label: 'Eine Ebene nach hinten', run: () => reorderStep(-1), disabled: none }, { label: 'In den Hintergrund', run: () => reorder(false), disabled: none }];
    showContextMenu(r.left, r.bottom + 1, items);
  }

  function showContextMenu(x, y, items) {
    hideContextMenu();
    const m = el('div', null, document.body);
    m.id = 'ctx-menu';
    let lastSep = true;
    for (const it of items) {
      if (!it) continue;
      if (it === '-') { if (!lastSep) el('div', 'sep', m); lastSep = true; continue; }
      lastSep = false;
      const b = el('button', null, m);
      el('span', 'lbl', b).textContent = it.label;
      el('span', 'key', b).textContent = it.key || '';
      if (it.disabled) b.disabled = true;
      b.addEventListener('mousedown', (e) => e.preventDefault()); // keep the text selection
      b.addEventListener('click', () => { hideContextMenu(); it.run(); });
    }
    if (m.lastChild && m.lastChild.className === 'sep') m.lastChild.remove();
    m.style.left = x + 'px'; m.style.top = y + 'px';
    const r = m.getBoundingClientRect();
    if (r.right > innerWidth) m.style.left = Math.max(0, innerWidth - r.width - 4) + 'px';
    if (r.bottom > innerHeight) m.style.top = Math.max(0, innerHeight - r.height - 4) + 'px';
    const first = $('button:not([disabled])', m);
    if (first && !state.editing) first.focus({ preventScroll: true });
  }

  function textEditMenu(o) {
    const s = getSelection();
    const hasSel = s.rangeCount && !s.isCollapsed;
    return [
      { label: 'Ausschneiden', key: 'Strg+X', disabled: !hasSel, run: () => document.execCommand('cut') },
      { label: 'Kopieren', key: 'Strg+C', disabled: !hasSel, run: () => document.execCommand('copy') },
      { label: 'Einfügen', key: 'Strg+V', run: () => { restoreEditRange(); if (api && api.paste) api.paste(); else document.execCommand('paste'); } },
      { label: 'Alles markieren', key: 'Strg+A', run: () => { const r = document.createRange(); r.selectNodeContents($('.content', objEl(o.id))); s.removeAllRanges(); s.addRange(r); } },
      '-',
      { label: 'Suchen und Ersetzen …', key: 'Strg+H', run: () => openFind(true) },
      { label: 'Zeichenabstand …', run: charSpacingDialog },
      { label: 'Initial …', run: dropCapDialog },
      { label: 'Absatz …', run: paragraphDialog },
      { label: 'Tabstopps …', run: tabsDialog },
      { label: 'Aufzählungszeichen und Nummerierung …', run: bulletsDialog },
      { label: 'Symbol einfügen …', run: symbolDialog },
      ...tfEditMenuItems(),
      '-',
      { label: 'Textfeld formatieren …', run: formatObjectDialog },
    ];
  }

  function objectMenu() {
    const sel = selObjs();
    const one = sel.length === 1 ? sel[0] : null;
    return [
      { label: 'Ausschneiden', key: 'Strg+X', run: () => copySelected(true) },
      { label: 'Kopieren', key: 'Strg+C', run: () => copySelected(false) },
      { label: 'Einfügen', key: 'Strg+V', disabled: !state.clipboard, run: pasteObj },
      { label: 'Duplizieren', key: 'Strg+D', run: duplicateSelected },
      { label: 'Löschen', key: 'Entf', run: deleteSelected },
      '-',
      one && one.type === 'text' && { label: 'Text bearbeiten', key: 'F2', run: () => startEditing(one) },
      one && one.type === 'image' && { label: 'Bild ersetzen …', run: replaceImage },
      one && one.type === 'image' && { label: 'Zuschneiden …', run: cropImage },
      one && one.type === 'image' && { label: 'Grafik-Korrekturen …', run: imageAdjustDialog },
      '-',
      { label: 'In den Vordergrund', run: () => reorder(true) },
      { label: 'Eine Ebene nach vorne', run: () => reorderStep(1) },
      { label: 'Eine Ebene nach hinten', run: () => reorderStep(-1) },
      { label: 'In den Hintergrund', run: () => reorder(false) },
      ...groupMenuItems(),
      ...tableMenuItems(),
      ...effectsMenuItems(),
      ...flowMenuItems(),
      ...obMenuItems(),
      ...polObjMenuItems(one),
      '-',
      { label: one ? objKindName(one) + ' formatieren …' : 'Objekte formatieren …', run: formatObjectDialog },
    ];
  }

  function pageMenu(pt) {
    const n = state.doc.pages.length;
    return [
      { label: 'Einfügen', key: 'Strg+V', disabled: !state.clipboard, run: () => pasteAt(pt) },
      { label: 'Alles markieren', key: 'Strg+A', run: () => setSelection(curPage().objects.map((x) => x.id)) },
      '-',
      { label: 'Textfeld zeichnen', run: () => setTool('text') },
      { label: 'Bild einfügen …', run: insertImage },
      '-',
      { label: 'Seitengröße …', run: pageSizeDialog },
      { label: 'Hintergrund …', run: backgroundDialog },
      !state.editMaster && { label: 'Neue Seite danach', run: commands['add-page'] },
      !state.editMaster && { label: 'Seite löschen', disabled: n < 2, run: deletePageWithNote },
      ...obPageMenuItems(),
    ];
  }

  function thumbMenu() {
    const n = state.doc.pages.length;
    return [
      { label: 'Neue Seite danach', run: commands['add-page'] },
      { label: 'Seite duplizieren', run: commands['dup-page'] },
      { label: 'Seite löschen', disabled: n < 2, run: deletePageWithNote },
      '-',
      { label: 'Nach oben verschieben', disabled: state.page === 0, run: () => movePage(-1) },
      { label: 'Nach unten verschieben', disabled: state.page >= n - 1, run: () => movePage(1) },
      '-',
      { label: 'Seitengröße …', run: pageSizeDialog },
    ];
  }

  function deletePageWithNote() {
    if (state.doc.pages.length < 2) return;
    deletePage();
    status('Seite gelöscht. Strg+Z macht das rückgängig.');
  }

  // Paste the clipboard objects so that their top left corner lands at pt.
  function pasteAt(pt) {
    if (!state.clipboard) return;
    const list = JSON.parse(state.clipboard);
    const b = bboxOf(list);
    const off = 10 * ((state.pasteCount || 0) + 1);
    state.clipboard = JSON.stringify(list.map((o) => ({ ...o, x: o.x - b.x + pt.x - off, y: o.y - b.y + pt.y - off })));
    pasteObj();
    state.clipboard = JSON.stringify(list);
  }

  function onContextMenu(ev) {
    if (!state.doc) return;
    const thumb = ev.target.closest('#thumbs .thumb');
    if (thumb) {
      ev.preventDefault();
      const i = $$('#thumbs .thumb').indexOf(thumb);
      if (i >= 0 && i !== state.page) gotoPage(i);
      showContextMenu(ev.clientX, ev.clientY, thumbMenu());
      return;
    }
    const page = ev.target.closest('#current-page');
    if (!page) return;
    // While typing, the program's own menu (spelling suggestions, cut/copy/paste) is shown.
    const editDiv = ev.target.closest('#current-page .obj');
    if (editDiv && state.editing === editDiv.dataset.id && window.api) return;
    ev.preventDefault();
    if (state.tool) setTool(null);
    const objDiv = ev.target.closest('#current-page .obj');
    if (objDiv && state.editing === objDiv.dataset.id) {
      showContextMenu(ev.clientX, ev.clientY, textEditMenu(findObj(objDiv.dataset.id)));
      return;
    }
    if (objDiv && !objDiv.classList.contains('from-master')) {
      const o = findObj(objDiv.dataset.id);
      if (!selObjs().includes(o)) select(o.id);
      showContextMenu(ev.clientX, ev.clientY, objectMenu());
      return;
    }
    const pt = toPagePt(ev);
    finishEditing();
    select(null);
    showContextMenu(ev.clientX, ev.clientY, pageMenu(pt));
  }

  // ---- find & replace ----

  function findOpts() {
    return { q: $('#fp-find').value, cs: $('#fp-case').checked, word: $('#fp-word').checked };
  }

  // Text of a text box as one string (paragraphs separated by \u0001) with
  // the text nodes it came from. Field placeholders and tabs are skipped.
  function textIndex(root) {
    const segs = [];
    let str = '';
    let last;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement && n.parentElement.closest('.field, .tab') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    let n;
    while ((n = w.nextNode())) {
      const b = n.parentElement ? n.parentElement.closest('p, li, h1, h2, h3, h4, h5, h6') : null;
      if (segs.length && b !== last) str += '\u0001';
      last = b;
      segs.push({ node: n, start: str.length });
      str += n.data;
    }
    return { str, segs };
  }

  function findIn(str, o) {
    if (!o.q) return [];
    let src = o.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (o.word) src = `(?<![\\p{L}\\p{N}_])${src}(?![\\p{L}\\p{N}_])`;
    const re = new RegExp(src, 'gu' + (o.cs ? '' : 'i'));
    const out = [];
    for (const m of str.matchAll(re)) if (m[0].length && !m[0].includes('\u0001')) out.push({ s: m.index, e: m.index + m[0].length });
    return out;
  }

  function parseHtml(html) {
    const t = document.createElement('template');
    t.innerHTML = html || '';
    return t;
  }

  function matchesInHtml(html, o) { return findIn(textIndex(parseHtml(html).content).str, o); }

  // The replacement goes into the first text node of the match; a drop cap
  // keeps just one letter of it.
  function replaceInIndex(ix, s, e, repl) {
    let rest = repl;
    for (const g of ix.segs) {
      const d = g.node.data;
      const a = Math.max(s, g.start), b = Math.min(e, g.start + d.length);
      if (a >= b) continue;
      let put = rest;
      if (rest.length > 1 && g.node.parentElement && g.node.parentElement.closest('.dropcap')) put = rest[0];
      rest = rest.slice(put.length);
      g.node.data = d.slice(0, a - g.start) + put + d.slice(b - g.start);
    }
  }

  function replaceInHtml(html, matches, repl) {
    const t = parseHtml(html);
    const ix = textIndex(t.content);
    for (const m of [...matches].sort((a, b) => b.s - a.s)) replaceInIndex(ix, m.s, m.e, repl);
    return t.innerHTML;
  }

  function rangeAt(ix, s, e) {
    const pos = (i, end) => {
      for (const g of ix.segs) {
        const len = g.node.data.length;
        if (end ? i > g.start && i <= g.start + len : i >= g.start && i < g.start + len) return [g.node, i - g.start];
      }
      return null;
    };
    const a = pos(s, false), b = pos(e, true);
    if (!a || !b) return null;
    const r = document.createRange();
    r.setStart(a[0], a[1]); r.setEnd(b[0], b[1]);
    return r;
  }

  function clearFindHighlight() {
    if (window.CSS && CSS.highlights) CSS.highlights.delete('pub-find');
  }

  function showMatch(pi, o, m, cell) {
    if (state.editMaster) toggleMaster();
    if (pi !== state.page) gotoPage(pi);
    select(o.id);
    state.find = { id: o.id, s: m.s, e: m.e, cell: cell || null };
    const d = objEl(o.id);
    if (!d) return;
    const fc = polFindContent(d, cell); // 1.8: table cells, shapes
    const r = fc && rangeAt(textIndex(fc), m.s, m.e);
    if (r && window.CSS && CSS.highlights && window.Highlight) CSS.highlights.set('pub-find', new Highlight(r));
    const rect = (r || d).getBoundingClientRect(), wr = $('#canvas-wrap').getBoundingClientRect();
    if (rect.top < wr.top || rect.bottom > wr.bottom || rect.left < wr.left || rect.right > wr.right) d.scrollIntoView({ block: 'center', inline: 'nearest' });
  }

  function findMsg(t) { $('#fp-msg').textContent = t; }

  function findNext() {
    const fo = findOpts();
    if (!fo.q) { $('#fp-find').focus(); return false; }
    if (state.editing) finishEditing();
    const list = polFindTargets(true); // 1.8: text boxes, table cells, shapes
    const cur = state.find && findObj(state.find.id) ? state.find : null;
    let start = list.findIndex((x) => x.o.id === (cur ? cur.id : state.selected) && x.pi === state.page && (!cur || polSameCell(x.cell, cur.cell)));
    let from = cur && start >= 0 && list[start].o.id === cur.id ? cur.e : 0;
    if (start < 0) { start = Math.max(0, list.findIndex((x) => x.pi >= state.page)); from = 0; }
    for (let k = 0; k <= list.length && list.length; k++) {
      const t = list[(start + k) % list.length];
      const { pi, o } = t;
      const ms = matchesInHtml(polFindHtml(t), fo);
      const m = k === 0 ? ms.find((x) => x.s >= from) : k === list.length ? ms.find((x) => x.s < from) : ms[0];
      if (m) {
        showMatch(pi, o, m, t.cell);
        findMsg(start + k >= list.length ? 'Am Ende angekommen, weiter am Anfang gesucht.' : '');
        return true;
      }
    }
    state.find = null;
    clearFindHighlight();
    findMsg(`„${fo.q}“ wurde nicht gefunden.`);
    return false;
  }

  function replaceCurrent() {
    const fo = findOpts();
    const cur = state.find;
    const o = cur && findObj(cur.id);
    const t = o && { o, cell: cur.cell || null };
    if (o && (!t.cell || (o.cells && o.cells[t.cell[0]] && o.cells[t.cell[0]][t.cell[1]])) && typeof polFindHtml(t) === 'string' && matchesInHtml(polFindHtml(t), fo).some((m) => m.s === cur.s && m.e === cur.e)) {
      checkpoint();
      const repl = $('#fp-repl').value;
      polFindSetHtml(t, replaceInHtml(polFindHtml(t), [cur], repl));
      cur.e = cur.s + repl.length;
      renderCanvas();
      applyAutofit(o);
      renderThumbs();
    }
    findNext();
  }

  function replaceAll() {
    const fo = findOpts();
    if (!fo.q) { $('#fp-find').focus(); return; }
    if (state.editing) finishEditing();
    const repl = $('#fp-repl').value;
    const todo = [];
    for (const t of polFindTargets(false)) { // 1.8: table cells and shapes too
      const ms = matchesInHtml(polFindHtml(t), fo);
      if (ms.length) todo.push([t.o, ms, t]);
    }
    const n = todo.reduce((s, t) => s + t[1].length, 0);
    if (!n) { findMsg(`„${fo.q}“ wurde nicht gefunden.`); return; }
    checkpoint();
    for (const [, ms, t] of todo) polFindSetHtml(t, replaceInHtml(polFindHtml(t), ms, repl));
    state.find = null;
    clearFindHighlight();
    renderCanvas();
    for (const [o] of new Map(todo.map((x) => [x[0], x])).values()) applyAutofit(o);
    renderThumbs(true);
    const nb = new Set(todo.map((x) => x[0])).size;
    findMsg(`${n} ${n === 1 ? 'Stelle' : 'Stellen'} in ${nb} ${nb === 1 ? 'Objekt' : 'Objekten'} ersetzt.`);
    status(`${n}× ersetzt.`);
  }

  function openFind(replace) {
    const p = $('#find-panel');
    const s = getSelection();
    if (state.editing && s.rangeCount && !s.isCollapsed) {
      const t = s.toString();
      if (t && !t.includes('\n') && t.length < 100) $('#fp-find').value = t;
    }
    p.hidden = false;
    p.classList.toggle('with-replace', !!replace);
    findMsg('');
    const f = replace && $('#fp-find').value ? $('#fp-repl') : $('#fp-find');
    f.focus(); f.select();
  }

  function closeFind() {
    $('#find-panel').hidden = true;
    state.find = null;
    clearFindHighlight();
  }

  function initExtras() {
    const wrap = $('#canvas-wrap');
    wrap.addEventListener('contextmenu', onContextMenu);
    $('#thumbs').addEventListener('contextmenu', onContextMenu);
    document.addEventListener('mousedown', (e) => { if (!e.target.closest('#ctx-menu')) hideContextMenu(); }, true);
    window.addEventListener('blur', hideContextMenu);
    window.addEventListener('resize', hideContextMenu);
    wrap.addEventListener('scroll', hideContextMenu);
    window.addEventListener('keydown', (e) => {
      const m = $('#ctx-menu');
      if (m) {
        const bs = $$('button:not([disabled])', m);
        const i = bs.indexOf(document.activeElement);
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hideContextMenu(); return; }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault(); e.stopPropagation();
          const down = e.key === 'ArrowDown';
          if (bs.length) bs[i < 0 ? (down ? 0 : bs.length - 1) : (i + (down ? 1 : bs.length - 1)) % bs.length].focus();
          return;
        }
        if (e.key === 'Enter' && i >= 0) { e.preventDefault(); e.stopPropagation(); bs[i].click(); return; }
      }
      const ctrl = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (!$('#dialog-backdrop').hidden) return;
      if (ctrl && (k === 'f' || k === 'h')) { e.preventDefault(); e.stopPropagation(); openFind(k === 'h'); return; }
      // keyboard context menu (menu key or Shift+F10) for the selection
      if ((e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) && state.doc && !state.editing) {
        e.preventDefault(); e.stopPropagation();
        const d = state.selected && objEl(state.selected);
        const r = (d || $('#current-page')).getBoundingClientRect();
        showContextMenu(r.left + 10, r.top + 10, d ? objectMenu() : pageMenu({ x: 20, y: 20 }));
      }
    }, true);
    wrap.addEventListener('input', () => {
      const o = state.editing && findObj(state.editing);
      if (o && o.autofit === 'grow') applyAutofit(o); // 1.8: shapes grow too
      if (o) markOverflow(objEl(o.id));
    });
    document.addEventListener('paste', onPaste);

    const fp = $('#find-panel');
    fp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); closeFind(); return; }
      if (e.key === 'Enter') { e.preventDefault(); if (e.target.id === 'fp-repl') replaceCurrent(); else findNext(); }
    });
    fp.addEventListener('click', (e) => {
      const b = e.target.closest('[data-fp]');
      if (!b) return;
      const a = b.dataset.fp;
      if (a === 'close') closeFind();
      if (a === 'next') findNext();
      if (a === 'replace') { fp.classList.add('with-replace'); replaceCurrent(); }
      if (a === 'all') { fp.classList.add('with-replace'); replaceAll(); }
      if (a === 'toggle') fp.classList.toggle('with-replace');
    });
    fp.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
    $('#fp-find').addEventListener('input', () => { state.find = null; clearFindHighlight(); findMsg(''); });

    $('#autofit').addEventListener('change', (e) => setAutofit(e.target.value));
    $('#char-spacing').addEventListener('change', (e) => {
      const v = e.target.value; e.target.value = '';
      if (v === 'more') charSpacingDialog(); else if (v !== '') setCharSpacing(+v);
    });
  }

  Object.assign(commands, {
    'format-object': formatObjectDialog,
    'forward': () => reorderStep(1),
    'backward': () => reorderStep(-1),
    'forward-menu': () => layerMenu(true, 'forward-menu'),
    'backward-menu': () => layerMenu(false, 'backward-menu'),
    'forward-menu2': () => layerMenu(true, 'forward-menu2'),
    'backward-menu2': () => layerMenu(false, 'backward-menu2'),
    'find': () => openFind(false),
    'replace': () => openFind(true),
    'dropcap': dropCapDialog,
    'char-spacing': charSpacingDialog,
    'insert-symbol': symbolDialog,
    'insert-date': dateDialog,
  });

  // ======================================================================
  // Seitenentwurf (1.4): Hintergrund, Layoutführungslinien,
  // Grafik-Korrekturen und Unternehmensinformationen.
  // ======================================================================

  const cmToPt = (v) => v / 2.54 * 72;
  const ptToCm = (v) => (Math.round(v / 72 * 2.54 * 100) / 100).toString();

  // Let the user pick a picture; resolves with a data: URL or null.
  function pickPicture() {
    if (api) return api.pickImage();
    return new Promise((resolve) => {
      const inp = document.createElement('input');
      inp.type = 'file'; inp.accept = 'image/*';
      inp.addEventListener('change', () => {
        const f = inp.files[0]; if (!f) { resolve(null); return; }
        const r = new FileReader(); r.onload = () => resolve(r.result); r.readAsDataURL(f);
      });
      inp.click();
    });
  }


  // ---- (1) page background: page.bg = { type: 'color'|'gradient'|'image', color, color2, dir, asset, mode } ----

  const BG_DIRS = [['to bottom', 'von oben nach unten'], ['to right', 'von links nach rechts'], ['135deg', 'diagonal'], ['radial', 'von der Mitte aus']];

  function bgStyle(bg, assets) {
    if (!bg || !bg.type) return null;
    if (bg.type === 'color') return { backgroundColor: bg.color || '#ffffff' };
    if (bg.type === 'gradient') {
      const a = bg.color || '#ffffff', b = bg.color2 || '#000000';
      const img = bg.dir === 'radial' ? `radial-gradient(circle, ${a}, ${b})` : `linear-gradient(${bg.dir || 'to bottom'}, ${a}, ${b})`;
      return { backgroundImage: img };
    }
    if (bg.type === 'image') {
      const src = bg.asset ? imgUrl({ asset: bg.asset }, assets, 'screen') : bg.src && /^data:/i.test(bg.src) ? imgUrl({ src: bg.src }, null, 'screen') : bg.src;
      if (!src) return null;
      const tile = bg.mode === 'tile';
      return { backgroundImage: `url("${src.replace(/"/g, '%22')}")`, backgroundRepeat: tile ? 'repeat' : 'no-repeat',
        backgroundSize: tile ? 'auto' : '100% 100%', backgroundColor: bg.color || 'transparent' };
    }
    return null;
  }

  function renderPageBg(inner, page) {
    const st = bgStyle(page.bg, state.doc && state.doc.assets);
    if (!st) return;
    const d = el('div', 'page-bg', inner);
    if (page.bg.asset) d.dataset.asset = page.bg.asset;
    Object.assign(d.style, { width: page.w * PX + 'px', height: page.h * PX + 'px', printColorAdjust: 'exact', webkitPrintColorAdjust: 'exact' }, st);
  }

  async function backgroundDialog() {
    if (state.editing) finishEditing();
    const pg = curPage();
    const bg = pg.bg || { type: '' };
    let src = bg.type === 'image' ? (assetData(bg.asset) || bg.src) : null;
    const dirOpts = BG_DIRS.map(([v, n]) => `<option value="${v}">${n}</option>`).join('');
    const body = `<div class="fmt bg-dlg">
      <div class="fmt-row"><label>Art <select id="bg-type"><option value="">Kein Hintergrund</option><option value="color">Farbe</option><option value="gradient">Farbverlauf (2 Farben)</option><option value="image">Bild</option></select></label></div>
      <div class="fmt-row bg-c"><label>Farbe <input id="bg-c1" type="color" value="${toHex(bg.color, '#dbe8f5')}"></label><label class="bg-g">Zweite Farbe <input id="bg-c2" type="color" value="${toHex(bg.color2, '#2b579a')}"></label></div>
      <div class="fmt-row bg-g"><label>Richtung <select id="bg-dir">${dirOpts}</select></label></div>
      <div class="fmt-row bg-i"><label>Bild <button id="bg-pick" type="button">Bild wählen …</button></label><label>Darstellung <select id="bg-mode"><option value="stretch">strecken</option><option value="tile">kacheln</option></select></label></div>
      <div id="bg-preview"></div>
      <div class="fmt-row"><label>Anwenden auf <select id="bg-scope"><option value="one">diese Seite</option><option value="all">alle Seiten</option></select></label></div>
    </div>`;
    const read = () => ({ type: $('#bg-type').value, color: $('#bg-c1').value, color2: $('#bg-c2').value, dir: $('#bg-dir').value, mode: $('#bg-mode').value });
    const r = await dialog('Hintergrund', body, ['OK', 'Abbrechen'], (b) => {
      $('#bg-type', b).value = bg.type || '';
      $('#bg-dir', b).value = bg.dir || 'to bottom';
      $('#bg-mode', b).value = bg.mode || 'stretch';
      const box = $('.bg-dlg', b);
      const pv = $('#bg-preview', b);
      pv.style.aspectRatio = `${pg.w} / ${pg.h}`;
      const upd = () => {
        const v = read();
        box.dataset.type = v.type;
        pv.removeAttribute('style');
        pv.style.aspectRatio = `${pg.w} / ${pg.h}`;
        const st = bgStyle({ ...v, src }, null);
        if (st) Object.assign(pv.style, st);
        if (v.type === 'image' && v.mode === 'tile') pv.style.backgroundSize = 'auto';
        if (v.type === 'image') pv.style.backgroundColor = '#fff';
      };
      box.addEventListener('input', upd); box.addEventListener('change', upd);
      $('#bg-pick', b).addEventListener('click', async () => {
        const s = await pickPicture();
        if (s) { src = s; $('#bg-type', b).value = 'image'; upd(); }
      });
      upd();
    });
    if (r !== 0) return;
    const v = read();
    if (v.type === 'image' && !src) { status('Kein Bild gewählt – Hintergrund unverändert.'); return; }
    let nb = null;
    if (v.type === 'color') nb = { type: 'color', color: v.color };
    else if (v.type === 'gradient') nb = { type: 'gradient', color: v.color, color2: v.color2, dir: v.dir };
    else if (v.type === 'image') nb = { type: 'image', asset: storeAsset(src), mode: v.mode };
    checkpoint();
    const targets = $('#bg-scope').value === 'all' && !state.editMaster ? state.doc.pages : [pg];
    for (const p of targets) { if (nb) p.bg = { ...nb }; else delete p.bg; }
    renderAll();
  }

  // ---- (2) layout guides: doc.layout = { m: [top, right, bottom, left], cols, rows, colGap, rowGap } (pt) ----

  function docLayout() {
    const l = (state.doc && state.doc.layout) || {};
    return { m: Array.isArray(l.m) && l.m.length === 4 ? l.m : [36, 36, 36, 36], cols: Math.max(1, l.cols | 0 || 1), rows: Math.max(1, l.rows | 0 || 1), colGap: +l.colGap || 0, rowGap: +l.rowGap || 0 };
  }

  // Margin box plus the edges of every column and row, all in pt.
  function layoutLines(pg) {
    const L = docLayout();
    const [t, r, b, l] = L.m;
    const box = { x: l, y: t, w: Math.max(1, pg.w - l - r), h: Math.max(1, pg.h - t - b) };
    const cells = (start, len, n, gap) => {
      const size = (len - (n - 1) * gap) / n;
      const out = [];
      for (let i = 0; i < n; i++) out.push([start + i * (size + gap), start + i * (size + gap) + size]);
      return out;
    };
    const cols = cells(box.x, box.w, L.cols, L.colGap), rows = cells(box.y, box.h, L.rows, L.rowGap);
    return { box, cols, rows, xs: cols.flat(), ys: rows.flat() };
  }

  function renderLayoutGuides(inner, page) {
    const lg = layoutLines(page);
    const g = el('div', 'guides', inner);
    Object.assign(g.style, { left: lg.box.x * PX + 'px', top: lg.box.y * PX + 'px', width: lg.box.w * PX + 'px', height: lg.box.h * PX + 'px' });
    const line = (axis, v) => {
      const d = el('div', 'grid-line ' + axis, inner);
      if (axis === 'x') Object.assign(d.style, { left: v * PX + 'px', top: lg.box.y * PX + 'px', height: lg.box.h * PX + 'px' });
      else Object.assign(d.style, { top: v * PX + 'px', left: lg.box.x * PX + 'px', width: lg.box.w * PX + 'px' });
    };
    lg.xs.slice(1, -1).forEach((v) => line('x', v));
    lg.ys.slice(1, -1).forEach((v) => line('y', v));
    polBaselineGuides(inner, page); // 1.8
  }

  async function layoutGuidesDialog() {
    const L = docLayout();
    const num = (id, label, val, extra = '') => `<label>${label} <input id="${id}" type="number" step="0.1" min="0" value="${val}"${extra}></label>`;
    const presets = [['', 'Vorgabe wählen …'], ['1,1', 'Nur Ränder'], ['2,1', '2 Spalten'], ['3,1', '3 Spalten'], ['2,2', '2 × 2 Raster'], ['3,3', '3 × 3 Raster'], ['4,4', '4 × 4 Raster']];
    const body = `<div class="fmt">
      <h3>Ränder (cm)</h3>
      <div class="fmt-row">${num('lg-t', 'Oben', ptToCm(L.m[0]))}${num('lg-b', 'Unten', ptToCm(L.m[2]))}</div>
      <div class="fmt-row">${num('lg-l', 'Links', ptToCm(L.m[3]))}${num('lg-r', 'Rechts', ptToCm(L.m[1]))}</div>
      <h3>Raster</h3>
      <div class="fmt-row"><label>Vorgabe <select id="lg-preset">${presets.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></label></div>
      <div class="fmt-row"><label>Spalten <input id="lg-cols" type="number" min="1" max="24" step="1" value="${L.cols}"></label>${num('lg-cg', 'Abstand (cm)', ptToCm(L.colGap))}</div>
      <div class="fmt-row"><label>Zeilen <input id="lg-rows" type="number" min="1" max="24" step="1" value="${L.rows}"></label>${num('lg-rg', 'Abstand (cm)', ptToCm(L.rowGap))}</div>
    </div><div class="hint">Die Führungslinien gelten für alle Seiten. Objekte rasten beim Ziehen daran ein (Alt hält das Einrasten an).</div>`;
    const r = await dialog('Layoutführungslinien', body, ['OK', 'Abbrechen'], (b) => {
      $('#lg-preset', b).addEventListener('change', (e) => {
        if (!e.target.value) return;
        const [c, rw] = e.target.value.split(',');
        $('#lg-cols', b).value = c; $('#lg-rows', b).value = rw;
        if (+c > 1 && !+$('#lg-cg', b).value) $('#lg-cg', b).value = '0.5';
        if (+rw > 1 && !+$('#lg-rg', b).value) $('#lg-rg', b).value = '0.5';
      });
    });
    if (r !== 0) return;
    const v = (id) => Math.max(0, +$('#' + id).value || 0);
    const nl = { m: [cmToPt(v('lg-t')), cmToPt(v('lg-r')), cmToPt(v('lg-b')), cmToPt(v('lg-l'))],
      cols: Math.min(24, Math.max(1, Math.round(v('lg-cols')) || 1)), rows: Math.min(24, Math.max(1, Math.round(v('lg-rows')) || 1)),
      colGap: cmToPt(v('lg-cg')), rowGap: cmToPt(v('lg-rg')) };
    checkpoint();
    if (state.doc.layout && state.doc.layout.baseline) nl.baseline = state.doc.layout.baseline; // 1.8
    state.doc.layout = nl;
    $('#show-guides').checked = true; document.body.classList.remove('hide-guides');
    renderCanvas();
  }

  // ---- (3) picture corrections: o.adjust = { bright: -100..100, contrast: -100..100, color: ''|'gray'|'bw'|'wash' } ----

  // "Neu einfärben" (recolor): an SVG colour matrix in the page document that
  // maps black to the colour and keeps white, like Publisher.
  function recolorFilter(hex) {
    const m = /^#([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return '';
    const id = 'rc-' + m[1].toLowerCase();
    if (!document.getElementById(id)) {
      let svg = document.getElementById('recolor-defs');
      if (!svg) {
        svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.id = 'recolor-defs';
        svg.setAttribute('width', '0'); svg.setAttribute('height', '0');
        svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
        document.body.appendChild(svg);
      }
      const c = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255);
      const row = (v) => `${((1 - v) * 0.2126).toFixed(4)} ${((1 - v) * 0.7152).toFixed(4)} ${((1 - v) * 0.0722).toFixed(4)} 0 ${v.toFixed(4)}`;
      const f = document.createElementNS('http://www.w3.org/2000/svg', 'filter');
      f.id = id;
      f.setAttribute('color-interpolation-filters', 'sRGB');
      f.innerHTML = `<feColorMatrix type="matrix" values="${row(c[0])} ${row(c[1])} ${row(c[2])} 0 0 0 1 0"/>`;
      svg.appendChild(f);
    }
    return `url(#${id})`;
  }

  function imageFilter(a) {
    if (!a) return '';
    const f = [];
    if (a.recolor) f.push(recolorFilter(a.recolor));
    if (a.bright) f.push(`brightness(${(1 + a.bright / 100).toFixed(2)})`);
    if (a.contrast) f.push(`contrast(${(1 + a.contrast / 100).toFixed(2)})`);
    if (a.color === 'gray') f.push('grayscale(1)');
    if (a.color === 'bw') f.push('grayscale(1)', 'contrast(50)');
    if (a.color === 'wash') f.push('contrast(0.25)', 'brightness(1.55)');
    return f.join(' ');
  }

  function applyImageAdjust(img, o) { img.style.filter = imageFilter(o.adjust); }

  function setAdjust(objs, a) {
    const n = { bright: Math.max(-100, Math.min(100, Math.round(a.bright || 0))), contrast: Math.max(-100, Math.min(100, Math.round(a.contrast || 0))), color: a.color || '' };
    if (/^#[0-9a-f]{6}$/i.test(a.recolor || '')) n.recolor = a.recolor;
    for (const o of objs) {
      if (!n.bright && !n.contrast && !n.color && !n.recolor) delete o.adjust; else o.adjust = { ...n };
    }
  }

  function selImages() { return selObjs().filter((o) => o.type === 'image'); }

  function adjustImages(fn) {
    const imgs = selImages();
    if (!imgs.length) { status('Bitte zuerst ein Bild auswählen.'); return; }
    checkpoint();
    for (const o of imgs) setAdjust([o], fn({ bright: 0, contrast: 0, color: '', ...(o.adjust || {}) }));
    renderCanvas(); renderThumbs();
  }

  async function imageAdjustDialog() {
    const imgs = selImages();
    if (!imgs.length) { status('Bitte zuerst ein Bild auswählen.'); return; }
    const a = { bright: 0, contrast: 0, color: '', ...(imgs[0].adjust || {}) };
    const slider = (id, label, val) => `<label>${label} <span class="adj"><input id="${id}" type="range" min="-100" max="100" step="5" value="${val}"><output id="${id}-v">${val}</output></span></label>`;
    const body = `<div class="fmt ia-dlg">${slider('ia-b', 'Helligkeit', a.bright)}${slider('ia-c', 'Kontrast', a.contrast)}
      <div class="fmt-row"><label>Farbe <select id="ia-color"><option value="">Originalfarben</option><option value="gray">Graustufen</option><option value="bw">Schwarzweiß</option><option value="wash">Ausgewaschen</option></select></label></div>
      <div class="fmt-row"><label>Neu einfärben <input id="ia-rc-on" type="checkbox" style="width:auto"${a.recolor ? ' checked' : ''}> <input id="ia-rc" type="color" value="${a.recolor || '#4f81bd'}" style="width:48px"></label></div></div>
      <div class="hint">Das Original bleibt erhalten; „Zurücksetzen“ stellt es wieder her.</div>`;
    const read = () => ({ bright: +$('#ia-b').value, contrast: +$('#ia-c').value, color: $('#ia-color').value, recolor: $('#ia-rc-on').checked ? $('#ia-rc').value : '' });
    const preview = (v) => { for (const o of imgs) { const img = objEl(o.id) && $('img', objEl(o.id)); if (img) img.style.filter = imageFilter(v); } };
    const r = await dialog('Grafik-Korrekturen', body, ['OK', 'Zurücksetzen', 'Abbrechen'], (b) => {
      $('#ia-color', b).value = a.color || '';
      const box = $('.ia-dlg', b);
      box.addEventListener('input', () => { $('#ia-b-v').textContent = $('#ia-b').value; $('#ia-c-v').textContent = $('#ia-c').value; preview(read()); });
      box.addEventListener('change', () => preview(read()));
    });
    if (r === 2) { renderCanvas(); return; }
    const v = r === 1 ? { bright: 0, contrast: 0, color: '', recolor: '' } : read();
    checkpoint();
    setAdjust(imgs, v);
    renderCanvas(); renderThumbs();
  }

  // ---- (4) company information: stored once per computer, inserted as @-fields ----

  const COMPANY_KEY = 'publitor.companyInfo';
  const COMPANY_FIELDS = [
    ['Firma', 'Firmenname'], ['Ansprechpartner', 'Name / Ansprechpartner'], ['Position', 'Position oder Titel'],
    ['Adresse', 'Adresse', true], ['Telefon', 'Telefon'], ['Fax', 'Fax'], ['E-Mail', 'E-Mail'], ['Web', 'Internet'], ['Slogan', 'Slogan oder Motto'],
  ];

  function companyInfo() {
    try { return JSON.parse(localStorage.getItem(COMPANY_KEY) || '{}') || {}; } catch (e) { return {}; }
  }

  function saveCompanyInfo(info) {
    try { localStorage.setItem(COMPANY_KEY, JSON.stringify(info)); return true; } catch (e) { status('Unternehmensinformationen konnten nicht gespeichert werden: ' + e.message); return false; }
  }

  // Shows the stored value; empty values show the field name on screen only.
  function fillCompanyField(f, name) {
    const key = name.slice(1);
    const val = companyInfo()[key] || '';
    f.classList.add('company');
    if (!val) { f.textContent = f.closest('.page.interactive') ? `«${key}»` : ''; f.classList.toggle('empty', true); return; }
    f.classList.remove('empty');
    f.innerHTML = String(val).split(/\r?\n/).map(escHtml).join('<br>');
  }

  async function companyDialog() {
    const info = companyInfo();
    let logo = info.logo || '';
    const rows = COMPANY_FIELDS.map(([k, label, multi]) => multi
      ? `<label>${label} <textarea id="ci-${k}" rows="3">${escHtml(info[k] || '')}</textarea></label>`
      : `<label>${label} <input id="ci-${k}" type="text" value="${escHtml(info[k] || '')}"></label>`).join('');
    const body = `<div class="company-dlg">${rows}
      <label>Logo <span class="ci-logo"><img id="ci-logo-img" alt=""><button id="ci-logo-pick" type="button">Wählen …</button><button id="ci-logo-del" type="button">Entfernen</button></span></label></div>
      <div class="hint">Wird einmal auf diesem Computer gespeichert und erscheint überall, wo ein Unternehmensfeld eingefügt ist – auch im Druck und PDF.</div>`;
    const r = await dialog('Unternehmensinformationen', body, ['Speichern', 'Abbrechen'], (b) => {
      const show = () => { const im = $('#ci-logo-img', b); im.hidden = !logo; if (logo) im.src = logo; };
      $('#ci-logo-pick', b).addEventListener('click', async () => { const s = await pickPicture(); if (s) { logo = s; show(); } });
      $('#ci-logo-del', b).addEventListener('click', () => { logo = ''; show(); });
      show();
    });
    if (r !== 0) return;
    const n = {};
    for (const [k] of COMPANY_FIELDS) { const v = $('#ci-' + k).value.trim(); if (v) n[k] = v; }
    if (logo) n.logo = logo;
    if (saveCompanyInfo(n)) { renderAll(); status('Unternehmensinformationen gespeichert.'); }
  }

  function insertCompanyField(key) {
    if (key === 'logo') {
      const logo = companyInfo().logo;
      if (!logo) { status('Noch kein Logo hinterlegt – bitte unter „Unternehmensinformationen“ wählen.'); companyDialog(); return; }
      addImage(logo);
      return;
    }
    const name = '@' + key;
    const o = state.selected && findObj(state.selected);
    if (o && o.type === 'text') { insertField(name); return; }
    // No text box selected: put the field into a new one.
    const pg = curPage();
    const w = 220;
    checkpoint();
    const t = { id: freshId(), type: 'text', x: (pg.w - w) / 2, y: pg.h / 3, w, h: 20, pad: [3.6, 3.6, 3.6, 3.6], valign: 'top', autofit: 'grow',
      html: `<p><span style="font-family:'Calibri';font-size:11pt;color:#000000"><span class="field" contenteditable="false" data-field="${escHtml(name)}">«${escHtml(key)}»</span>&#8203;</span></p>` };
    pg.objects.push(t);
    state.selected = t.id;
    renderCanvas();
    applyAutofit(t);
    renderCanvas(); renderThumbs();
  }

  function initSeitenentwurf() {
    const opts = COMPANY_FIELDS.map(([k, label]) => `<option value="${k}">${label}</option>`).join('') + '<option value="logo">Logo (als Bild)</option>';
    for (const sel of $$('.company-field')) {
      sel.innerHTML = '<option value="">Unternehmensfeld …</option>' + opts;
      sel.addEventListener('change', (e) => { const v = e.target.value; e.target.value = ''; if (v) insertCompanyField(v); });
    }
    const ic = $('#img-color');
    if (ic) ic.addEventListener('change', (e) => { const v = e.target.value; e.target.value = 'x'; if (v !== 'x') adjustImages((a) => ({ ...a, color: v })); });
    // Settings changed in another window of the program.
    window.addEventListener('storage', (e) => { if (e.key === COMPANY_KEY && state.doc) renderAll(); });
  }

  Object.assign(commands, {
    'page-bg': backgroundDialog,
    'page-bg-none': () => { const pg = curPage(); if (!pg.bg) return; checkpoint(); delete pg.bg; renderAll(); },
    'layout-guides': layoutGuidesDialog,
    'company-info': companyDialog,
    'img-adjust': imageAdjustDialog,
    'img-bright-up': () => adjustImages((a) => ({ ...a, bright: a.bright + 10 })),
    'img-bright-down': () => adjustImages((a) => ({ ...a, bright: a.bright - 10 })),
    'img-contrast-up': () => adjustImages((a) => ({ ...a, contrast: a.contrast + 10 })),
    'img-contrast-down': () => adjustImages((a) => ({ ...a, contrast: a.contrast - 10 })),
    'img-reset': () => adjustImages(() => ({})),
  });

  window.pubSeitenentwurf = { imageFilter, layoutLines, bgStyle, companyInfo, saveCompanyInfo };
  // ---------- groups and tables ----------
  // Groups are flat: every member carries the same `group` id. Selecting one
  // member selects the whole group (on the current page); a second click on
  // a member of a selected group selects just that member.
  // Tables: { type: 'table', x, y, w, h, angle?, cols: [pt], rows: [pt],
  //   cells: [[ {html, rs?, cs?, fill?, valign?} | {m: 1} (covered by a merge) ]],
  //   borders?: { h: [R+1 lines × C segments], v: [C+1 lines × R segments] },
  //   pad?: [t, r, b, l], fill?, stroke? }   segment: null | { c: color, w: pt }
  // ======================================================================

  const sumOf = (a) => a.reduce((t, v) => t + v, 0);
  const EMPTY_CELL = `<p><span style="font-family:'Calibri';font-size:11pt;color:#000000"><br></span></p>`;
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

  // --- groups ---

  function newGroupId() { return 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  function groupMembers(gid) { return gid ? curPage().objects.filter((x) => x.group === gid) : []; }

  // The other members of id's group (for select()).
  function groupExtra(id) {
    if (!id || !state.doc) return [];
    const o = findObj(id);
    if (!o || !o.group) return [];
    const m = groupMembers(o.group);
    return m.length > 1 && m.includes(o) ? m.filter((x) => x !== o).map((x) => x.id) : [];
  }

  function expandGroups(ids) {
    if (!state.doc) return ids;
    const out = [];
    for (const id of ids) {
      if (!id || out.includes(id)) continue;
      out.push(id);
      const o = findObj(id);
      if (o && o.group) for (const m of groupMembers(o.group)) if (!out.includes(m.id)) out.push(m.id);
    }
    return out;
  }

  // The group id when the selection is exactly one whole group.
  function selGroup() {
    const sel = selObjs();
    if (sel.length < 2 || !sel[0].group) return null;
    const g = sel[0].group;
    return sel.every((x) => x.group === g) && groupMembers(g).length === sel.length ? g : null;
  }

  function groupSelected() {
    if (state.editing) finishEditing();
    const sel = selObjs();
    if (sel.length < 2) { status('Zum Gruppieren mindestens zwei Objekte markieren.'); return; }
    if (selGroup()) { status('Die Objekte sind bereits gruppiert.'); return; }
    checkpoint();
    const g = newGroupId();
    for (const o of sel) o.group = g;
    updateSelection(); renderThumbs();
    status(`${sel.length} Objekte gruppiert.`);
  }

  function ungroupSelected() {
    if (state.editing) finishEditing();
    const sel = selObjs();
    const gids = [...new Set(sel.map((o) => o.group).filter(Boolean))];
    if (!gids.length) { status('Die Auswahl enthält keine Gruppe.'); return; }
    checkpoint();
    const ids = sel.map((o) => o.id);
    for (const g of gids) for (const o of groupMembers(g)) { delete o.group; if (!ids.includes(o.id)) ids.push(o.id); }
    state.selected = ids[0] || null;
    state.extra = ids.slice(1);
    updateSelection(); renderThumbs();
    status('Gruppierung aufgehoben.');
  }

  function toggleGroup() { if (selGroup()) ungroupSelected(); else groupSelected(); }

  // Copies get their own group ids; a lone copied member is no group.
  function remapGroups(objs) {
    const count = {};
    for (const o of objs) if (o && o.group) count[o.group] = (count[o.group] || 0) + 1;
    const map = {};
    for (const o of objs) {
      if (!o || !o.group) continue;
      if (count[o.group] < 2) { delete o.group; continue; }
      o.group = map[o.group] || (map[o.group] = newGroupId());
    }
  }

  // Handles of a selected group: scale or rotate all members together.
  function groupHandleDown(ev, pt, handle, rotHandle) {
    if (!selGroup()) return false;
    ev.preventDefault();
    if (state.editing) finishEditing();
    const items = selObjs();
    const b = bboxOf(items);
    const origs = items.map((x) => ({
      x: x.x, y: x.y, w: x.w, h: x.h, angle: x.angle || 0,
      cols: x.type === 'table' ? x.cols.slice() : null, rows: x.type === 'table' ? x.rows.slice() : null,
    }));
    const c = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    if (rotHandle) drag = { mode: 'grotate', items, origs, b, c, a0: Math.atan2(pt.y - c.y, pt.x - c.x), moved: false };
    else drag = { mode: 'gresize', h: handle.dataset.h, start: pt, items, origs, b, moved: false };
    return true;
  }

  function groupDragMove(ev, pt) {
    if (!drag.moved) { checkpoint(); drag.moved = true; }
    const { items, origs, b } = drag;
    if (drag.mode === 'grotate') {
      let a = (Math.atan2(pt.y - drag.c.y, pt.x - drag.c.x) - drag.a0) * 180 / Math.PI;
      if (ev.shiftKey) a = Math.round(a / 15) * 15;
      rotateItems(items, origs, drag.c, a);
      updateSelection();
      const z = state.zoom * PX;
      Object.assign($('#selection').style, { left: b.x * z + 'px', top: b.y * z + 'px', width: b.w * z + 'px', height: b.h * z + 'px', transform: `rotate(${a}deg)` });
      $('#status-pos').textContent = `Drehung ${Math.round(((a % 360) + 360) % 360)}°`;
      return;
    }
    const h = drag.h;
    const dx = pt.x - drag.start.x, dy = pt.y - drag.start.y;
    let x0 = b.x, y0 = b.y, x1 = b.x + b.w, y1 = b.y + b.h;
    if (h.includes('w')) x0 += dx;
    if (h.includes('e')) x1 += dx;
    if (h.includes('n')) y0 += dy;
    if (h.includes('s')) y1 += dy;
    if (ev.shiftKey && h.length === 2 && b.w && b.h) {
      const ratio = b.w / b.h;
      const w = Math.abs(x1 - x0), hh = Math.abs(y1 - y0);
      if (w / ratio > hh) { const nh = w / ratio; if (h.includes('n')) y0 = y1 - nh; else y1 = y0 + nh; }
      else { const nw = hh * ratio; if (h.includes('w')) x0 = x1 - nw; else x1 = x0 + nw; }
    }
    const nx = Math.min(x0, x1), ny = Math.min(y0, y1);
    const sx = b.w ? Math.max(Math.abs(x1 - x0), 1) / b.w : 1, sy = b.h ? Math.max(Math.abs(y1 - y0), 1) / b.h : 1;
    items.forEach((o, i) => {
      const g = origs[i];
      o.x = nx + (g.x - b.x) * sx; o.y = ny + (g.y - b.y) * sy;
      o.w = g.w * sx; o.h = g.h * sy;
      if (o.type === 'table') { o.cols = g.cols.map((v) => v * sx); o.rows = g.rows.map((v) => v * sy); }
      const d = objEl(o.id);
      if (!d) return;
      placeObj(d, o);
      if (o.type === 'image') placeImage($('img', d), o);
      if (o.type === 'table') tLayout(d, o);
    });
    updateSelection();
  }

  function rotateItems(items, origs, c, a) {
    const rad = a * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
    items.forEach((o, i) => {
      const g = origs[i];
      const px = g.x + g.w / 2 - c.x, py = g.y + g.h / 2 - c.y;
      o.x = c.x + px * cos - py * sin - g.w / 2;
      o.y = c.y + px * sin + py * cos - g.h / 2;
      o.angle = +((((g.angle + a) % 360) + 360) % 360).toFixed(3);
      const d = objEl(o.id);
      if (d) placeObj(d, o);
    });
  }

  // rotateBy() for a group: turn the members around the group centre.
  function rotateGroupBy(deg) {
    if (!selGroup()) return false;
    checkpoint();
    const items = selObjs();
    const b = bboxOf(items);
    rotateItems(items, items.map((x) => ({ x: x.x, y: x.y, w: x.w, h: x.h, angle: x.angle || 0 })), { x: b.x + b.w / 2, y: b.y + b.h / 2 }, deg);
    renderCanvas(); renderThumbs();
    return true;
  }

  // align() with groups: each group moves as one unit.
  function alignUnits(how) {
    const sel = selObjs();
    if (!sel.some((o) => o.group && groupMembers(o.group).length > 1)) return false;
    const units = [];
    const byGroup = {};
    for (const o of sel) {
      if (o.group && groupMembers(o.group).length > 1) {
        if (!byGroup[o.group]) { byGroup[o.group] = { objs: [] }; units.push(byGroup[o.group]); }
        byGroup[o.group].objs.push(o);
      } else units.push({ objs: [o] });
    }
    for (const u of units) Object.assign(u, bboxOf(u.objs));
    const hz = how === 'dist-h';
    if ((how === 'dist-h' || how === 'dist-v') && units.length < 3) { status('Zum Verteilen mindestens drei Objekte auswählen.'); return true; }
    checkpoint();
    const pg = curPage();
    const ref = obAlignRef() || (units.length > 1 ? bboxOf(units) : { x: 36, y: 36, w: pg.w - 72, h: pg.h - 72 });
    const moveTo = (u, x, y) => { const dx = x - u.x, dy = y - u.y; for (const o of u.objs) { o.x += dx; o.y += dy; } };
    if (how === 'dist-h' || how === 'dist-v') {
      units.sort((a, b) => hz ? a.x - b.x : a.y - b.y);
      const gap = ((hz ? ref.w : ref.h) - units.reduce((s2, u) => s2 + (hz ? u.w : u.h), 0)) / (units.length - 1);
      let pos = hz ? ref.x : ref.y;
      for (const u of units) { if (hz) { moveTo(u, pos, u.y); pos += u.w + gap; } else { moveTo(u, u.x, pos); pos += u.h + gap; } }
    } else {
      for (const u of units) {
        let x = u.x, y = u.y;
        if (how === 'left') x = ref.x;
        if (how === 'center') x = ref.x + (ref.w - u.w) / 2;
        if (how === 'right') x = ref.x + ref.w - u.w;
        if (how === 'top') y = ref.y;
        if (how === 'middle') y = ref.y + (ref.h - u.h) / 2;
        if (how === 'bottom') y = ref.y + ref.h - u.h;
        moveTo(u, x, y);
      }
    }
    renderCanvas(); renderThumbs();
    return true;
  }

  // --- tables: model helpers ---

  // Text of any object that holds text (for fonts and merge fields).
  function objHtml(o) {
    if (o.type === 'text' || o.type === 'shape') return o.html || '';
    if (o.type === 'table' && Array.isArray(o.cells)) return o.cells.map((row) => (row || []).map((c) => (c && c.html) || '').join('')).join('');
    return '';
  }

  // Make the arrays consistent (old files, imports, hand-edited JSON).
  function tfix(o) {
    if (!Array.isArray(o.cols) || !o.cols.length) o.cols = [o.w || 100];
    if (!Array.isArray(o.rows) || !o.rows.length) o.rows = [o.h || 20];
    o.cols = o.cols.map((v) => Math.max(+v || 0, 1));
    o.rows = o.rows.map((v) => Math.max(+v || 0, 1));
    const R = o.rows.length, C = o.cols.length;
    if (!Array.isArray(o.cells)) o.cells = [];
    o.cells.length = Math.min(o.cells.length, R);
    for (let r = 0; r < R; r++) {
      const row = o.cells[r] = Array.isArray(o.cells[r]) ? o.cells[r] : [];
      row.length = Math.min(row.length, C);
      for (let c = 0; c < C; c++) if (!row[c] || typeof row[c] !== 'object') row[c] = { html: EMPTY_CELL };
    }
    if (o.borders) {
      const fixLines = (lines, n, segs) => {
        lines = Array.isArray(lines) ? lines.slice(0, n) : [];
        while (lines.length < n) lines.push([]);
        return lines.map((l) => { l = Array.isArray(l) ? l.slice(0, segs) : []; while (l.length < segs) l.push(null); return l; });
      };
      o.borders.h = fixLines(o.borders.h, R + 1, C);
      o.borders.v = fixLines(o.borders.v, C + 1, R);
    }
    // the box size wins (resize handles and the format dialog only change w/h)
    const sw = sumOf(o.cols), sh = sumOf(o.rows);
    if (o.w > 0 && Math.abs(sw - o.w) > 0.01) o.cols = o.cols.map((v) => v * o.w / sw);
    if (o.h > 0 && Math.abs(sh - o.h) > 0.01) o.rows = o.rows.map((v) => v * o.h / sh);
    o.w = sumOf(o.cols); o.h = sumOf(o.rows);
  }

  function ensureBorders(o) {
    if (!o.borders) o.borders = { h: [], v: [] };
    tfix(o);
    return o.borders;
  }

  // Top-left cells with their (clamped) spans, in reading order.
  function tAnchors(o) {
    const R = o.rows.length, C = o.cols.length, out = [];
    const taken = o.rows.map(() => o.cols.map(() => false));
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      const cell = o.cells[r][c];
      if (taken[r][c] || cell.m) continue;
      const rs = Math.max(1, Math.min(parseInt(cell.rs, 10) || 1, R - r));
      let cs = Math.max(1, Math.min(parseInt(cell.cs, 10) || 1, C - c));
      for (let dc = 1; dc < cs; dc++) if (taken[r][c + dc]) { cs = dc; break; }
      for (let dr = 0; dr < rs; dr++) for (let dc = 0; dc < cs; dc++) taken[r + dr][c + dc] = true;
      out.push({ r, c, rs, cs, cell });
    }
    // covered cells that nothing covers become empty cells
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (!taken[r][c]) {
      o.cells[r][c] = { html: EMPTY_CELL };
      out.push({ r, c, rs: 1, cs: 1, cell: o.cells[r][c] });
    }
    out.sort((a, b) => a.r - b.r || a.c - b.c);
    return out;
  }

  function tOwner(o, A) {
    const own = o.rows.map(() => o.cols.map(() => null));
    for (const a of A) for (let dr = 0; dr < a.rs; dr++) for (let dc = 0; dc < a.cs; dc++) if (own[a.r + dr]) own[a.r + dr][a.c + dc] = a;
    return own;
  }

  // Put anchors back into a fresh R × C grid; gaps get fill(r, c).
  function tRebuild(o, A, R, C, fill) {
    const cells = Array.from({ length: R }, () => Array.from({ length: C }, () => null));
    for (const a of A) {
      if (a.rs < 1 || a.cs < 1 || a.r >= R || a.c >= C) continue;
      const cell = a.cell;
      a.rs = Math.min(a.rs, R - a.r); a.cs = Math.min(a.cs, C - a.c);
      if (a.rs > 1) cell.rs = a.rs; else delete cell.rs;
      if (a.cs > 1) cell.cs = a.cs; else delete cell.cs;
      delete cell.m;
      cells[a.r][a.c] = cell;
      for (let dr = 0; dr < a.rs; dr++) for (let dc = 0; dc < a.cs; dc++) if (dr || dc) cells[a.r + dr][a.c + dc] = { m: 1 };
    }
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (!cells[r][c]) cells[r][c] = fill ? fill(r, c) : { html: EMPTY_CELL };
    o.cells = cells;
  }

  // An empty cell that keeps the look (font, fill, alignment) of another cell.
  function cellLike(cell) {
    const out = { html: EMPTY_CELL };
    if (cell) {
      const m = /<span style="([^"]*)"/.exec(cell.html || '');
      const pm = /<p style="([^"]*)"/.exec(cell.html || '');
      if (m) out.html = `<p${pm ? ` style="${pm[1]}"` : ''}><span style="${m[1]}"><br></span></p>`;
      if (cell.fill) out.fill = cell.fill;
      if (cell.valign) out.valign = cell.valign;
    }
    return out;
  }

  const plainText = (html) => parseHtml(html || '').content.textContent.replace(/[​\s]/g, '');

  // --- tables: rendering ---

  function renderTable(d, o) {
    tfix(o);
    if (o.fill && o.fill !== 'none') d.style.background = o.fill;
    const pad = o.pad || [3.6, 3.6, 3.6, 3.6];
    for (const a of tAnchors(o)) {
      const ce = el('div', 'cell', d);
      ce.dataset.r = a.r; ce.dataset.c = a.c;
      ce.style.padding = pad.map((v) => v * PX + 'px').join(' ');
      if (a.cell.fill && a.cell.fill !== 'none') ce.style.background = a.cell.fill;
      const va = a.cell.valign;
      ce.style.justifyContent = va === 'middle' ? 'center' : va === 'bottom' ? 'flex-end' : 'flex-start';
      el('div', 'content', ce).innerHTML = a.cell.html || EMPTY_CELL;
    }
    tLayout(d, o);
  }

  // Position the cells (in % of the box, so resizing scales them) and draw the lines.
  function tLayout(d, o) {
    const W = sumOf(o.cols) || 1, H = sumOf(o.rows) || 1;
    const cx = [0], ry = [0];
    for (const v of o.cols) cx.push(cx[cx.length - 1] + v);
    for (const v of o.rows) ry.push(ry[ry.length - 1] + v);
    for (const ce of $$(':scope > .cell', d)) {
      const r = +ce.dataset.r, c = +ce.dataset.c;
      const cell = o.cells[r] && o.cells[r][c];
      if (!cell) continue;
      const rs = Math.min(parseInt(cell.rs, 10) || 1, o.rows.length - r), cs = Math.min(parseInt(cell.cs, 10) || 1, o.cols.length - c);
      Object.assign(ce.style, {
        left: cx[c] / W * 100 + '%', top: ry[r] / H * 100 + '%',
        width: (cx[c + cs] - cx[c]) / W * 100 + '%', height: (ry[r + rs] - ry[r]) / H * 100 + '%',
      });
    }
    const old = $(':scope > svg.tlines', d);
    if (old) old.remove();
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('class', 'tlines');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('preserveAspectRatio', 'none');
    const own = tOwner(o, tAnchors(o));
    const R = o.rows.length, C = o.cols.length;
    const b = o.borders || { h: [], v: [] };
    const line = (x1, y1, x2, y2, seg) => {
      const ln = document.createElementNS(SVGNS, 'line');
      ln.setAttribute('x1', x1); ln.setAttribute('y1', y1); ln.setAttribute('x2', x2); ln.setAttribute('y2', y2);
      ln.setAttribute('vector-effect', 'non-scaling-stroke');
      if (seg) {
        ln.setAttribute('stroke', seg.c || '#000000');
        ln.setAttribute('stroke-width', Math.max(seg.w || 0.75, 0.1) * PX);
        ln.setAttribute('stroke-linecap', 'square');
      } else ln.setAttribute('class', 'tgrid');
      svg.appendChild(ln);
    };
    const grid = [], drawn = [];
    const add = (x1, y1, x2, y2, seg) => (seg && seg.w > 0 ? drawn : grid).push([x1, y1, x2, y2, seg && seg.w > 0 ? seg : null]);
    for (let i = 0; i <= R; i++) for (let c = 0; c < C; c++) {
      if (i > 0 && i < R && own[i - 1][c] === own[i][c]) continue;
      add(cx[c], ry[i], cx[c + 1], ry[i], b.h[i] && b.h[i][c]);
    }
    for (let k = 0; k <= C; k++) for (let r = 0; r < R; r++) {
      if (k > 0 && k < C && own[r][k - 1] === own[r][k]) continue;
      add(cx[k], ry[r], cx[k], ry[r + 1], b.v[k] && b.v[k][r]);
    }
    for (const g of grid) line(...g);
    for (const g of drawn) line(...g);
    d.appendChild(svg);
    markTsel(d, o);
  }

  // Grow rows so the text fits (rows never shrink below their set height).
  function tGrow(o, d) {
    if (!d) return false;
    const pad = o.pad || [3.6, 3.6, 3.6, 3.6];
    let changed = false;
    const A = tAnchors(o).sort((a, b) => a.rs - b.rs);
    for (const a of A) {
      const ce = cellEl(d, a.r, a.c);
      const c = ce && $('.content', ce);
      if (!c) continue;
      const need = c.offsetHeight / PX + pad[0] + pad[2];
      const have = sumOf(o.rows.slice(a.r, a.r + a.rs));
      if (need > have + 0.5) { o.rows[a.r + a.rs - 1] += need - have; changed = true; }
    }
    if (changed) {
      o.h = sumOf(o.rows);
      placeObj(d, o);
      tLayout(d, o);
      updateSelection();
    }
    return changed;
  }

  function cellEl(d, r, c) { return d ? $(`:scope > .cell[data-r="${r}"][data-c="${c}"]`, d) : null; }

  // --- tables: cell selection ---

  function selTable() {
    if (!state.doc) return null;
    const sel = selObjs();
    return sel.length === 1 && sel[0].type === 'table' ? sel[0] : null;
  }

  function tRange(o) {
    const s = state.tsel;
    if (!s || s.id !== o.id) return null;
    const R = o.rows.length, C = o.cols.length;
    const cl = (v, n) => Math.max(0, Math.min(n - 1, v));
    let r0 = cl(Math.min(s.r0, s.r1), R), r1 = cl(Math.max(s.r0, s.r1), R);
    let c0 = cl(Math.min(s.c0, s.c1), C), c1 = cl(Math.max(s.c0, s.c1), C);
    const A = tAnchors(o);
    for (let changed = true; changed;) {
      changed = false;
      for (const a of A) {
        const ar1 = a.r + a.rs - 1, ac1 = a.c + a.cs - 1;
        if (a.r > r1 || ar1 < r0 || a.c > c1 || ac1 < c0) continue;
        if (a.r < r0 || ar1 > r1 || a.c < c0 || ac1 > c1) {
          r0 = Math.min(r0, a.r); r1 = Math.max(r1, ar1); c0 = Math.min(c0, a.c); c1 = Math.max(c1, ac1);
          changed = true;
        }
      }
    }
    return { r0, r1, c0, c1 };
  }

  function tRangeOrAll(o) { return tRange(o) || { r0: 0, c0: 0, r1: o.rows.length - 1, c1: o.cols.length - 1 }; }

  function tRangeAnchors(o, rg) {
    return tAnchors(o).filter((a) => a.r >= rg.r0 && a.r <= rg.r1 && a.c >= rg.c0 && a.c <= rg.c1);
  }

  function markTsel(d, o) {
    d = d || (state.tsel && objEl(state.tsel.id));
    if (!d) return;
    o = o || findObj(d.dataset.id);
    if (!o || o.type !== 'table') return;
    const rg = state.editing === o.id ? null : tRange(o);
    for (const ce of $$(':scope > .cell', d)) {
      const r = +ce.dataset.r, c = +ce.dataset.c;
      ce.classList.toggle('tsel', !!rg && r >= rg.r0 && r <= rg.r1 && c >= rg.c0 && c <= rg.c1);
    }
  }

  // --- tables: editing a cell ---

  function startCellEdit(o, r, c, ev) {
    if (state.editing) finishEditing();
    const d = objEl(o.id);
    const ce = cellEl(d, r, c);
    if (!ce) return;
    state.selected = o.id; state.extra = [];
    state.editing = o.id;
    state.editCell = [r, c];
    state.tsel = { id: o.id, r0: r, c0: c, r1: r, c1: c };
    const cont = $('.content', ce);
    state.editStart = placeholderHtml(cont);
    state.editSnap = snapshot();
    d.classList.add('editing');
    cont.contentEditable = 'true';
    cont.focus();
    document.execCommand('styleWithCSS', false, true);
    let rng = null;
    if (ev && document.caretRangeFromPoint) {
      rng = document.caretRangeFromPoint(ev.clientX, ev.clientY);
      if (rng && !cont.contains(rng.startContainer)) rng = null;
    }
    if (!rng) { rng = document.createRange(); rng.selectNodeContents(cont); rng.collapse(false); }
    const s = getSelection(); s.removeAllRanges(); s.addRange(rng);
    markTsel(d, o);
    updateSelection();
  }

  function finishCellEdit(o) {
    const d = objEl(o.id);
    const [r, c] = state.editCell || [0, 0];
    state.editing = null;
    state.editCell = null;
    const ce = cellEl(d, r, c);
    if (d) d.classList.remove('editing');
    if (ce) {
      const cont = $('.content', ce);
      cont.contentEditable = 'false';
      const html = placeholderHtml(cont);
      const cell = o.cells[r] && o.cells[r][c];
      if (cell && html !== state.editStart) {
        state.undo.push(state.editSnap);
        if (state.undo.length > 100) state.undo.shift();
        state.redo = [];
        cell.html = html;
        tGrow(o, d);
        state.dirty = true;
        updateTitle();
        renderThumbs();
      }
    }
    getSelection().removeAllRanges();
    markTsel(d, o);
    updateSelection();
  }

  // withText() for a table: the edited cell, or every selected cell.
  function tableWithText(o, fn) {
    const d = objEl(o.id);
    if (!d) return false;
    if (state.editing === o.id) {
      const ce = state.editCell && cellEl(d, state.editCell[0], state.editCell[1]);
      if (!ce) return false;
      fn($('.content', ce));
      layoutTabs(d);
      tGrow(o, d);
      return true;
    }
    checkpoint();
    const s = getSelection();
    for (const a of tRangeAnchors(o, tRangeOrAll(o))) {
      const ce = cellEl(d, a.r, a.c);
      if (!ce) continue;
      const c = $('.content', ce);
      c.contentEditable = 'true';
      c.focus();
      document.execCommand('styleWithCSS', false, true);
      const r = document.createRange(); r.selectNodeContents(c);
      s.removeAllRanges(); s.addRange(r);
      fn(c);
      c.contentEditable = 'false';
      a.cell.html = placeholderHtml(c);
    }
    s.removeAllRanges();
    layoutTabs(d);
    tGrow(o, d);
    renderThumbs();
    return true;
  }

  // Tab / Umschalt+Tab: next / previous cell; Tab in the last cell adds a row.
  function tabToCell(o, back) {
    const A = tAnchors(o);
    const [r, c] = state.editCell || [0, 0];
    const i = A.findIndex((a) => a.r === r && a.c === c);
    finishEditing();
    if (back) { const p = A[Math.max(i - 1, 0)]; startCellEdit(o, p.r, p.c); return; }
    if (i >= 0 && i < A.length - 1) { startCellEdit(o, A[i + 1].r, A[i + 1].c); return; }
    checkpoint();
    tInsert(o, 0, o.rows.length, o.rows.length - 1);
    renderCanvas(); renderThumbs();
    startCellEdit(o, o.rows.length - 1, 0);
  }

  // --- tables: structure ---

  // Insert one row (axis 0) or column (axis 1) at index `at`; `src` is the
  // existing row/column whose size, borders and look the new one copies.
  function tInsert(o, axis, at, src) {
    tfix(o);
    const A = tAnchors(o);
    const own = tOwner(o, A);
    const R = o.rows.length, C = o.cols.length;
    for (const a of A) {
      const p = axis ? a.c : a.r, n = axis ? a.cs : a.rs;
      if (p >= at) { if (axis) a.c++; else a.r++; } else if (p + n > at) { if (axis) a.cs++; else a.rs++; }
    }
    const sizes = axis ? o.cols : o.rows;
    sizes.splice(at, 0, sizes[src] || 20);
    if (o.borders) {
      const lines = axis ? o.borders.v : o.borders.h, cross = axis ? o.borders.h : o.borders.v;
      lines.splice(at, 0, clone(lines[at] || lines[at - 1] || []));
      for (const l of cross) l.splice(at, 0, clone(l[src] || null));
    }
    if (axis) o.w = sumOf(o.cols); else o.h = sumOf(o.rows);
    tRebuild(o, A, axis ? R : R + 1, axis ? C + 1 : C, (r, c) => {
      const a = axis ? own[r] && own[r][src] : own[src] && own[src][c];
      return cellLike(a && a.cell);
    });
  }

  function tDelete(o, axis, i0, i1) {
    tfix(o);
    const n = i1 - i0 + 1;
    const total = axis ? o.cols.length : o.rows.length;
    const A = tAnchors(o).filter((a) => {
      const p = axis ? a.c : a.r, s = axis ? a.cs : a.rs;
      const overlap = Math.max(0, Math.min(p + s - 1, i1) - Math.max(p, i0) + 1);
      const ns = s - overlap;
      if (ns <= 0) return false;
      const np = p < i0 ? p : (p > i1 ? p - n : i0);
      if (axis) { a.c = np; a.cs = ns; } else { a.r = np; a.rs = ns; }
      return true;
    });
    const sizes = axis ? o.cols : o.rows;
    sizes.splice(i0, n);
    if (o.borders) {
      const lines = axis ? o.borders.v : o.borders.h, cross = axis ? o.borders.h : o.borders.v;
      if (i1 === total - 1) lines.splice(i0, n); else lines.splice(i0 + 1, n);
      for (const l of cross) l.splice(i0, n);
    }
    if (axis) o.w = sumOf(o.cols); else o.h = sumOf(o.rows);
    tRebuild(o, A, o.rows.length, o.cols.length);
  }

  function tMerge(o, rg) {
    const A = tAnchors(o);
    const inside = A.filter((a) => a.r >= rg.r0 && a.r <= rg.r1 && a.c >= rg.c0 && a.c <= rg.c1);
    const first = inside.find((a) => a.r === rg.r0 && a.c === rg.c0);
    if (!first || inside.length < 2) return false;
    const texts = inside.filter((a) => plainText(a.cell.html)).map((a) => a.cell.html);
    if (texts.length) first.cell.html = texts.join('');
    first.rs = rg.r1 - rg.r0 + 1; first.cs = rg.c1 - rg.c0 + 1;
    tRebuild(o, A.filter((a) => a === first || !inside.includes(a)), o.rows.length, o.cols.length);
    return true;
  }

  function tSplit(o, rg) {
    const A = tAnchors(o);
    const own = tOwner(o, A);
    let any = false;
    for (const a of A) {
      if (a.r < rg.r0 || a.r > rg.r1 || a.c < rg.c0 || a.c > rg.c1) continue;
      if (a.rs > 1 || a.cs > 1) { a.rs = 1; a.cs = 1; any = true; }
    }
    if (!any) return false;
    tRebuild(o, A, o.rows.length, o.cols.length, (r, c) => cellLike(own[r][c] && own[r][c].cell));
    return true;
  }

  // Borders for the range: all, outer, inner, none, top, bottom, left, right, innerH, innerV.
  function tSetBorders(o, rg, mode, seg) {
    const b = ensureBorders(o);
    const set = (lines, i, from, to, v) => { for (let k = from; k <= to; k++) lines[i][k] = v ? { ...v } : null; };
    const val = mode === 'none' ? null : seg;
    const outer = ['all', 'outer', 'none'].includes(mode), inner = ['all', 'inner', 'none'].includes(mode);
    if (outer || mode === 'top') set(b.h, rg.r0, rg.c0, rg.c1, val);
    if (outer || mode === 'bottom') set(b.h, rg.r1 + 1, rg.c0, rg.c1, val);
    if (outer || mode === 'left') set(b.v, rg.c0, rg.r0, rg.r1, val);
    if (outer || mode === 'right') set(b.v, rg.c1 + 1, rg.r0, rg.r1, val);
    if (inner || mode === 'innerH') for (let i = rg.r0 + 1; i <= rg.r1; i++) set(b.h, i, rg.c0, rg.c1, val);
    if (inner || mode === 'innerV') for (let k = rg.c0 + 1; k <= rg.c1; k++) set(b.v, k, rg.r0, rg.r1, val);
  }

  function newTable(R, C, x, y, w, rowH) {
    const o = {
      id: freshId(), type: 'table', x, y, w, h: R * rowH,
      cols: Array.from({ length: C }, () => w / C), rows: Array.from({ length: R }, () => rowH),
      cells: Array.from({ length: R }, () => Array.from({ length: C }, () => ({ html: EMPTY_CELL }))),
      pad: [3.6, 3.6, 3.6, 3.6],
    };
    tSetBorders(o, { r0: 0, c0: 0, r1: R - 1, c1: C - 1 }, 'all', { c: '#000000', w: 0.75 });
    return o;
  }

  async function insertTableDialog() {
    if (!state.doc) return;
    if (state.editing) finishEditing();
    const r = await dialog('Tabelle einfügen', `
      <label>Anzahl Zeilen <input id="tb-rows" type="number" min="1" max="200" step="1" value="3"></label>
      <label>Anzahl Spalten <input id="tb-cols" type="number" min="1" max="50" step="1" value="3"></label>
      <div class="hint">Die Tabelle bekommt dünne schwarze Rahmen. Zeilen wachsen mit dem Text.</div>`, ['OK', 'Abbrechen']);
    if (r !== 0) return;
    const R = Math.max(1, Math.min(200, parseInt($('#tb-rows').value, 10) || 3));
    const C = Math.max(1, Math.min(50, parseInt($('#tb-cols').value, 10) || 3));
    const pg = curPage();
    const w = Math.min(pg.w - 72, C * 100);
    const rowH = 20.4;
    const o = newTable(R, C, (pg.w - w) / 2, Math.max(36, (pg.h - R * rowH) / 3), w, rowH);
    checkpoint();
    pg.objects.push(o);
    state.selected = o.id; state.extra = [];
    renderCanvas(); renderThumbs();
    showTableTab(true);
    startCellEdit(o, 0, 0);
  }

  // Run a table command on the selected table (one undo step).
  function tCmd(fn) {
    const o = selTable();
    if (!o) { status('Bitte zuerst eine Tabelle markieren oder in eine Zelle klicken.'); return; }
    if (state.editing) finishEditing();
    tfix(o);
    checkpoint();
    const res = fn(o, tRangeOrAll(o));
    if (res === false) { state.undo.pop(); return; }
    if (res === 'deleted') {
      const objs = curPage().objects;
      objs.splice(objs.indexOf(o), 1);
      state.selected = null; state.extra = []; state.tsel = null;
      renderCanvas(); renderThumbs();
      return;
    }
    tfix(o);
    if (res && typeof res === 'object') state.tsel = { id: o.id, r0: res.r0, c0: res.c0, r1: res.r1, c1: res.c1 };
    renderCanvas();
    tGrow(o, objEl(o.id));
    renderThumbs();
  }

  function tableFill(color) {
    tCmd((o, rg) => { for (const a of tRangeAnchors(o, rg)) { if (color === 'none') delete a.cell.fill; else a.cell.fill = color; } return tRange(o) ? rg : undefined; });
  }

  function tableValign(v) {
    tCmd((o, rg) => { for (const a of tRangeAnchors(o, rg)) { if (v === 'top') delete a.cell.valign; else a.cell.valign = v; } return tRange(o) ? rg : undefined; });
  }

  function tableBorders(mode) {
    const w = parseFloat(($('#tb-border-width') || {}).value);
    const seg = { c: ($('#tb-border-color') || {}).value || '#000000', w: w > 0 ? w : 0.75 };
    tCmd((o, rg) => { tSetBorders(o, rg, mode, seg); return tRange(o) ? rg : undefined; });
  }

  async function tableSizeDialog() {
    const o = selTable();
    if (!o) { status('Bitte zuerst eine Tabelle markieren oder in eine Zelle klicken.'); return; }
    if (state.editing) finishEditing();
    tfix(o);
    const rg = tRangeOrAll(o);
    const cm = (v) => (v / 72 * 2.54).toFixed(2);
    const r = await dialog('Zeilenhöhe und Spaltenbreite', `
      <label>Spaltenbreite (cm) <input id="tb-colw" type="number" step="0.01" min="0.1" value="${cm(o.cols[rg.c0])}"></label>
      <label>Zeilenhöhe (cm) <input id="tb-rowh" type="number" step="0.01" min="0.1" value="${cm(o.rows[rg.r0])}"></label>
      <div class="hint">Gilt für die markierten Zellen (ohne Markierung für die ganze Tabelle). Zeilen wachsen weiter mit dem Text.</div>`, ['OK', 'Abbrechen']);
    if (r !== 0) return;
    const cw = +$('#tb-colw').value / 2.54 * 72, rh = +$('#tb-rowh').value / 2.54 * 72;
    tCmd((t) => {
      if (cw >= 2) for (let c = rg.c0; c <= rg.c1; c++) t.cols[c] = cw;
      if (rh >= 2) for (let k = rg.r0; k <= rg.r1; k++) t.rows[k] = rh;
      t.w = sumOf(t.cols); t.h = sumOf(t.rows);
      return tRange(t) ? rg : undefined;
    });
  }

  const tableCommands = {
    'table-insert': insertTableDialog,
    'table-row-above': () => tCmd((o, rg) => { tInsert(o, 0, rg.r0, rg.r0); return { r0: rg.r0, r1: rg.r0, c0: rg.c0, c1: rg.c1 }; }),
    'table-row-below': () => tCmd((o, rg) => { tInsert(o, 0, rg.r1 + 1, rg.r1); return { r0: rg.r1 + 1, r1: rg.r1 + 1, c0: rg.c0, c1: rg.c1 }; }),
    'table-col-left': () => tCmd((o, rg) => { tInsert(o, 1, rg.c0, rg.c0); return { r0: rg.r0, r1: rg.r1, c0: rg.c0, c1: rg.c0 }; }),
    'table-col-right': () => tCmd((o, rg) => { tInsert(o, 1, rg.c1 + 1, rg.c1); return { r0: rg.r0, r1: rg.r1, c0: rg.c1 + 1, c1: rg.c1 + 1 }; }),
    'table-del-rows': () => tCmd((o, rg) => {
      if (rg.r1 - rg.r0 + 1 >= o.rows.length) return 'deleted';
      tDelete(o, 0, rg.r0, rg.r1);
      const r = Math.min(rg.r0, o.rows.length - 1); return { r0: r, r1: r, c0: rg.c0, c1: rg.c0 };
    }),
    'table-del-cols': () => tCmd((o, rg) => {
      if (rg.c1 - rg.c0 + 1 >= o.cols.length) return 'deleted';
      tDelete(o, 1, rg.c0, rg.c1);
      const c = Math.min(rg.c0, o.cols.length - 1); return { r0: rg.r0, r1: rg.r0, c0: c, c1: c };
    }),
    'table-delete': () => tCmd(() => 'deleted'),
    'table-merge': () => tCmd((o, rg) => {
      if (!tMerge(o, rg)) { status('Zum Verbinden mehrere Zellen markieren (mit der Maus über die Zellen ziehen).'); return false; }
      return { r0: rg.r0, r1: rg.r0, c0: rg.c0, c1: rg.c0 };
    }),
    'table-split': () => tCmd((o, rg) => { if (!tSplit(o, rg)) { status('Die markierten Zellen sind nicht verbunden.'); return false; } return rg; }),
    'table-fill-none': () => tableFill('none'),
    'table-dist-cols': () => tCmd((o, rg) => {
      const [c0, c1] = rg.c0 === rg.c1 ? [0, o.cols.length - 1] : [rg.c0, rg.c1];
      const avg = sumOf(o.cols.slice(c0, c1 + 1)) / (c1 - c0 + 1);
      for (let c = c0; c <= c1; c++) o.cols[c] = avg;
      return tRange(o) ? rg : undefined;
    }),
    'table-dist-rows': () => tCmd((o, rg) => {
      const [r0, r1] = rg.r0 === rg.r1 ? [0, o.rows.length - 1] : [rg.r0, rg.r1];
      const avg = sumOf(o.rows.slice(r0, r1 + 1)) / (r1 - r0 + 1);
      for (let r = r0; r <= r1; r++) o.rows[r] = avg;
      return tRange(o) ? rg : undefined;
    }),
    'table-size': tableSizeDialog,
    'table-select-all': () => {
      const o = selTable(); if (!o) return;
      if (state.editing) finishEditing();
      state.tsel = { id: o.id, r0: 0, c0: 0, r1: o.rows.length - 1, c1: o.cols.length - 1 };
      markTsel();
    },
    'table-valign-top': () => tableValign('top'),
    'table-valign-middle': () => tableValign('middle'),
    'table-valign-bottom': () => tableValign('bottom'),
    'table-borders': () => tableBorders(($('#tb-border-mode') || {}).value || 'all'),
    group: groupSelected,
    ungroup: ungroupSelected,
  };

  // --- tables: mouse ---

  // Point in the table's own (unrotated) frame, relative to its top left corner.
  function tLocal(o, pt) {
    const a = objAngle(o) * Math.PI / 180;
    const dx = pt.x - (o.x + o.w / 2), dy = pt.y - (o.y + o.h / 2);
    const c = Math.cos(-a), s = Math.sin(-a);
    return { x: dx * c - dy * s + o.w / 2, y: dx * s + dy * c + o.h / 2 };
  }

  // Column / row line under the point (k = index of the line, 1..n).
  function tBoundaryAt(o, loc, tol) {
    let x = 0;
    for (let k = 1; k <= o.cols.length; k++) { x += o.cols[k - 1]; if (Math.abs(loc.x - x) <= tol && loc.y >= -tol && loc.y <= o.h + tol) return { axis: 'c', k }; }
    let y = 0;
    for (let k = 1; k <= o.rows.length; k++) { y += o.rows[k - 1]; if (Math.abs(loc.y - y) <= tol && loc.x >= -tol && loc.x <= o.w + tol) return { axis: 'r', k }; }
    return null;
  }

  // mousedown on an object div; true when the table handled it.
  function tableMouseDown(ev, objDiv, pt) {
    const o = findObj(objDiv.dataset.id);
    if (!o || o.type !== 'table' || ev.shiftKey || ev.ctrlKey || ev.metaKey) return false;
    if (selTable() !== o) return false; // the first click selects (and moves) the table
    tfix(o);
    const tol = 4 / (state.zoom * PX);
    const loc = tLocal(o, pt);
    const b = tBoundaryAt(o, loc, tol);
    if (b) {
      ev.preventDefault();
      if (state.editing) finishEditing();
      drag = { mode: b.axis === 'c' ? 'tcol' : 'trow', o, k: b.k, start: loc, orig: (b.axis === 'c' ? o.cols : o.rows).slice(), moved: false };
      return true;
    }
    if (loc.x < tol || loc.y < tol) return false; // left / top frame: move the table
    const ce = ev.target.closest('.cell');
    if (!ce) return false;
    const r = +ce.dataset.r, c = +ce.dataset.c;
    if (state.editing === o.id && state.editCell && state.editCell[0] === r && state.editCell[1] === c) return true; // place the caret
    ev.preventDefault();
    if (state.editing) finishEditing();
    state.tsel = { id: o.id, r0: r, c0: c, r1: r, c1: c };
    drag = { mode: 'tcells', o, r, c, moved: false };
    markTsel();
    return true;
  }

  const TABLE_DRAGS = { tcells: 1, tcol: 1, trow: 1 };

  function tableDragMove(ev, pt) {
    const o = drag.o;
    const d = objEl(o.id);
    if (!d) return;
    if (drag.mode === 'tcells') {
      const hit = document.elementFromPoint(ev.clientX, ev.clientY);
      const ce = hit && hit.closest('.cell');
      if (!ce || ce.parentElement !== d || !state.tsel) return;
      const r = +ce.dataset.r, c = +ce.dataset.c;
      if (r === state.tsel.r1 && c === state.tsel.c1) return;
      drag.moved = true;
      state.tsel.r1 = r; state.tsel.c1 = c;
      markTsel(d, o);
      return;
    }
    const loc = tLocal(o, pt);
    const delta = drag.mode === 'tcol' ? loc.x - drag.start.x : loc.y - drag.start.y;
    if (!drag.moved && Math.abs(delta) < 1 / state.zoom) return;
    if (!drag.moved) { checkpoint(); drag.moved = true; }
    const sizes = drag.orig.slice(), k = drag.k, min = 6;
    if (drag.mode === 'tcol' && k < sizes.length) {
      const dd = Math.max(min - sizes[k - 1], Math.min(sizes[k] - min, delta));
      sizes[k - 1] += dd; sizes[k] -= dd;
    } else sizes[k - 1] = Math.max(min, sizes[k - 1] + delta);
    if (drag.mode === 'tcol') { o.cols = sizes; o.w = sumOf(sizes); } else { o.rows = sizes; o.h = sumOf(sizes); }
    placeObj(d, o);
    tLayout(d, o);
    updateSelection();
    $('#status-pos').textContent = `${drag.mode === 'tcol' ? 'Spaltenbreite' : 'Zeilenhöhe'} ${(sizes[k - 1] / 72 * 2.54).toFixed(2)} cm`;
  }

  function tableDragUp(dd, ev) {
    const o = dd.o;
    if (dd.mode === 'tcells') {
      if (!dd.moved) startCellEdit(o, dd.r, dd.c, ev);
      updateRibbonState();
      return;
    }
    if (dd.moved) { tGrow(o, objEl(o.id)); renderThumbs(); }
  }

  function tableHover(ev) {
    if (drag || state.tool) return;
    const objDiv = ev.target.closest && ev.target.closest('#current-page .obj.table');
    if (!objDiv) return;
    const o = findObj(objDiv.dataset.id);
    let cur = '';
    if (o && selTable() === o) {
      const loc = tLocal(o, toPagePt(ev));
      const tol = 4 / (state.zoom * PX);
      const b = tBoundaryAt(o, loc, tol);
      cur = b ? (b.axis === 'c' ? 'col-resize' : 'row-resize') : (loc.x < tol || loc.y < tol) ? 'move' : 'text';
    }
    objDiv.style.cursor = cur;
  }

  function tableDblClick(ev) {
    const objDiv = ev.target.closest('#current-page .obj.table');
    if (!objDiv || state.tool) return false;
    const ce = ev.target.closest('.cell');
    const o = findObj(objDiv.dataset.id);
    if (!ce || !o) return true;
    const r = +ce.dataset.r, c = +ce.dataset.c;
    if (!(state.editing === o.id && state.editCell && state.editCell[0] === r && state.editCell[1] === c)) startCellEdit(o, r, c, ev);
    return true;
  }

  // --- ribbon and menus ---

  function showTableTab(activate) {
    const tab = $('#table-tab');
    if (!tab) return;
    const on = !!selTable();
    tab.hidden = !on;
    if (on && activate) tab.click();
    if (!on && tab.classList.contains('active')) { const home = $('#ribbon-tabs .tab[data-tab="home"]'); if (home) home.click(); }
  }

  // Called at the end of updateSelection().
  function groupTableSync() {
    const sel = $('#selection');
    if (sel) sel.classList.toggle('group', !!selGroup());
    if (state.tsel) {
      const t = selTable();
      if (!t || t.id !== state.tsel.id) { const old = objEl(state.tsel.id); state.tsel = null; if (old) markTsel(old); }
    }
    showTableTab(false);
  }

  function groupMenuItems() {
    const sel = selObjs();
    const g = selGroup();
    const anyGroup = sel.some((o) => o.group && groupMembers(o.group).length > 1);
    return [
      '-',
      sel.length > 1 && !g && { label: 'Gruppieren', key: 'Strg+Umschalt+G', run: groupSelected },
      anyGroup && { label: 'Gruppierung aufheben', key: 'Strg+Umschalt+G', run: ungroupSelected },
    ];
  }

  function tableMenuItems() {
    const o = selTable();
    if (!o) return [];
    const rg = tRangeOrAll(o);
    const inRange = tRangeAnchors(o, rg);
    const run = (k) => () => tableCommands[k]();
    return [
      '-',
      { label: 'Zeile oberhalb einfügen', run: run('table-row-above') },
      { label: 'Zeile unterhalb einfügen', run: run('table-row-below') },
      { label: 'Spalte links einfügen', run: run('table-col-left') },
      { label: 'Spalte rechts einfügen', run: run('table-col-right') },
      '-',
      { label: 'Zeilen löschen', run: run('table-del-rows') },
      { label: 'Spalten löschen', run: run('table-del-cols') },
      { label: 'Tabelle löschen', run: run('table-delete') },
      '-',
      { label: 'Zellen verbinden', disabled: inRange.length < 2, run: run('table-merge') },
      { label: 'Zellen teilen', disabled: !inRange.some((a) => a.rs > 1 || a.cs > 1), run: run('table-split') },
      { label: 'Alle Rahmen', run: () => tableBorders('all') },
      { label: 'Kein Rahmen', run: () => tableBorders('none') },
      { label: 'Zeilenhöhe und Spaltenbreite …', run: tableSizeDialog },
    ];
  }

  function initGroupsTables() {
    Object.assign(commands, tableCommands);
    const wrap = $('#canvas-wrap');
    wrap.addEventListener('mousemove', tableHover);
    wrap.addEventListener('input', () => {
      const o = state.editing && findObj(state.editing);
      if (o && o.type === 'table') tGrow(o, objEl(o.id));
    });
    // Right click into a table: select that cell first; while typing in a
    // cell show the table commands with cut / copy / paste.
    wrap.addEventListener('contextmenu', (ev) => {
      const objDiv = ev.target.closest('#current-page .obj.table');
      const ce = ev.target.closest('.cell');
      if (!objDiv || !ce || objDiv.classList.contains('from-master')) return;
      const o = findObj(objDiv.dataset.id);
      if (!o) return;
      const r = +ce.dataset.r, c = +ce.dataset.c;
      if (state.editing === o.id) {
        ev.preventDefault(); ev.stopPropagation();
        const s = getSelection();
        const hasSel = s.rangeCount && !s.isCollapsed;
        showContextMenu(ev.clientX, ev.clientY, [
          { label: 'Ausschneiden', key: 'Strg+X', disabled: !hasSel, run: () => document.execCommand('cut') },
          { label: 'Kopieren', key: 'Strg+C', disabled: !hasSel, run: () => document.execCommand('copy') },
          { label: 'Einfügen', key: 'Strg+V', run: () => { restoreEditRange(); if (api && api.paste) api.paste(); else document.execCommand('paste'); } },
          ...tableMenuItems(),
        ]);
        return;
      }
      if (selTable() !== o) select(o.id);
      const rg = tRange(o);
      if (!rg || r < rg.r0 || r > rg.r1 || c < rg.c0 || c > rg.c1) { state.tsel = { id: o.id, r0: r, c0: c, r1: r, c1: c }; markTsel(); }
    }, true);
    window.addEventListener('keydown', (e) => {
      if (!state.doc || !$('#dialog-backdrop').hidden || $('#ctx-menu')) return;
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.shiftKey && e.key.toLowerCase() === 'g') { e.preventDefault(); e.stopPropagation(); toggleGroup(); return; }
      const o = state.editing && findObj(state.editing);
      if (o && o.type === 'table') {
        if (e.key === 'Tab' && !ctrl && !e.altKey) { e.preventDefault(); e.stopPropagation(); tabToCell(o, e.shiftKey); }
        return;
      }
      if (state.editing || (e.target.closest && e.target.closest('input, select, textarea'))) return;
      const t = state.tsel && selTable();
      if (!t || t.id !== state.tsel.id) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); state.tsel = null; markTsel(objEl(t.id), t); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault(); e.stopPropagation();
        tCmd((x, rg) => { for (const a of tRangeAnchors(x, rg)) a.cell.html = cellLike(a.cell).html; return rg; });
        return;
      }
      if (e.key === 'F2' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); const rg = tRange(t); startCellEdit(t, rg.r0, rg.c0); }
    }, true);
    const fill = $('#tb-fill');
    if (fill) fill.addEventListener('change', (e) => tableFill(e.target.value));
    const mode = $('#tb-border-mode');
    if (mode) mode.addEventListener('change', (e) => { if (e.target.value) tableBorders(e.target.value); });
  }
  // ---------- end of groups and tables ----------

  // ---------- effects (1.5) ----------
  // WordArt text shapes, shadows, fill effects and more AutoShapes.
  // Model (all optional, old documents load unchanged):
  //   o.shadow = { x, y, blur, color, opacity }   offsets/blur in pt, opacity 0..1
  //   o.fillFx = { type: 'solid'|'linear'|'radial', color2, angle, transp, stops? }
  //              extends o.fill (first colour); angle in degrees, 0 = left → right,
  //              90 = top → bottom; transp 0..1; stops [[offset 0..1, color, opacity]]
  //   text objects with o.wordart = { shape, fill, fill2, stroke, strokeWidth, fit }
  //   are WordArt. With fit or any shape other than 'plain-text' the text is
  //   drawn as SVG that fills the frame; otherwise it stays editable HTML.

  // --- AutoShapes ---
  const f2 = (n) => +(+n).toFixed(2);
  // subs: [[closed, [[x, y], …]], …] in fractions of the box
  function fracPath(w, h, subs) {
    return subs.map(([closed, pts]) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${f2(x * w)},${f2(y * h)}`).join(' ') + (closed ? ' Z' : '')).join(' ');
  }
  const poly = (pts) => (w, h) => fracPath(w, h, [[true, pts]]);
  function starPts(n, inner, jitter) {
    const pts = [];
    for (let i = 0; i < n * 2; i++) {
      const j = jitter ? jitter[i % jitter.length] : [0, 1];
      const a = -Math.PI / 2 + (i + j[0]) * Math.PI / n;
      const r = (i % 2 ? inner : 1) * j[1];
      pts.push([0.5 + Math.cos(a) * r / 2, 0.5 + Math.sin(a) * r / 2]);
    }
    return pts;
  }
  const star = (n, inner, jitter) => poly(starPts(n, inner, jitter));
  const mirX = (pts) => pts.map(([x, y]) => [1 - x, y]);
  const mirY = (pts) => pts.map(([x, y]) => [x, 1 - y]);
  const swapXY = (pts) => pts.map(([x, y]) => [y, x]);
  const ARROW_R = [[0, 0.3], [0.6, 0.3], [0.6, 0], [1, 0.5], [0.6, 1], [0.6, 0.7], [0, 0.7]];
  const ARROW_LR = [[0, 0.5], [0.25, 0], [0.25, 0.3], [0.75, 0.3], [0.75, 0], [1, 0.5], [0.75, 1], [0.75, 0.7], [0.25, 0.7], [0.25, 1]];
  const ARROW_4 = [[0.5, 0], [0.72, 0.2], [0.6, 0.2], [0.6, 0.4], [0.8, 0.4], [0.8, 0.28], [1, 0.5], [0.8, 0.72], [0.8, 0.6], [0.6, 0.6], [0.6, 0.8], [0.72, 0.8],
    [0.5, 1], [0.28, 0.8], [0.4, 0.8], [0.4, 0.6], [0.2, 0.6], [0.2, 0.72], [0, 0.5], [0.2, 0.28], [0.2, 0.4], [0.4, 0.4], [0.4, 0.2], [0.28, 0.2]];
  const RIBBON_DOWN = [[true, [[0, 0], [0.25, 0], [0.25, 0.25], [0.75, 0.25], [0.75, 0], [1, 0], [0.9, 0.375], [1, 0.75], [0.82, 0.75], [0.82, 1], [0.18, 1], [0.18, 0.75], [0, 0.75], [0.1, 0.375]]],
    [false, [[0.25, 0.25], [0.25, 0.85], [0.18, 0.75]]], [false, [[0.75, 0.25], [0.75, 0.85], [0.82, 0.75]]]];
  const ellipseSub = (cx, cy, rx, ry, ccw) => (ccw
    ? `M${f2(cx + rx)},${f2(cy)} A${f2(rx)} ${f2(ry)} 0 1 0 ${f2(cx - rx)},${f2(cy)} A${f2(rx)} ${f2(ry)} 0 1 0 ${f2(cx + rx)},${f2(cy)} Z`
    : `M${f2(cx - rx)},${f2(cy)} A${f2(rx)} ${f2(ry)} 0 1 1 ${f2(cx + rx)},${f2(cy)} A${f2(rx)} ${f2(ry)} 0 1 1 ${f2(cx - rx)},${f2(cy)} Z`);
  function cloudPath(w, h) {
    const cx = w / 2, cy = h * 0.42, rx = w * 0.42, ry = h * 0.33, n = 10;
    const pts = [];
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + 0.2; pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]); }
    let d = `M${f2(pts[0][0])},${f2(pts[0][1])}`;
    for (let i = 1; i <= n; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i % n];
      const r = Math.hypot(x1 - x0, y1 - y0) * 0.62;
      d += ` A${f2(r)} ${f2(r)} 0 0 1 ${f2(x1)},${f2(y1)}`;
    }
    d += ' Z ' + ellipseSub(w * 0.22, h * 0.86, w * 0.05, h * 0.045) + ' ' + ellipseSub(w * 0.12, h * 0.96, w * 0.03, h * 0.03);
    return d;
  }
  const EXPLODE1 = [[0, 1], [0.15, 1], [-0.2, 0.95], [0.1, 1.1], [0.25, 0.9], [-0.1, 1], [0.3, 1.05], [0, 0.85], [-0.25, 1], [0.1, 0.9], [0.2, 1.1], [-0.15, 0.95]];
  const EXPLODE2 = [[0.3, 1], [-0.3, 0.8], [0.1, 1.15], [0.4, 0.7], [-0.2, 1], [0, 1.2], [0.3, 0.85], [-0.4, 1.05], [0.2, 0.75], [0.1, 1.1], [-0.3, 0.9], [0.4, 1], [0, 0.8], [-0.2, 1.15]];

  const MORE_SHAPES = {
    rtriangle: { name: 'Rechtwinkliges Dreieck', d: poly([[0, 0], [1, 1], [0, 1]]) },
    parallelogram: { name: 'Parallelogramm', d: poly([[0.25, 0], [1, 0], [0.75, 1], [0, 1]]) },
    trapezoid: { name: 'Trapez', d: poly([[0.2, 0], [0.8, 0], [1, 1], [0, 1]]) },
    pentagon: { name: 'Fünfeck', d: poly([[0.5, 0], [1, 0.38], [0.81, 1], [0.19, 1], [0, 0.38]]) },
    hexagon: { name: 'Sechseck', d: poly([[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]]) },
    octagon: { name: 'Achteck', d: poly([[0.29, 0], [0.71, 0], [1, 0.29], [1, 0.71], [0.71, 1], [0.29, 1], [0, 0.71], [0, 0.29]]) },
    plus: { name: 'Kreuz', d: poly([[0.33, 0], [0.67, 0], [0.67, 0.33], [1, 0.33], [1, 0.67], [0.67, 0.67], [0.67, 1], [0.33, 1], [0.33, 0.67], [0, 0.67], [0, 0.33], [0.33, 0.33]]) },
    frame: { name: 'Rahmen', d: (w, h) => { const t = Math.min(w, h) * 0.12; return `M0,0 L${f2(w)},0 L${f2(w)},${f2(h)} L0,${f2(h)} Z M${f2(t)},${f2(t)} L${f2(t)},${f2(h - t)} L${f2(w - t)},${f2(h - t)} L${f2(w - t)},${f2(t)} Z`; } },
    donut: { name: 'Ring', d: (w, h) => ellipseSub(w / 2, h / 2, w / 2, h / 2) + ' ' + ellipseSub(w / 2, h / 2, w * 0.3, h * 0.3, true) },
    can: { name: 'Zylinder', d: (w, h) => `M0,${f2(h * 0.15)} A${f2(w / 2)} ${f2(h * 0.15)} 0 0 1 ${f2(w)},${f2(h * 0.15)} L${f2(w)},${f2(h * 0.85)} A${f2(w / 2)} ${f2(h * 0.15)} 0 0 1 0,${f2(h * 0.85)} Z M0,${f2(h * 0.15)} A${f2(w / 2)} ${f2(h * 0.15)} 0 0 0 ${f2(w)},${f2(h * 0.15)}` },
    cube: { name: 'Würfel', d: (w, h) => fracPath(w, h, [[true, [[0, 0.25], [0.25, 0], [1, 0], [1, 0.75], [0.75, 1], [0, 1]]], [false, [[0, 0.25], [0.75, 0.25], [0.75, 1]]], [false, [[0.75, 0.25], [1, 0]]]]) },
    moon: { name: 'Mond', d: (w, h) => `M${f2(w * 0.75)},0 A${f2(w * 0.75)} ${f2(h / 2)} 0 1 0 ${f2(w * 0.75)},${f2(h)} A${f2(w * 0.5)} ${f2(h / 2)} 0 0 1 ${f2(w * 0.75)},0 Z` },
    lightning: { name: 'Blitz', d: poly([[0.38, 0], [0.62, 0.3], [0.52, 0.36], [0.82, 0.62], [0.72, 0.68], [1, 1], [0.5, 0.76], [0.6, 0.7], [0.22, 0.47], [0.34, 0.4], [0, 0.14]]) },
    // stars and banners
    star4: { name: 'Stern mit 4 Zacken', d: star(4, 0.38) },
    star6: { name: 'Stern mit 6 Zacken', d: star(6, 0.55) },
    star8: { name: 'Stern mit 8 Zacken', d: star(8, 0.6) },
    star16: { name: 'Stern mit 16 Zacken', d: star(16, 0.72) },
    star24: { name: 'Stern mit 24 Zacken', d: star(24, 0.78) },
    star32: { name: 'Stern mit 32 Zacken', d: star(32, 0.82) },
    seal: { name: 'Siegel', d: star(20, 0.88) },
    explosion1: { name: 'Explosion 1', d: star(12, 0.55, EXPLODE1) },
    explosion2: { name: 'Explosion 2', d: star(14, 0.5, EXPLODE2) },
    ribbondown: { name: 'Band nach unten', d: (w, h) => fracPath(w, h, RIBBON_DOWN) },
    ribbonup: { name: 'Band nach oben', d: (w, h) => fracPath(w, h, RIBBON_DOWN.map(([c, p]) => [c, mirY(p)])) },
    wavebanner: { name: 'Welle', d: (w, h) => `M0,${f2(h * 0.2)} C${f2(w * 0.3)},${f2(-h * 0.08)} ${f2(w * 0.7)},${f2(h * 0.48)} ${f2(w)},${f2(h * 0.2)} L${f2(w)},${f2(h * 0.8)} C${f2(w * 0.7)},${f2(h * 1.08)} ${f2(w * 0.3)},${f2(h * 0.52)} 0,${f2(h * 0.8)} Z` },
    doublewave: { name: 'Doppelwelle', d: (w, h) => `M0,${f2(h * 0.18)} Q${f2(w * 0.125)},${f2(-h * 0.02)} ${f2(w * 0.25)},${f2(h * 0.18)} T${f2(w * 0.5)},${f2(h * 0.18)} T${f2(w * 0.75)},${f2(h * 0.18)} T${f2(w)},${f2(h * 0.18)} L${f2(w)},${f2(h * 0.82)} Q${f2(w * 0.875)},${f2(h * 1.02)} ${f2(w * 0.75)},${f2(h * 0.82)} T${f2(w * 0.5)},${f2(h * 0.82)} T${f2(w * 0.25)},${f2(h * 0.82)} T0,${f2(h * 0.82)} Z` },
    // block arrows
    arrowl: { name: 'Pfeil nach links', d: poly(mirX(ARROW_R)) },
    arrowu: { name: 'Pfeil nach oben', d: poly(mirY(swapXY(ARROW_R))) },
    arrowd: { name: 'Pfeil nach unten', d: poly(swapXY(ARROW_R)) },
    arrowlr: { name: 'Doppelpfeil links-rechts', d: poly(ARROW_LR) },
    arrowud: { name: 'Doppelpfeil oben-unten', d: poly(swapXY(ARROW_LR)) },
    arrow4: { name: 'Pfeil in vier Richtungen', d: poly(ARROW_4) },
    notched: { name: 'Eingekerbter Pfeil', d: poly([...ARROW_R, [0.15, 0.5]]) },
    pentarrow: { name: 'Richtungspfeil', d: poly([[0, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0, 1]]) },
    chevron: { name: 'Winkelpfeil', d: poly([[0, 0], [0.7, 0], [1, 0.5], [0.7, 1], [0, 1], [0.3, 0.5]]) },
    // callouts
    roundcallout: { name: 'Abgerundete Legende', d: (w, h) => { const b = h * 0.75, r = Math.min(w, b) * 0.15; return `M${f2(r)},0 L${f2(w - r)},0 Q${f2(w)},0 ${f2(w)},${f2(r)} L${f2(w)},${f2(b - r)} Q${f2(w)},${f2(b)} ${f2(w - r)},${f2(b)} L${f2(w * 0.42)},${f2(b)} L${f2(w * 0.2)},${f2(h)} L${f2(w * 0.26)},${f2(b)} L${f2(r)},${f2(b)} Q0,${f2(b)} 0,${f2(b - r)} L0,${f2(r)} Q0,0 ${f2(r)},0 Z`; } },
    ovalcallout: { name: 'Ovale Legende', d: (w, h) => { const cx = w / 2, cy = h * 0.4, rx = w / 2, ry = h * 0.4; const p = (a) => `${f2(cx + rx * Math.cos(a * Math.PI / 180))},${f2(cy + ry * Math.sin(a * Math.PI / 180))}`; return `M${p(105)} L${f2(w * 0.15)},${f2(h)} L${p(130)} A${f2(rx)} ${f2(ry)} 0 1 1 ${p(105)} Z`; } },
    cloudcallout: { name: 'Wolkenlegende', d: cloudPath },
    // brackets (open paths, drawn without fill)
    lbracket: { name: 'Eckige Klammer links', open: true, d: (w, h) => `M${f2(w)},0 Q0,0 0,${f2(Math.min(h * 0.08, w))} L0,${f2(h - Math.min(h * 0.08, w))} Q0,${f2(h)} ${f2(w)},${f2(h)}` },
    rbracket: { name: 'Eckige Klammer rechts', open: true, d: (w, h) => `M0,0 Q${f2(w)},0 ${f2(w)},${f2(Math.min(h * 0.08, w))} L${f2(w)},${f2(h - Math.min(h * 0.08, w))} Q${f2(w)},${f2(h)} 0,${f2(h)}` },
    lbrace: { name: 'Geschweifte Klammer links', open: true, d: (w, h) => `M${f2(w)},0 Q${f2(w / 2)},0 ${f2(w / 2)},${f2(h * 0.1)} L${f2(w / 2)},${f2(h * 0.4)} Q${f2(w / 2)},${f2(h / 2)} 0,${f2(h / 2)} Q${f2(w / 2)},${f2(h / 2)} ${f2(w / 2)},${f2(h * 0.6)} L${f2(w / 2)},${f2(h * 0.9)} Q${f2(w / 2)},${f2(h)} ${f2(w)},${f2(h)}` },
    rbrace: { name: 'Geschweifte Klammer rechts', open: true, d: (w, h) => `M0,0 Q${f2(w / 2)},0 ${f2(w / 2)},${f2(h * 0.1)} L${f2(w / 2)},${f2(h * 0.4)} Q${f2(w / 2)},${f2(h / 2)} ${f2(w)},${f2(h / 2)} Q${f2(w / 2)},${f2(h / 2)} ${f2(w / 2)},${f2(h * 0.6)} L${f2(w / 2)},${f2(h * 0.9)} Q${f2(w / 2)},${f2(h)} 0,${f2(h)}` },
    dbracket: { name: 'Doppelte Klammer', open: true, d: (w, h) => { const r = Math.min(w * 0.1, h * 0.1); return `M${f2(r)},0 Q0,0 0,${f2(r)} L0,${f2(h - r)} Q0,${f2(h)} ${f2(r)},${f2(h)} M${f2(w - r)},0 Q${f2(w)},0 ${f2(w)},${f2(r)} L${f2(w)},${f2(h - r)} Q${f2(w)},${f2(h)} ${f2(w - r)},${f2(h)}`; } },
    // flowchart
    fcprocess: { name: 'Flussdiagramm: Prozess', d: poly([[0, 0], [1, 0], [1, 1], [0, 1]]) },
    fcalt: { name: 'Flussdiagramm: Alternativer Prozess', d: (w, h) => SHAPES.round.d(w, h) },
    fcdecision: { name: 'Flussdiagramm: Verzweigung', d: poly([[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]) },
    fcdata: { name: 'Flussdiagramm: Daten', d: poly([[0.2, 0], [1, 0], [0.8, 1], [0, 1]]) },
    fcpredef: { name: 'Flussdiagramm: Vordefinierter Prozess', d: (w, h) => fracPath(w, h, [[true, [[0, 0], [1, 0], [1, 1], [0, 1]]], [false, [[0.12, 0], [0.12, 1]]], [false, [[0.88, 0], [0.88, 1]]]]) },
    fcdocument: { name: 'Flussdiagramm: Dokument', d: (w, h) => `M0,0 L${f2(w)},0 L${f2(w)},${f2(h * 0.82)} Q${f2(w * 0.75)},${f2(h * 0.66)} ${f2(w * 0.5)},${f2(h * 0.84)} Q${f2(w * 0.25)},${f2(h * 1.02)} 0,${f2(h * 0.86)} Z` },
    fcterminator: { name: 'Flussdiagramm: Grenzstelle', d: (w, h) => { const rx = Math.min(w / 2, h / 2), ry = h / 2; return `M${f2(rx)},0 L${f2(w - rx)},0 A${f2(rx)} ${f2(ry)} 0 0 1 ${f2(w - rx)},${f2(h)} L${f2(rx)},${f2(h)} A${f2(rx)} ${f2(ry)} 0 0 1 ${f2(rx)},0 Z`; } },
    fcprep: { name: 'Flussdiagramm: Vorbereitung', d: poly([[0.2, 0], [0.8, 0], [1, 0.5], [0.8, 1], [0.2, 1], [0, 0.5]]) },
    fcmanualin: { name: 'Flussdiagramm: Manuelle Eingabe', d: poly([[0, 0.25], [1, 0], [1, 1], [0, 1]]) },
    fcmanualop: { name: 'Flussdiagramm: Manuelle Verarbeitung', d: poly([[0, 0], [1, 0], [0.8, 1], [0.2, 1]]) },
    fcconnector: { name: 'Flussdiagramm: Verbindungsstelle', d: (w, h) => ellipseSub(w / 2, h / 2, w / 2, h / 2) },
    fcoffpage: { name: 'Flussdiagramm: Verbindungsstelle zu einer anderen Seite', d: poly([[0, 0], [1, 0], [1, 0.8], [0.5, 1], [0, 0.8]]) },
    fccard: { name: 'Flussdiagramm: Karte', d: poly([[0.2, 0], [1, 0], [1, 1], [0, 1], [0, 0.2]]) },
    fctape: { name: 'Flussdiagramm: Lochstreifen', d: (w, h) => `M0,${f2(h * 0.1)} Q${f2(w * 0.25)},${f2(-h * 0.1)} ${f2(w * 0.5)},${f2(h * 0.1)} Q${f2(w * 0.75)},${f2(h * 0.3)} ${f2(w)},${f2(h * 0.1)} L${f2(w)},${f2(h * 0.9)} Q${f2(w * 0.75)},${f2(h * 0.7)} ${f2(w * 0.5)},${f2(h * 0.9)} Q${f2(w * 0.25)},${f2(h * 1.1)} 0,${f2(h * 0.9)} Z` },
    fcmerge: { name: 'Flussdiagramm: Zusammenführen', d: poly([[0, 0], [1, 0], [0.5, 1]]) },
    fcextract: { name: 'Flussdiagramm: Auszug', d: poly([[0.5, 0], [1, 1], [0, 1]]) },
    fcdelay: { name: 'Flussdiagramm: Verzögerung', d: (w, h) => `M0,0 L${f2(w / 2)},0 A${f2(w / 2)} ${f2(h / 2)} 0 0 1 ${f2(w / 2)},${f2(h)} L0,${f2(h)} Z` },
    fcdisk: { name: 'Flussdiagramm: Magnetplattenspeicher', d: (w, h) => MORE_SHAPES.can.d(w, h) },
  };

  const SHAPE_CATS = [
    ['Standardformen', ['rect', 'round', 'ellipse', 'triangle', 'rtriangle', 'diamond', 'parallelogram', 'trapezoid', 'pentagon', 'hexagon', 'octagon', 'plus', 'frame', 'donut', 'can', 'cube', 'heart', 'moon', 'lightning']],
    ['Blockpfeile', ['arrow', 'arrowl', 'arrowu', 'arrowd', 'arrowlr', 'arrowud', 'arrow4', 'notched', 'pentarrow', 'chevron']],
    ['Sterne und Banner', ['star4', 'star', 'star6', 'star8', 'star16', 'star24', 'star32', 'seal', 'explosion1', 'explosion2', 'ribbonup', 'ribbondown', 'wavebanner', 'doublewave']],
    ['Legenden', ['bubble', 'roundcallout', 'ovalcallout', 'cloudcallout']],
    ['Klammern', ['lbracket', 'rbracket', 'lbrace', 'rbrace', 'dbracket']],
    ['Flussdiagramm', ['fcprocess', 'fcalt', 'fcdecision', 'fcdata', 'fcpredef', 'fcdocument', 'fcterminator', 'fcprep', 'fcmanualin', 'fcmanualop', 'fcconnector', 'fcoffpage', 'fccard', 'fctape', 'fcmerge', 'fcextract', 'fcdelay', 'fcdisk']],
  ];

  // Shape gallery for "Formen" (insert) and "AutoForm ändern" (change).
  function fxShapeMenu(btn, change) {
    $$('#shape-menu, #fx-shape-menu').forEach((m) => { m.hidden = true; });
    let m = $('#fx-shape-menu');
    if (!m) {
      m = el('div', null, document.body); m.id = 'fx-shape-menu';
      document.addEventListener('mousedown', (e) => { if (!e.target.closest('#fx-shape-menu') && !e.target.closest('[data-cmd="shapes-menu"], [data-cmd="fx-change-shape"]')) m.hidden = true; });
      window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !m.hidden) { m.hidden = true; e.stopPropagation(); } }, true);
    }
    m.innerHTML = '';
    el('div', 'fx-menu-title', m).textContent = change ? 'AutoForm ändern' : 'Formen einfügen';
    for (const [cat, keys] of SHAPE_CATS) {
      el('div', 'fx-menu-cat', m).textContent = cat;
      const grid = el('div', 'fx-menu-grid', m);
      for (const k of keys) {
        const v = SHAPES[k];
        if (!v) continue;
        const b = el('button', null, grid);
        b.title = v.name;
        b.dataset.shape = k;
        b.innerHTML = `<svg viewBox="-2 -2 28 28" width="24" height="24"><path d="${v.d(24, 24)}" fill="${v.open ? 'none' : '#dce6f1'}" stroke="#2d4a6b" stroke-width="1.4"/></svg>`;
        b.addEventListener('click', () => { m.hidden = true; if (change) changeShape(k); else setTool(k); });
      }
    }
    if (!change) {
      const grid = el('div', 'fx-menu-grid', m);
      const lb = el('button', null, grid);
      lb.title = 'Linie';
      lb.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M3 21L21 3" stroke="#2d4a6b" stroke-width="2"/></svg>';
      lb.addEventListener('click', () => { m.hidden = true; setTool('line'); });
    }
    m.hidden = false;
    const r = btn.getBoundingClientRect();
    m.style.left = Math.max(4, Math.min(r.left, innerWidth - m.offsetWidth - 4)) + 'px';
    m.style.top = Math.max(4, Math.min(r.bottom + 2, innerHeight - m.offsetHeight - 4)) + 'px';
  }

  // "AutoForm ändern": new outline, same box, colours, line and effects.
  function changeShape(k) {
    const sel = selObjs().filter((o) => o.type === 'shape');
    if (!sel.length) { status('Bitte zuerst eine Form markieren.'); return; }
    checkpoint();
    for (const o of sel) {
      o.vw = o.w; o.vh = o.h;
      o.d = SHAPES[k].d(o.w, o.h);
      o.shape = k;
      if (SHAPES[k].open) o.fill = 'none';
      else if (!o.fill || o.fill === 'none') o.fill = '#dce6f1';
    }
    renderCanvas(); renderThumbs();
  }

  // --- rendering hooks (called from renderObj) ---
  let fxSeq = 0;
  function fxRgba(c, a) {
    const h = toHex(c, '#000000');
    return `rgba(${parseInt(h.slice(1, 3), 16)},${parseInt(h.slice(3, 5), 16)},${parseInt(h.slice(5, 7), 16)},${f2(a)})`;
  }

  function applyEffects(d, o) {
    if (o.type === 'text' && o.wordart && waSvgMode(o)) renderWordArt(d, o);
    if (o.fillFx) applyFillFx(d, o);
    const sh = o.shadow || legacyWaShadow(o);
    if (sh) d.style.filter = shadowFilter(sh);
  }

  function shadowFilter(s) {
    const op = s.opacity === undefined ? 0.5 : s.opacity;
    return `drop-shadow(${f2((s.x || 0) * PX)}px ${f2((s.y || 0) * PX)}px ${f2((s.blur || 0) * PX)}px ${fxRgba(s.color || '#000000', op)})`;
  }

  // Documents from 1.4 kept the WordArt shadow inside the text styles; drawn
  // as SVG the text needs it as a real shadow.
  function legacyWaShadow(o) {
    const wa = o.type === 'text' && o.wordart;
    if (!wa || !wa.shadow || !waSvgMode(o)) return null;
    return { x: wa.shadowDx || 2, y: wa.shadowDy || 2, blur: 0, color: wa.shadow, opacity: 1 };
  }

  function fxStops(c1, fx) {
    const a = 1 - (fx.transp || 0);
    const list = fx.stops && fx.stops.length > 1 ? fx.stops : [[0, c1, 1], [1, fx.color2 || '#ffffff', 1]];
    return list.map(([off, c, op]) => [off, c, (op === undefined ? 1 : op) * a]);
  }

  function svgGradient(svg, c1, fx) {
    let defs = $(':scope > defs', svg);
    if (!defs) { defs = document.createElementNS(SVGNS, 'defs'); svg.insertBefore(defs, svg.firstChild); }
    const id = 'fxg' + (++fxSeq);
    const g = document.createElementNS(SVGNS, fx.type === 'radial' ? 'radialGradient' : 'linearGradient');
    g.id = id;
    if (fx.type === 'radial') { g.setAttribute('cx', '0.5'); g.setAttribute('cy', '0.5'); g.setAttribute('r', '0.6'); } else {
      const a = (fx.angle || 0) * Math.PI / 180;
      g.setAttribute('x1', f2(0.5 - Math.cos(a) / 2)); g.setAttribute('y1', f2(0.5 - Math.sin(a) / 2));
      g.setAttribute('x2', f2(0.5 + Math.cos(a) / 2)); g.setAttribute('y2', f2(0.5 + Math.sin(a) / 2));
    }
    for (const [off, c, op] of fxStops(c1, fx)) {
      const s = document.createElementNS(SVGNS, 'stop');
      s.setAttribute('offset', off); s.setAttribute('stop-color', toHex(c, '#ffffff')); s.setAttribute('stop-opacity', f2(op));
      g.appendChild(s);
    }
    defs.appendChild(g);
    return id;
  }

  function cssFill(c1, fx) {
    const stops = fxStops(c1, fx).map(([off, c, op]) => `${fxRgba(c, op)} ${f2(off * 100)}%`).join(', ');
    if (fx.type === 'linear') return `linear-gradient(${f2((fx.angle || 0) + 90)}deg, ${stops})`;
    if (fx.type === 'radial') return `radial-gradient(ellipse at center, ${stops})`;
    return fxRgba(c1, 1 - (fx.transp || 0));
  }

  function applyFillFx(d, o) {
    const fx = o.fillFx;
    if (!o.fill || o.fill === 'none') return;
    if (o.type === 'shape') {
      const svg = $(':scope > svg:not(.border)', d), path = svg && $('path', svg);
      if (!path) return;
      if (fx.type === 'linear' || fx.type === 'radial') path.setAttribute('fill', `url(#${svgGradient(svg, o.fill, fx)})`);
      else if (fx.transp) path.setAttribute('fill-opacity', f2(1 - fx.transp));
    } else if (o.type === 'text') {
      d.style.background = cssFill(o.fill, fx);
    }
  }

  // --- WordArt ---
  const WA_SHAPES = [
    ['plain-text', 'Normal'], ['arch-up-curve', 'Bogen nach oben'], ['arch-down-curve', 'Bogen nach unten'], ['circle-curve', 'Kreis'],
    ['wave1', 'Welle'], ['wave2', 'Welle (umgekehrt)'], ['wave3', 'Doppelwelle'], ['slant-up', 'Aufsteigend'], ['slant-down', 'Absteigend'],
    ['cascade-up', 'Stark aufsteigend'], ['cascade-down', 'Stark absteigend'], ['inflate', 'Aufblasen'], ['deflate', 'Stauchen'],
    ['inflate-top', 'Oben aufblasen'], ['inflate-bottom', 'Unten aufblasen'], ['deflate-top', 'Oben stauchen'], ['deflate-bottom', 'Unten stauchen'],
    ['curve-up', 'Nach oben gewölbt'], ['curve-down', 'Nach unten gewölbt'], ['can-up', 'Zylinder oben'], ['can-down', 'Zylinder unten'],
    ['triangle', 'Dreieck'], ['triangle-inverted', 'Dreieck umgekehrt'], ['chevron', 'Winkel nach oben'], ['chevron-inverted', 'Winkel nach unten'],
    ['fade-right', 'Nach rechts verjüngen'], ['fade-left', 'Nach links verjüngen'], ['fade-up', 'Perspektive nach oben'], ['fade-down', 'Perspektive nach unten'],
  ];
  // Names libmspub reports that are drawn like one of the shapes above.
  const WA_ALIAS = {
    'arch-up-pour': 'arch-up-curve', 'arch-down-pour': 'arch-down-curve', 'circle-pour': 'circle-curve', 'button-curve': 'circle-curve',
    'button-pour': 'circle-curve', 'ring-inside': 'circle-curve', 'ring-outside': 'circle-curve', wave4: 'wave3', stop: 'plain-text',
    'deflate-inflate': 'deflate', 'deflate-inflate-deflate': 'wave3',
  };
  const PI = Math.PI;
  // Envelope: u (0..1 along the line) → [top, bottom] as fractions of the height.
  const WA_ENV = {
    'plain-text': () => [0, 1],
    'slant-up': (u) => [0.35 * (1 - u), 1 - 0.35 * u],
    'slant-down': (u) => [0.35 * u, 1 - 0.35 * (1 - u)],
    'cascade-up': (u) => [0.55 * (1 - u), 1 - 0.55 * u],
    'cascade-down': (u) => [0.55 * u, 1 - 0.55 * (1 - u)],
    wave1: (u) => { const t = 0.13 * Math.sin(2 * PI * u); return [0.13 + t, 0.87 + t]; },
    wave2: (u) => { const t = -0.13 * Math.sin(2 * PI * u); return [0.13 + t, 0.87 + t]; },
    wave3: (u) => { const t = 0.11 * Math.sin(4 * PI * u); return [0.11 + t, 0.89 + t]; },
    inflate: (u) => { const k = 0.32 * (1 - Math.sin(PI * u)); return [k, 1 - k]; },
    deflate: (u) => { const k = 0.3 * Math.sin(PI * u); return [k, 1 - k]; },
    'inflate-top': (u) => [0.45 * (1 - Math.sin(PI * u)), 1],
    'inflate-bottom': (u) => [0, 1 - 0.45 * (1 - Math.sin(PI * u))],
    'deflate-top': (u) => [0.45 * Math.sin(PI * u), 1],
    'deflate-bottom': (u) => [0, 1 - 0.45 * Math.sin(PI * u)],
    'curve-up': (u) => { const k = 0.3 * (2 * u - 1) ** 2; return [k, 0.7 + k]; },
    'curve-down': (u) => { const k = 0.3 * (1 - (2 * u - 1) ** 2); return [k, 0.7 + k]; },
    'can-up': (u) => { const k = 0.22 * Math.sin(PI * u); return [0.22 - k, 1 - k]; },
    'can-down': (u) => { const k = 0.22 * Math.sin(PI * u); return [k, 0.78 + k]; },
    triangle: (u) => [0.6 * Math.abs(2 * u - 1), 1],
    'triangle-inverted': (u) => [0, 1 - 0.6 * Math.abs(2 * u - 1)],
    chevron: (u) => { const k = 0.3 * Math.abs(2 * u - 1); return [k, 0.7 + k]; },
    'chevron-inverted': (u) => { const k = 0.3 * (1 - Math.abs(2 * u - 1)); return [k, 0.7 + k]; },
    'fade-right': (u) => [0.3 * u, 1 - 0.3 * u],
    'fade-left': (u) => [0.3 * (1 - u), 1 - 0.3 * (1 - u)],
    'fade-up': () => [0, 1],
    'fade-down': () => [0, 1],
  };
  // Perspective shapes: horizontal position at the top edge for a glyph at u.
  const WA_LEAN = { 'fade-up': (u) => 0.5 + (u - 0.5) * 0.7, 'fade-down': (u) => u };
  const WA_LEAN_BOTTOM = { 'fade-up': (u) => u, 'fade-down': (u) => 0.5 + (u - 0.5) * 0.7 };
  const WA_ARCS = ['arch-up-curve', 'arch-down-curve', 'circle-curve'];

  function waShape(o) { const s = (o.wordart && o.wordart.shape) || 'plain-text'; return WA_ALIAS[s] || (WA_ENV[s] || WA_ARCS.includes(s) ? s : 'plain-text'); }
  function waSvgMode(o) { return !!(o.wordart && (o.wordart.fit || waShape(o) !== 'plain-text')); }

  // Text lines and font of a WordArt object, read from its HTML.
  function waInfo(o) {
    const t = document.createElement('div');
    t.innerHTML = o.html || '';
    $$('.list-marker', t).forEach((x) => x.remove());
    $$('br', t).forEach((b) => b.replaceWith('\n'));
    const ps = $$('p', t);
    const lines = (ps.length ? ps.map((p) => p.textContent) : [t.textContent]).join('\n').split('\n')
      .map((s) => s.replace(/\t/g, ' ').replace(/\s+$/, '')).filter((s) => s.trim());
    const all = [t, ...$$('*', t)];
    const fe = all.find((e) => e.style && e.style.fontFamily);
    const family = fe ? fe.style.fontFamily.split(',')[0].replace(/["']/g, '').trim() : 'Arial';
    const bold = all.some((e) => /^(B|STRONG)$/.test(e.tagName) || (e.style && /bold|[6-9]00/.test(e.style.fontWeight)));
    const italic = all.some((e) => /^(I|EM)$/.test(e.tagName) || (e.style && /italic|oblique/.test(e.style.fontStyle)));
    return { lines, family, bold, italic };
  }

  let waCtx = null;
  function waMeasure(info, line) {
    if (!waCtx) waCtx = document.createElement('canvas').getContext('2d');
    waCtx.font = `${info.italic ? 'italic ' : ''}${info.bold ? 'bold ' : ''}100px "${info.family}", Arial, sans-serif`;
    const chars = [...line];
    const adv = chars.map((ch) => waCtx.measureText(ch).width);
    const m = waCtx.measureText(line);
    const total = adv.reduce((a, b) => a + b, 0) || 1;
    let asc = m.actualBoundingBoxAscent, desc = m.actualBoundingBoxDescent;
    if (!(asc > 0)) asc = 72;
    if (!(desc >= 0)) desc = 0;
    return { chars, adv, total, asc, desc: Math.max(desc, 1) };
  }

  const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // Glyph placements for one WordArt: [{ ch, tf, scale }] in px of the frame.
  function waLayout(o, info, W, H) {
    const shape = waShape(o);
    const out = [];
    if (WA_ARCS.includes(shape)) {
      const m = waMeasure(info, info.lines.join('  '));
      const gh = m.asc + m.desc;
      const maxG = Math.min(W, H) * (shape === 'circle-curve' ? 0.22 : 0.38);
      let s = maxG / gh, ell = null, path = null;
      const build = (g) => {
        if (shape === 'arch-up-curve') return { cx: W / 2, cy: H - g * 0.2, rx: Math.max(W / 2 - g * 0.8, 1), ry: Math.max(H - g * 1.05, 1), t0: PI, t1: 0 };
        if (shape === 'arch-down-curve') return { cx: W / 2, cy: g * 0.2, rx: Math.max(W / 2 - g * 0.2, 1), ry: Math.max(H - g * 0.45, 1), t0: PI, t1: 2 * PI };
        return { cx: W / 2, cy: H / 2, rx: Math.max(W / 2 - g * 0.8, 1), ry: Math.max(H / 2 - g * 0.8, 1), t0: 1.5 * PI, t1: -0.5 * PI };
      };
      for (let it = 0; it < 4; it++) {
        ell = build(gh * s);
        path = [];
        let len = 0, prev = null;
        for (let i = 0; i <= 360; i++) {
          const t = ell.t0 + (ell.t1 - ell.t0) * i / 360;
          const p = [ell.cx + ell.rx * Math.cos(t), ell.cy - ell.ry * Math.sin(t)];
          if (prev) len += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
          path.push([p[0], p[1], len]); prev = p;
        }
        s = Math.min(len / m.total, maxG / gh);
      }
      const L = path[path.length - 1][2];
      let acc = (L - m.total * s) / 2;
      const at = (dist) => {
        let i = 1;
        while (i < path.length - 1 && path[i][2] < dist) i++;
        const a = path[i - 1], b = path[i];
        const f = b[2] > a[2] ? (dist - a[2]) / (b[2] - a[2]) : 0;
        return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / PI];
      };
      m.chars.forEach((ch, k) => {
        const c = acc + m.adv[k] * s / 2;
        acc += m.adv[k] * s;
        if (!ch.trim()) return;
        const [x, y, deg] = at(Math.max(0, Math.min(L, c)));
        out.push({ ch, tf: `translate(${f2(x)} ${f2(y)}) rotate(${f2(deg)}) scale(${+s.toFixed(4)})`, scale: s });
      });
      return out;
    }
    const env = WA_ENV[shape] || WA_ENV['plain-text'];
    const n = info.lines.length;
    info.lines.forEach((line, li) => {
      const m = waMeasure(info, line);
      const sx = W / m.total;
      const band = (u) => {
        const [t, b] = env(Math.max(0, Math.min(1, u)));
        const gap = n > 1 ? 0.06 : 0;
        const t0 = t + (b - t) * (li / n), t1 = t + (b - t) * ((li + 1) / n);
        return [t0 + (t1 - t0) * gap / 2, t1 - (t1 - t0) * gap / 2];
      };
      let acc = 0;
      m.chars.forEach((ch, k) => {
        const u = (acc + m.adv[k] / 2) / m.total;
        acc += m.adv[k];
        if (!ch.trim()) return;
        const [t, b] = band(u);
        const bandH = (b - t) * H;
        const sy = bandH / (m.asc + m.desc);
        const base = t * H + m.asc * sy;
        const du = 0.01;
        const mid = (v) => { const [a, c] = band(v); return (a + c) / 2 * H; };
        const skewY = Math.atan((mid(u + du) - mid(u - du)) / (2 * du * W)) * 180 / PI;
        let x = u * W, skewX = 0, gx = sx;
        if (WA_LEAN[shape]) {
          // perspective: glyphs lean towards the narrow edge and get narrower
          const xt = WA_LEAN[shape](u) * W, xb = WA_LEAN_BOTTOM[shape](u) * W;
          x = xb;
          skewX = Math.atan(-(xt - xb) / (m.asc * sy)) * 180 / PI;
          gx = sx * 0.85;
        }
        out.push({ ch, tf: `translate(${f2(x)} ${f2(base)}) skewY(${f2(skewY)}) skewX(${f2(skewX)}) scale(${+gx.toFixed(4)} ${+sy.toFixed(4)})`, scale: Math.sqrt(Math.abs(gx * sy)) });
      });
    });
    return out;
  }

  function waSvgMarkup(o, W, H) {
    const wa = o.wordart;
    const info = waInfo(o);
    const glyphs = info.lines.length ? waLayout(o, info, W, H) : [];
    const sw = wa.stroke && wa.stroke !== 'none' && wa.strokeWidth ? wa.strokeWidth * PX : 0;
    let defs = '', fill = toHex(wa.fill, '#000000');
    if (wa.fill === 'none') fill = 'none';
    else if (wa.fill2) {
      const id = 'wag' + (++fxSeq);
      defs = `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${fill}"/><stop offset="1" stop-color="${toHex(wa.fill2, '#ffffff')}"/></linearGradient></defs>`;
      fill = `url(#${id})`;
    }
    const font = `font-family="${xmlEsc(`'${info.family}', Arial, sans-serif`)}" font-size="100"${info.bold ? ' font-weight="bold"' : ''}${info.italic ? ' font-style="italic"' : ''}`;
    const paint = `fill="${fill}"${sw ? ` stroke="${toHex(wa.stroke, '#000000')}" stroke-linejoin="round"` : ''}`;
    const texts = glyphs.map((g) => `<text text-anchor="middle" transform="${g.tf}"${sw ? ` stroke-width="${f2(sw / (g.scale || 1))}"` : ''}>${xmlEsc(g.ch)}</text>`).join('');
    return `${defs}<g ${font} ${paint}>${texts}</g>`;
  }

  function renderWordArt(d, o) {
    const c = $(':scope > .content', d);
    if (c) c.style.display = 'none';
    d.classList.add('wordart-svg');
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('class', 'wordart');
    const W = Math.max(o.w, 1) * PX, H = Math.max(o.h, 1) * PX;
    svg.setAttribute('viewBox', `0 0 ${f2(W)} ${f2(H)}`);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.innerHTML = waSvgMarkup(o, W, H);
    d.insertBefore(svg, d.firstChild);
  }

  // Re-measure after fonts arrive (first render may have used a fallback).
  function refreshWordArt() {
    if (!state.doc || state.editing) return;
    let any = false;
    for (const d of $$('.obj.wordart-svg')) {
      const o = findObj(d.dataset.id);
      const svg = $(':scope > svg.wordart', d);
      if (!o || !svg || !waSvgMode(o)) continue;
      const W = Math.max(o.w, 1) * PX, H = Math.max(o.h, 1) * PX;
      svg.innerHTML = waSvgMarkup(o, W, H);
      any = true;
    }
    return any;
  }

  // Keep the text styles of a WordArt in line with its colours, so that the
  // editable (plain) form shows the same fill and outline.
  function waRestyleHtml(o) {
    const wa = o.wordart;
    const t = document.createElement('div');
    t.innerHTML = o.html || '';
    for (const e of $$('span, p', t)) {
      if (e.tagName === 'SPAN' || !$('span', e)) {
        if (wa.fill && wa.fill !== 'none') e.style.color = wa.fill;
        if (wa.stroke && wa.strokeWidth) { e.style.setProperty('-webkit-text-stroke', `${f2(wa.strokeWidth)}pt ${wa.stroke}`); e.style.setProperty('paint-order', 'stroke fill'); } else { e.style.removeProperty('-webkit-text-stroke'); e.style.removeProperty('paint-order'); }
        e.style.removeProperty('text-shadow');
      }
    }
    o.html = t.innerHTML;
  }

  function waSelected() {
    const o = state.selected && findObj(state.selected);
    return o && o.type === 'text' && o.wordart && selObjs().length === 1 ? o : null;
  }

  function waHtml(lines, info) {
    const st = `font-family:'${String(info.family).replace(/['"<>;]/g, '')}'${info.bold ? ';font-weight:bold' : ''}${info.italic ? ';font-style:italic' : ''}`;
    return lines.map((l) => `<p><span style="${st}">${escHtml(l) || '<br>'}</span></p>`).join('');
  }

  const WA_WIDTHS = [['0', 'Keine'], ['0.5', '½ pt'], ['0.75', '¾ pt'], ['1', '1 pt'], ['1.5', '1½ pt'], ['2.25', '2¼ pt'], ['3', '3 pt'], ['4.5', '4½ pt']];

  // WordArt dialog: insert a new WordArt (o null) or edit text and look.
  async function wordArtDialog(o) {
    if (state.editing) finishEditing();
    const wa = o ? o.wordart : { shape: 'arch-up-curve', fill: '#1f4e79', stroke: '#9dc3e6', strokeWidth: 0.75, fit: true };
    const info = o ? waInfo(o) : { lines: ['Ihr Text hier'], family: 'Arial Black', bold: false, italic: false };
    const fonts = $('#font-family').innerHTML;
    const opt = (list, v) => list.map(([k, n]) => `<option value="${k}"${String(k) === String(v) ? ' selected' : ''}>${n}</option>`).join('');
    const body = `<div class="fmt wa-dlg">
      <label>Text <textarea id="wa-text" rows="3">${escHtml(info.lines.join('\n'))}</textarea></label>
      <div class="fmt-row"><label>Schriftart <select id="wa-font">${fonts}</select></label></div>
      <div class="fmt-row"><label class="check"><input id="wa-bold" type="checkbox"${info.bold ? ' checked' : ''}> Fett</label><label class="check"><input id="wa-italic" type="checkbox"${info.italic ? ' checked' : ''}> Kursiv</label></div>
      <div class="fmt-row"><label>Form <select id="wa-shape-d">${opt(WA_SHAPES, waShape({ wordart: wa }))}</select></label></div>
      <h3>Füllung und Kontur</h3>
      <div class="fmt-row"><label>Füllfarbe <input id="wa-fill-d" type="color" value="${toHex(wa.fill, '#000000')}"></label>
        <label class="check"><input id="wa-grad" type="checkbox"${wa.fill2 ? ' checked' : ''}> Verlauf</label><input id="wa-fill2-d" type="color" value="${toHex(wa.fill2, '#ffcc00')}"></div>
      <div class="fmt-row"><label>Kontur <input id="wa-stroke-d" type="color" value="${toHex(wa.stroke, '#000000')}"></label>
        <label>Stärke <select id="wa-sw-d">${opt(WA_WIDTHS, wa.stroke && wa.strokeWidth ? wa.strokeWidth : 0)}</select></label></div>
      <div class="wa-preview" id="wa-preview"></div></div>`;
    const read = () => {
      const lines = $('#wa-text').value.split('\n').map((s) => s.replace(/\s+$/, '')).filter((s) => s.trim());
      const inf = { family: $('#wa-font').value || 'Arial', bold: $('#wa-bold').checked, italic: $('#wa-italic').checked };
      const sw = +$('#wa-sw-d').value;
      const nwa = { ...wa, shape: $('#wa-shape-d').value, fill: $('#wa-fill-d').value, fit: true };
      if ($('#wa-grad').checked) nwa.fill2 = $('#wa-fill2-d').value; else delete nwa.fill2;
      if (sw) { nwa.stroke = $('#wa-stroke-d').value; nwa.strokeWidth = sw; } else { delete nwa.stroke; delete nwa.strokeWidth; }
      delete nwa.shadow; delete nwa.shadowDx; delete nwa.shadowDy;
      return { lines, inf, nwa };
    };
    // The dialog body element is reused: listeners stay after closing.
    const preview = () => {
      const pv = $('#wa-preview');
      if (!pv || !$('#wa-text')) return;
      const { lines, inf, nwa } = read();
      const W = 320, H = 110;
      const tmp = { type: 'text', w: W / PX, h: H / PX, html: waHtml(lines, inf), wordart: nwa };
      pv.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="none">${waSvgMarkup(tmp, W, H)}</svg>`;
    };
    const r = await dialog(o ? 'WordArt-Text bearbeiten' : 'WordArt einfügen', body, ['OK', 'Abbrechen'], (b) => {
      const fs = $('#wa-font', b);
      if (![...fs.options].some((x) => x.value === info.family)) fs.add(new Option(info.family, info.family), 0);
      fs.value = info.family;
      b.addEventListener('input', preview); b.addEventListener('change', preview);
      $('#wa-fill2-d', b).addEventListener('input', () => { $('#wa-grad', b).checked = true; });
      $('#wa-stroke-d', b).addEventListener('input', () => { if (+$('#wa-sw-d', b).value === 0) $('#wa-sw-d', b).value = '0.75'; });
      preview();
    });
    if (r !== 0) return;
    const { lines, inf, nwa } = read();
    if (!lines.length) { status('Der WordArt-Text ist leer.'); return; }
    checkpoint();
    if (!o) {
      const pg = curPage();
      const w = Math.min(320, pg.w * 0.6), h = waShape({ wordart: nwa }) === 'circle-curve' ? w : 100;
      o = { id: freshId(), type: 'text', x: (pg.w - w) / 2, y: (pg.h - h) / 3, w, h, pad: [0, 0, 0, 0], valign: 'middle', html: '', wordart: nwa };
      pg.objects.push(o);
    } else {
      o.wordart = nwa;
      if (o.shadow === undefined && wa.shadow) o.shadow = { x: wa.shadowDx || 2, y: wa.shadowDy || 2, blur: 0, color: wa.shadow, opacity: 1 };
    }
    o.html = waHtml(lines, inf);
    waRestyleHtml(o);
    state.selected = o.id; state.extra = [];
    renderCanvas(); renderThumbs();
    if (!$('#wordart-tab').hidden) $('#wordart-tab').click();
  }

  // Called from startEditing(): WordArt drawn as SVG is edited in the dialog.
  function wordArtEditHook(o) {
    if (!o || o.type !== 'text' || !waSvgMode(o)) return false;
    wordArtDialog(o);
    return true;
  }

  function waSet(fn) {
    const o = waSelected();
    if (!o) { status('Bitte zuerst ein WordArt-Objekt markieren.'); return; }
    if (state.editing) finishEditing();
    checkpoint();
    fn(o.wordart, o);
    waRestyleHtml(o);
    renderCanvas(); renderThumbs();
  }

  // --- shadows ---
  const SHADOW_PRESETS = [
    ['none', 'Kein Schatten', null],
    ['br', 'Schlagschatten unten rechts', { x: 3, y: 3, blur: 0, color: '#000000', opacity: 0.5 }],
    ['bl', 'Schlagschatten unten links', { x: -3, y: 3, blur: 0, color: '#000000', opacity: 0.5 }],
    ['tr', 'Schlagschatten oben rechts', { x: 3, y: -3, blur: 0, color: '#000000', opacity: 0.5 }],
    ['tl', 'Schlagschatten oben links', { x: -3, y: -3, blur: 0, color: '#000000', opacity: 0.5 }],
    ['soft', 'Weicher Schatten unten rechts', { x: 3, y: 3, blur: 5, color: '#000000', opacity: 0.45 }],
    ['below', 'Weicher Schatten unten', { x: 0, y: 4, blur: 4, color: '#000000', opacity: 0.4 }],
    ['glow', 'Weicher Schatten ringsum', { x: 0, y: 0, blur: 6, color: '#000000', opacity: 0.55 }],
    ['far', 'Weiter Schatten unten rechts', { x: 6, y: 6, blur: 2, color: '#000000', opacity: 0.35 }],
  ];

  function shadowSelectHtml() {
    return '<option value="">Schatten …</option>' + SHADOW_PRESETS.map(([k, n]) => `<option value="${k}">${n}</option>`).join('') + '<option value="more">Schattenoptionen …</option>';
  }

  function applyShadowPreset(k) {
    if (k === 'more') { formatObjectDialog(); return; }
    const sel = selObjs();
    if (!sel.length) { status('Bitte zuerst ein Objekt auswählen.'); return; }
    if (state.editing) finishEditing();
    const p = SHADOW_PRESETS.find((x) => x[0] === k);
    if (!p) return;
    checkpoint();
    for (const o of sel) {
      if (p[2]) o.shadow = { ...p[2] }; else delete o.shadow;
      if (o.wordart) { delete o.wordart.shadow; if (!p[2]) waRestyleHtml(o); }
    }
    renderCanvas(); renderThumbs();
  }

  // --- object format dialog: shadow and fill effect sections ---
  function effectsDialogHtml(sel) {
    const o = sel[0];
    const sh = o.shadow || legacyWaShadow(o) || null;
    const dist = sh ? Math.hypot(sh.x || 0, sh.y || 0) : 3;
    const ang = sh ? Math.round(Math.atan2(sh.y || 0, sh.x || 0) * 180 / PI) : 45;
    const num = (id, label, val, step, extra = '') => `<label>${label} <input id="${id}" type="number" step="${step}" value="${val}"${extra}></label>`;
    let h = `<h3>Schatten</h3><div class="fmt-row"><label>Schatten <select id="fx-sh-on"><option value="0">Kein Schatten</option><option value="1"${sh ? ' selected' : ''}>Schatten anzeigen</option></select></label>
      <label>Farbe <input id="fx-sh-color" type="color" value="${toHex(sh && sh.color, '#000000')}"></label></div>
      <div class="fmt-row">${num('fx-sh-dist', 'Abstand (pt)', f2(dist), '0.5', ' min="0"')}${num('fx-sh-angle', 'Winkel (°)', ang, '5')}</div>
      <div class="fmt-row">${num('fx-sh-blur', 'Weichzeichnen (pt)', f2(sh ? sh.blur || 0 : 0), '0.5', ' min="0"')}${num('fx-sh-transp', 'Transparenz (%)', Math.round((1 - (sh ? (sh.opacity === undefined ? 0.5 : sh.opacity) : 0.5)) * 100), '5', ' min="0" max="100"')}</div>`;
    const fillable = sel.filter((x) => x.type === 'shape' || (x.type === 'text' && !x.wordart));
    if (fillable.length) {
      const f = fillable[0].fillFx || {};
      h += `<h3>Fülleffekt</h3><div class="fmt-row"><label>Art <select id="fx-fill-type"><option value="solid">Einfarbig</option><option value="linear"${f.type === 'linear' ? ' selected' : ''}>Linearer Farbverlauf</option><option value="radial"${f.type === 'radial' ? ' selected' : ''}>Radialer Farbverlauf</option></select></label>
        <label>Farbe 2 <input id="fx-fill-c2" type="color" value="${toHex(f.color2 || (f.stops && f.stops[f.stops.length - 1][1]), '#ffffff')}"></label></div>
        <div class="fmt-row">${num('fx-fill-angle', 'Winkel (°)', f.angle === undefined ? 90 : f.angle, '15')}${num('fx-fill-transp', 'Transparenz (%)', Math.round((f.transp || 0) * 100), '5', ' min="0" max="100"')}</div>`;
    }
    return h;
  }

  function effectsDialogOpen(b) {
    // Changing any shadow value switches the shadow on.
    for (const id of ['fx-sh-color', 'fx-sh-dist', 'fx-sh-angle', 'fx-sh-blur', 'fx-sh-transp']) {
      const e = $('#' + id, b);
      if (e) e.addEventListener('input', () => { $('#fx-sh-on', b).value = '1'; });
    }
    for (const id of ['fx-fill-c2', 'fx-fill-angle']) {
      const e = $('#' + id, b);
      if (e) e.addEventListener('input', () => { if ($('#fx-fill-type', b).value === 'solid') $('#fx-fill-type', b).value = 'linear'; });
    }
  }

  // Apply the touched shadow / fill effect fields (checkpoint() already done).
  function effectsDialogApply(sel, touched) {
    const any = (ids) => ids.some((id) => touched.has(id));
    const v = (id) => +$('#' + id).value || 0;
    if (any(['fx-sh-on', 'fx-sh-color', 'fx-sh-dist', 'fx-sh-angle', 'fx-sh-blur', 'fx-sh-transp'])) {
      const on = $('#fx-sh-on').value === '1';
      const a = v('fx-sh-angle') * PI / 180, dist = Math.max(0, v('fx-sh-dist'));
      const sh = { x: f2(Math.cos(a) * dist), y: f2(Math.sin(a) * dist), blur: Math.max(0, v('fx-sh-blur')), color: $('#fx-sh-color').value, opacity: f2(1 - Math.min(100, Math.max(0, v('fx-sh-transp'))) / 100) };
      for (const o of sel) {
        if (on) o.shadow = { ...sh }; else delete o.shadow;
        if (o.wordart) { delete o.wordart.shadow; waRestyleHtml(o); }
      }
    }
    if ($('#fx-fill-type') && any(['fx-fill-type', 'fx-fill-c2', 'fx-fill-angle', 'fx-fill-transp'])) {
      const type = $('#fx-fill-type').value;
      const transp = Math.min(100, Math.max(0, v('fx-fill-transp'))) / 100;
      for (const o of sel) {
        if (!(o.type === 'shape' || (o.type === 'text' && !o.wordart))) continue;
        if (type === 'solid' && !transp) { delete o.fillFx; continue; }
        if (!o.fill || o.fill === 'none') o.fill = ($('#f-fill') && $('#f-fill').value) || '#ffffff';
        o.fillFx = { type, color2: $('#fx-fill-c2').value, angle: v('fx-fill-angle'), transp: f2(transp) };
      }
    }
  }

  // "Fülleffekte …" in the ribbon: the fill part of the format dialog on its own.
  async function fillEffectsDialog() {
    const sel = selObjs().filter((x) => x.type === 'shape' || (x.type === 'text' && !x.wordart));
    if (!sel.length) { status('Fülleffekte gibt es für Formen und Textfelder.'); return; }
    if (state.editing) finishEditing();
    const o = sel[0];
    const body = `<div class="fmt"><div class="fmt-row"><label>Farbe 1 <input id="f-fill" type="color" value="${toHex(o.fill, '#dce6f1')}"></label></div>${effectsDialogHtml(sel).replace(/^[\s\S]*?(?=<h3>Fülleffekt)/, '')}<div class="fx-fill-preview" id="fx-fill-preview"></div></div>`;
    const touched = new Set();
    const pv = () => {
      const p = $('#fx-fill-preview');
      if (!p || !$('#fx-fill-type')) return;
      const fx = { type: $('#fx-fill-type').value, color2: $('#fx-fill-c2').value, angle: +$('#fx-fill-angle').value || 0, transp: (+$('#fx-fill-transp').value || 0) / 100 };
      p.style.background = cssFill($('#f-fill').value, fx);
    };
    const r = await dialog('Fülleffekte', body, ['OK', 'Abbrechen'], (b) => {
      effectsDialogOpen(b);
      const mark = (e) => { if (e.target.id) touched.add(e.target.id); pv(); };
      b.addEventListener('input', mark); b.addEventListener('change', mark);
      pv();
    });
    if (r !== 0 || !touched.size) return;
    checkpoint();
    if (touched.has('f-fill')) for (const x of sel) x.fill = $('#f-fill').value;
    touched.add('fx-fill-type');
    effectsDialogApply(sel, touched);
    renderCanvas(); renderThumbs();
  }

  function effectsMenuItems() {
    const sel = selObjs();
    const one = sel.length === 1 ? sel[0] : null;
    return [
      '-',
      one && one.type === 'text' && one.wordart && { label: 'WordArt-Text bearbeiten …', run: () => wordArtDialog(one) },
      sel.length && sel.every((o) => o.type === 'shape') && { label: 'AutoForm ändern …', run: () => { const r = $('#selection').getBoundingClientRect(); fxShapeMenu({ getBoundingClientRect: () => ({ left: r.left, bottom: r.top + 10 }) }, true); } },
      sel.length && sel.some((o) => o.type === 'shape' || o.type === 'text') && { label: 'Fülleffekte …', run: fillEffectsDialog },
      sel.length && { label: sel.some((o) => o.shadow) ? 'Schatten entfernen' : 'Schatten hinzufügen', run: () => applyShadowPreset(sel.some((o) => o.shadow) ? 'none' : 'br') },
    ];
  }

  // Called from updateRibbonState(): WordArt tab and its controls.
  function effectsSync() {
    const tab = $('#wordart-tab');
    if (!tab) return;
    const o = waSelected();
    tab.hidden = !o;
    if (!o && tab.classList.contains('active')) { const home = $('#ribbon-tabs .tab[data-tab="home"]'); if (home) home.click(); }
    if (!o) return;
    const wa = o.wordart;
    const sh = $('#wa-shape');
    if (sh) sh.value = waShape(o);
    if ($('#wa-fill')) $('#wa-fill').value = toHex(wa.fill, '#000000');
    if ($('#wa-fill2')) $('#wa-fill2').value = toHex(wa.fill2, '#ffcc00');
    if ($('#wa-stroke')) $('#wa-stroke').value = toHex(wa.stroke, '#000000');
    if ($('#wa-sw')) $('#wa-sw').value = String(wa.stroke && wa.strokeWidth ? wa.strokeWidth : 0);
  }

  function initEffects() {
    for (const [k, v] of Object.entries(MORE_SHAPES)) if (!SHAPES[k]) SHAPES[k] = v;
    Object.assign(commands, {
      'shapes-menu': () => fxShapeMenu($('.panel.active [data-cmd="shapes-menu"]') || $('[data-cmd="shapes-menu"]'), false),
      'fx-change-shape': () => fxShapeMenu($('.panel.active [data-cmd="fx-change-shape"]') || $('[data-cmd="fx-change-shape"]'), true),
      'fx-fill-effects': fillEffectsDialog,
      'insert-wordart': () => wordArtDialog(null),
      'wa-edit': () => { const o = waSelected(); if (o) wordArtDialog(o); },
      'wa-no-gradient': () => waSet((wa) => { delete wa.fill2; }),
      'wa-tab-shadow-off': () => applyShadowPreset('none'),
    });
    $$('select.fx-shadow').forEach((s) => {
      s.innerHTML = shadowSelectHtml();
      s.addEventListener('change', () => { const v = s.value; s.value = ''; if (v) applyShadowPreset(v); });
    });
    const sh = $('#wa-shape');
    if (sh) {
      sh.innerHTML = WA_SHAPES.map(([k, n]) => `<option value="${k}">${n}</option>`).join('');
      sh.addEventListener('change', () => waSet((wa) => { wa.shape = sh.value; if (sh.value === 'plain-text') wa.fit = true; }));
    }
    const on = (id, ev, fn) => { const e = $('#' + id); if (e) e.addEventListener(ev, fn); };
    on('wa-fill', 'change', (e) => waSet((wa) => { wa.fill = e.target.value; }));
    on('wa-fill2', 'change', (e) => waSet((wa) => { wa.fill2 = e.target.value; }));
    on('wa-stroke', 'change', (e) => waSet((wa) => { wa.stroke = e.target.value; if (!wa.strokeWidth) wa.strokeWidth = 0.75; }));
    on('wa-sw', 'change', (e) => waSet((wa) => { const v = +e.target.value; if (v) { wa.strokeWidth = v; if (!wa.stroke) wa.stroke = $('#wa-stroke').value; } else { delete wa.stroke; delete wa.strokeWidth; } }));
    // Font, bold, italic and font colour from the Start tab also reach WordArt
    // that is drawn as SVG (its text cannot be selected there).
    document.addEventListener('change', (e) => {
      const o = waSelected();
      if (!o || !waSvgMode(o) || state.editing) return;
      if (e.target.id === 'font-family' || e.target.id === 'font-size') {
        e.stopImmediatePropagation();
        if (e.target.id === 'font-size') return;
        const inf = waInfo(o);
        checkpoint();
        o.html = waHtml(inf.lines, { ...inf, family: e.target.value });
        waRestyleHtml(o);
        renderCanvas(); renderThumbs();
      }
    }, true);
    document.addEventListener('input', (e) => {
      if (e.target.id !== 'font-color') return;
      const o = waSelected();
      if (!o || !waSvgMode(o) || state.editing) return;
      e.stopImmediatePropagation();
      waSet((wa) => { wa.fill = e.target.value; });
    }, true);
    for (const k of ['bold', 'italic']) {
      const orig = commands[k];
      commands[k] = () => {
        const o = waSelected();
        if (!o || !waSvgMode(o) || state.editing) return orig();
        const inf = waInfo(o);
        checkpoint();
        o.html = waHtml(inf.lines, { ...inf, [k]: !inf[k] });
        waRestyleHtml(o);
        renderCanvas(); renderThumbs();
      };
    }
    if (document.fonts) document.fonts.addEventListener('loadingdone', () => { if (refreshWordArt()) renderThumbs(); });
  }
  // ---------- end of effects ----------
  // ---------- text flow (1.5) ----------
  // Text wrap around objects (o.wrap, o.wrapDist), linked text boxes (o.next)
  // and hyphenation (o.hyphen). Wrap spacers and the split of a chain's text
  // exist only in the rendered DOM: the first box of a chain keeps the whole
  // text in o.html, the following boxes keep none.

  const WRAP_MODES = [['none', 'Keiner'], ['square', 'Quadrat'], ['tight', 'Eng'], ['topbottom', 'Oben und unten'], ['behind', 'Hinter Text'], ['front', 'Vor Text']];
  const WRAPS = { square: 1, tight: 1, topbottom: 1 };
  const WRAP_DIST = 9; // pt between object and text
  const WRAP_MIN_SIDE = 18; // pt: narrower gaps beside an object get no text
  const EMPTY_PART = '<p data-flow-empty="1"><br></p>';
  const BLOCK_TAGS = /^(P|DIV|UL|OL|LI|H[1-6]|TABLE|BLOCKQUOTE|PRE|HR)$/;
  const flowCache = new Map();
  const outlineCache = new Map();
  let flowHost = null;
  let flowRaf = 0, flowForce = false;

  function padOf(o) { return o.pad || [3.6, 3.6, 3.6, 3.6]; }

  function pageOfObj(o) {
    for (const p of allPages()) if (p.objects.includes(o)) return p;
    return null;
  }

  // ---- chains ----

  function flowPrevMap() {
    const m = new Map();
    if (!state.doc) return m;
    for (const p of allPages()) for (const o of p.objects) if (o.type === 'text' && o.next) m.set(o.next, o);
    return m;
  }

  // All boxes of o's chain, first box first ([o] when it is not linked).
  function flowChain(o, prev) {
    if (!o || o.type !== 'text' || !state.doc) return o ? [o] : [];
    prev = prev || flowPrevMap();
    if (!o.next && !prev.has(o.id)) return [o];
    let head = o;
    const seen = new Set([o]);
    while (prev.has(head.id) && !seen.has(prev.get(head.id))) { head = prev.get(head.id); seen.add(head); }
    const list = [head];
    for (let cur = head; cur.next;) {
      const n = findObj(cur.next);
      if (!n || n.type !== 'text' || list.includes(n)) break;
      list.push(n); cur = n;
    }
    return list.includes(o) ? list : [o];
  }

  function isChained(o) { return !!o && o.type === 'text' && flowChain(o).length > 1; }

  function hasText(html) {
    const c = parseHtml(html).content;
    return c.textContent.replace(/[​\s]/g, '') !== '' || !!c.querySelector('img, .field');
  }

  function partToPlaceholder(html, hy) {
    const t = parseHtml(html);
    fillFields(t.content, null);
    for (const s of t.content.querySelectorAll('.flow-sp')) s.remove();
    return hy ? t.innerHTML.replace(SHY_RE, '') : t.innerHTML;
  }

  // Clean copy of a box's content before it is stored (see placeholderHtml).
  function flowCleanClone(clone, c) {
    for (const s of clone.querySelectorAll('.flow-sp')) s.remove();
    const d = c.closest && c.closest('.obj.text');
    const o = d && findObj(d.dataset.id);
    if (o && o.hyphen) hyphenate(clone, false);
  }

  // Move b's content to the end of a; elements cut in two at the seam
  // (same tag and attributes) become one element again.
  function mergeSplit(a, b) {
    const same = (x, y) => x && y && x.nodeType === 1 && y.nodeType === 1 && x.tagName === y.tagName &&
      x.attributes.length === y.attributes.length && [...x.attributes].every((at) => y.getAttribute(at.name) === at.value);
    const seamA = a.lastChild, seamB = b.firstChild;
    if (same(seamA, seamB)) { mergeSplit(seamA, seamB); seamB.remove(); }
    a.append(...b.childNodes);
    a.normalize();
  }

  // Put the pieces of a chain back together; a paragraph split between two
  // boxes (data-split / data-cont) becomes one paragraph again.
  function joinParts(parts) {
    const t = document.createElement('template');
    const root = t.content;
    for (const part of parts) {
      const f = parseHtml(part).content;
      const kids = [...f.children];
      if (kids.length === 1 && kids[0].hasAttribute('data-flow-empty') && !hasText(part)) continue;
      const first = f.firstElementChild;
      const last = root.lastElementChild;
      if (first && first.hasAttribute('data-cont') && last && last.tagName === first.tagName) {
        mergeSplit(last, first);
        first.remove();
      }
      root.append(f);
    }
    for (const e of root.querySelectorAll('[data-cont], [data-split], [data-flow-empty]')) {
      e.removeAttribute('data-cont'); e.removeAttribute('data-split'); e.removeAttribute('data-flow-empty');
    }
    return t.innerHTML || '<p><br></p>';
  }

  function boxFits(c, o) {
    if (o.cols > 1) return c.scrollWidth <= c.clientWidth + 1;
    const pad = padOf(o);
    return c.scrollHeight <= (o.h - pad[0] - pad[2]) * PX + 1;
  }

  // Loose inline content at the top level goes into paragraphs, so the text
  // can be split between blocks.
  function normalizeBlocks(c) {
    let run = null;
    for (const n of [...c.childNodes]) {
      const block = n.nodeType === 1 && (BLOCK_TAGS.test(n.tagName) || n.classList.contains('flow-sp'));
      if (block || (n.nodeType === 3 && !run && !n.data.trim())) { run = null; continue; }
      if (!run) { run = document.createElement('p'); c.insertBefore(run, n); }
      run.appendChild(n);
    }
  }

  // Split block k so that its first part still fits; returns [head, tail] or [null, null].
  function splitBlock(c, o, blocks, k, show) {
    const blk = blocks[k];
    const texts = [];
    let total = 0;
    const tw = document.createTreeWalker(blk, NodeFilter.SHOW_TEXT);
    for (let n; (n = tw.nextNode());) { texts.push([n, total]); total += n.data.length; }
    if (!total) return [null, null];
    const full = texts.map(([t]) => t.data).join('');
    const at = (pos) => {
      for (let i = texts.length - 1; i >= 0; i--) if (pos >= texts[i][1]) return [texts[i][0], Math.min(pos - texts[i][1], texts[i][0].data.length)];
      return [texts[0][0], 0];
    };
    const piece = (from, to) => {
      const r = document.createRange();
      if (from === null) r.setStart(blk, 0); else r.setStart(...at(from));
      if (to === null) r.setEnd(blk, blk.childNodes.length); else r.setEnd(...at(to));
      const e = blk.cloneNode(false);
      e.append(r.cloneContents());
      return e;
    };
    let lo = 0, hi = total;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      show(k, piece(null, mid));
      if (boxFits(c, o)) lo = mid; else hi = mid;
    }
    if (lo <= 0) return [null, null];
    let cut = lo;
    if (/\S/.test(full[cut] || '')) { // do not break inside a word
      let j = cut;
      while (j > 0 && !/[\s\u00ad-]/.test(full[j - 1])) j--;
      if (j > 0) cut = j;
    }
    while (cut < total && /\s/.test(full[cut])) cut++;
    if (cut >= total) return [null, null];
    const a = piece(null, cut), b = piece(cut, null);
    a.setAttribute('data-split', '1');
    b.setAttribute('data-cont', '1');
    return [a, b];
  }

  // Fill box o (rendered as d) with as much of its content as fits.
  // Returns [html that fits, html that is left over].
  function splitToFit(d, c, o) {
    normalizeBlocks(c);
    const blocks = [...c.children].filter((e) => !e.classList.contains('flow-sp'));
    const htmlOf = (list) => list.map((e) => e.outerHTML).join('');
    if (boxFits(c, o)) return [htmlOf(blocks), ''];
    const show = (k, extra) => {
      for (const b of [...c.children]) if (!b.classList.contains('flow-sp')) b.remove();
      c.append(...blocks.slice(0, k));
      if (extra) c.append(extra);
      layoutTabs(d);
    };
    let lo = 0, hi = blocks.length;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      show(mid);
      if (boxFits(c, o)) lo = mid; else hi = mid;
    }
    const k = lo;
    const [a, b] = splitBlock(c, o, blocks, k, show);
    return [htmlOf(blocks.slice(0, k)) + (a ? a.outerHTML : ''), (b ? b.outerHTML : blocks[k].outerHTML) + htmlOf(blocks.slice(k + 1))];
  }

  function measureHost() {
    if (!flowHost || !flowHost.isConnected) flowHost = el('div', 'flow-measure', document.body);
    return flowHost;
  }

  // The chain's text split into one piece per box (fields already filled).
  function chainParts(chain, record) {
    const head = chain[0];
    const key = JSON.stringify([record || null, head.html || '', chain.map((b) => [b.id, b.x, b.y, b.w, b.h, b.pad, b.cols, b.colGap, b.valign, b.hyphen, b.angle, b.fill, flowExclusions(b)])]);
    const hit = flowCache.get(head.id);
    if (hit && hit.key === key) return hit.parts;
    const t = parseHtml(head.html || '<p><br></p>');
    fillFields(t.content, record);
    let rest = t.innerHTML;
    const parts = [];
    const host = measureHost();
    chain.forEach((b, i) => {
      if (i === chain.length - 1) { parts.push(rest || EMPTY_PART); return; }
      if (!rest) { parts.push(EMPTY_PART); return; }
      const d = renderObj({ ...b, html: '', x: 0, y: 0, angle: 0, rot: 0 }, state.doc.assets);
      host.appendChild(d);
      const c = $('.content', d);
      c.innerHTML = rest;
      flowBoxStyle(d, b);
      applyWrap(d, b);
      layoutTabs(d);
      const [fit, left] = splitToFit(d, c, b);
      parts.push(fit || EMPTY_PART);
      rest = left;
      d.remove();
    });
    flowCache.set(head.id, { key, parts });
    return parts;
  }

  // Store edited html of a box; for a linked box the chain text is rebuilt.
  function flowSetHtml(o, html) {
    const chain = flowChain(o);
    if (chain.length < 2) return false;
    const head = chain[0];
    const fe = state.flowEdit && state.flowEdit.head === head.id && state.flowEdit.id === o.id ? state.flowEdit : null;
    const parts = (fe ? fe.parts : chainParts(chain, previewRecord()).map((h) => partToPlaceholder(h, chain.some((b) => b.hyphen)))).slice();
    parts[chain.indexOf(o)] = html;
    head.html = joinParts(parts);
    for (const b of chain.slice(1)) delete b.html;
    flowSchedule(true);
    return true;
  }

  function flowStartEdit(o) {
    state.flowEdit = null;
    const d = objEl(o.id);
    if (d && d._hyph) hyphenate($('.content', d), false);
    const chain = flowChain(o);
    if (chain.length < 2) return;
    state.flowEdit = { id: o.id, head: chain[0].id, start: chain[0].html, parts: chainParts(chain, previewRecord()).map((h) => partToPlaceholder(h, chain.some((b) => b.hyphen))) };
  }

  // Called by finishEditing: true when o is linked and was handled here.
  function flowCommit(o, html) {
    const chain = flowChain(o);
    if (chain.length < 2) { state.flowEdit = null; return false; }
    const head = chain[0];
    const start = state.flowEdit && state.flowEdit.head === head.id ? state.flowEdit.start : head.html;
    flowSetHtml(o, html);
    state.flowEdit = null;
    if (head.html !== start) {
      state.undo.push(state.editSnap);
      if (state.undo.length > 100) state.undo.shift();
      state.redo = [];
      state.dirty = true;
      updateTitle();
      renderThumbs();
    }
    flowRefresh(true);
    return true;
  }

  // Before a box is deleted: the chain closes the gap, the text stays.
  function flowDetach(o) {
    const chain = flowChain(o);
    if (chain.length < 2) return;
    const i = chain.indexOf(o);
    if (i === 0) chain[1].html = o.html;
    else if (o.next) chain[i - 1].next = o.next;
    else delete chain[i - 1].next;
    delete o.next;
  }

  // Copy of an object without its link; a linked box takes its own text along.
  function flowCopy(o) {
    const c = JSON.parse(JSON.stringify(o));
    delete c.next;
    const chain = flowChain(o);
    if (chain.length > 1) c.html = partToPlaceholder(chainParts(chain, null)[chain.indexOf(o)], chain.some((b) => b.hyphen)).replace(/ data-(split|cont|flow-empty)="1"/g, '');
    return c;
  }

  // ---- wrap ----

  // Outline of an object in page coordinates (rotated); tight: the shape's own path.
  function objOutline(w, tight) {
    const a = objAngle(w) * Math.PI / 180;
    let pts = null;
    if (tight && w.type === 'shape' && w.d) {
      const key = w.d + '|' + w.vw + '|' + w.vh;
      pts = outlineCache.get(key);
      if (pts === undefined) {
        pts = null;
        try {
          const p = document.createElementNS(SVGNS, 'path');
          p.setAttribute('d', w.d);
          const len = p.getTotalLength();
          if (len > 0) {
            pts = [];
            for (let i = 0; i < 64; i++) { const q = p.getPointAtLength(len * i / 64); pts.push([q.x / (w.vw || 1), q.y / (w.vh || 1)]); }
          }
        } catch (_) { pts = null; }
        if (outlineCache.size > 500) outlineCache.clear();
        outlineCache.set(key, pts);
      }
    }
    const unit = pts || [[0, 0], [1, 0], [1, 1], [0, 1]];
    const cx = w.x + w.w / 2, cy = w.y + w.h / 2, cos = Math.cos(a), sin = Math.sin(a);
    return unit.map(([u, v]) => {
      const dx = u * w.w - w.w / 2, dy = v * w.h - w.h / 2;
      return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
    });
  }

  // Areas of text box o that objects above it keep free, in pt relative to the text area.
  function flowExclusions(o, page) {
    page = page || pageOfObj(o);
    if (!page || o.cols > 1 || objAngle(o)) return [];
    const objs = page.objects;
    const i = objs.indexOf(o);
    if (i < 0) return [];
    const pad = padOf(o);
    const cx = o.x + pad[3], cy = o.y + pad[0], cw = o.w - pad[1] - pad[3], ch = o.h - pad[0] - pad[2];
    if (cw <= 1 || ch <= 1) return [];
    const r1 = (v) => Math.round(v * 10) / 10;
    const out = [];
    for (let j = i + 1; j < objs.length; j++) {
      const w = objs[j];
      if (!WRAPS[w.wrap]) continue;
      const dist = Math.max(0, w.wrapDist ?? WRAP_DIST);
      const pts = objOutline(w, w.wrap === 'tight');
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      const x0 = Math.min(...xs) - dist - cx, x1 = Math.max(...xs) + dist - cx;
      const y0 = Math.min(...ys) - dist - cy, y1 = Math.max(...ys) + dist - cy;
      if (x1 <= 0 || x0 >= cw || y1 <= 0 || y0 >= ch) continue;
      const e = { mode: w.wrap, x0: r1(Math.max(0, x0)), x1: r1(Math.min(cw, x1)), y0: r1(Math.max(0, y0)), y1: r1(Math.min(ch, y1)), dist };
      if (w.wrap === 'tight' && w.type === 'shape') e.poly = pts.map(([x, y]) => [r1(x - cx), r1(y - cy)]);
      out.push(e);
    }
    return out;
  }

  // Float spacers at the start of the text keep the excluded areas free.
  function insertSpacers(c, ex, o, shift) {
    const pad = padOf(o);
    const cw = o.w - pad[1] - pad[3], ch = o.h - pad[0] - pad[2];
    const items = [];
    for (const e of ex) {
      const y0 = Math.max(0, e.y0 - shift), y1 = Math.min(ch, e.y1 - shift);
      if (y1 - y0 < 0.5) continue;
      const poly = e.poly && e.poly.map(([x, y]) => [x, y - shift]);
      const spaceL = e.x0, spaceR = cw - e.x1;
      if (e.mode === 'topbottom' || Math.max(spaceL, spaceR) < WRAP_MIN_SIDE) {
        items.push({ side: 'left', y0, y1, w: cw / 2 }, { side: 'right', y0, y1, w: cw / 2 });
      } else if (spaceR >= spaceL) items.push({ side: 'left', y0, y1, w: e.x1, poly, dist: e.dist });
      else items.push({ side: 'right', y0, y1, w: cw - e.x0, poly, dist: e.dist });
    }
    const els = [];
    for (const side of ['left', 'right']) {
      const merged = [];
      for (const it of items.filter((x) => x.side === side).sort((a, b) => a.y0 - b.y0)) {
        const last = merged[merged.length - 1];
        if (last && it.y0 < last.y1) { last.y1 = Math.max(last.y1, it.y1); last.w = Math.max(last.w, it.w); last.poly = null; } else merged.push({ ...it });
      }
      let cur = 0;
      for (const m of merged) {
        if (m.y0 > cur + 0.05) els.push({ side, top: cur, h: m.y0 - cur, w: 0 });
        els.push({ side, top: m.y0, h: m.y1 - m.y0, w: m.w, poly: m.poly, dist: m.dist });
        cur = m.y1;
      }
    }
    els.sort((a, b) => a.top - b.top);
    const frag = document.createDocumentFragment();
    for (const e of els) {
      const s = document.createElement('div');
      s.className = 'flow-sp';
      s.contentEditable = 'false';
      s.style.cssText = `float:${e.side};clear:${e.side};width:${e.w.toFixed(2)}pt;height:${e.h.toFixed(2)}pt`;
      if (e.poly) {
        const left = e.side === 'left' ? 0 : cw - e.w;
        s.style.shapeOutside = `polygon(${e.poly.map(([x, y]) => `${(x - left).toFixed(1)}pt ${(y - e.top).toFixed(1)}pt`).join(',')})`;
        s.style.shapeMargin = e.dist + 'pt';
      }
      frag.appendChild(s);
    }
    c.insertBefore(frag, c.firstChild);
  }

  function applyWrap(d, o) {
    const c = $('.content', d);
    if (!c) return;
    const ex = flowExclusions(o);
    const sig = JSON.stringify(ex);
    const have = $$(':scope > .flow-sp', c);
    if (sig === d._flowSig && (have.length > 0) === (ex.length > 0)) return false;
    have.forEach((s) => s.remove());
    d._flowSig = sig;
    if (!ex.length) return true;
    insertSpacers(c, ex, o, 0);
    // vertically centred or bottom text starts lower: move the free areas up by as much
    if (o.valign && o.valign !== 'top' && d.offsetParent) {
      const shift = c.offsetTop / PX - padOf(o)[0];
      if (shift > 0.5) { $$(':scope > .flow-sp', c).forEach((s) => s.remove()); insertSpacers(c, ex, o, shift); }
    }
    return true;
  }

  function flowBoxStyle(d, o) {
    const c = $('.content', d);
    if (!c) return;
    if (o.hyphen) { c.lang = 'de'; c.classList.add('hyphen'); } else if (c.classList.contains('hyphen')) { c.removeAttribute('lang'); c.classList.remove('hyphen'); }
    hyphenate(c, !!o.hyphen);
  }

  // Lay out wrap and linked text for all text boxes under root (after the
  // fields are filled). Returns the boxes that changed.
  function layoutFlow(root, record, force) {
    if (!root || !state.doc) return [];
    const prev = flowPrevMap();
    const changed = [];
    for (const d of $$('.obj.text', root)) {
      const o = findObj(d.dataset.id);
      if (!o || state.editing === o.id) continue;
      const c = $('.content', d);
      if (!c) continue;
      let ch = false;
      const chain = flowChain(o, prev);
      d.classList.toggle('chained', chain.length > 1);
      d.classList.toggle('chain-next', chain.length > 1 && chain[chain.length - 1] !== o);
      if (chain.length > 1) {
        const h = chainParts(chain, record)[chain.indexOf(o)] || EMPTY_PART;
        if (force || d._flowHtml !== h) { c.innerHTML = h; d._flowHtml = h; d._flowSig = null; d._hyph = null; ch = true; }
      }
      if (force || ch || o.hyphen || d._hyph) flowBoxStyle(d, o);
      if (applyWrap(d, o)) ch = true;
      if (ch) changed.push(d);
    }
    return changed;
  }

  // Wrap and text positions on the current page are redone for changed boxes.
  function flowRefresh(force) {
    const p = $('#current-page');
    if (!p || !state.doc) return;
    for (const d of layoutFlow(p, previewRecord(), force)) { layoutTabs(d); markOverflow(d); }
  }

  function flowSchedule(force) {
    if (force) flowForce = true;
    if (flowRaf) return;
    flowRaf = requestAnimationFrame(() => { flowRaf = 0; const f = flowForce; flowForce = false; flowRefresh(f); flowRibbonSync(); });
  }

  function flowFontsChanged() { flowCache.clear(); flowSchedule(true); }

  // Boxes in the print copy: vertical alignment is known only once laid out.
  function flowFix(root) {
    for (const d of $$('.obj.text', root)) {
      const o = findObj(d.dataset.id);
      if (o && o.valign && o.valign !== 'top' && $(':scope > .content > .flow-sp', d)) { d._flowSig = null; applyWrap(d, o); }
    }
  }

  // ---- hyphenation ----
  // The browser engine brings no German hyphenation dictionary on every
  // system, so soft hyphens are put into the words while rendering (Liang's
  // algorithm with the patterns in hyph-de.js) and taken out again before the
  // text is stored.

  const SHY = String.fromCharCode(0xad);
  const SHY_RE = new RegExp(SHY, 'g');
  let hyTrie = null, hyMax = 0;
  const hyWords = new Map();

  function hyphenWord(w) {
    if (w.length < 5) return w;
    if (!hyTrie) {
      if (!window.PubHyphDe) return w;
      hyTrie = new Map();
      for (const p of window.PubHyphDe.split(' ')) {
        let letters = '';
        const vals = [0];
        for (const ch of p) { if (ch >= '0' && ch <= '9') vals[vals.length - 1] = +ch; else { letters += ch; vals.push(0); } }
        hyTrie.set(letters, vals);
        hyMax = Math.max(hyMax, letters.length);
      }
    }
    const lw = w.toLowerCase();
    if (lw.length !== w.length) return w;
    let res = hyWords.get(lw);
    if (res === undefined) {
      const s = '.' + lw + '.';
      const pts = new Array(s.length + 1).fill(0);
      for (let i = 0; i < s.length; i++) {
        for (let j = i + 1; j <= Math.min(s.length, i + hyMax); j++) {
          const v = hyTrie.get(s.slice(i, j));
          if (v) for (let k = 0; k < v.length; k++) if (v[k] > pts[i + k]) pts[i + k] = v[k];
        }
      }
      res = [];
      // at least 3 letters stay on the next line, as Publisher does (wiede-rum, not wieder-um)
      for (let p = 2; p <= lw.length - 3; p++) if (pts[p + 1] % 2) res.push(p);
      if (hyWords.size > 20000) hyWords.clear();
      hyWords.set(lw, res);
    }
    if (!res.length) return w;
    let out = '', last = 0;
    for (const p of res) { out += w.slice(last, p) + SHY; last = p; }
    return out + w.slice(last);
  }

  function hyphenate(c, on) {
    const tw = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
    const nodes = [];
    for (let n; (n = tw.nextNode());) nodes.push(n);
    for (const n of nodes) {
      if (n.parentElement && n.parentElement.closest('.field, .tab, .list-marker, .dropcap')) continue;
      if (!on && !n.data.includes(SHY)) continue;
      const plain = n.data.replace(SHY_RE, '');
      // parts of a word with a hard hyphen are not split again (Gerichts-vollzieher), as in Publisher
      const next = on ? plain.replace(/(?<![-\u2010\u2011A-Za-zÄÖÜäöüßéèàáâçôûî])[A-Za-zÄÖÜäöüßéèàáâçôûî]{5,}(?![-\u2010\u2011A-Za-zÄÖÜäöüßéèàáâçôûî])/g, hyphenWord) : plain;
      if (next !== n.data) n.data = next;
    }
    const d = c.closest('.obj');
    if (d) d._hyph = on;
  }

  // ---- commands ----

  function wrapMenuItems() {
    const sel = selObjs();
    const cur = sel.length ? (sel[0].wrap || 'none') : null;
    return [
      ...WRAP_MODES.map(([v, n]) => ({ label: n, key: cur === v ? '✓' : '', disabled: !sel.length, run: () => setWrap(v) })),
      '-',
      { label: 'Abstand und weitere Optionen …', disabled: !sel.length, run: formatObjectDialog },
    ];
  }

  function wrapMenu(btn) {
    const r = btn.parentElement.classList.contains('split') ? btn.parentElement.getBoundingClientRect() : btn.getBoundingClientRect();
    showContextMenu(r.left, r.bottom + 1, wrapMenuItems());
  }

  function setWrap(mode) {
    const sel = selObjs();
    if (!sel.length) { status('Bitte zuerst ein Objekt auswählen.'); return; }
    if (state.editing) finishEditing();
    checkpoint();
    const objs = curPage().objects;
    for (const x of sel) { if (mode === 'none') delete x.wrap; else x.wrap = mode; }
    if (mode === 'behind' || mode === 'front') {
      const ordered = objs.filter((x) => sel.includes(x));
      for (const x of ordered) objs.splice(objs.indexOf(x), 1);
      if (mode === 'front') objs.push(...ordered); else objs.unshift(...ordered);
    }
    renderCanvas(); renderThumbs();
    status('Textumbruch: ' + WRAP_MODES.find((m) => m[0] === mode)[1] + '.');
  }

  function startLinkMode() {
    const o = selectedText();
    if (!o) { status('Bitte das Textfeld auswählen, dessen Text weiterlaufen soll.'); return; }
    if (state.editing) finishEditing();
    if (o.next && findObj(o.next)) { status('Dieses Textfeld ist schon mit einem weiteren verknüpft.'); return; }
    state.flowLink = o.id;
    document.body.classList.add('flow-linking');
    flowRibbonSync();
    status('Klicken Sie auf das Textfeld, in dem der Text weiterlaufen soll (auch auf einer anderen Seite). Esc bricht ab.');
  }

  function endLinkMode() {
    state.flowLink = null;
    document.body.classList.remove('flow-linking');
    flowRibbonSync();
  }

  function linkBoxes(src, dst) {
    if (!src || !dst || dst.type !== 'text') { status('Verknüpfen abgebrochen: Bitte auf ein Textfeld klicken.'); return; }
    const chain = flowChain(src);
    if (chain.includes(dst)) { status('Dieses Textfeld gehört schon zur selben Verknüpfung.'); return; }
    const dchain = flowChain(dst);
    if (dchain[0] !== dst) { status('Dieses Textfeld ist schon mit einem anderen verknüpft.'); return; }
    checkpoint();
    const head = chain[0];
    if (hasText(dst.html)) head.html = joinParts([head.html || '<p><br></p>', dst.html]);
    delete dst.html;
    src.next = dst.id;
    for (const b of flowChain(head)) delete b.autofit;
    renderCanvas(); renderThumbs();
    status('Textfelder verknüpft: Der Text läuft im nächsten Feld weiter.');
  }

  function unlinkText() {
    const o = selectedText();
    if (!o) { status('Bitte ein verknüpftes Textfeld auswählen.'); return; }
    if (state.editing) finishEditing();
    const chain = flowChain(o);
    if (chain.length < 2) { status('Dieses Textfeld ist nicht verknüpft.'); return; }
    checkpoint();
    const i = chain.indexOf(o);
    if (i < chain.length - 1) delete o.next; else delete chain[i - 1].next;
    renderCanvas(); renderThumbs();
    status('Verknüpfung aufgehoben: Der Text bleibt im vorherigen Feld.');
  }

  function toggleHyphen() {
    const o = selectedText();
    if (!o) { status('Bitte ein Textfeld auswählen.'); return; }
    if (state.editing) finishEditing();
    checkpoint();
    const chain = flowChain(o);
    const on = !o.hyphen;
    for (const b of chain) { if (on) b.hyphen = true; else delete b.hyphen; }
    renderCanvas(); renderThumbs();
    status(on ? 'Silbentrennung eingeschaltet.' : 'Silbentrennung ausgeschaltet.');
  }

  function flowRibbonSync() {
    const o = state.doc && selectedText();
    for (const b of $$('[data-cmd="hyphen-toggle"]')) b.classList.toggle('on', !!(o && o.hyphen));
    for (const b of $$('[data-cmd="link-text"]')) b.classList.toggle('on', !!state.flowLink);
    const sel = state.doc ? selObjs() : [];
    for (const b of $$('[data-cmd="wrap-menu"]')) b.classList.toggle('on', sel.length > 0 && WRAPS[sel[0].wrap] === 1);
  }

  function flowMenuItems() {
    const sel = selObjs();
    const one = sel.length === 1 ? sel[0] : null;
    const chained = one && isChained(one);
    return [
      '-',
      sel.length && { label: 'Textumbruch ▸', run: () => { const p = state.flowCtxPos || [200, 200]; showContextMenu(p[0], p[1], wrapMenuItems()); } },
      one && one.type === 'text' && !(one.next && findObj(one.next)) && { label: 'Textfeld verknüpfen …', run: startLinkMode },
      chained && { label: 'Verknüpfung aufheben', run: unlinkText },
    ];
  }

  // Part of the dialog "Objekt formatieren".
  function flowFormatHtml(sel) {
    const o = sel[0];
    const cur = o.wrap || 'none';
    const dist = ((o.wrapDist ?? WRAP_DIST) / 72 * 2.54).toFixed(2);
    let h = `<h3>Textumbruch</h3><div class="fmt-row"><label>Umbruch <select id="f-wrap">${WRAP_MODES.map(([v, n]) => `<option value="${v}"${v === cur ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <label>Abstand (cm) <input id="f-wrapdist" type="number" step="0.05" min="0" value="${dist}"></label></div>`;
    if (sel.length === 1 && o.type === 'text') h += `<div class="fmt-row"><label class="check"><input id="f-hyphen" type="checkbox"${o.hyphen ? ' checked' : ''}> Automatische Silbentrennung</label></div>`;
    return h;
  }

  function flowFormatApply(sel, touched) {
    const objs = curPage().objects;
    if (touched.has('f-wrap')) {
      const mode = $('#f-wrap').value;
      for (const x of sel) { if (mode === 'none') delete x.wrap; else x.wrap = mode; }
      if (mode === 'behind' || mode === 'front') {
        const ordered = objs.filter((x) => sel.includes(x));
        for (const x of ordered) objs.splice(objs.indexOf(x), 1);
        if (mode === 'front') objs.push(...ordered); else objs.unshift(...ordered);
      }
    }
    if (touched.has('f-wrapdist')) {
      const v = Math.max(0, +$('#f-wrapdist').value || 0) / 2.54 * 72;
      for (const x of sel) x.wrapDist = Math.round(v * 100) / 100;
    }
    if (touched.has('f-hyphen')) {
      const on = $('#f-hyphen').checked;
      for (const b of flowChain(sel[0])) { if (on) b.hyphen = true; else delete b.hyphen; }
    }
  }

  function initTextFlow() {
    Object.assign(commands, {
      'wrap-menu': () => wrapMenu($('.panel.active [data-cmd="wrap-menu"]') || $('[data-cmd="wrap-menu"]')),
      'link-text': () => { if (state.flowLink) { endLinkMode(); status('Verknüpfen abgebrochen.'); } else startLinkMode(); },
      'unlink-text': unlinkText,
      'hyphen-toggle': toggleHyphen,
    });
    const wrap = $('#canvas-wrap');
    // link mode: the next click picks the box the text continues in
    wrap.addEventListener('mousedown', (ev) => {
      if (!state.flowLink || ev.button !== 0) return;
      if (!ev.target.closest('#current-page')) return;
      ev.preventDefault(); ev.stopPropagation();
      const d = ev.target.closest('#current-page .obj.text');
      const src = findObj(state.flowLink);
      endLinkMode();
      if (!d || d.classList.contains('from-master')) { status('Verknüpfen abgebrochen: Bitte auf ein Textfeld klicken.'); return; }
      linkBoxes(src, findObj(d.dataset.id));
    }, true);
    wrap.addEventListener('contextmenu', (ev) => { state.flowCtxPos = [ev.clientX, ev.clientY]; }, true);
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && state.flowLink) { e.preventDefault(); e.stopPropagation(); endLinkMode(); status('Verknüpfen abgebrochen.'); }
    }, true);
  }
  // ---------- end of text flow ----------

  // ---------- text formatting (1.6) ----------
  // Schriftart dialog, Formatvorlagen (doc.styles; paragraphs carry
  // data-style, character runs data-cstyle), formatting marks on screen only,
  // plain-text paste, text files, hyperlinks (<a href>) and document
  // properties (doc.meta). Character effects live as inline CSS on spans:
  // data-tfx = "outline shadow emboss engrave", data-hscale = width in %,
  // data-pos = "sup"/"sub" (font size is then 65 % of the nominal size).

  const TF_DEFAULT_STYLES = {
    'Standard': { type: 'para', font: 'Calibri', size: 11, bold: false, italic: false, underline: false, color: '#000000', caps: '', align: 'left', lineHeight: null, spaceBefore: 0, spaceAfter: 0 },
    'Titel': { type: 'para', font: 'Cambria', size: 28, bold: true, italic: false, underline: false, color: '#1f3864', caps: '', align: 'left', lineHeight: null, spaceBefore: 0, spaceAfter: 6 },
    'Überschrift 1': { type: 'para', font: 'Calibri', size: 16, bold: true, italic: false, underline: false, color: '#2f5496', caps: '', align: 'left', lineHeight: null, spaceBefore: 12, spaceAfter: 6 },
    'Überschrift 2': { type: 'para', font: 'Calibri', size: 13, bold: true, italic: false, underline: false, color: '#2f5496', caps: '', align: 'left', lineHeight: null, spaceBefore: 10, spaceAfter: 4 },
    'Überschrift 3': { type: 'para', font: 'Calibri', size: 12, bold: true, italic: true, underline: false, color: '#1f3864', caps: '', align: 'left', lineHeight: null, spaceBefore: 8, spaceAfter: 3 },
    'Zitat': { type: 'para', font: 'Calibri', size: 11, bold: false, italic: true, underline: false, color: '#404040', caps: '', align: 'left', lineHeight: null, spaceBefore: 6, spaceAfter: 6, indentLeft: 28.35, indentRight: 28.35 },
    'Liste': { type: 'para', font: 'Calibri', size: 11, bold: false, italic: false, underline: false, color: '#000000', caps: '', align: 'left', lineHeight: null, spaceBefore: 0, spaceAfter: 3, indentLeft: 14.17 },
  };
  const TF_CHAR_KEYS = ['font', 'size', 'bold', 'italic', 'underline', 'color', 'caps'];
  const TF_PARA_KEYS = ['align', 'lineHeight', 'spaceBefore', 'spaceAfter', 'indentLeft', 'indentRight', 'indentFirst'];
  const TF_UNDERLINES = [['none', '(ohne)'], ['solid', 'Einfach'], ['double', 'Doppelt'], ['thick', 'Dick'], ['dotted', 'Gepunktet'], ['dashed', 'Gestrichelt'], ['wavy', 'Wellenlinie']];
  const TF_FX = {
    shadow: '0.06em 0.06em 0.08em rgba(0,0,0,0.45)',
    emboss: '-0.03em -0.03em 0 rgba(255,255,255,0.9), 0.035em 0.035em 0 rgba(0,0,0,0.5)',
    engrave: '0.03em 0.03em 0 rgba(255,255,255,0.9), -0.035em -0.035em 0 rgba(0,0,0,0.5)',
  };
  const TF_OUTLINE = '0.035em currentcolor';
  const TF_MENU_CMDS = ['tf-font-dialog', 'tf-link', 'tf-unlink', 'tf-paste-plain'];

  const tfClone = (x) => JSON.parse(JSON.stringify(x));
  const tfStyles = () => (state.doc && state.doc.styles) || TF_DEFAULT_STYLES;
  const tfPt = (px) => Math.round(px / PX * 100) / 100;
  const tfUnwrap = (x) => x.replaceWith(...x.childNodes);
  const tfFirstFamily = (ff) => (ff || '').split(',')[0].replace(/["']/g, '').trim();

  // Make the default styles part of the document before they are changed.
  function tfOwnStyles() {
    if (!state.doc.styles) state.doc.styles = tfClone(TF_DEFAULT_STYLES);
    return state.doc.styles;
  }

  function tfTextObj() {
    const o = state.selected && findObj(state.selected);
    return o && (o.type === 'text' || o.type === 'table') ? o : null;
  }

  function tfEditContent() { return $('#current-page .content[contenteditable="true"]'); }

  // Copy of the text selection inside the box being edited (dialogs and
  // ribbon selects take the focus, so it is kept in state.lastRange).
  function tfSavedRange() {
    const c = tfEditContent();
    if (!c) return null;
    const s = getSelection();
    if (s.rangeCount && c.contains(s.getRangeAt(0).startContainer)) return s.getRangeAt(0).cloneRange();
    return state.lastRange && c.contains(state.lastRange.startContainer) ? state.lastRange.cloneRange() : null;
  }

  function tfRestoreRange(r) {
    const c = tfEditContent();
    if (!c) return false;
    c.focus();
    if (r && c.contains(r.startContainer)) { const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
    return true;
  }

  const tfSkipText = (n) => !n.parentElement || !!n.parentElement.closest('.tab, .list-marker, .flow-sp');

  function tfFirstTextNode(root, range) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n, any = null;
    while ((n = w.nextNode())) {
      if (tfSkipText(n) || (range && !range.intersectsNode(n))) continue;
      if (n.data.trim()) return n;
      any = any || n;
    }
    return any;
  }

  // ---- Schriftart dialog ----

  // Character format at element x (inside the text root).
  function tfReadChar(x, root) {
    const cs = getComputedStyle(x);
    const v = {
      font: tfFirstFamily(cs.fontFamily), size: parseFloat(cs.fontSize) / PX, bold: (parseInt(cs.fontWeight, 10) || 400) >= 600,
      italic: cs.fontStyle === 'italic', color: toHex(cs.color, '#000000'), ul: 'none', strike: false,
      caps: cs.fontVariantCaps === 'small-caps' ? 'small' : cs.textTransform === 'uppercase' ? 'all' : '',
      pos: '', spacing: cs.letterSpacing === 'normal' ? 0 : tfPt(parseFloat(cs.letterSpacing) || 0), scale: 100, fx: [],
    };
    for (let a = x; a && root.contains(a); a = a.parentElement) {
      const ac = getComputedStyle(a);
      const lines = ac.textDecorationLine || '';
      if (v.ul === 'none' && lines.includes('underline')) {
        v.ul = ac.textDecorationStyle || 'solid';
        if (v.ul === 'solid' && a.style.textDecorationThickness) v.ul = 'thick';
      }
      if (lines.includes('line-through')) v.strike = true;
      if (!v.pos && (ac.verticalAlign === 'super' || ac.verticalAlign === 'sub')) v.pos = ac.verticalAlign;
      if (a === root) break;
    }
    const posEl = x.closest('[data-pos]');
    if (posEl && root.contains(posEl)) { v.pos = posEl.dataset.pos; v.size /= 0.65; }
    v.size = Math.round(v.size * 2) / 2;
    const sc = x.closest('[data-hscale]');
    if (sc && root.contains(sc)) v.scale = +sc.dataset.hscale || 100;
    const fx = x.closest('[data-tfx]');
    if (fx && root.contains(fx)) v.fx = fx.dataset.tfx.split(' ').filter(Boolean);
    return v;
  }

  // Inline CSS for a whole set of character values (dialog preview).
  function tfCharCss(v) {
    const lines = [v.ul !== 'none' && 'underline', v.strike && 'line-through'].filter(Boolean);
    const sh = v.fx.filter((k) => TF_FX[k]).map((k) => TF_FX[k]);
    return {
      fontFamily: `"${v.font}"`, fontWeight: v.bold ? 'bold' : 'normal', fontStyle: v.italic ? 'italic' : 'normal',
      fontSize: Math.min(v.size * (v.pos ? 0.65 : 1), 40) + 'pt', color: v.color,
      textDecorationLine: lines.join(' ') || 'none', textDecorationStyle: v.ul === 'thick' || v.ul === 'none' ? 'solid' : v.ul,
      textDecorationThickness: v.ul === 'thick' ? '0.12em' : '',
      fontVariantCaps: v.caps === 'small' ? 'small-caps' : 'normal', textTransform: v.caps === 'all' ? 'uppercase' : 'none',
      verticalAlign: v.pos || 'baseline', letterSpacing: v.spacing ? v.spacing + 'pt' : 'normal',
      textShadow: sh.join(', ') || 'none', webkitTextStroke: v.fx.includes('outline') ? TF_OUTLINE : '0px',
      webkitTextFillColor: v.fx.includes('outline') ? 'transparent' : 'currentcolor',
      display: v.scale !== 100 ? 'inline-block' : '', transform: v.scale !== 100 ? `scaleX(${v.scale / 100})` : '', transformOrigin: '0 50%',
    };
  }

  // Decorations cannot be switched off below the element that draws them:
  // move the underline/strike of e's ancestors down to their children first.
  function tfOwnDeco(x) {
    const out = new Set();
    const l = x.style.textDecorationLine;
    if (l && l !== 'none') l.split(/\s+/).forEach((t) => out.add(t));
    else if (!l) {
      if (/^(U|INS)$/.test(x.tagName)) out.add('underline');
      if (/^(S|STRIKE|DEL)$/.test(x.tagName)) out.add('line-through');
    }
    out.delete('none');
    return out;
  }

  function tfPushDeco(e, root) {
    const chain = [];
    for (let a = e.parentElement; a && a !== root && root.contains(a); a = a.parentElement) chain.unshift(a);
    for (const a of chain) {
      const lines = tfOwnDeco(a);
      if (!lines.size) continue;
      const st = a.style.textDecorationStyle, th = a.style.textDecorationThickness;
      a.style.textDecoration = '';
      if (/^(U|INS|S|STRIKE|DEL)$/.test(a.tagName)) a.style.textDecorationLine = 'none';
      for (const ch of [...a.childNodes]) {
        let t = ch;
        if (ch.nodeType === 3) { if (!ch.data.length) continue; t = el('span'); ch.replaceWith(t); t.appendChild(ch); } else if (ch.nodeType !== 1) continue;
        const all = new Set([...lines, ...tfOwnDeco(t)]);
        t.style.textDecorationLine = [...all].join(' ');
        if (st && !t.style.textDecorationStyle) t.style.textDecorationStyle = st;
        if (th && !t.style.textDecorationThickness) t.style.textDecorationThickness = th;
      }
    }
  }

  // Set prop on e; a neutral value is only written when an ancestor needs overriding.
  function tfSetNeutral(e, prop, val, neutral) {
    e.style[prop] = '';
    if (val !== neutral || getComputedStyle(e)[prop] !== neutral) e.style[prop] = val;
  }

  function tfSetScale(e, s) {
    const reset = (x) => { x.removeAttribute('data-hscale'); for (const p of ['display', 'transform', 'transformOrigin', 'marginRight', 'textIndent']) x.style[p] = ''; };
    for (const x of $$('[data-hscale]', e)) reset(x);
    reset(e);
    if (!s || s === 100) return;
    e.dataset.hscale = s;
    e.style.display = 'inline-block';
    e.style.textIndent = '0';
    const w = e.offsetWidth, fs = parseFloat(getComputedStyle(e).fontSize) || 16;
    e.style.transform = `scaleX(${s / 100})`;
    e.style.transformOrigin = '0 50%';
    if (w) e.style.marginRight = ((s / 100 - 1) * w / fs).toFixed(3) + 'em';
  }

  // Apply the changed groups of v to element e (from styleTextRange).
  function tfApplyChar(e, root, v, changed) {
    const kids = $$('*', e).filter((x) => !x.closest('.list-marker'));
    const clear = (...props) => { for (const x of kids) for (const p of props) x.style[p] = ''; };
    if (changed.has('font')) { clear('fontFamily'); e.style.fontFamily = `"${v.font}"`; }
    if (changed.has('style')) {
      for (const x of kids) if (/^(B|STRONG|I|EM)$/.test(x.tagName) && x.isConnected) tfUnwrap(x);
      clear('fontWeight', 'fontStyle');
      e.style.fontWeight = v.bold ? 'bold' : 'normal';
      e.style.fontStyle = v.italic ? 'italic' : 'normal';
    }
    if (changed.has('size') || changed.has('pos')) {
      clear('fontSize', 'verticalAlign');
      for (const x of $$('[data-pos]', e)) x.removeAttribute('data-pos');
      e.style.fontSize = +(v.size * (v.pos ? 0.65 : 1)).toFixed(2) + 'pt';
      if (v.pos) { e.dataset.pos = v.pos; e.style.verticalAlign = v.pos; } else { e.removeAttribute('data-pos'); tfSetNeutral(e, 'verticalAlign', 'baseline', 'baseline'); }
    }
    if (changed.has('color')) { clear('color'); e.style.color = v.color; }
    if (changed.has('deco')) {
      tfPushDeco(e, root);
      for (const x of $$('*', e)) { if (!x.isConnected) continue; x.style.textDecoration = ''; if (/^(U|INS|S|STRIKE|DEL)$/.test(x.tagName)) tfUnwrap(x); }
      e.style.textDecoration = '';
      const lines = [v.ul !== 'none' && 'underline', v.strike && 'line-through'].filter(Boolean);
      if (lines.length) {
        e.style.textDecorationLine = lines.join(' ');
        if (v.ul !== 'none' && v.ul !== 'solid') e.style.textDecorationStyle = v.ul === 'thick' ? 'solid' : v.ul;
        if (v.ul === 'thick') e.style.textDecorationThickness = '0.12em';
      } else if (/^(U|INS|S|STRIKE|DEL)$/.test(e.tagName)) e.style.textDecorationLine = 'none';
    }
    if (changed.has('caps')) {
      clear('fontVariantCaps', 'textTransform');
      tfSetNeutral(e, 'fontVariantCaps', v.caps === 'small' ? 'small-caps' : 'normal', 'normal');
      tfSetNeutral(e, 'textTransform', v.caps === 'all' ? 'uppercase' : 'none', 'none');
    }
    if (changed.has('spacing')) { clear('letterSpacing'); tfSetNeutral(e, 'letterSpacing', v.spacing ? v.spacing + 'pt' : 'normal', 'normal'); }
    if (changed.has('fx')) {
      for (const x of $$('[data-tfx]', e)) { x.removeAttribute('data-tfx'); x.style.textShadow = ''; x.style.webkitTextStroke = ''; x.style.webkitTextFillColor = ''; }
      e.removeAttribute('data-tfx'); e.style.textShadow = ''; e.style.webkitTextStroke = ''; e.style.webkitTextFillColor = '';
      const anc = e.parentElement && e.parentElement.closest('[data-tfx]');
      const ancOn = anc && root.contains(anc) && anc.dataset.tfx;
      if (v.fx.length || ancOn) {
        e.dataset.tfx = v.fx.join(' ');
        e.style.textShadow = v.fx.filter((k) => TF_FX[k]).map((k) => TF_FX[k]).join(', ') || 'none';
        const ol = v.fx.includes('outline');
        e.style.webkitTextStroke = ol ? TF_OUTLINE : '0px';
        e.style.webkitTextFillColor = ol ? 'transparent' : 'currentcolor';
      }
    }
    if (changed.has('scale')) tfSetScale(e, v.scale);
  }

  function tfFontOptions(cur) {
    const fam = $('#font-family');
    let html = fam ? fam.innerHTML : '';
    if (cur && !(fam && [...fam.options].some((o) => o.value === cur))) html = `<option>${escHtml(cur)}</option>` + html;
    return html;
  }

  async function tfFontDialog() {
    const o = tfTextObj();
    if (!o) { status('Bitte zuerst Text markieren oder ein Textfeld auswählen.'); return; }
    const editing = state.editing === o.id;
    let range = editing ? tfSavedRange() : null;
    if (editing) {
      if (!range) { status('Bitte zuerst Text markieren.'); return; }
      if (range.collapsed) { // the word at the caret
        tfRestoreRange(range);
        const s = getSelection();
        s.modify('move', 'backward', 'word'); s.modify('extend', 'forward', 'word');
        if (s.rangeCount) range = s.getRangeAt(0).cloneRange();
        if (range.collapsed) { status('Bitte zuerst Text markieren.'); return; }
      }
    }
    const root = editing ? tfEditContent() : $('.content', objEl(o.id));
    if (!root) return;
    const tn = tfFirstTextNode(root, range);
    const cur = tfReadChar(tn ? tn.parentElement : root, root);
    const sample = ((range ? range.toString() : root.textContent) || '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'AaBbYyZz';
    const sizes = SIZES.map((s) => `<option value="${s}">`).join('');
    const chk = (id, label, on, title) => `<label class="check"${title ? ` title="${title}"` : ''}><input type="checkbox" id="${id}"${on ? ' checked' : ''}> ${label}</label>`;
    const body = `<div class="fmt tf-font">
      <div class="fmt-row"><label>Schriftart <select id="tf-f-font">${tfFontOptions(cur.font)}</select></label></div>
      <div class="fmt-row">
        <label>Schriftschnitt <select id="tf-f-style"><option value="0">Standard</option><option value="2">Kursiv</option><option value="1">Fett</option><option value="3">Fett Kursiv</option></select></label>
        <label>Größe <input id="tf-f-size" type="number" min="1" max="999" step="0.5" list="tf-f-sizes"><datalist id="tf-f-sizes">${sizes}</datalist></label>
      </div>
      <div class="fmt-row">
        <label>Farbe <input id="tf-f-color" type="color"></label>
        <label>Unterstreichung <select id="tf-f-ul">${TF_UNDERLINES.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label>
      </div>
      <h3>Effekte</h3>
      <div class="fmt-row radios">
        ${chk('tf-f-strike', 'Durchgestrichen', cur.strike)}${chk('tf-f-sup', 'Hochgestellt', cur.pos === 'super')}${chk('tf-f-sub', 'Tiefgestellt', cur.pos === 'sub')}
        ${chk('tf-f-small', 'Kapitälchen', cur.caps === 'small')}${chk('tf-f-all', 'Großbuchstaben', cur.caps === 'all')}
        ${chk('tf-f-outline', 'Kontur', cur.fx.includes('outline'), 'Hohle Buchstaben mit Umriss')}${chk('tf-f-shadow', 'Schatten', cur.fx.includes('shadow'))}
        ${chk('tf-f-emboss', 'Relief', cur.fx.includes('emboss'), 'Erhaben wirkende Schrift')}${chk('tf-f-engrave', 'Gravur', cur.fx.includes('engrave'), 'Eingeprägt wirkende Schrift')}
      </div>
      <h3>Zeichenabstand</h3>
      <div class="fmt-row">
        <label>Skalierung (%) <input id="tf-f-scale" type="number" min="10" max="600" step="1"></label>
        <label>Abstand (pt) <input id="tf-f-spacing" type="number" min="-20" max="100" step="0.1"></label>
      </div>
      <div class="tf-preview"><span class="tf-pv-before">Vorschau </span><span id="tf-f-pv"></span></div>
      <div class="hint">Gilt für den markierten Text${editing ? '' : ' des ganzen Textfelds'}. Skalierter Text wird nicht umbrochen.</div>
    </div>`;
    const read = () => {
      const st = +$('#tf-f-style').value;
      const fx = ['outline', 'shadow', 'emboss', 'engrave'].filter((k) => $('#tf-f-' + k).checked);
      return {
        font: $('#tf-f-font').value || cur.font, size: Math.max(1, +$('#tf-f-size').value || cur.size), bold: !!(st & 1), italic: !!(st & 2),
        color: $('#tf-f-color').value, ul: $('#tf-f-ul').value, strike: $('#tf-f-strike').checked,
        caps: $('#tf-f-small').checked ? 'small' : $('#tf-f-all').checked ? 'all' : '',
        pos: $('#tf-f-sup').checked ? 'super' : $('#tf-f-sub').checked ? 'sub' : '',
        spacing: +$('#tf-f-spacing').value || 0, scale: Math.max(10, Math.min(600, +$('#tf-f-scale').value || 100)), fx,
      };
    };
    const r = await dialog('Schriftart', body, ['OK', 'Abbrechen'], (b) => {
      $('#tf-f-font').value = cur.font;
      $('#tf-f-style').value = String((cur.bold ? 1 : 0) + (cur.italic ? 2 : 0));
      $('#tf-f-size').value = cur.size;
      $('#tf-f-color').value = cur.color;
      $('#tf-f-ul').value = TF_UNDERLINES.some(([k]) => k === cur.ul) ? cur.ul : 'solid';
      $('#tf-f-scale').value = cur.scale;
      $('#tf-f-spacing').value = cur.spacing;
      $('#tf-f-pv').textContent = sample;
      const pairs = [['tf-f-sup', 'tf-f-sub'], ['tf-f-small', 'tf-f-all'], ['tf-f-emboss', 'tf-f-engrave']];
      const upd = (ev) => {
        const t = ev && ev.target;
        if (t && t.checked) for (const [a, c] of pairs) { if (t.id === a) $('#' + c).checked = false; if (t.id === c) $('#' + a).checked = false; }
        Object.assign($('#tf-f-pv').style, tfCharCss(read()));
      };
      b.addEventListener('change', upd); b.addEventListener('input', upd); upd();
    });
    if (r !== 0) { if (editing) tfRestoreRange(range); return; }
    const v = read();
    const changed = new Set();
    if (v.font !== cur.font) changed.add('font');
    if (v.bold !== cur.bold || v.italic !== cur.italic) changed.add('style');
    if (Math.abs(v.size - cur.size) > 0.01) changed.add('size');
    if (v.pos !== cur.pos) changed.add('pos');
    if (v.color !== cur.color) changed.add('color');
    if (v.ul !== cur.ul || v.strike !== cur.strike) changed.add('deco');
    if (v.caps !== cur.caps) changed.add('caps');
    if (Math.abs(v.spacing - cur.spacing) > 0.01) changed.add('spacing');
    if (v.scale !== cur.scale) changed.add('scale');
    if (v.fx.join(' ') !== cur.fx.join(' ')) changed.add('fx');
    if (editing) tfRestoreRange(range);
    if (!changed.size) return;
    withText((c) => {
      const s = getSelection();
      if (!s.rangeCount) return;
      const touched = styleTextRange(c, s.getRangeAt(0), (e) => tfApplyChar(e, c, v, changed));
      if (state.editing && touched.length) {
        const nr = document.createRange();
        nr.setStartBefore(touched[0]); nr.setEndAfter(touched[touched.length - 1]);
        s.removeAllRanges(); s.addRange(nr);
      }
    });
    if (changed.has('font')) collectFonts();
    updateRibbonState();
  }

  // ---- Formatvorlagen ----

  const TF_CHAR_CSS = { font: ['fontFamily'], size: ['fontSize'], bold: ['fontWeight'], italic: ['fontStyle'], underline: ['textDecoration'], color: ['color'], caps: ['fontVariantCaps', 'textTransform'] };

  function tfCharStyleCss(s, k) {
    switch (k) {
      case 'font': return { fontFamily: s.font ? `"${s.font}"` : '' };
      case 'size': return { fontSize: s.size ? s.size + 'pt' : '' };
      case 'bold': return { fontWeight: s.bold ? 'bold' : '' };
      case 'italic': return { fontStyle: s.italic ? 'italic' : '' };
      case 'underline': return { textDecoration: s.underline ? 'underline' : '' };
      case 'color': return { color: s.color || '' };
      case 'caps': return { fontVariantCaps: s.caps === 'small' ? 'small-caps' : '', textTransform: s.caps === 'all' ? 'uppercase' : '' };
      default: return {};
    }
  }

  // Character keys of style s on element x; descendants lose their own value
  // of those keys (except character-styled runs, list markers and links' colour).
  function tfStyleChars(x, s, keys, isPara) {
    const kids = $$('*', x).filter((k) => !k.closest('.list-marker') && !(isPara && k.closest('[data-cstyle]')));
    for (const k of keys) {
      if (!TF_CHAR_CSS[k]) continue;
      for (const d of kids) {
        if (!d.isConnected && d.ownerDocument === document) continue;
        if (k === 'color' && d.closest('a')) continue;
        if (k === 'size' && d.closest('[data-pos], .dropcap')) continue;
        if ((k === 'bold' && /^(B|STRONG)$/.test(d.tagName)) || (k === 'italic' && /^(I|EM)$/.test(d.tagName)) || (k === 'underline' && d.tagName === 'U')) { if (d.parentNode) tfUnwrap(d); continue; }
        for (const p of TF_CHAR_CSS[k]) d.style[p] = '';
      }
      Object.assign(x.style, tfCharStyleCss(s, k));
    }
  }

  function tfApplyParaStyle(p, s, name, keys) {
    keys = keys || TF_CHAR_KEYS.concat(TF_PARA_KEYS);
    p.dataset.style = name;
    tfStyleChars(p, s, keys.filter((k) => TF_CHAR_KEYS.includes(k)), true);
    const list = !!p.querySelector('.list-marker');
    const has = (k) => keys.includes(k) && (k in s);
    if (has('align')) p.style.textAlign = s.align && s.align !== 'left' ? s.align : '';
    if (has('lineHeight')) p.style.lineHeight = s.lineHeight ? String(s.lineHeight) : '';
    if (has('spaceBefore')) p.style.paddingTop = s.spaceBefore ? s.spaceBefore + 'pt' : '';
    if (has('spaceAfter')) p.style.marginBottom = s.spaceAfter ? s.spaceAfter + 'pt' : '';
    if (!list) {
      if (has('indentLeft')) p.style.marginLeft = s.indentLeft ? s.indentLeft + 'pt' : '';
      if (has('indentFirst')) p.style.textIndent = s.indentFirst ? s.indentFirst + 'pt' : '';
    }
    if (has('indentRight')) p.style.marginRight = s.indentRight ? s.indentRight + 'pt' : '';
  }

  function tfApplyCharStyle(e, s, name, keys) {
    e.dataset.cstyle = name;
    tfStyleChars(e, s, (keys || TF_CHAR_KEYS).filter((k) => TF_CHAR_KEYS.includes(k)), false);
  }

  // Paragraph (and character style run) at the caret, or the box's first paragraph.
  function tfCurrentPara() {
    const o = tfTextObj();
    if (!o) return null;
    const d = objEl(o.id);
    if (!d) return null;
    let n = null;
    if (state.editing === o.id) {
      const s = getSelection();
      if (s.rangeCount && d.contains(s.anchorNode)) n = s.anchorNode;
      else if (state.lastRange && d.contains(state.lastRange.startContainer)) n = state.lastRange.startContainer;
    }
    if (!n) n = $('.content p, .content li', d);
    if (!n) return null;
    if (n.nodeType === 3) n = n.parentElement;
    const p = n.closest('p, li');
    return p && d.contains(p) ? { o, p, node: n } : null;
  }

  function tfFillStyleSelect(sel) {
    const names = Object.keys(tfStyles());
    const sig = names.join('\u0001');
    if (sel.dataset.sig === sig) return;
    sel.dataset.sig = sig;
    const st = tfStyles();
    sel.innerHTML = '<option value="">Formatvorlage …</option>' +
      `<optgroup label="Formatvorlagen">${names.map((n) => `<option value="${escHtml(n)}">${escHtml(n)}${st[n].type === 'char' ? ' (Zeichen)' : ''}</option>`).join('')}</optgroup>` +
      '<optgroup label="Verwalten"><option data-act="new">Neue Formatvorlage aus Markierung …</option><option data-act="edit">Formatvorlage ändern …</option>' +
      '<option data-act="del">Formatvorlage löschen …</option><option data-act="import">Formatvorlagen importieren …</option></optgroup>';
  }

  function tfSync() {
    const sel = $('#tf-style');
    if (!sel || !state.doc) return;
    tfFillStyleSelect(sel);
    const cp = tfCurrentPara();
    let name = '';
    if (cp) {
      const cs = cp.node.closest('[data-cstyle]');
      name = cs && cp.p.contains(cs) ? cs.dataset.cstyle : (cp.p.dataset.style || '');
    }
    sel.value = name && tfStyles()[name] ? name : '';
    sel.title = 'Formatvorlage' + (name ? ': ' + name : '') + ' – auswählen, um sie auf den markierten Absatz anzuwenden';
    const mb = $('[data-cmd="tf-marks"]');
    if (mb) mb.classList.toggle('on', !!state.tfMarks);
  }

  function tfApplyStyle(name) {
    const s = tfStyles()[name];
    const o = tfTextObj();
    if (!s) return;
    if (!o) { status('Bitte zuerst Text markieren oder ein Textfeld auswählen.'); return; }
    if (state.editing) tfRestoreRange(tfSavedRange());
    if (s.type === 'char' && state.editing === o.id && getSelection().isCollapsed) { status('Bitte zuerst den Text markieren, der die Zeichenformatvorlage bekommen soll.'); return; }
    withText((c) => {
      if (s.type === 'char') {
        const sel = getSelection();
        if (sel.rangeCount) styleTextRange(c, sel.getRangeAt(0), (e) => tfApplyCharStyle(e, s, name));
      } else {
        for (const p of selectedParas(c)) tfApplyParaStyle(p, s, name);
      }
    });
    collectFonts();
    updateRibbonState();
    status(`Formatvorlage „${name}“ angewendet.`);
  }

  // Current values of a paragraph as a style (for "Neue Formatvorlage aus Markierung").
  function tfReadStyle(p, x) {
    const cs = getComputedStyle(x), pcs = getComputedStyle(p);
    const ch = tfReadChar(x, p);
    const align = pcs.textAlign === 'start' || pcs.textAlign === '-webkit-auto' ? 'left' : pcs.textAlign;
    const lh = p.style.lineHeight && /^[0-9.]+$/.test(p.style.lineHeight) ? +p.style.lineHeight : null;
    return {
      type: 'para', font: tfFirstFamily(cs.fontFamily), size: ch.size, bold: ch.bold, italic: ch.italic, underline: ch.ul !== 'none',
      color: ch.color, caps: ch.caps, align: ['left', 'center', 'right', 'justify'].includes(align) ? align : 'left', lineHeight: lh,
      spaceBefore: tfPt(parseFloat(pcs.paddingTop) || 0), spaceAfter: tfPt(parseFloat(pcs.marginBottom) || 0),
      indentLeft: tfPt(parseFloat(pcs.marginLeft) || 0), indentRight: tfPt(parseFloat(pcs.marginRight) || 0), indentFirst: tfPt(parseFloat(pcs.textIndent) || 0),
    };
  }

  const tfCm = (pt) => Math.round((pt || 0) / 72 * 2.54 * 100) / 100;

  function tfStyleFields(s) {
    const num = (id, label, val, step) => `<label>${label} <input id="${id}" type="number" step="${step}" value="${val}"></label>`;
    return `
      <h3>Zeichen</h3>
      <div class="fmt-row"><label>Schriftart <select id="tf-s-font">${tfFontOptions(s.font)}</select></label></div>
      <div class="fmt-row">${num('tf-s-size', 'Größe (pt)', s.size || 11, '0.5')}<label>Farbe <input id="tf-s-color" type="color" value="${toHex(s.color, '#000000')}"></label></div>
      <div class="fmt-row radios">
        <label class="check"><input type="checkbox" id="tf-s-bold"${s.bold ? ' checked' : ''}> Fett</label>
        <label class="check"><input type="checkbox" id="tf-s-italic"${s.italic ? ' checked' : ''}> Kursiv</label>
        <label class="check"><input type="checkbox" id="tf-s-ul"${s.underline ? ' checked' : ''}> Unterstrichen</label>
        <label>Schreibweise <select id="tf-s-caps" style="width:130px"><option value="">normal</option><option value="small">Kapitälchen</option><option value="all">Großbuchstaben</option></select></label>
      </div>
      <div class="tf-para-fields">
      <h3>Absatz</h3>
      <div class="fmt-row"><label>Ausrichtung <select id="tf-s-align"><option value="left">Links</option><option value="center">Zentriert</option><option value="right">Rechts</option><option value="justify">Blocksatz</option></select></label></div>
      <div class="fmt-row"><label>Zeilenabstand <select id="tf-s-lh"><option value="">Standard</option><option value="1">1,0</option><option value="1.15">1,15</option><option value="1.5">1,5</option><option value="2">2,0</option><option value="2.5">2,5</option><option value="3">3,0</option></select></label></div>
      <div class="fmt-row">${num('tf-s-before', 'Abstand vor (pt)', s.spaceBefore || 0, '1')}${num('tf-s-after', 'Abstand nach (pt)', s.spaceAfter || 0, '1')}</div>
      <div class="fmt-row">${num('tf-s-il', 'Einzug links (cm)', tfCm(s.indentLeft), '0.1')}${num('tf-s-ir', 'rechts (cm)', tfCm(s.indentRight), '0.1')}</div>
      <div class="fmt-row">${num('tf-s-if', 'Erste Zeile (cm)', tfCm(s.indentFirst), '0.1')}<span style="flex:1"></span></div>
      </div>`;
  }

  function tfStyleFieldsInit(s) {
    $('#tf-s-font').value = s.font || 'Calibri';
    $('#tf-s-caps').value = s.caps || '';
    $('#tf-s-align').value = s.align || 'left';
    const lh = $('#tf-s-lh');
    const lv = s.lineHeight ? String(s.lineHeight) : '';
    if (lv && ![...lh.options].some((op) => op.value === lv)) lh.add(new Option(lv.replace('.', ','), lv));
    lh.value = lv;
    const pf = $('.tf-para-fields');
    if (pf) pf.hidden = s.type === 'char';
  }

  function tfStyleFieldsRead(type) {
    const cmPt = (id) => Math.round((+$(id).value || 0) / 2.54 * 72 * 100) / 100;
    const s = {
      type, font: $('#tf-s-font').value, size: Math.max(1, +$('#tf-s-size').value || 11), bold: $('#tf-s-bold').checked, italic: $('#tf-s-italic').checked,
      underline: $('#tf-s-ul').checked, color: $('#tf-s-color').value, caps: $('#tf-s-caps').value,
    };
    if (type !== 'char') {
      Object.assign(s, {
        align: $('#tf-s-align').value, lineHeight: $('#tf-s-lh').value ? +$('#tf-s-lh').value : null,
        spaceBefore: +$('#tf-s-before').value || 0, spaceAfter: +$('#tf-s-after').value || 0,
        indentLeft: cmPt('#tf-s-il'), indentRight: cmPt('#tf-s-ir'), indentFirst: cmPt('#tf-s-if'),
      });
    }
    return s;
  }

  // Run fn(root) for the content of every text box and table cell; fn
  // returns true when it changed something.
  function tfEachText(fn) {
    let n = 0;
    const doHtml = (html) => { const t = parseHtml(html); if (fn(t.content)) { n++; return t.innerHTML; } return html; };
    for (const pg of new Set(allPages().concat(state.doc.masters || []))) {
      for (const o of pg.objects || []) {
        if (o.type === 'text' && o.html) o.html = doHtml(o.html);
        else if (o.type === 'table' && Array.isArray(o.cells)) for (const row of o.cells) for (const c of row || []) if (c && c.html) c.html = doHtml(c.html);
      }
    }
    return n;
  }

  // Re-apply (changed parts of) a style everywhere it is used; also renames.
  function tfRestyleDoc(oldName, newName, s, keys) {
    return tfEachText((root) => {
      let ch = false;
      for (const p of root.querySelectorAll('[data-style]')) if (p.dataset.style === oldName) { tfApplyParaStyle(p, s, newName, keys); ch = true; }
      for (const x of root.querySelectorAll('[data-cstyle]')) if (x.dataset.cstyle === oldName) { tfApplyCharStyle(x, s, newName, keys); ch = true; }
      return ch;
    });
  }

  async function tfNewStyle() {
    const cp = tfCurrentPara();
    if (!cp) { status('Bitte zuerst in einen Absatz klicken oder ein Textfeld auswählen.'); return; }
    const range = tfSavedRange();
    const tn = tfFirstTextNode(cp.p, range && range.intersectsNode(cp.p) ? range : null);
    const base = tfReadStyle(cp.p, tn ? tn.parentElement : cp.p);
    const styles = tfStyles();
    let n = 1;
    while (styles['Formatvorlage ' + n]) n++;
    let type = 'para';
    const r = await dialog('Neue Formatvorlage aus Markierung', `<div class="fmt tf-style-dlg">
      <div class="fmt-row"><label>Name <input id="tf-s-name" type="text" value="Formatvorlage ${n}"></label></div>
      <div class="fmt-row"><label>Art <select id="tf-s-type"><option value="para">Absatz</option><option value="char">Zeichen</option></select></label></div>
      ${tfStyleFields(base)}
      <div class="hint">Absatzformatvorlagen gelten für ganze Absätze, Zeichenformatvorlagen nur für den markierten Text.</div></div>`, ['OK', 'Abbrechen'], () => {
      tfStyleFieldsInit(base);
      $('#tf-s-type').addEventListener('change', (e) => { type = e.target.value; $('.tf-para-fields').hidden = type === 'char'; });
    });
    if (r !== 0) { tfRestoreRange(range); return; }
    const name = $('#tf-s-name').value.trim();
    if (!name) { status('Bitte einen Namen eingeben.'); return; }
    if (styles[name]) { status(`Die Formatvorlage „${name}“ gibt es schon. Zum Ändern „Formatvorlage ändern …“ verwenden.`); return; }
    const s = tfStyleFieldsRead(type);
    checkpoint();
    tfOwnStyles()[name] = s;
    tfRestoreRange(range);
    tfApplyStyle(name);
    status(`Formatvorlage „${name}“ angelegt.`);
  }

  function tfStylePickHtml(id, cur) {
    return `<select id="${id}">${Object.keys(tfStyles()).map((n) => `<option value="${escHtml(n)}"${n === cur ? ' selected' : ''}>${escHtml(n)}</option>`).join('')}</select>`;
  }

  async function tfEditStyle() {
    if (state.editing) finishEditing();
    const cp = tfCurrentPara();
    const names = Object.keys(tfStyles());
    if (!names.length) { status('Es gibt keine Formatvorlagen.'); return; }
    let cur = (cp && cp.p.dataset.style && tfStyles()[cp.p.dataset.style]) ? cp.p.dataset.style : names[0];
    const r = await dialog('Formatvorlage ändern', `<div class="fmt tf-style-dlg">
      <div class="fmt-row"><label>Formatvorlage ${tfStylePickHtml('tf-s-pick', cur)}</label></div>
      <div class="fmt-row"><label>Name <input id="tf-s-name" type="text"></label></div>
      <div id="tf-s-fields"></div>
      <div class="hint">Alle Absätze und Textstellen mit dieser Formatvorlage werden angepasst.</div></div>`, ['OK', 'Abbrechen'], () => {
      const load = () => {
        cur = $('#tf-s-pick').value;
        const s = tfStyles()[cur];
        $('#tf-s-name').value = cur;
        $('#tf-s-fields').innerHTML = tfStyleFields(s);
        tfStyleFieldsInit(s);
      };
      $('#tf-s-pick').addEventListener('change', load);
      load();
    });
    if (r !== 0) return;
    const old = tfStyles()[cur];
    const s = tfStyleFieldsRead(old.type || 'para');
    const name = $('#tf-s-name').value.trim() || cur;
    if (name !== cur && tfStyles()[name]) { status(`Die Formatvorlage „${name}“ gibt es schon.`); return; }
    const keys = TF_CHAR_KEYS.concat(TF_PARA_KEYS).filter((k) => JSON.stringify(old[k] === undefined ? null : old[k]) !== JSON.stringify(s[k] === undefined ? null : s[k]));
    if (!keys.length && name === cur) return;
    checkpoint();
    const styles = tfOwnStyles();
    const out = {};
    for (const [k, v] of Object.entries(styles)) { if (k === cur) out[name] = s; else out[k] = v; }
    state.doc.styles = out;
    const n = tfRestyleDoc(cur, name, s, keys);
    renderCanvas(); renderThumbs(); collectFonts();
    status(`Formatvorlage „${name}“ geändert` + (n ? ` (${n} Textfeld${n === 1 ? '' : 'er'} angepasst).` : '.'));
  }

  async function tfDeleteStyle() {
    if (state.editing) finishEditing();
    const names = Object.keys(tfStyles());
    if (!names.length) { status('Es gibt keine Formatvorlagen.'); return; }
    const cp = tfCurrentPara();
    const cur = cp && cp.p.dataset.style && tfStyles()[cp.p.dataset.style] ? cp.p.dataset.style : names[0];
    const r = await dialog('Formatvorlage löschen', `<label>Formatvorlage ${tfStylePickHtml('tf-s-pick', cur)}</label>
      <div class="hint">Der Text behält sein Aussehen, verliert aber die Zuordnung zur Formatvorlage.</div>`, ['Löschen', 'Abbrechen']);
    if (r !== 0) return;
    const name = $('#tf-s-pick').value;
    checkpoint();
    delete tfOwnStyles()[name];
    tfEachText((root) => {
      let ch = false;
      for (const p of root.querySelectorAll('[data-style]')) if (p.dataset.style === name) { p.removeAttribute('data-style'); ch = true; }
      for (const x of root.querySelectorAll('[data-cstyle]')) if (x.dataset.cstyle === name) { x.removeAttribute('data-cstyle'); ch = true; }
      return ch;
    });
    renderCanvas(); renderThumbs();
    status(`Formatvorlage „${name}“ gelöscht.`);
  }

  function tfPickFile(accept) {
    return new Promise((resolve) => {
      let inp = $('#tf-file-input');
      if (!inp) { inp = el('input', null, document.body); inp.type = 'file'; inp.id = 'tf-file-input'; inp.hidden = true; }
      inp.accept = accept;
      inp.value = '';
      inp.onchange = () => { const f = inp.files[0]; inp.value = ''; resolve(f || null); };
      inp.click();
    });
  }

  async function tfImportStyles() {
    const f = await tfPickFile('.pbe,.json');
    if (!f) return;
    let data;
    try { data = JSON.parse(await f.text()); } catch (e) { status('Die Datei konnte nicht gelesen werden.'); return; }
    const src = data && !Array.isArray(data) ? data.styles : null;
    const list = src && typeof src === 'object' ? Object.entries(src).filter(([n, s]) => n && s && typeof s === 'object') : [];
    if (!list.length) { status(`„${f.name}“ enthält keine Formatvorlagen.`); return; }
    if (state.editing) finishEditing();
    checkpoint();
    const styles = tfOwnStyles();
    let changedDoc = 0;
    for (const [n, s0] of list) {
      const s = tfClone(s0);
      if (s.type !== 'char') s.type = 'para';
      const old = styles[n];
      styles[n] = s;
      if (old) changedDoc += tfRestyleDoc(n, n, s);
    }
    if (changedDoc) { renderCanvas(); renderThumbs(); } else updateRibbonState();
    collectFonts();
    status(`${list.length} Formatvorlage${list.length === 1 ? '' : 'n'} aus „${f.name}“ importiert.`);
  }

  function tfStyleAction(act) {
    if (act === 'new') tfNewStyle();
    else if (act === 'edit') tfEditStyle();
    else if (act === 'del') tfDeleteStyle();
    else if (act === 'import') tfImportStyles();
  }

  // ---- formatting marks (screen only) ----
  // Drawn into an overlay inside each text box; the stored text never changes.

  let tfMarksTimer = 0;
  function tfMarksSchedule() {
    if (!state.tfMarks) return;
    clearTimeout(tfMarksTimer);
    tfMarksTimer = setTimeout(tfDrawMarks, 60);
  }

  function tfDrawMarks() {
    const page = $('#current-page');
    if (!page) return;
    for (const old of $$('.tf-marks', page)) old.remove();
    if (!state.tfMarks) return;
    const z = state.zoom || 1;
    let budget = 30000;
    for (const d of $$('.obj', page)) {
      const o = findObj(d.dataset.id);
      if (!o || (o.type !== 'text' && o.type !== 'table') || objAngle(o) || d.classList.contains('wordart-svg')) continue;
      const base = d.getBoundingClientRect();
      const out = [];
      const mark = (cls, ch, x, y, h) => {
        if (!h) return;
        out.push(`<i class="${cls}" style="left:${((x - base.left) / z).toFixed(1)}px;top:${((y - base.top) / z).toFixed(1)}px;height:${(h / z).toFixed(1)}px;line-height:${(h / z).toFixed(1)}px;font-size:${(h / z * 0.7).toFixed(1)}px">${ch}</i>`);
      };
      const r = document.createRange();
      for (const c of $$('.content', d)) {
        const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
        let n;
        while ((n = w.nextNode()) && budget > 0) {
          if (!n.parentElement || n.parentElement.closest('.flow-sp, .list-marker, .field, .tab')) continue;
          const re = /[  ]/g;
          let m;
          while ((m = re.exec(n.data)) && budget > 0) {
            r.setStart(n, m.index); r.setEnd(n, m.index + 1);
            const rc = r.getClientRects()[0];
            if (rc) { const nb = m[0] !== ' '; mark(nb ? 'sp nb' : 'sp', nb ? '°' : '·', rc.left + rc.width / 2, rc.top, rc.height); budget--; }
          }
        }
        for (const t of $$('.tab', c)) {
          const rc = t.getBoundingClientRect();
          if (rc.height) mark('tb', '→', rc.left + Math.max(rc.width, 8) / 2, rc.top, rc.height);
        }
        for (const p of $$('p, li', c)) {
          if (p.hasAttribute('data-split') || p.closest('.flow-sp')) continue;
          let rc = null;
          const tw = document.createTreeWalker(p, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
          let last = null, x;
          while ((x = tw.nextNode())) {
            if (x.nodeType === 3 ? (x.data.length && !tfSkipText(x)) : x.tagName === 'BR' || x.tagName === 'IMG' || x.classList.contains('field')) last = x;
          }
          if (last && last.nodeType === 3) { r.setStart(last, last.data.length - 1); r.setEnd(last, last.data.length); const l = r.getClientRects(); rc = l[l.length - 1]; if (rc) rc = { left: rc.right, top: rc.top, height: rc.height }; } else if (last) {
            const b = last.getBoundingClientRect();
            if (b.height) rc = { left: last.tagName === 'BR' ? b.left : b.right, top: b.top, height: b.height };
          }
          if (!rc) { const b = p.getClientRects()[0]; if (b) rc = { left: b.left + (parseFloat(getComputedStyle(p).textIndent) || 0) * z, top: b.top, height: Math.min(b.height, parseFloat(getComputedStyle(p).fontSize) * 1.2 * z) }; }
          if (rc) mark('pm', '¶', rc.left + 1, rc.top, rc.height);
        }
      }
      if (out.length) { const box = el('div', 'tf-marks', d); box.innerHTML = out.join(''); }
    }
  }

  function tfIsOwnMutation(m) {
    const t = m.target.nodeType === 1 ? m.target : m.target.parentElement;
    if (t && t.closest('.tf-marks')) return true;
    if (m.type !== 'childList') return false;
    const nodes = [...m.addedNodes, ...m.removedNodes];
    return nodes.length > 0 && nodes.every((x) => x.nodeType === 1 && x.classList.contains('tf-marks'));
  }

  function tfToggleMarks(on) {
    state.tfMarks = on === undefined ? !state.tfMarks : !!on;
    try { localStorage.setItem('publitor.showMarks', state.tfMarks ? '1' : ''); } catch (_) { /* ignore */ }
    document.body.classList.toggle('tf-show-marks', state.tfMarks);
    tfDrawMarks();
    tfSync();
  }

  // ---- plain text, text files ----

  function tfDecode(buf) {
    const b = new Uint8Array(buf);
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, ''); } catch (_) { return new TextDecoder('windows-1252').decode(buf); }
  }

  // Raw tab characters (typed in as text) become tab spans in the run's format.
  function tfTabsToSpans(c) {
    const s = getSelection();
    let mk = null;
    if (s.rangeCount && c.contains(s.getRangeAt(0).endContainer)) {
      const r = s.getRangeAt(0).cloneRange(); r.collapse(false);
      mk = el('span'); r.insertNode(mk);
    }
    const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
    const list = [];
    let n;
    while ((n = w.nextNode())) if (n.data.includes('\t') && !n.parentElement.closest('.tab')) list.push(n);
    for (let t of list) {
      let i;
      while ((i = t.data.indexOf('\t')) >= 0) {
        if (i > 0) t = t.splitText(i);
        const rest = t.data.length > 1 ? t.splitText(1) : null;
        const sp = el('span', 'tab'); t.replaceWith(sp); sp.appendChild(t);
        if (!rest) break;
        t = rest;
      }
    }
    if (mk) {
      const r = document.createRange(); r.setStartAfter(mk); r.collapse(true);
      mk.remove();
      s.removeAllRanges(); s.addRange(r);
    }
  }

  // Insert text at the caret of the box being edited; it takes on the format there.
  function tfInsertPlain(text) {
    const c = tfEditContent();
    if (!c) return false;
    const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
    if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
    if (lines.length > 400) {
      const s = getSelection();
      const at = s.rangeCount ? s.anchorNode : c;
      const cs = getComputedStyle(at.nodeType === 3 ? at.parentElement : at);
      const span = `<span style="font-family:'${tfFirstFamily(cs.fontFamily)}';font-size:${tfPt(parseFloat(cs.fontSize))}pt;color:${toHex(cs.color, '#000000')}">`;
      document.execCommand('insertHTML', false, lines.map((l) => `<p>${span}${l ? escHtml(l).replace(/\t/g, '<span class="tab">\t</span>') : '<br>'}</span></p>`).join(''));
    } else {
      lines.forEach((l, i) => {
        if (i) document.execCommand('insertParagraph');
        if (l) document.execCommand('insertText', false, l);
      });
      tfTabsToSpans(c);
    }
    const d = c.closest('.obj');
    if (d) layoutTabs(d);
    return true;
  }

  async function tfPastePlain(text) {
    if (text === undefined) {
      const range = tfSavedRange();
      try { text = await navigator.clipboard.readText(); } catch (_) { text = null; }
      if (text === null) { status('Die Zwischenablage konnte nicht gelesen werden. Bitte Strg+Umschalt+V verwenden.'); return; }
      tfRestoreRange(range);
    }
    if (!text) { status('Die Zwischenablage enthält keinen Text.'); return; }
    if (state.editing && tfEditContent()) { tfRestoreRange(tfSavedRange()); tfInsertPlain(text); return; }
    pasteTextBox(text);
  }

  async function tfInsertTextFile() {
    const o = tfTextObj();
    const range = state.editing ? tfSavedRange() : null;
    const f = await tfPickFile('.txt,.text,.csv,.md,text/plain');
    if (!f) return;
    let text;
    try { text = tfDecode(await f.arrayBuffer()); } catch (e) { status('Die Datei konnte nicht gelesen werden.'); return; }
    if (!text.trim()) { status(`„${f.name}“ ist leer.`); return; }
    if (o && o.type === 'text') {
      if (state.editing === o.id) tfRestoreRange(range);
      else {
        startEditing(o);
        const c = tfEditContent();
        if (!c) return;
        const r = document.createRange(); r.selectNodeContents(c); r.collapse(false);
        const s = getSelection(); s.removeAllRanges(); s.addRange(r);
        if (c.textContent.trim()) document.execCommand('insertParagraph');
      }
      tfInsertPlain(text);
      status(`Text aus „${f.name}“ eingefügt.`);
      return;
    }
    if (state.editing) finishEditing();
    pasteTextBox(text);
    status(`Text aus „${f.name}“ als neues Textfeld eingefügt.`);
  }

  // ---- hyperlinks ----

  function tfLinkAt(range) {
    const c = tfEditContent();
    if (!c) return null;
    if (state.tfCtxLink && state.tfCtxLink.isConnected && c.contains(state.tfCtxLink) && Date.now() - (state.tfCtxTime || 0) < 60000) return state.tfCtxLink;
    if (!range) return null;
    const n = range.startContainer.nodeType === 3 ? range.startContainer.parentElement : range.startContainer;
    const a = n && n.closest('a[href]');
    return a && c.contains(a) ? a : null;
  }

  function tfLinkHref(kind, addr, subject) {
    addr = addr.trim();
    if (kind === 'mail') {
      addr = addr.replace(/^mailto:/i, '');
      return 'mailto:' + addr + (subject ? '?subject=' + encodeURIComponent(subject) : '');
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(addr)) return addr;
    if (/^[^\s/@]+@[^\s/@]+\.[a-z]{2,}$/i.test(addr)) return 'mailto:' + addr;
    return 'https://' + addr.replace(/^\/+/, '');
  }

  // New links get the usual link colour (their text loses its own colour).
  function tfStyleNewLinks(c, before) {
    for (const a of $$('a[href]', c)) {
      if (before.has(a)) continue;
      for (const x of $$('*', a)) x.style.color = '';
      a.style.color = '#0563c1';
    }
  }

  async function tfLinkDialog() {
    const o = tfTextObj();
    if (!o) { status('Bitte zuerst Text markieren oder in ein Textfeld klicken.'); return; }
    const editing = state.editing === o.id;
    const range = editing ? tfSavedRange() : null;
    const a = editing ? tfLinkAt(range) : null;
    state.tfCtxLink = null;
    const selText = a ? a.textContent : range && !range.collapsed ? range.toString() : '';
    const href = a ? a.getAttribute('href') || '' : '';
    const mail = /^mailto:/i.test(href);
    const mAddr = mail ? decodeURIComponent(href.slice(7).split('?')[0]) : '';
    const mSubj = mail && /[?&]subject=([^&]*)/i.test(href) ? decodeURIComponent(/[?&]subject=([^&]*)/i.exec(href)[1]) : '';
    const multi = range && !a && /\n/.test(selText.trim());
    const r = await dialog(a ? 'Link bearbeiten' : 'Link einfügen', `<div class="fmt tf-link-dlg">
      <div class="fmt-row radios"><label class="check"><input type="radio" name="tf-l-kind" value="web"${mail ? '' : ' checked'}> Webseite</label><label class="check"><input type="radio" name="tf-l-kind" value="mail"${mail ? ' checked' : ''}> E-Mail-Adresse</label></div>
      <label>Anzuzeigender Text <input id="tf-l-text" type="text"${editing && !multi ? '' : ' disabled'}></label>
      <label><span id="tf-l-addr-lbl">Adresse</span> <input id="tf-l-addr" type="text" spellcheck="false"></label>
      <label id="tf-l-subj-row">Betreff <input id="tf-l-subj" type="text"></label>
      <div class="hint">${editing ? 'Der Link gilt für den markierten Text.' : 'Der Link gilt für den ganzen Text des Textfelds.'} Im PDF bleibt er anklickbar.</div></div>`,
    a ? ['OK', 'Link entfernen', 'Abbrechen'] : ['OK', 'Abbrechen'], () => {
      $('#tf-l-text').value = editing && !multi ? selText : '(markierter Text)';
      $('#tf-l-addr').value = mail ? mAddr : href;
      $('#tf-l-subj').value = mSubj;
      const upd = () => {
        const m = $('input[name="tf-l-kind"]:checked').value === 'mail';
        $('#tf-l-subj-row').style.display = m ? '' : 'none';
        $('#tf-l-addr-lbl').textContent = m ? 'E-Mail-Adresse' : 'Adresse';
        $('#tf-l-addr').placeholder = m ? 'name@beispiel.de' : 'https://www.beispiel.de';
      };
      $$('input[name="tf-l-kind"]').forEach((x) => x.addEventListener('change', upd));
      upd();
      setTimeout(() => { const f = $('#tf-l-addr'); if (f && (!editing || selText)) f.focus(); }, 0);
    });
    if (a && r === 1) { tfRestoreRange(range); tfUnwrapLinks([a]); return; }
    if (r !== 0) { if (editing) tfRestoreRange(range); return; }
    const kind = $('input[name="tf-l-kind"]:checked').value;
    const addr = $('#tf-l-addr').value.trim();
    if (!addr) { if (editing) tfRestoreRange(range); status('Keine Adresse angegeben.'); return; }
    const url = tfLinkHref(kind, addr, kind === 'mail' ? $('#tf-l-subj').value.trim() : '');
    const text = $('#tf-l-text').value;
    if (!editing) {
      withText((c) => { const before = new Set($$('a[href]', c)); document.execCommand('createLink', false, url); tfStyleNewLinks(c, before); });
      status('Link gesetzt: ' + url);
      return;
    }
    tfRestoreRange(range);
    const c = tfEditContent();
    const before = new Set($$('a[href]', c));
    if (a) {
      a.setAttribute('href', url);
      if (text && text !== selText) a.textContent = text;
    } else if (range && !range.collapsed && (multi || !text || text === selText)) {
      document.execCommand('createLink', false, url);
    } else {
      const shown = text || (kind === 'mail' ? addr.replace(/^mailto:/i, '') : addr);
      document.execCommand('insertHTML', false, `<a href="${escHtml(url)}">${escHtml(shown)}</a>`);
    }
    tfStyleNewLinks(c, before);
    status('Link gesetzt: ' + url);
  }

  function tfUnwrapLinks(list) {
    for (const a of list) if (a.isConnected) tfUnwrap(a);
  }

  function tfUnlink() {
    const o = tfTextObj();
    if (!o) return;
    if (state.editing === o.id) {
      const range = tfSavedRange();
      const a = tfLinkAt(range);
      state.tfCtxLink = null;
      tfRestoreRange(range);
      if (a) { tfUnwrapLinks([a]); status('Link entfernt.'); return; }
      const c = tfEditContent();
      const hit = range ? $$('a[href]', c).filter((x) => range.intersectsNode(x)) : [];
      if (!hit.length) { status('Hier ist kein Link.'); return; }
      tfUnwrapLinks(hit);
      status('Link entfernt.');
      return;
    }
    let n = 0;
    withText((c) => { const l = $$('a[href]', c); n += l.length; tfUnwrapLinks(l); });
    status(n ? 'Links entfernt.' : 'Das Textfeld enthält keine Links.');
  }

  function tfEditMenuItems() {
    const a = tfLinkAt(tfSavedRange());
    return [
      '-',
      { label: 'Schriftart …', run: tfFontDialog },
      { label: a ? 'Link bearbeiten …' : 'Link einfügen …', key: 'Strg+K', run: tfLinkDialog },
      a && { label: 'Link entfernen', run: tfUnlink },
      { label: 'Nur Text einfügen', key: 'Strg+Umschalt+V', run: () => tfPastePlain() },
    ];
  }

  // ---- document properties ----

  const TF_META = [['title', 'Titel'], ['author', 'Autor'], ['subject', 'Thema'], ['keywords', 'Stichwörter'], ['comments', 'Kommentar']];

  async function tfDocProps() {
    hideBackstage();
    if (!state.doc) return;
    const m = state.doc.meta || {};
    const r = await dialog('Dokumenteigenschaften', `<div class="tf-props">${TF_META.map(([k, l]) => k === 'comments'
      ? `<label>${l} <textarea id="tf-m-${k}" rows="3"></textarea></label>` : `<label>${l} <input id="tf-m-${k}" type="text"></label>`).join('')}
      <div class="hint">Der Titel wird beim Speichern als PDF als Dokumenttitel übernommen.</div></div>`, ['OK', 'Abbrechen'], () => {
      for (const [k] of TF_META) $('#tf-m-' + k).value = m[k] || '';
    });
    if (r !== 0) return;
    const meta = {};
    for (const [k] of TF_META) { const v = $('#tf-m-' + k).value.trim(); if (v) meta[k] = v; }
    if (JSON.stringify(meta) === JSON.stringify(state.doc.meta || {})) return;
    checkpoint();
    if (Object.keys(meta).length) state.doc.meta = meta; else delete state.doc.meta;
    status('Dokumenteigenschaften gespeichert.');
  }

  // document.title becomes the PDF's title while printing; returns the undo.
  function tfPrintTitle() {
    const t = document.title;
    const m = state.doc && state.doc.meta;
    document.title = (m && m.title) || state.name.replace(/\.pbe$/i, '');
    return () => { document.title = t; };
  }

  function initTextFormatting() {
    Object.assign(commands, {
      'tf-font-dialog': tfFontDialog,
      'tf-marks': () => tfToggleMarks(),
      'tf-paste-plain': () => tfPastePlain(),
      'tf-textfile': tfInsertTextFile,
      'tf-link': tfLinkDialog,
      'tf-unlink': tfUnlink,
      'tf-doc-props': tfDocProps,
      'tf-style-new': tfNewStyle,
      'tf-style-edit': tfEditStyle,
    });
    SHORTCUTS.splice(SHORTCUTS.length - 2, 0, ['Strg+K', 'Link einfügen'], ['Strg+Umschalt+V', 'Nur Text einfügen (ohne Formatierung)']);
    const sel = $('#tf-style');
    if (sel) {
      sel.addEventListener('change', () => {
        const opt = sel.selectedOptions[0];
        const v = sel.value;
        const act = opt && opt.dataset.act;
        tfSync();
        if (act) tfStyleAction(act); else if (v) tfApplyStyle(v);
      });
    }
    window.addEventListener('keydown', (e) => {
      if (!$('#dialog-backdrop').hidden || !state.doc) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (ctrl && !e.shiftKey && !e.altKey && k === 'k' && !(e.target.closest && e.target.closest('input, select, textarea'))) {
        e.preventDefault(); e.stopPropagation(); tfLinkDialog(); return;
      }
      if (!/^(Control|Shift|Alt|Meta)$/.test(e.key)) state.tfCtxLink = null;
      if (ctrl && e.shiftKey && k === 'v' && state.editing) state.tfPlainPaste = Date.now();
    }, true);
    document.addEventListener('paste', (e) => {
      if (!state.tfPlainPaste || Date.now() - state.tfPlainPaste > 1500 || !state.editing) return;
      state.tfPlainPaste = 0;
      e.preventDefault(); e.stopImmediatePropagation();
      tfInsertPlain(e.clipboardData ? e.clipboardData.getData('text/plain') : '');
    }, true);
    // Links in the layout never navigate; Strg+Klick shows the address.
    const noNav = (e) => {
      const a = e.target.closest && e.target.closest('a[href]');
      if (!a || !a.closest('#canvas-wrap, #thumbs, #print-root')) return;
      e.preventDefault();
      if (e.type === 'click' && (e.ctrlKey || e.metaKey)) status('Link: ' + a.getAttribute('href'));
    };
    document.addEventListener('click', noNav, true);
    document.addEventListener('auxclick', noNav, true);
    document.addEventListener('mousedown', (ev) => { if (ev.button === 0 && !(ev.target.closest && ev.target.closest('#ctx-menu'))) state.tfCtxLink = null; }, true);
    $('#canvas-wrap').addEventListener('contextmenu', (ev) => {
      state.tfCtxLink = ev.target.closest && ev.target.closest('a[href]');
      state.tfCtxTime = Date.now();
    }, true);
    if (api && api.onRunCommand) api.onRunCommand((c) => {
      if (typeof c !== 'string') return;
      if (c.startsWith('tf-paste-plain:')) { tfPastePlain(c.slice(15)); return; }
      if (TF_MENU_CMDS.includes(c)) commands[c]();
    });
    // formatting marks follow every change of the page
    const mo = new MutationObserver((list) => {
      if (state.tfMarks && !list.every(tfIsOwnMutation)) tfMarksSchedule();
    });
    mo.observe($('#canvas'), { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['style'] });
    if (document.fonts) document.fonts.addEventListener('loadingdone', tfMarksSchedule);
    let on = false;
    try { on = localStorage.getItem('publitor.showMarks') === '1'; } catch (_) { /* ignore */ }
    if (on) tfToggleMarks(true);
  }
  // ---------- end of text formatting ----------
  // ---------- publishing (1.6) ----------
  // Designprüfung, Druckerei-PDF (Beschnittzugabe, Schnittmarken), PDF-Qualität,
  // Bausteine, Seriendruck-Katalog, Adressliste, Farb- und Schriftschemas.
  // Model (all optional, old documents load unchanged):
  //   doc.scheme  = { colors: name, c: [5 × '#rrggbb'], fonts: name, f: { head, body } }
  //                 c/f are the colours and fonts the document uses now; the next
  //                 scheme replaces exactly these (slot by slot).
  //   doc.catalog = { mode: 'area'|'page', page, rows, cols, ml, mt, gx, gy, cw, ch, sheet, marks }
  //                 all lengths in pt. 'area': objects inside cell 1 of the current
  //                 page are the template, repeated in the other cells with the next
  //                 records; 'page': the whole page is repeated on a sheet.
  //   doc.merge.type 'list' = address list typed in the Adressliste editor.
  // Building blocks are stored per computer (userData/bausteine.json, images as data URLs).

  const PUB_MM = 72 / 25.4;
  const mmToPt = (v) => v * PUB_MM;
  const ptToMm = (v) => v / PUB_MM;
  const fmtMm = (pt) => (+ptToMm(pt).toFixed(1)).toLocaleString('de-DE');
  const RECT_D = /^\s*M\s*0(\.0+)?[ ,]0(\.0+)?\s*L\s*[\d.]+[ ,]0(\.0+)?\s*L\s*[\d.]+[ ,][\d.]+\s*L\s*0(\.0+)?[ ,][\d.]+\s*Z\s*$/i;

  async function pubWideDialog(title, body, buttons, onOpen, cls = 'wide') {
    const d = $('#dialog');
    d.classList.add(cls);
    try { return await dialog(title, body, buttons, onOpen); } finally { d.classList.remove(cls); }
  }

  function pubDownload(name, text, type) {
    const a = el('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
  }

  // Bounding box of an object on the page, rotation included.
  function pubBox(o) {
    const a = objAngle(o) * Math.PI / 180;
    if (!a) return { x0: o.x, y0: o.y, x1: o.x + o.w, y1: o.y + o.h };
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
    const hw = (o.w * c + o.h * s) / 2, hh = (o.w * s + o.h * c) / 2;
    return { x0: cx - hw, y0: cy - hh, x1: cx + hw, y1: cy + hh };
  }

  const pubImgCache = new Map();
  function pubImageSize(src) {
    if (!src) return Promise.resolve(null);
    if (pubImgCache.has(src)) return pubImgCache.get(src);
    const p = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight, img });
      img.onerror = () => resolve(null);
      img.src = src;
    });
    pubImgCache.set(src, p);
    return p;
  }

  function pubImgSrc(o) { return (o.asset && assetData(o.asset)) || o.src || ''; }

  // ===== 1. Designprüfung =====

  const DC_MARGIN = mmToPt(4.2); // border most office printers cannot print on
  const DC_MIN_DPI = 150;
  const GENERIC_FONTS = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'inherit', 'initial']);
  const CSS_ALIASES = { calibri: 'Carlito', cambria: 'Caladea', arial: 'Liberation Sans', 'times new roman': 'Liberation Serif' };
  const dc = { open: false, auto: true, issues: [], running: false, again: false, timer: 0 };

  function objFonts(o) {
    const set = new Set();
    for (const m of objHtml(o).matchAll(/font-family:\s*([^;"]+)/g)) {
      const f = m[1].split(',')[0].replace(/&quot;|["']/g, '').trim();
      if (f) set.add(f);
    }
    return set;
  }

  // 'ok', 'sub:<Ersatz>' or 'missing' ('ok' when the program cannot know).
  function fontStatus(f) {
    const l = f.toLowerCase();
    if (GENERIC_FONTS.has(l)) return 'ok';
    if (!api && !state.googleFonts.length) return 'ok';
    const has = (n) => state.systemFonts.some((x) => x.toLowerCase() === n.toLowerCase()) || state.googleFonts.some((g) => g.family.toLowerCase() === n.toLowerCase());
    if (has(f)) return 'ok';
    const subs = window.FONT_SUBSTITUTES || {};
    const key = Object.keys(subs).find((k) => k.toLowerCase() === l);
    if (key && has(subs[key])) return 'sub:' + subs[key];
    if (CSS_ALIASES[l] && has(CSS_ALIASES[l])) return 'sub:' + CSS_ALIASES[l];
    return 'missing';
  }

  function solidColor(c) {
    if (!c || c === 'none' || c === 'transparent') return false;
    const m = /rgba\([^)]*,\s*([\d.]+)\s*\)/.exec(c);
    return !(m && +m[1] < 1);
  }

  // Does o hide everything behind its box?
  function opaqueBox(o) {
    if (objAngle(o) || (o.opacity !== undefined && o.opacity < 1)) return false;
    if (o.fillFx && (o.fillFx.transp > 0 || (o.fillFx.stops || []).some((s) => s[2] !== undefined && s[2] < 1))) return false;
    if (o.type === 'shape') return solidColor(o.fill) && RECT_D.test(o.d || '');
    if (o.type === 'text') return !o.wordart && solidColor(o.fill);
    if (o.type === 'table') return solidColor(o.fill);
    if (o.type === 'image') return /^data:image\/jpe?g/i.test(pubImgSrc(o)) && !(o.adjust && o.adjust.opacity < 1);
    return false;
  }

  function dcLabel(o) {
    if (o.type === 'text') {
      const t = plainText(objHtml(o)).slice(0, 28);
      return o.wordart ? `WordArt „${t}“` : t ? `Textfeld „${t}${t.length >= 28 ? '…' : ''}“` : 'Textfeld';
    }
    return { image: 'Bild', table: 'Tabelle', shape: 'Form' }[o.type] || 'Objekt';
  }

  // Render a page off screen to measure text overflow like markOverflow().
  function dcOverflowIds(page) {
    let host = $('#dc-host');
    if (!host) { host = el('div', null, document.body); host.id = 'dc-host'; }
    host.innerHTML = '';
    const rec = previewRecord();
    const pg = renderPage(page, 1, false);
    fillFields(pg, rec);
    host.appendChild(pg);
    layoutFlow(pg, rec);
    layoutTabs(pg);
    const out = new Set();
    for (const d of $$('.obj.text', pg)) {
      if (d.classList.contains('from-master') || d.classList.contains('chain-next')) continue;
      const o = findObj(d.dataset.id), c = $('.content', d);
      if (!o || !c || o.wordart || !page.objects.includes(o)) continue;
      const pad = o.pad || [3.6, 3.6, 3.6, 3.6];
      const lim = (o.h - pad[0] - pad[2]) * PX + 2;
      if (c.scrollHeight > lim && (o.cols > 1 || lastBaseline(c) > lim)) out.add(o.id);
    }
    host.innerHTML = '';
    return out;
  }

  async function designCheck() {
    if (!state.doc) return [];
    if (state.editing) finishEditing();
    const issues = [];
    const add = (sev, page, o, text) => issues.push({ sev, page, id: o ? o.id : null, text });
    const pages = state.doc.pages.map((p, i) => ({ page: p, key: i }));
    if (state.doc.master && state.doc.master.objects.length) {
      const m = state.doc.master;
      m.w = state.doc.pages[0].w; m.h = state.doc.pages[0].h;
      pages.push({ page: m, key: 'master' });
    }
    const prev = flowPrevMap();
    const fontUse = new Map();
    for (const { page, key } of pages) {
      const over = dcOverflowIds(page);
      page.objects.forEach((o, i) => {
        const b = pubBox(o);
        const W = page.w, H = page.h;
        // text that does not fit
        if (over.has(o.id)) add('error', key, o, isChained(o) ? 'Der Text passt nicht in die verknüpften Textfelder.' : 'Der Text passt nicht in das Textfeld (Überlauf).');
        // position on the page
        if (b.x1 <= 0 || b.y1 <= 0 || b.x0 >= W || b.y0 >= H) add('warn', key, o, `${dcLabel(o)} liegt ganz außerhalb der Seite und wird nicht gedruckt.`);
        else if (b.x0 < -1 || b.y0 < -1 || b.x1 > W + 1 || b.y1 > H + 1) add('info', key, o, `${dcLabel(o)} ragt über den Seitenrand und wird dort abgeschnitten.`);
        else {
          const d = Math.min(b.x0, b.y0, W - b.x1, H - b.y1);
          if (d > 0.75 && d < DC_MARGIN) add('info', key, o, `${dcLabel(o)} liegt im nicht bedruckbaren Rand (unter ${fmtMm(DC_MARGIN)} mm) vieler Bürodrucker.`);
        }
        // empty text boxes
        if (o.type === 'text' && !o.wordart && !prev.has(o.id) && !solidColor(o.fill) && !(o.stroke && o.stroke !== 'none' && o.strokeWidth)
          && !plainText(o.html) && !/data-field=/.test(o.html || '')) add('info', key, o, 'Leeres Textfeld.');
        // linked text boxes
        if (o.type === 'text' && o.next) {
          const n = findObj(o.next);
          if (!n) add('error', key, o, 'Die Verknüpfung zeigt auf ein Textfeld, das es nicht mehr gibt.');
          else if (n.type !== 'text') add('error', key, o, 'Die Verknüpfung zeigt auf ein Objekt, das kein Textfeld ist.');
          else {
            const seen = new Set([o]);
            for (let cur = n; cur; cur = cur.next && findObj(cur.next)) {
              if (seen.has(cur)) { add('error', key, o, 'Die verknüpften Textfelder bilden einen Kreis.'); break; }
              seen.add(cur);
            }
            if (n.html && plainText(n.html) && prev.get(n.id) === o) add('warn', key, n, 'Folgefeld einer Verknüpfung hat eigenen Text, der nicht angezeigt wird.');
          }
        }
        // fonts
        if (o.type === 'text' || o.type === 'table') for (const f of objFonts(o)) {
          if (!fontUse.has(f)) fontUse.set(f, { key, o, n: 0 });
          fontUse.get(f).n++;
        }
        // hidden behind other objects
        for (let j = i + 1; j < page.objects.length; j++) {
          const t = page.objects[j];
          if (!opaqueBox(t) || t.group && t.group === o.group && o.type === 'text') continue;
          if (b.x0 >= t.x - 0.5 && b.y0 >= t.y - 0.5 && b.x1 <= t.x + t.w + 0.5 && b.y1 <= t.y + t.h + 0.5) {
            add('warn', key, o, `${dcLabel(o)} ist vollständig von ${dcLabel(t)} verdeckt.`);
            break;
          }
        }
      });
      // image resolution
      for (const o of page.objects) {
        if (o.type !== 'image') continue;
        const src = pubImgSrc(o);
        if (!src || /^data:image\/svg/i.test(src)) continue;
        const sz = await pubImageSize(src);
        if (!sz || !sz.w) continue;
        const c = o.crop || { l: 0, t: 0, r: 0, b: 0 };
        const rot = o.rot === 90 || o.rot === 270;
        const wIn = (rot ? o.h : o.w) / (1 - c.l - c.r) / 72, hIn = (rot ? o.w : o.h) / (1 - c.t - c.b) / 72;
        const dpi = Math.round(Math.min(sz.w / wIn, sz.h / hIn));
        if (dpi < DC_MIN_DPI) add('warn', key, o, `Bild hat in dieser Größe nur ${dpi} dpi (empfohlen mindestens ${DC_MIN_DPI} dpi) und kann unscharf gedruckt werden.`);
      }
    }
    for (const [f, u] of fontUse) {
      const st = fontStatus(f);
      if (st === 'missing') add('error', u.key, u.o, `Schrift „${f}“ ist nicht installiert (${u.n}× verwendet) und wird durch eine Standardschrift ersetzt.`);
      else if (st.startsWith('sub:')) add('info', u.key, u.o, `Schrift „${f}“ ist nicht installiert und wird durch „${st.slice(4)}“ ersetzt (${u.n}× verwendet).`);
    }
    const order = { error: 0, warn: 1, info: 2 };
    const pk = (k) => (k === 'master' ? -1 : k);
    issues.sort((a, b) => order[a.sev] - order[b.sev] || pk(a.page) - pk(b.page));
    return issues;
  }

  function dcPanel() {
    let p = $('#dc-panel');
    if (p) return p;
    p = el('div', null, document.body);
    p.id = 'dc-panel';
    p.hidden = true;
    p.innerHTML = `<div class="dc-head"><b>Designprüfung</b><button data-dc="close" title="Schließen">&times;</button></div>
      <div class="dc-bar"><button data-dc="run" class="primary">Erneut prüfen</button><label class="check" title="Nach jeder Änderung neu prüfen"><input type="checkbox" id="dc-auto" checked> Automatisch</label></div>
      <div id="dc-sum"></div><div id="dc-list"></div>`;
    p.addEventListener('click', (e) => {
      const b = e.target.closest('[data-dc]');
      if (!b) return;
      if (b.dataset.dc === 'close') { dc.open = false; p.hidden = true; }
      if (b.dataset.dc === 'run') dcRun();
      if (b.dataset.dc === 'go') dcGoTo(dc.issues[+b.dataset.i]);
    });
    $('#dc-auto', p).addEventListener('change', (e) => { dc.auto = e.target.checked; if (dc.auto) dcRun(); });
    return p;
  }

  async function dcRun() {
    if (dc.running) { dc.again = true; return; }
    dc.running = true;
    try {
      dc.issues = await designCheck();
    } finally { dc.running = false; }
    dcShow();
    if (dc.again) { dc.again = false; dcRun(); }
  }

  function dcShow() {
    const p = dcPanel();
    const n = (s) => dc.issues.filter((i) => i.sev === s).length;
    $('#dc-sum', p).innerHTML = dc.issues.length
      ? `${n('error')} Fehler · ${n('warn')} Warnungen · ${n('info')} Hinweise`
      : '<span class="dc-ok">✓ Keine Probleme gefunden.</span>';
    const icon = { error: '⛔', warn: '⚠', info: 'ℹ' };
    $('#dc-list', p).innerHTML = dc.issues.map((it, i) => `<div class="dc-item ${it.sev}"><span class="dc-ic">${icon[it.sev]}</span>
      <span class="dc-text">${escHtml(it.text)}<small>${it.page === 'master' ? 'Masterseite' : 'Seite ' + (it.page + 1)}</small></span>
      ${it.id ? `<button data-dc="go" data-i="${i}">Gehe zu</button>` : ''}</div>`).join('');
  }

  function dcGoTo(it) {
    if (!it) return;
    const master = it.page === 'master';
    if (master !== !!state.editMaster) toggleMaster();
    if (!master && it.page !== state.page) gotoPage(it.page);
    if (it.id && findObj(it.id)) {
      setSelection([it.id]);
      const d = objEl(it.id);
      if (d) d.scrollIntoView({ block: 'center', inline: 'center' });
    }
  }

  function openDesignCheck() {
    hideBackstage();
    const p = dcPanel();
    dc.open = true;
    p.hidden = false;
    $('#dc-sum', p).textContent = 'Wird geprüft …';
    dcRun();
  }

  // ===== 2. Druckerei-PDF and PDF quality =====

  const PDF_PRESETS = {
    press: { name: 'Für Druckerei', dpi: 0 },
    high: { name: 'Hohe Qualität', dpi: 0 },
    standard: { name: 'Standard (bis 200 dpi)', dpi: 200 },
    email: { name: 'E-Mail (bis 100 dpi)', dpi: 100 },
  };

  // Copy of o reaching b pt further out on every page edge it touches.
  function bleedObj(o, W, H, b) {
    if (objAngle(o) || (o.type === 'image' && o.rot) || o.wordart) return o;
    const eps = 0.75;
    const dl = o.x <= eps ? Math.max(0, b + o.x) : 0, dt = o.y <= eps ? Math.max(0, b + o.y) : 0;
    const dr = o.x + o.w >= W - eps ? Math.max(0, W + b - o.x - o.w) : 0, db = o.y + o.h >= H - eps ? Math.max(0, H + b - o.y - o.h) : 0;
    if (!(dl || dt || dr || db)) return o;
    const n = clone(o);
    const grow = () => { n.x -= dl; n.y -= dt; n.w += dl + dr; n.h += dt + db; };
    if (o.type === 'shape') {
      if (RECT_D.test(o.d || '')) {
        grow();
        n.vw = n.w; n.vh = n.h;
        n.d = `M0,0 L${n.w},0 L${n.w},${n.h} L0,${n.h} Z`;
      } else if (/^\s*M[^A-Za-z]+L[^A-Za-z]+$/.test(o.d || '')) {
        // a straight line across the page: stretch it along
        const sx = (dl || dr) && o.w > W - 2 * eps, sy = (dt || db) && o.h > H - 2 * eps;
        if (!sx && !sy) return o;
        if (sx) { n.x -= dl; n.w += dl + dr; }
        if (sy) { n.y -= dt; n.h += dt + db; }
      } else return o;
    } else if (o.type === 'text') {
      if (!solidColor(o.fill)) return o;
      grow();
      const p = (o.pad || [3.6, 3.6, 3.6, 3.6]).slice();
      n.pad = [p[0] + dt, p[1] + dr, p[2] + db, p[3] + dl];
    } else if (o.type === 'image') {
      // keep the picture's scale: scale it up around the box centre until it covers the larger box
      const c = o.crop || { l: 0, t: 0, r: 0, b: 0 };
      const IW = o.w / (1 - c.l - c.r), IH = o.h / (1 - c.t - c.b);
      const ix = o.x - c.l * IW, iy = o.y - c.t * IH;
      const px = o.x + o.w / 2, py = o.y + o.h / 2;
      const N = { x: o.x - dl, y: o.y - dt, w: o.w + dl + dr, h: o.h + dt + db };
      const s = Math.max(1, (px - N.x) / (px - ix), (N.x + N.w - px) / (ix + IW - px), (py - N.y) / (py - iy), (N.y + N.h - py) / (iy + IH - py));
      const jx = px + s * (ix - px), jy = py + s * (iy - py), JW = IW * s, JH = IH * s;
      Object.assign(n, N);
      n.crop = { l: (N.x - jx) / JW, t: (N.y - jy) / JH, r: (jx + JW - N.x - N.w) / JW, b: (jy + JH - N.y - N.h) / JH };
    } else return o;
    return n;
  }

  function bleedPage(page, W, H, b) {
    return { ...page, w: W, h: H, objects: page.objects.map((o) => bleedObj(o, W, H, b)) };
  }

  function drawMarks(sheet, x, y, w, h, off, len) {
    const mark = (mx, my, mw, mh) => { const m = el('div', 'crop-mark', sheet); Object.assign(m.style, { left: mx * PX + 'px', top: my * PX + 'px', width: mw * PX + 'px', height: mh * PX + 'px' }); };
    for (const X of [x, x + w]) { mark(X, y - off - len, 0, len); mark(X, y + h + off, 0, len); }
    for (const Y of [y, y + h]) { mark(x - off - len, Y, len, 0); mark(x + w + off, Y, len, 0); }
  }

  // Fill #print-root with one sheet per page: trim size plus bleed and room for marks.
  // opts: { bleed (pt), marks, info, pages: 'all'|'current', merge }
  function renderPressSheets(opts) {
    if (state.editing) finishEditing();
    const root = $('#print-root');
    root.innerHTML = '';
    const b = opts.bleed || 0;
    const slug = opts.marks || opts.info ? 22 : 0;
    const pad = b + slug;
    const idx = opts.pages === 'current' ? [state.page] : state.doc.pages.map((_p, i) => i);
    const records = opts.merge ? mergeRows() : [previewRecord()];
    const total = state.doc.pages.length;
    const when = new Date().toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
    const master = state.doc.master;
    let size = null;
    const rendered = [];
    try {
      records.forEach((rec, ri) => {
        for (const i of idx) {
          const page = state.doc.pages[i];
          if (master) state.doc.master = bleedPage(master, page.w, page.h, b);
          const pg = renderPage(b ? bleedPage(page, page.w, page.h, b) : page, 1, false);
          if (master) state.doc.master = master;
          fillFields(pg, rec);
          fillPageNumbers(pg, i + 1, total);
          layoutFlow(pg, rec);
          const bg = $('.page-bg', pg);
          if (bg && b) Object.assign(bg.style, { left: -b * PX + 'px', top: -b * PX + 'px', width: (page.w + 2 * b) * PX + 'px', height: (page.h + 2 * b) * PX + 'px' });
          Object.assign(pg.style, { position: 'absolute', left: b * PX + 'px', top: b * PX + 'px', overflow: 'visible', boxShadow: 'none', breakAfter: 'auto', pageBreakAfter: 'auto' });
          const SW = page.w + 2 * pad, SH = page.h + 2 * pad;
          if (!size) size = { w: SW, h: SH };
          const sheet = el('div', 'page sheet press', root);
          Object.assign(sheet.style, { width: SW * PX + 'px', height: SH * PX + 'px' });
          const clip = el('div', 'press-clip', sheet);
          Object.assign(clip.style, { position: 'absolute', overflow: 'hidden', left: slug * PX + 'px', top: slug * PX + 'px', width: (page.w + 2 * b) * PX + 'px', height: (page.h + 2 * b) * PX + 'px' });
          clip.appendChild(pg);
          if (opts.marks) drawMarks(sheet, pad, pad, page.w, page.h, b + 2, 16);
          if (opts.info) {
            const t = el('div', 'press-info', sheet);
            t.textContent = `${state.name} · Seite ${i + 1} von ${total}${records.length > 1 ? ` · Datensatz ${ri + 1}` : ''} · ${when} · Endformat ${fmtMm(page.w)} × ${fmtMm(page.h)} mm · Beschnitt ${fmtMm(b)} mm`;
            Object.assign(t.style, { left: (pad + 20) * PX + 'px', top: (pad + page.h + b + 5) * PX + 'px' });
          }
          rendered.push(pg);
        }
      });
    } finally { if (master) state.doc.master = master; }
    let st = $('#page-size-style');
    if (!st) { st = el('style', null, document.head); st.id = 'page-size-style'; }
    st.textContent = `@page { size: ${size.w}pt ${size.h}pt; margin: 0; }`;
    root.style.display = 'block';
    flowFix(root);
    layoutTabs(root);
    polBaselineApply(root); // 1.8
    clipOverflowAll(root);
    root.style.display = '';
    return size;
  }

  // Replace pictures in #print-root by copies of at most maxDpi at their printed size.
  async function downscalePrintImages(maxDpi) {
    const root = $('#print-root');
    if (!maxDpi || !root) return 0;
    printFullRes(root);
    root.style.display = 'block';
    const jobs = $$('img', root).map((img) => ({ img, wIn: img.offsetWidth / 96, src: img.getAttribute('src') || '', mime: img.dataset.asset ? PA.mime(img.dataset.asset) : ((/^data:([^;,]+)/i.exec(img.getAttribute('src') || '') || [])[1] || '') }));
    root.style.display = '';
    const cache = new Map();
    let n = 0;
    for (const j of jobs) {
      if (!j.src || /svg/i.test(j.mime) || !(j.wIn > 0)) continue;
      const sz = await pubImageSize(j.src);
      if (!sz) continue;
      const tw = Math.max(16, Math.ceil(j.wIn * maxDpi));
      if (sz.w <= tw * 1.15) continue;
      const key = j.src.length + ':' + j.src.slice(-64) + ':' + tw;
      if (!cache.has(key)) {
        const th = Math.max(1, Math.round(sz.h * tw / sz.w));
        const cv = document.createElement('canvas');
        cv.width = tw; cv.height = th;
        const ctx = cv.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(sz.img, 0, 0, tw, th);
        let alpha = false;
        try {
          const px = ctx.getImageData(0, 0, tw, th).data;
          for (let k = 3; k < px.length; k += 4 * 7) if (px[k] < 250) { alpha = true; break; }
        } catch (_) { alpha = true; }
        cache.set(key, alpha ? cv.toDataURL('image/png') : cv.toDataURL('image/jpeg', 0.82));
      }
      j.img.src = cache.get(key);
      n++;
    }
    await Promise.all($$('img', root).map((im) => (im.decode ? im.decode().catch(() => null) : null)));
    return n;
  }

  async function pdfQualityDialog(preset) {
    hideBackstage();
    if (state.editing) finishEditing();
    const rows = mergeRows();
    const pg = state.doc.pages[state.page];
    const presetOpts = Object.entries(PDF_PRESETS).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join('');
    const r = await dialog(preset === 'press' ? 'Für Druckerei speichern' : 'PDF speichern', `
      <label>Art <select id="pq-preset">${presetOpts}</select></label>
      <div id="pq-press">
        <label>Beschnittzugabe (mm) <input id="pq-bleed" type="number" min="0" max="10" step="0.5" value="3"></label>
        <label>Schnittmarken <input id="pq-marks" type="checkbox" checked style="width:auto"></label>
        <label>Infozeile (Datei, Seite, Datum) <input id="pq-info" type="checkbox" style="width:auto"></label>
      </div>
      <label>Seiten <select id="pq-pages"><option value="all">alle (${state.doc.pages.length})</option><option value="current">aktuelle Seite</option></select></label>
      <label>Seriendruck <select id="pq-merge"${rows.length ? '' : ' disabled'}><option value="0">nein</option><option value="1">ja, ${rows.length} Datensätze</option></select></label>
      <div class="hint" id="pq-hint"></div>`, ['Speichern', 'Abbrechen'], (bd) => {
      $('#pq-preset', bd).value = preset || 'press';
      const upd = () => {
        const p = $('#pq-preset').value;
        $('#pq-press').style.display = p === 'press' ? '' : 'none';
        const b = p === 'press' ? Math.max(0, +$('#pq-bleed').value || 0) : 0;
        const extra = p === 'press' && ($('#pq-marks').checked || $('#pq-info').checked) ? ptToMm(22) * 2 : 0;
        $('#pq-hint').textContent = p === 'press'
          ? `Endformat ${fmtMm(pg.w)} × ${fmtMm(pg.h)} mm, mit Beschnitt ${(+(ptToMm(pg.w) + 2 * b).toFixed(1)).toLocaleString('de-DE')} × ${(+(ptToMm(pg.h) + 2 * b).toFixed(1)).toLocaleString('de-DE')} mm${extra ? `, PDF-Seite ${(+(ptToMm(pg.w) + 2 * b + extra).toFixed(1)).toLocaleString('de-DE')} × ${(+(ptToMm(pg.h) + 2 * b + extra).toFixed(1)).toLocaleString('de-DE')} mm` : ''}. Objekte am Seitenrand werden in den Beschnitt verlängert.`
          : p === 'high' ? 'Bilder bleiben in voller Auflösung.' : 'Große Bilder werden verkleinert; die Datei wird kleiner.';
      };
      bd.addEventListener('change', upd); bd.addEventListener('input', upd); upd();
    });
    if (r !== 0) return null;
    const p = $('#pq-preset').value;
    return {
      preset: p,
      bleed: p === 'press' ? mmToPt(Math.max(0, +$('#pq-bleed').value || 0)) : 0,
      marks: p === 'press' && $('#pq-marks').checked,
      info: p === 'press' && $('#pq-info').checked,
      maxDpi: PDF_PRESETS[p].dpi,
      pages: $('#pq-pages').value,
      merge: $('#pq-merge').value === '1' && rows.length > 0,
    };
  }

  async function renderPdfOutput(o) {
    const size = renderPressSheets(o);
    await downscalePrintImages(o.maxDpi);
    await loadPrintFonts();
    return size;
  }

  async function exportPdfQuality(preset) {
    const o = await pdfQualityDialog(preset);
    if (!o) return;
    const size = await renderPdfOutput(o);
    const base = state.name.replace(/\.pbe$/i, '');
    if (api) {
      const out = await api.exportPdf({ suggestedName: base + (o.preset === 'press' ? ' (Druckerei)' : o.preset === 'email' ? ' (E-Mail)' : '') + '.pdf', widthIn: size.w / 72, heightIn: size.h / 72 });
      if (out) status('PDF gespeichert: ' + out);
    } else window.print();
  }

  // ===== 3. Bausteine =====

  const BLOCK_CATS = ['Kopfzeilen', 'Logos', 'Kalender', 'Sonstige'];
  const BLOCK_KEY = 'publitor.bausteine';
  const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  let userBlocks = null;

  function schemeLook() {
    const s = state.doc && state.doc.scheme;
    const c = s && Array.isArray(s.c) && s.c.length === 5 ? s.c : DEFAULT_SCHEME;
    const f = s && s.f ? s.f : { head: 'Calibri', body: 'Calibri' };
    return { c, head: f.head || 'Calibri', body: f.body || 'Calibri' };
  }

  const bSpan = (t, size, o = {}) => `<span style="font-family:'${o.font}';font-size:${size}pt;color:${o.color || '#000000'}${o.bold ? ';font-weight:bold' : ''}${o.italic ? ';font-style:italic' : ''}${o.ls ? `;letter-spacing:${o.ls}pt` : ''}">${t}</span>`;
  const bPara = (c, align = 'left', extra = '') => `<p style="text-align:${align}${extra ? ';' + extra : ''}">${c}</p>`;
  const bField = (n) => `<span class="field" contenteditable="false" data-field="${escHtml(n)}">«${escHtml(n.replace(/^@/, ''))}»</span>&#8203;`;
  const bText = (x, y, w, h, html, extra = {}) => ({ type: 'text', x, y, w, h, pad: [3.6, 3.6, 3.6, 3.6], valign: 'top', html, ...extra });
  const bRect = (x, y, w, h, fill, stroke, sw = 0, extra = {}) => ({ type: 'shape', x, y, w, h, vw: w, vh: h, d: `M0,0 L${w},0 L${w},${h} L0,${h} Z`, fill: fill || 'none', stroke: stroke || 'none', strokeWidth: stroke ? sw : 0, ...extra });

  function calendarTable(year, month, w, look, compact) {
    const first = new Date(year, month, 1);
    const offset = (first.getDay() + 6) % 7;
    const days = new Date(year, month + 1, 0).getDate();
    const weeks = Math.ceil((offset + days) / 7);
    const fs = compact ? 8 : 11;
    const rowH = compact ? 14 : Math.max(22, w / 7 * 0.62);
    const rows = [compact ? 18 : 30, compact ? 13 : 18, ...Array(weeks).fill(rowH)];
    const cell = (t, o = {}) => ({ html: bPara(bSpan(t, o.size || fs, { font: o.font || look.body, color: o.color, bold: o.bold }), o.align || 'center'), ...(o.fill ? { fill: o.fill } : {}), valign: o.valign || 'middle' });
    const cells = [];
    cells.push([{ ...cell(`${MONTHS[month]} ${year}`, { size: compact ? 10 : 16, bold: true, color: '#ffffff', font: look.head }), cs: 7, fill: look.c[0] }, ...Array(6).fill({ m: 1 }).map(() => ({ m: 1 }))]);
    cells.push(WEEKDAYS.map((d, i) => cell(d, { bold: true, color: i > 4 ? look.c[1] : look.c[3], fill: look.c[4] })));
    for (let wk = 0; wk < weeks; wk++) {
      const row = [];
      for (let i = 0; i < 7; i++) {
        const day = wk * 7 + i - offset + 1;
        const t = day >= 1 && day <= days ? String(day) : '';
        row.push(t ? cell(t, { color: i > 4 ? look.c[1] : '#000000', align: compact ? 'center' : 'right', valign: compact ? 'middle' : 'top' }) : { html: EMPTY_CELL });
      }
      cells.push(row);
    }
    const R = rows.length, C = 7, line = { c: '#bfbfbf', w: 0.5 };
    const borders = {
      h: Array.from({ length: R + 1 }, (_x, r) => Array.from({ length: C }, () => (r === 0 ? null : { ...line }))),
      v: Array.from({ length: C + 1 }, (_x, c) => Array.from({ length: R }, (_y, r) => (r === 0 && c > 0 && c < C ? null : r === 0 ? null : { ...line }))),
    };
    return { type: 'table', x: 0, y: 0, w, h: rows.reduce((a, b) => a + b, 0), cols: Array(7).fill(w / 7), rows, cells, borders, pad: compact ? [1, 2, 1, 2] : [2, 4, 2, 4] };
  }

  async function askMonth() {
    const now = new Date();
    const opts = MONTHS.map((m, i) => `<option value="${i}"${i === now.getMonth() ? ' selected' : ''}>${m}</option>`).join('');
    const r = await dialog('Kalender', `<label>Monat <select id="cal-m">${opts}</select></label>
      <label>Jahr <input id="cal-y" type="number" min="1900" max="2200" value="${now.getFullYear()}"></label>`, ['Einfügen', 'Abbrechen']);
    if (r !== 0) return null;
    return { year: Math.round(+$('#cal-y').value) || now.getFullYear(), month: +$('#cal-m').value };
  }

  // make(pg, look, opts) returns objects in page coordinates.
  const BUILTIN_BLOCKS = [
    { id: 'b-head-band', name: 'Kopfzeile Farbband', cat: 'Kopfzeilen', make: (pg, L) => [
      bRect(0, 0, pg.w, 86, L.c[0]),
      bRect(0, 86, pg.w, 6, L.c[1]),
      bText(36, 18, pg.w - 72, 40, bPara(bSpan('Überschrift', 28, { font: L.head, color: '#ffffff', bold: true })), { pad: [0, 0, 0, 0] }),
      bText(36, 58, pg.w - 72, 20, bPara(bSpan('Untertitel oder Datum', 12, { font: L.body, color: L.c[4] })), { pad: [0, 0, 0, 0] }),
    ] },
    { id: 'b-head-line', name: 'Kopfzeile mit Linie', cat: 'Kopfzeilen', make: (pg, L) => [
      bText(36, 30, pg.w * 0.6, 34, bPara(bSpan('Überschrift', 24, { font: L.head, color: L.c[3], bold: true })), { pad: [0, 0, 0, 0], valign: 'bottom' }),
      bText(pg.w * 0.6 + 36, 30, pg.w * 0.4 - 72, 34, bPara(`<span style="font-family:'${L.body}';font-size:10pt;color:${L.c[0]}">${bField('@Firma')}</span>`, 'right'), { pad: [0, 0, 0, 0], valign: 'bottom' }),
      bRect(36, 68, pg.w - 72, 2, L.c[0]),
    ] },
    { id: 'b-foot', name: 'Fußzeile mit Seitenzahl', cat: 'Kopfzeilen', make: (pg, L) => [
      bRect(36, pg.h - 46, pg.w - 72, 0.75, L.c[1]),
      bText(36, pg.h - 42, pg.w - 72 - 80, 18, bPara(`<span style="font-family:'${L.body}';font-size:9pt;color:${L.c[3]}">${bField('@Firma')} · ${bField('@Web')}</span>`), { pad: [0, 0, 0, 0] }),
      bText(pg.w - 36 - 80, pg.h - 42, 80, 18, bPara(`<span style="font-family:'${L.body}';font-size:9pt;color:${L.c[3]}">Seite <span class="field" contenteditable="false" data-field="#Seite">#</span></span>`, 'right'), { pad: [0, 0, 0, 0] }),
    ] },
    { id: 'b-logo-round', name: 'Logo rund (Initialen)', cat: 'Logos', make: (pg, L) => {
      const s = 84, x = (pg.w - s) / 2, y = (pg.h - s) / 2;
      return [
        { type: 'shape', x, y, w: s, h: s, vw: s, vh: s, d: `M0,${s / 2} A${s / 2},${s / 2} 0 1 0 ${s},${s / 2} A${s / 2},${s / 2} 0 1 0 0,${s / 2} Z`, fill: L.c[0], stroke: L.c[1], strokeWidth: 3 },
        bText(x, y, s, s, bPara(bSpan('AB', 30, { font: L.head, color: '#ffffff', bold: true }), 'center'), { valign: 'middle', pad: [0, 0, 0, 0] }),
      ];
    } },
    { id: 'b-logo-name', name: 'Wortmarke mit Slogan', cat: 'Logos', make: (pg, L) => {
      const x = (pg.w - 220) / 2, y = (pg.h - 60) / 2;
      return [
        bRect(x, y, 10, 60, L.c[1]),
        bText(x + 16, y, 204, 36, bPara(`<span style="font-family:'${L.head}';font-size:22pt;color:${L.c[0]};font-weight:bold">${bField('@Firma')}</span>`), { pad: [0, 0, 0, 0], valign: 'bottom' }),
        bText(x + 16, y + 38, 204, 22, bPara(`<span style="font-family:'${L.body}';font-size:10pt;color:${L.c[3]};font-style:italic">${bField('@Slogan')}</span>`), { pad: [0, 0, 0, 0] }),
      ];
    } },
    { id: 'b-cal-month', name: 'Monatskalender', cat: 'Kalender', ask: true, make: (pg, L, o) => {
      const w = Math.min(pg.w - 72, 480);
      const t = calendarTable(o.year, o.month, w, L, false);
      t.x = (pg.w - w) / 2; t.y = (pg.h - t.h) / 2;
      return [t];
    } },
    { id: 'b-cal-mini', name: 'Minikalender', cat: 'Kalender', ask: true, make: (pg, L, o) => {
      const t = calendarTable(o.year, o.month, 150, L, true);
      t.x = (pg.w - 150) / 2; t.y = (pg.h - t.h) / 2;
      return [t];
    } },
    { id: 'b-address', name: 'Adressblock (Unternehmen)', cat: 'Sonstige', make: (pg, L) => {
      const x = (pg.w - 200) / 2, y = (pg.h - 96) / 2;
      const line = (f, opt = {}) => bPara(`<span style="font-family:'${opt.head ? L.head : L.body}';font-size:${opt.size || 10}pt;color:${opt.color || L.c[3]}${opt.bold ? ';font-weight:bold' : ''}">${bField(f)}</span>`);
      return [
        bRect(x, y, 4, 96, L.c[0]),
        bText(x + 10, y, 190, 96, line('@Firma', { head: true, size: 13, bold: true, color: L.c[0] }) + line('@Adresse') + line('@Telefon') + line('@E-Mail') + line('@Web'), { pad: [2, 2, 2, 2] }),
      ];
    } },
    { id: 'b-coupon', name: 'Gutschein-Coupon', cat: 'Sonstige', make: (pg, L) => {
      const w = 260, h = 120, x = (pg.w - w) / 2, y = (pg.h - h) / 2;
      return [
        bRect(x, y, w, h, L.c[4], L.c[0], 1.5, { dash: 'dash' }),
        bText(x + 8, y + 6, 30, 22, bPara(bSpan('✂', 14, { font: L.body, color: L.c[0] })), { pad: [0, 0, 0, 0] }),
        bText(x + 16, y + 14, w - 32, 32, bPara(bSpan('GUTSCHEIN', 20, { font: L.head, color: L.c[0], bold: true, ls: 2 }), 'center'), { pad: [0, 0, 0, 0] }),
        bText(x + 16, y + 46, w - 32, 40, bPara(bSpan('10 % Rabatt', 26, { font: L.head, color: L.c[1], bold: true }), 'center'), { pad: [0, 0, 0, 0], valign: 'middle' }),
        bText(x + 16, y + 90, w - 32, 20, bPara(bSpan('Gültig bis 31.12. · Nicht mit anderen Aktionen kombinierbar', 8, { font: L.body, color: L.c[3] }), 'center'), { pad: [0, 0, 0, 0] }),
      ];
    } },
    { id: 'b-quote', name: 'Hinweiskasten', cat: 'Sonstige', make: (pg, L) => {
      const w = 240, h = 90, x = (pg.w - w) / 2, y = (pg.h - h) / 2;
      return [
        bRect(x, y, w, h, L.c[4]),
        bRect(x, y, 5, h, L.c[1]),
        bText(x + 14, y + 8, w - 22, h - 16, bPara(bSpan('Gut zu wissen', 13, { font: L.head, color: L.c[0], bold: true })) + bPara(bSpan('Hier steht ein kurzer Hinweis, ein Zitat oder ein Tipp für die Leser.', 10, { font: L.body, color: L.c[3] })), { pad: [0, 0, 0, 0] }),
      ];
    } },
  ];

  async function loadUserBlocks() {
    if (userBlocks) return userBlocks;
    let list = null;
    if (api && api.blocksLoad) { try { list = await api.blocksLoad(); } catch (_) { list = null; } }
    if (!list) { try { list = JSON.parse(localStorage.getItem(BLOCK_KEY) || '[]'); } catch (_) { list = []; } }
    userBlocks = Array.isArray(list) ? list.filter((b) => b && Array.isArray(b.objects)) : [];
    return userBlocks;
  }

  async function storeUserBlocks() {
    if (api && api.blocksSave) { try { await api.blocksSave(userBlocks); return true; } catch (e) { status('Bausteine konnten nicht gespeichert werden: ' + e.message); return false; } }
    try { localStorage.setItem(BLOCK_KEY, JSON.stringify(userBlocks)); return true; } catch (e) { status('Bausteine konnten nicht gespeichert werden: ' + e.message); return false; }
  }

  // Objects of a block relative to their bounding box (x0, y0 = where it was made).
  function normBlock(objs) {
    const b = bboxOf(objs);
    return { w: Math.max(b.w, 1), h: Math.max(b.h, 1), x0: b.x, y0: b.y, objects: objs.map((o) => ({ ...clone(o), x: o.x - b.x, y: o.y - b.y })) };
  }

  function builtinBlockObjects(bl, pg, opts) {
    return normBlock(bl.make(pg, schemeLook(), opts || { year: new Date().getFullYear(), month: new Date().getMonth() }));
  }

  function blockThumb(nb, box = [150, 96]) {
    const s = Math.min(box[0] / (nb.w * PX), box[1] / (nb.h * PX), 1.2);
    const page = { w: nb.w, h: nb.h, objects: nb.objects.map((o, i) => ({ ...o, id: 'bt' + i + '_' + Math.random().toString(36).slice(2, 6) })), noMaster: true };
    const pg = renderPage(page, s, false);
    pg.classList.add('block-thumb', 'interactive');
    fillFields(pg, null);
    return pg;
  }

  async function insertBlock(bl, user) {
    if (state.editing) finishEditing();
    const pg = curPage();
    let nb;
    if (user) {
      nb = { ...bl, objects: clone(bl.objects) };
      nb.x0 = (pg.w - nb.w) / 2; nb.y0 = (pg.h - nb.h) / 2;
    } else {
      let opts = null;
      if (bl.ask) { opts = await askMonth(); if (!opts) return; }
      nb = builtinBlockObjects(bl, pg, opts);
    }
    checkpoint();
    const ids = [];
    const idMap = {};
    for (const o of nb.objects) idMap[o.id || ''] = null;
    const objs = nb.objects.map((src) => {
      const o = clone(src);
      const old = o.id;
      o.id = freshId();
      if (old) idMap[old] = o.id;
      o.x += nb.x0; o.y += nb.y0;
      if (o.type === 'image' && o.src) { o.asset = storeAsset(o.src); delete o.src; }
      return o;
    });
    for (const o of objs) {
      if (o.next) { if (idMap[o.next]) o.next = idMap[o.next]; else delete o.next; }
      pg.objects.push(o); ids.push(o.id);
    }
    if (objs.length > 1 && !objs.some((o) => o.group)) { const g = newGroupId(); for (const o of objs) o.group = g; } else remapGroups(objs);
    renderCanvas(); renderThumbs();
    setSelection(ids);
    status(`Baustein „${bl.name}“ eingefügt.`);
  }

  async function saveBlockDialog() {
    if (state.editing) finishEditing();
    const sel = selObjs();
    if (!sel.length) { status('Bitte zuerst die Objekte markieren, die als Baustein gespeichert werden sollen.'); return; }
    const cats = BLOCK_CATS.map((c) => `<option${c === 'Sonstige' ? ' selected' : ''}>${c}</option>`).join('');
    const r = await dialog('Als Baustein speichern', `
      <label>Name <input id="bs-name" type="text" value="Mein Baustein"></label>
      <label>Kategorie <select id="bs-cat">${cats}</select></label>
      <div class="hint">${sel.length} Objekt(e). Bilder werden mitgespeichert. Bausteine stehen in allen Dokumenten unter Einfügen › Bausteine zur Verfügung.</div>`, ['Speichern', 'Abbrechen']);
    if (r !== 0) return;
    const name = $('#bs-name').value.trim() || 'Baustein';
    const objs = sel.map((o) => {
      const c = flowCopy(o);
      if (c.type === 'image') { c.src = pubImgSrc(o); delete c.asset; } // blocks keep their pictures inline
      return c;
    });
    const nb = normBlock(objs);
    await loadUserBlocks();
    userBlocks.push({ id: 'u' + Date.now().toString(36), name, cat: $('#bs-cat').value, w: nb.w, h: nb.h, objects: nb.objects, created: Date.now() });
    if (await storeUserBlocks()) status(`Baustein „${name}“ gespeichert.`);
  }

  async function blocksGallery(onlyCat) {
    hideBackstage();
    if (state.editing) finishEditing();
    await loadUserBlocks();
    let cat = onlyCat || 'Alle';
    let picked = null;
    const pg = curPage();
    const fill = (body) => {
      const grid = $('.bl-grid', body);
      grid.innerHTML = '';
      $$('.bl-tabs button', body).forEach((b) => b.classList.toggle('on', b.dataset.cat === cat));
      const items = [
        ...BUILTIN_BLOCKS.map((b) => ({ b, user: false })),
        ...userBlocks.map((b) => ({ b, user: true })),
      ].filter((it) => cat === 'Alle' || it.b.cat === cat || (cat === 'Eigene' && it.user));
      for (const it of items) {
        const card = el('div', 'bl-card', grid);
        card.title = it.b.name + ' – klicken zum Einfügen';
        const th = el('div', 'bl-th', card);
        try { th.appendChild(blockThumb(it.user ? it.b : builtinBlockObjects(it.b, pg))); } catch (e) { th.textContent = '?'; }
        const lab = el('div', 'bl-name', card);
        lab.textContent = it.b.name;
        el('small', null, lab).textContent = it.b.cat + (it.user ? ' · eigener' : '');
        card.addEventListener('click', (e) => {
          if (e.target.closest('.bl-del')) return;
          picked = it;
          $('#dialog .buttons button:last-child').click();
        });
        if (it.user) {
          const del = el('button', 'bl-del', card);
          del.title = 'Baustein löschen';
          del.innerHTML = '&times;';
          del.addEventListener('click', async () => {
            if (!confirm(`Baustein „${it.b.name}“ löschen?`)) return;
            userBlocks.splice(userBlocks.indexOf(it.b), 1);
            await storeUserBlocks();
            fill(body);
          });
        }
      }
      if (!items.length) grid.innerHTML = '<p class="hint">Hier gibt es noch keine Bausteine. Objekte markieren und „Auswahl als Baustein speichern“ wählen.</p>';
    };
    const tabs = ['Alle', ...BLOCK_CATS, 'Eigene'].map((c) => `<button type="button" data-cat="${c}">${c}</button>`).join('');
    const r = await pubWideDialog('Bausteine', `<div class="bl-tabs">${tabs}</div><div class="bl-grid"></div>
      <div class="hint">Klicken fügt den Baustein auf der aktuellen Seite ein. Farben und Schriften folgen dem Schema des Dokuments.</div>`,
    ['Auswahl als Baustein speichern …', 'Schließen'], (body) => {
      $('.bl-tabs', body).addEventListener('click', (e) => { const b = e.target.closest('[data-cat]'); if (b) { cat = b.dataset.cat; fill(body); } });
      fill(body);
    });
    if (picked) { await insertBlock(picked.b, picked.user); return; }
    if (r === 0) saveBlockDialog();
  }

  async function insertCalendar() {
    await insertBlock(BUILTIN_BLOCKS.find((b) => b.id === 'b-cal-month'), false);
  }

  // ===== 4. Katalog (several records per sheet) and Adressliste =====

  function catalogDefaults(page) {
    const small = page.w < 420 && page.h < 420;
    if (small) {
      const sheet = 'A4';
      const [SW, SH] = SHEETS[sheet];
      const m = mmToPt(10);
      const cols = Math.max(1, Math.floor((SW - 2 * m) / page.w)), rows = Math.max(1, Math.floor((SH - 2 * m) / page.h));
      return { mode: 'page', sheet, land: false, rows, cols, gx: 0, gy: 0, ml: (SW - cols * page.w) / 2, mt: (SH - rows * page.h) / 2, cw: page.w, ch: page.h, marks: true };
    }
    const m = mmToPt(10), rows = 4, cols = 2;
    return { mode: 'area', sheet: 'A4', land: false, rows, cols, gx: 0, gy: 0, ml: m, mt: m, cw: (page.w - 2 * m) / cols, ch: (page.h - 2 * m) / rows, marks: false };
  }

  function catalogSettings() {
    const page = state.doc.pages[state.page];
    const c = state.doc.catalog;
    return c && typeof c === 'object' ? { ...catalogDefaults(page), ...c } : catalogDefaults(page);
  }

  function catalogSheetSize(cat, page) {
    if (cat.mode !== 'page') return { w: page.w, h: page.h };
    const [a, b] = SHEETS[cat.sheet] || SHEETS.A4;
    return cat.land ? { w: b, h: a } : { w: a, h: b };
  }

  function catalogTemplate(cat, page) {
    const inCell = (o) => { const cx = o.x + o.w / 2, cy = o.y + o.h / 2; return cx >= cat.ml && cx <= cat.ml + cat.cw && cy >= cat.mt && cy <= cat.mt + cat.ch; };
    const tmpl = cat.mode === 'page' ? page.objects : page.objects.filter(inCell);
    return { tmpl, rest: cat.mode === 'page' ? [] : page.objects.filter((o) => !tmpl.includes(o)) };
  }

  // One sheet: static objects once, the template once per record.
  function renderCatalogSheet(cat, page, records, s, sheets, zoom) {
    const per = cat.rows * cat.cols;
    const S = catalogSheetSize(cat, page);
    const { tmpl, rest } = catalogTemplate(cat, page);
    const z = zoom * PX;
    let base;
    if (cat.mode === 'page') {
      base = el('div', 'page');
      Object.assign(base.style, { width: S.w * z + 'px', height: S.h * z + 'px' });
    } else {
      base = renderPage({ ...page, objects: rest }, zoom, false);
      fillFields(base, records[s * per] || null);
      fillPageNumbers(base, s + 1, sheets);
    }
    base.classList.add('catalog-sheet');
    const cellPage = cat.mode === 'page' ? page : { w: page.w, h: page.h, objects: tmpl, noMaster: true };
    for (let k = 0; k < per; k++) {
      const ri = s * per + k;
      if (ri >= records.length) break;
      const r = Math.floor(k / cat.cols), c = k % cat.cols;
      const cell = el('div', 'catalog-cell', base);
      Object.assign(cell.style, { left: (cat.ml + c * (cat.cw + cat.gx)) * z + 'px', top: (cat.mt + r * (cat.ch + cat.gy)) * z + 'px', width: cat.cw * z + 'px', height: cat.ch * z + 'px' });
      const sub = renderPage(cellPage, zoom, false);
      const ox = cat.mode === 'page' ? 0 : cat.ml, oy = cat.mode === 'page' ? 0 : cat.mt;
      Object.assign(sub.style, { position: 'absolute', left: -ox * z + 'px', top: -oy * z + 'px', boxShadow: 'none', breakAfter: 'auto', pageBreakAfter: 'auto' });
      if (cat.mode !== 'page') sub.style.background = 'transparent';
      fillFields(sub, records[ri]);
      fillPageNumbers(sub, s + 1, sheets);
      layoutFlow(sub, records[ri]);
      cell.appendChild(sub);
    }
    if (cat.marks) {
      const xs = new Set(), ys = new Set();
      for (let c = 0; c < cat.cols; c++) { xs.add(cat.ml + c * (cat.cw + cat.gx)); xs.add(cat.ml + c * (cat.cw + cat.gx) + cat.cw); }
      for (let r = 0; r < cat.rows; r++) { ys.add(cat.mt + r * (cat.ch + cat.gy)); ys.add(cat.mt + r * (cat.ch + cat.gy) + cat.ch); }
      const gw = cat.cols * cat.cw + (cat.cols - 1) * cat.gx, gh = cat.rows * cat.ch + (cat.rows - 1) * cat.gy;
      const holder = el('div', 'catalog-marks', base);
      holder.style.transform = `scale(${zoom})`;
      const len = Math.min(14, Math.max(4, Math.min(cat.ml, cat.mt) - 4)), off = 2;
      const mark = (x, y, w, h) => { const m = el('div', 'crop-mark', holder); Object.assign(m.style, { left: x * PX + 'px', top: y * PX + 'px', width: w * PX + 'px', height: h * PX + 'px' }); };
      for (const x of xs) { mark(x, cat.mt - off - len, 0, len); mark(x, cat.mt + gh + off, 0, len); }
      for (const y of ys) { mark(cat.ml - off - len, y, len, 0); mark(cat.ml + gw + off, y, len, 0); }
    }
    return base;
  }

  function catalogSheetCount(cat, records) { return Math.max(1, Math.ceil(records.length / Math.max(1, cat.rows * cat.cols))); }

  function prepareCatalogPrint(cat) {
    if (state.editing) finishEditing();
    const page = state.doc.pages[Math.min(cat.page || 0, state.doc.pages.length - 1)];
    const records = mergeRows();
    const root = $('#print-root');
    root.innerHTML = '';
    const n = catalogSheetCount(cat, records);
    for (let s = 0; s < n; s++) root.appendChild(renderCatalogSheet(cat, page, records, s, n, 1));
    const S = catalogSheetSize(cat, page);
    let st = $('#page-size-style');
    if (!st) { st = el('style', null, document.head); st.id = 'page-size-style'; }
    st.textContent = `@page { size: ${S.w}pt ${S.h}pt; margin: 0; }`;
    root.style.display = 'block';
    flowFix(root);
    layoutTabs(root);
    polBaselineApply(root); // 1.8
    clipOverflowAll(root);
    root.style.display = '';
    return S;
  }

  async function catalogOutput(cat, kind) {
    if (!mergeRows().length) { status('Bitte zuerst eine Datenquelle laden oder eine Adressliste erstellen.'); return; }
    const S = prepareCatalogPrint(cat);
    await loadPrintFonts();
    if (kind === 'pdf') {
      if (api) {
        const out = await api.exportPdf({ suggestedName: state.name.replace(/\.pbe$/i, '') + ' (Katalog).pdf', widthIn: S.w / 72, heightIn: S.h / 72 });
        if (out) status('PDF gespeichert: ' + out);
      } else window.print();
    } else if (api) await api.print(); else window.print();
  }

  async function catalogDialog() {
    hideBackstage();
    if (state.editing) finishEditing();
    const page = state.doc.pages[state.page];
    let cat = catalogSettings();
    cat.page = state.page;
    const records = mergeRows();
    let sheetNo = 0;
    const num = (id, v, step = 1) => `<input id="${id}" type="number" step="${step}" value="${v}">`;
    const sheetOpts = ['A4', 'A3', 'A5'].map((s) => `<option value="${s}">${s}</option>`).join('');
    const body = `<div class="cat-dlg"><div class="cat-form">
      <label>Wiederholen <select id="cg-mode"><option value="area">Bereich dieser Seite</option><option value="page">ganze Seite auf Bogen</option></select></label>
      <label class="cg-page">Bogen <span><select id="cg-sheet" style="width:70px">${sheetOpts}</select> <select id="cg-land" style="width:80px"><option value="0">hoch</option><option value="1">quer</option></select></span></label>
      <label>Zeilen × Spalten <span>${num('cg-rows', cat.rows)} × ${num('cg-cols', cat.cols)}</span></label>
      <label>Rand oben / links (mm) <span>${num('cg-mt', ptToMm(cat.mt).toFixed(1), 0.5)} ${num('cg-ml', ptToMm(cat.ml).toFixed(1), 0.5)}</span></label>
      <label>Abstand senkr. / waagr. (mm) <span>${num('cg-gy', ptToMm(cat.gy).toFixed(1), 0.5)} ${num('cg-gx', ptToMm(cat.gx).toFixed(1), 0.5)}</span></label>
      <label class="cg-area">Bereich Höhe / Breite (mm) <span>${num('cg-ch', ptToMm(cat.ch).toFixed(1), 0.5)} ${num('cg-cw', ptToMm(cat.cw).toFixed(1), 0.5)}</span></label>
      <label>Schnittmarken <input id="cg-marks" type="checkbox"${cat.marks ? ' checked' : ''} style="width:auto"></label>
      <p><button type="button" id="cg-auto">Bereich an Seite anpassen</button></p>
      <div class="hint" id="cg-info"></div>
      <div class="hint">Vorlagenbereich: alles, was im ersten Feld (oben links, im Editor gestrichelt) liegt, wird für jeden Datensatz wiederholt. Alles andere erscheint einmal pro Bogen.</div>
      </div><div class="cat-prev"><div id="cg-view"></div><div class="cat-nav"><button type="button" id="cg-prev">◀</button><span id="cg-no"></span><button type="button" id="cg-next">▶</button></div></div></div>`;
    const read = () => {
      const g = (id) => +$('#' + id).value || 0;
      const n = {
        ...cat, mode: $('#cg-mode').value, sheet: $('#cg-sheet').value, land: $('#cg-land').value === '1',
        rows: Math.max(1, Math.min(40, Math.round(g('cg-rows')))), cols: Math.max(1, Math.min(20, Math.round(g('cg-cols')))),
        mt: mmToPt(g('cg-mt')), ml: mmToPt(g('cg-ml')), gy: mmToPt(g('cg-gy')), gx: mmToPt(g('cg-gx')),
        ch: Math.max(mmToPt(2), mmToPt(g('cg-ch'))), cw: Math.max(mmToPt(2), mmToPt(g('cg-cw'))), marks: $('#cg-marks').checked,
      };
      if (n.mode === 'page') { n.cw = page.w; n.ch = page.h; }
      return n;
    };
    const autoFit = () => {
      const n = read();
      if (n.mode === 'page') {
        const S = catalogSheetSize(n, page);
        n.cols = Math.max(1, Math.min(n.cols, Math.floor((S.w + n.gx) / (page.w + n.gx))));
        n.rows = Math.max(1, Math.min(n.rows, Math.floor((S.h + n.gy) / (page.h + n.gy))));
        n.ml = (S.w - n.cols * page.w - (n.cols - 1) * n.gx) / 2; n.mt = (S.h - n.rows * page.h - (n.rows - 1) * n.gy) / 2;
        $('#cg-ml').value = ptToMm(n.ml).toFixed(1); $('#cg-mt').value = ptToMm(n.mt).toFixed(1);
        $('#cg-cols').value = n.cols; $('#cg-rows').value = n.rows;
      } else {
        $('#cg-cw').value = ptToMm((page.w - 2 * n.ml - (n.cols - 1) * n.gx) / n.cols).toFixed(1);
        $('#cg-ch').value = ptToMm((page.h - 2 * n.mt - (n.rows - 1) * n.gy) / n.rows).toFixed(1);
      }
    };
    const upd = () => {
      const n = read();
      $$('.cg-page').forEach((x) => { x.style.display = n.mode === 'page' ? '' : 'none'; });
      $$('.cg-area').forEach((x) => { x.style.display = n.mode === 'page' ? 'none' : ''; });
      const recs = records.length ? records : [null];
      const sheets = catalogSheetCount(n, recs);
      sheetNo = Math.min(sheetNo, sheets - 1);
      const S = catalogSheetSize(n, page);
      const view = $('#cg-view');
      view.innerHTML = '';
      const zoom = Math.min(300 / (S.w * PX), 380 / (S.h * PX));
      const sh = renderCatalogSheet(n, page, recs.length === 1 && !recs[0] ? Array(n.rows * n.cols).fill(null) : recs, sheetNo, sheets, zoom);
      view.appendChild(sh);
      layoutTabs(sh);
      $('#cg-no').textContent = `Bogen ${sheetNo + 1} von ${sheets}`;
      const gw = n.ml + n.cols * n.cw + (n.cols - 1) * n.gx, gh = n.mt + n.rows * n.ch + (n.rows - 1) * n.gy;
      $('#cg-info').innerHTML = `${n.rows * n.cols} pro Bogen · ${records.length ? `${records.length} Datensätze → ${sheets} Bögen` : 'keine Datenquelle (Vorschau mit Feldnamen)'}`
        + (gw > S.w + 0.5 || gh > S.h + 0.5 ? '<br><b style="color:#c00000">Das Raster ist größer als der Bogen.</b>' : '');
    };
    const r = await pubWideDialog('Katalog: mehrere Datensätze pro Bogen', body, ['Speichern', 'Als PDF …', 'Drucken …', 'Katalog entfernen', 'Abbrechen'], (b) => {
      $('#cg-mode', b).value = cat.mode; $('#cg-sheet', b).value = cat.sheet || 'A4'; $('#cg-land', b).value = cat.land ? '1' : '0';
      b.addEventListener('input', upd);
      b.addEventListener('change', (e) => { if (e.target.id === 'cg-mode' || e.target.id === 'cg-sheet' || e.target.id === 'cg-land') autoFit(); upd(); });
      $('#cg-auto', b).addEventListener('click', () => { autoFit(); upd(); });
      $('#cg-prev', b).addEventListener('click', () => { if (sheetNo > 0) { sheetNo--; upd(); } });
      $('#cg-next', b).addEventListener('click', () => { sheetNo++; upd(); });
      upd();
    });
    if (r === 4 || r < 0) return;
    if (r === 3) {
      if (state.doc.catalog) { checkpoint(); delete state.doc.catalog; renderCanvas(); status('Katalog-Einstellungen entfernt.'); }
      return;
    }
    cat = read();
    checkpoint();
    state.doc.catalog = cat;
    renderCanvas();
    if (r === 1) await catalogOutput(cat, 'pdf');
    else if (r === 2) await catalogOutput(cat, 'print');
    else status('Katalog-Einstellungen gespeichert.');
  }

  // Dashed cells on the canvas show the template area.
  function drawCatalogOverlay() {
    const p = $('#current-page');
    const cat = state.doc && state.doc.catalog;
    if (!p || !cat || cat.mode === 'page' || state.editMaster || (cat.page || 0) !== state.page || $('.cat-overlay', p)) return;
    const inner = $('.inner', p);
    const ov = el('div', 'cat-overlay', inner);
    for (let k = 0; k < cat.rows * cat.cols; k++) {
      const r = Math.floor(k / cat.cols), c = k % cat.cols;
      const d = el('div', 'cat-cell' + (k ? '' : ' first'), ov);
      Object.assign(d.style, { left: (cat.ml + c * (cat.cw + cat.gx)) * PX + 'px', top: (cat.mt + r * (cat.ch + cat.gy)) * PX + 'px', width: cat.cw * PX + 'px', height: cat.ch * PX + 'px' });
      if (!k) d.dataset.label = 'Vorlagenbereich (Katalog)';
    }
  }

  // --- address list editor ---

  const ADDR_COLS = ['Anrede', 'Vorname', 'Nachname', 'Firma', 'Straße', 'PLZ', 'Ort', 'E-Mail'];

  function csvCell(v) {
    v = String(v == null ? '' : v);
    return /[;"\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }

  function toCsv(cols, rows) {
    return '﻿' + [cols.map(csvCell).join(';'), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(';'))].join('\r\n') + '\r\n';
  }

  async function addressListDialog() {
    hideBackstage();
    if (state.editing) finishEditing();
    const m = state.doc.merge;
    let cols, rows;
    if (m && m.columns && m.columns.length && m.type !== 'numbers') {
      cols = m.columns.slice();
      rows = (m.rows || []).map((r) => cols.map((c) => (r[c] == null ? '' : String(r[c]))));
    } else {
      cols = ADDR_COLS.slice();
      rows = [cols.map(() => '')];
    }
    let listName = m && m.type === 'list' ? m.name : 'Adressliste';
    const sync = (body) => {
      cols = $$('thead textarea', body).map((t) => t.value.trim() || 'Spalte');
      rows = $$('tbody tr', body).map((tr) => $$('textarea', tr).map((t) => t.value));
    };
    const draw = (body) => {
      const head = cols.map((c, i) => `<th><textarea rows="1" spellcheck="false">${escHtml(c)}</textarea><button type="button" class="al-x" data-col="${i}" title="Spalte löschen">&times;</button></th>`).join('');
      const bodyRows = rows.map((r, ri) => `<tr>${cols.map((_c, ci) => `<td><textarea rows="1">${escHtml(r[ci] || '')}</textarea></td>`).join('')}<td class="al-rx"><button type="button" class="al-x" data-row="${ri}" title="Zeile löschen">&times;</button></td></tr>`).join('');
      $('.al-wrap', body).innerHTML = `<table class="al-table"><thead><tr>${head}<th></th></tr></thead><tbody>${bodyRows}</tbody></table>`;
      $('#al-count', body).textContent = `${rows.length} Einträge, ${cols.length} Spalten`;
    };
    const r = await pubWideDialog('Adressliste erstellen oder bearbeiten', `
      <label class="al-name">Name der Liste <input id="al-name" type="text" value="${escHtml(listName)}"></label>
      <div class="al-wrap"></div>
      <div class="al-bar"><button type="button" id="al-addrow">+ Zeile</button><button type="button" id="al-addcol">+ Spalte</button><button type="button" id="al-csv">Als CSV speichern …</button><span id="al-count" class="hint"></span></div>
      <div class="hint">Die erste Zeile enthält die Feldnamen. „Übernehmen“ verwendet die Liste als Datenquelle des Seriendrucks; sie wird im Dokument gespeichert.</div>`,
    ['Übernehmen', 'Abbrechen'], (body) => {
      draw(body);
      body.addEventListener('click', async (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        sync(body);
        if (b.id === 'al-addrow') { rows.push(cols.map(() => '')); draw(body); const t = $$('tbody tr:last-child textarea', body)[0]; if (t) t.focus(); }
        else if (b.id === 'al-addcol') { cols.push('Spalte ' + (cols.length + 1)); rows.forEach((x) => x.push('')); draw(body); }
        else if (b.dataset.row !== undefined) { rows.splice(+b.dataset.row, 1); draw(body); }
        else if (b.dataset.col !== undefined) { if (cols.length < 2) return; const i = +b.dataset.col; cols.splice(i, 1); rows.forEach((x) => x.splice(i, 1)); draw(body); }
        else if (b.id === 'al-csv') {
          const objRows = rows.map((x) => Object.fromEntries(cols.map((c, i) => [c, x[i] || ''])));
          const name = ($('#al-name').value.trim() || 'Adressliste').replace(/[\\/:*?"<>|]/g, '_') + '.csv';
          const text = toCsv(cols, objRows);
          if (api && api.saveTextAs) { const out = await api.saveTextAs(name, text, 'CSV (Semikolon getrennt)', 'csv'); if (out) status('Adressliste gespeichert: ' + out); }
          else pubDownload(name, text, 'text/csv');
        }
      });
      // Enter moves to the cell below, Tab works as usual.
      body.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.target.tagName !== 'TEXTAREA' || e.shiftKey) return;
        e.preventDefault();
        const td = e.target.closest('td, th');
        const tr = td.parentElement;
        const ci = [...tr.children].indexOf(td);
        let next = tr.parentElement.tagName === 'THEAD' ? $('tbody tr', body) : tr.nextElementSibling;
        if (!next) { sync(body); rows.push(cols.map(() => '')); draw(body); next = $$('tbody tr', body).pop(); }
        const t = next && next.children[ci] && $('textarea', next.children[ci]);
        if (t) t.focus();
      });
    });
    if (r !== 0) return;
    sync($('#dialog .body'));
    listName = $('#al-name').value.trim() || 'Adressliste';
    // unique, non-empty column names
    const seen = new Set();
    cols = cols.map((c) => { let n = c, k = 2; while (seen.has(n)) n = c + ' ' + k++; seen.add(n); return n; });
    const objRows = rows.filter((x) => x.some((v) => String(v).trim())).map((x) => Object.fromEntries(cols.map((c, i) => [c, x[i] || ''])));
    setMerge({ type: 'list', name: listName, columns: cols, rows: objRows });
  }

  // ===== 5. Farb- und Schriftschemas =====

  const DEFAULT_SCHEME = ['#2d4a6b', '#85b2e6', '#d75ed6', '#262626', '#f2f2f2'];
  const SCHEME_SLOTS = ['Hauptfarbe', 'Akzent 1', 'Akzent 2', 'Dunkel (Text)', 'Hell (Fläche)'];
  const COLOR_SCHEMES = [
    ['Ozean', ['#1b4f72', '#2e86c1', '#f39c12', '#17202a', '#eaf2f8']],
    ['Wald', ['#1e5631', '#4c9a2a', '#c9a227', '#1b2615', '#eef6e8']],
    ['Abendrot', ['#b03a2e', '#e67e22', '#f4d03f', '#3b1f1f', '#fdf2e9']],
    ['Lavendel', ['#6c3483', '#a569bd', '#e59866', '#2c1a33', '#f5eef8']],
    ['Schiefer', ['#34495e', '#5d6d7e', '#48c9b0', '#1c2833', '#f2f4f4']],
    ['Herbst', ['#873600', '#ca6f1e', '#9a7d0a', '#2e1a0e', '#fbf3e6']],
    ['Kirsche', ['#922b3e', '#d35d6e', '#5b8c85', '#2b1015', '#fbeef0']],
    ['Minze', ['#117a65', '#45b39d', '#e8836f', '#0e2a24', '#e8f8f5']],
    ['Sand', ['#9c640c', '#c9a227', '#5d6d7e', '#2d2410', '#fcf8ec']],
    ['Nacht', ['#1a237e', '#3949ab', '#ffb300', '#0d1033', '#e8eaf6']],
    ['Zitrus', ['#d35400', '#f1c40f', '#27ae60', '#2d2a12', '#fefbe9']],
    ['Beere', ['#880e4f', '#c2185b', '#7b1fa2', '#26091a', '#fce4ec']],
  ];
  const FONT_SCHEMES = [
    ['Klassisch', 'Playfair Display', 'Source Sans 3'],
    ['Modern', 'Montserrat', 'Open Sans'],
    ['Sachlich', 'Inter', 'Inter'],
    ['Zeitung', 'Merriweather', 'Lato'],
    ['Elegant', 'Cormorant Garamond', 'Raleway'],
    ['Kräftig', 'Oswald', 'Roboto'],
    ['Plakat', 'Bebas Neue', 'Work Sans'],
    ['Freundlich', 'Quicksand', 'Nunito'],
    ['Verspielt', 'Pacifico', 'Poppins'],
    ['Handschrift', 'Caveat', 'Lato'],
    ['Buch', 'EB Garamond', 'EB Garamond'],
    ['Festlich', 'Great Vibes', 'Lora'],
  ];
  const HEAD_PT = 16; // text from this size on counts as heading

  const COLOR_RE = /#[0-9a-f]{6}\b|#[0-9a-f]{3}\b|rgb\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\)/gi;
  const isColorStr = (s) => /^(#[0-9a-f]{3}|#[0-9a-f]{6}|rgb\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\))$/i.test(s.trim());

  // Calls fn(hex) for every colour in the document's pages; fn returns a replacement or undefined.
  function walkDocColors(fn) {
    const pages = state.doc.pages.concat(state.doc.masters || [], state.doc.master ? [state.doc.master] : []);
    const styleRe = /style="([^"]*)"/g;
    const html = (s) => s.replace(styleRe, (m0, st) => 'style="' + st.replace(COLOR_RE, (c) => fn(toHex(c, c)) || c) + '"');
    const walk = (v, key) => {
      if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) { const r = walk(v[i], key); if (r !== undefined) v[i] = r; } return undefined; }
      if (v && typeof v === 'object') {
        for (const k of Object.keys(v)) {
          if (k === 'id' || k === 'd' || k === 'asset' || k === 'src' || k === 'group' || k === 'next') continue;
          const r = walk(v[k], k);
          if (r !== undefined) v[k] = r;
        }
        return undefined;
      }
      if (typeof v !== 'string') return undefined;
      if (key === 'html') return html(v);
      if (isColorStr(v)) { const n = fn(toHex(v, v)); return n === undefined ? undefined : n; }
      return undefined;
    };
    for (const p of pages) { walk(p.objects); if (p.bg) walk(p.bg); }
  }

  function hexLum(h) {
    const n = parseInt(h.slice(1), 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    return { l: (max + min) / 510, s: max === min ? 0 : (max - min) / (255 - Math.abs(max + min - 255)) };
  }

  // The five colours the document uses most, sorted into the scheme slots.
  function detectSchemeColors() {
    const count = new Map();
    walkDocColors((h) => { if (/^#[0-9a-f]{6}$/.test(h)) count.set(h, (count.get(h) || 0) + 1); });
    const list = [...count.entries()].filter(([h]) => { const { l, s } = hexLum(h); return s > 0.12 && l > 0.06 && l < 0.97; }).sort((a, b) => b[1] - a[1]).map(([h]) => h);
    const slots = [null, null, null, null, null];
    for (const h of list) {
      const { l } = hexLum(h);
      if (l < 0.22 && !slots[3]) slots[3] = h;
      else if (l > 0.86 && !slots[4]) slots[4] = h;
      else { const i = [0, 1, 2].find((k) => !slots[k]); if (i !== undefined) slots[i] = h; }
      if (slots.every(Boolean)) break;
    }
    return slots;
  }

  function currentColors() {
    const s = state.doc.scheme;
    return s && Array.isArray(s.c) && s.c.length === 5 ? s.c.slice() : detectSchemeColors();
  }

  function applyColorScheme(name, colors) {
    if (state.editing) finishEditing();
    const from = currentColors();
    const map = new Map();
    from.forEach((c, i) => { if (c && c.toLowerCase() !== colors[i]) map.set(c.toLowerCase(), colors[i]); });
    checkpoint();
    let n = 0;
    walkDocColors((h) => { const r = map.get(h); if (r) { n++; return r; } return undefined; });
    state.doc.scheme = { ...(state.doc.scheme || {}), colors: name, c: colors.slice() };
    renderAll();
    status(`Farbschema „${name}“ angewendet (${n} Farbstellen geändert).`);
  }

  // Text runs of every text box and table cell: [{ fam, size, len }].
  function walkDocFonts(fn) {
    const pages = state.doc.pages.concat(state.doc.masters || [], state.doc.master ? [state.doc.master] : []);
    const re = /style="([^"]*)"([^>]*)>([^<]*)/g;
    const conv = (html) => html.replace(re, (m0, st, rest, txt) => {
      const fm = /font-family:\s*([^;]+)/.exec(st);
      if (!fm) return m0;
      const fam = fm[1].split(',')[0].replace(/&quot;|["']/g, '').trim();
      const sm = /font-size:\s*([\d.]+)pt/.exec(st);
      const r = fn(fam, sm ? +sm[1] : 11, txt.replace(/&[a-z]+;/g, ' ').length);
      if (!r) return m0;
      return `style="${st.replace(/font-family:\s*([^;]+)/, `font-family:'${r}'`)}"${rest}>${txt}`;
    });
    for (const p of pages) for (const o of p.objects) {
      if (o.type === 'text' && o.html) o.html = conv(o.html);
      if (o.type === 'table' && Array.isArray(o.cells)) for (const row of o.cells) for (const c of row || []) if (c && c.html) c.html = conv(c.html);
    }
  }

  function detectSchemeFonts() {
    const use = new Map();
    walkDocFonts((fam, size, len) => {
      const u = use.get(fam) || { len: 0, big: 0, max: 0 };
      u.len += Math.max(len, 1); if (size >= HEAD_PT) u.big += Math.max(len, 1); u.max = Math.max(u.max, size);
      use.set(fam, u);
    });
    if (!use.size) return { head: null, body: null };
    const list = [...use.entries()];
    const body = list.slice().sort((a, b) => (b[1].len - b[1].big) - (a[1].len - a[1].big))[0][0];
    const heads = list.filter(([f, u]) => f !== body && u.big > 0).sort((a, b) => b[1].big - a[1].big);
    return { head: heads.length ? heads[0][0] : body, body };
  }

  function applyFontScheme(name, head, bodyFont) {
    if (state.editing) finishEditing();
    const s = state.doc.scheme;
    const from = s && s.f && s.f.body ? s.f : detectSchemeFonts();
    checkpoint();
    let n = 0;
    if (from.body || from.head) {
      walkDocFonts((fam, size) => {
        let r = null;
        if (from.head === from.body) { if (fam === from.body) r = size >= HEAD_PT ? head : bodyFont; }
        else if (fam === from.head) r = head;
        else if (fam === from.body) r = bodyFont;
        if (r && r !== fam) { n++; return r; }
        return null;
      });
    }
    state.doc.scheme = { ...(state.doc.scheme || {}), fonts: name, f: { head, body: bodyFont } };
    collectFonts();
    renderAll();
    status(`Schriftschema „${name}“ angewendet (${head} / ${bodyFont}, ${n} Textstellen geändert).`);
  }

  function schemeMenu(btn, kind) {
    let m = $('#scheme-menu');
    if (m) m.remove();
    m = el('div', null, document.body);
    m.id = 'scheme-menu';
    const cur = state.doc.scheme || {};
    if (kind === 'color') {
      for (const [name, cs] of COLOR_SCHEMES) {
        const b = el('button', cur.colors === name ? 'on' : '', m);
        b.innerHTML = `<span class="sw">${cs.map((c) => `<i style="background:${c}"></i>`).join('')}</span>${escHtml(name)}`;
        b.addEventListener('click', () => { m.remove(); applyColorScheme(name, cs); });
      }
    } else {
      for (const [name, h, bf] of FONT_SCHEMES) {
        const b = el('button', cur.fonts === name ? 'on' : '', m);
        b.innerHTML = `<b style="font-family:'${h}';font-size:16px">${escHtml(h)}</b><span style="font-family:'${bf}'">${escHtml(bf)} · ${escHtml(name)}</span>`;
        b.addEventListener('click', () => { m.remove(); applyFontScheme(name, h, bf); });
      }
    }
    const r = btn.getBoundingClientRect();
    m.style.left = Math.min(r.left, window.innerWidth - 260) + 'px';
    m.style.top = r.bottom + 2 + 'px';
    window.addEventListener('keydown', function esc(e) {
      if (e.key === 'Escape' && m.isConnected) { e.stopPropagation(); m.remove(); }
      if (!m.isConnected) window.removeEventListener('keydown', esc, true);
    }, true);
    setTimeout(() => document.addEventListener('mousedown', function off(e) {
      if (e.target.closest('#scheme-menu')) return;
      m.remove(); document.removeEventListener('mousedown', off, true);
    }, true));
  }

  function updateSchemeSwatches() {
    const cs = state.doc && state.doc.scheme && Array.isArray(state.doc.scheme.c) ? state.doc.scheme.c : DEFAULT_SCHEME;
    $$('.sch-sw').forEach((b, i) => {
      b.style.setProperty('--c', cs[i] || '#ffffff');
      b.title = `${SCHEME_SLOTS[i]} ${cs[i] || ''} – Klick: Füllung (im Text: Schriftfarbe), Umschalt+Klick: Linie`;
    });
  }

  // ===== wiring =====

  function initPublishing() {
    Object.assign(commands, {
      'design-check': openDesignCheck,
      'pdf-press': () => exportPdfQuality('press'),
      'pdf-email': () => exportPdfQuality('email'),
      'blocks-gallery': () => blocksGallery(),
      'blocks-save': saveBlockDialog,
      'insert-calendar': insertCalendar,
      'merge-catalog': catalogDialog,
      'merge-addrlist': addressListDialog,
      'scheme-colors': () => schemeMenu($('[data-cmd="scheme-colors"]'), 'color'),
      'scheme-fonts': () => schemeMenu($('[data-cmd="scheme-fonts"]'), 'font'),
    });
    $$('.sch-sw').forEach((b) => b.addEventListener('click', (e) => {
      const cs = state.doc && state.doc.scheme && Array.isArray(state.doc.scheme.c) ? state.doc.scheme.c : DEFAULT_SCHEME;
      const c = cs[+b.dataset.i];
      if (!c) return;
      if (state.editing) exec('foreColor', c);
      else if (!selObjs().length) status('Bitte zuerst ein Objekt markieren.');
      else applyColor(e.shiftKey ? 'line' : 'fill', c);
    }));
    // Re-run hooks whenever the canvas is drawn again.
    const canvas = $('#canvas');
    if (canvas && window.MutationObserver) {
      new MutationObserver(() => {
        drawCatalogOverlay();
        updateSchemeSwatches();
        if (dc.open && dc.auto) { clearTimeout(dc.timer); dc.timer = setTimeout(dcRun, 700); }
      }).observe(canvas, { childList: true });
    }
    updateSchemeSwatches();
    window.pubPublishing = { designCheck, renderPressSheets, renderPdfOutput, downscalePrintImages, prepareCatalogPrint, catalogDialog, addressListDialog, applyColorScheme, applyFontScheme, detectSchemeColors, detectSchemeFonts, BUILTIN_BLOCKS, insertBlock, blocksGallery, loadUserBlocks, saveBlockDialog, COLOR_SCHEMES, FONT_SCHEMES, toCsv, calendarTable };
  }
  // ---------- end of publishing ----------
  // ---------- lines and view (1.6) ----------
  // Line styles, arrowheads, BorderArt, ruler guides dialog, zoom levels,
  // "Gehe zu Seite" and the two-page view.
  // Model (all optional; old documents load unchanged):
  //   o.dash      'solid' | 'dash' | 'dot' | 'dashdot' (as before) and
  //               'rounddot' | 'sysdash' | 'longdash' | 'longdashdot' | 'dashdotdot'
  //   o.cap       'round' | 'square' (missing: flat)
  //   o.compound  'double' | 'triple' (the bands together are o.strokeWidth wide)
  //   o.arrowStart / o.arrowEnd = { type: 'arrow'|'open'|'stealth'|'diamond'|'circle', size: 'S'|'M'|'L' }
  //               (open paths only)
  //   o.borderArt = { name, width (pt), color }: decorative frame along the box,
  //               drawn inside it; it replaces the plain outline.
  // Ruler guides stay doc.guides = { x: [pt], y: [pt] }. The two-page view is a
  // view setting (state.lvSpread), not part of the document.

  const LV_DASHES = [
    ['solid', 'Durchgezogen'], ['rounddot', 'Punkt (rund)'], ['dot', 'Punkt (eckig)'], ['sysdash', 'Kurzer Strich'], ['dash', 'Strich'],
    ['dashdot', 'Strich-Punkt'], ['dashdotdot', 'Strich-Punkt-Punkt'], ['longdash', 'Langer Strich'], ['longdashdot', 'Langer Strich-Punkt'],
  ];
  // dash / gap lengths in line widths (flat ends)
  const LV_PATTERNS = {
    dash: [4, 2], dot: [1, 1.5], dashdot: [4, 1.5, 1, 1.5], rounddot: [0, 2], sysdash: [3, 1],
    longdash: [8, 3], longdashdot: [8, 3, 1, 3], dashdotdot: [4, 1.5, 1, 1.5, 1, 1.5],
  };
  const LV_NEW_DASHES = ['rounddot', 'sysdash', 'longdash', 'longdashdot', 'dashdotdot'];
  const LV_COMPOUNDS = [['', 'Einfach'], ['double', 'Doppelt'], ['triple', 'Dreifach']];
  // bands: [offset from the outer edge, width] as fractions of the line width;
  // mask: centred strokes [width fraction, visible] painted in order.
  const LV_COMPOUND = {
    double: { bands: [[0, 1 / 3], [2 / 3, 1 / 3]], mask: [[1, 1], [1 / 3, 0]] },
    triple: { bands: [[0, 0.2], [0.4, 0.2], [0.8, 0.2]], mask: [[1, 1], [0.6, 0], [0.2, 1]] },
  };
  const LV_CAPS = [['', 'Flach'], ['round', 'Rund'], ['square', 'Quadratisch']];
  const LV_ARROWS = [['', 'Kein'], ['arrow', 'Pfeil'], ['open', 'Offener Pfeil'], ['stealth', 'Spitzer Pfeil'], ['diamond', 'Raute'], ['circle', 'Kreis']];
  const LV_SIZES = [['S', 'Klein'], ['M', 'Mittel'], ['L', 'Groß']];
  let lvSeq = 0;
  const lvOpts = (list, cur) => list.map(([v, n]) => `<option value="${v}"${v === (cur || '') ? ' selected' : ''}>${n}</option>`).join('');
  const lvHasLine = (o) => !!(o.stroke && o.stroke !== 'none' && o.strokeWidth > 0);
  const lvIsOpen = (o) => o.type === 'shape' && !/[zZ]/.test(o.d || '');
  const lvCap = (o) => (o.dash === 'rounddot' ? 'round' : (o.cap || ''));

  // Dash pattern for the new styles and for round / square ends (they add half
  // a line width at both ends of every dash). null: the pattern of 1.0 applies.
  function lvDash(o) {
    const cap = lvCap(o);
    if (!cap && !LV_NEW_DASHES.includes(o.dash)) return null;
    const pat = LV_PATTERNS[o.dash];
    if (!pat) return '';
    const w = (o.strokeWidth || 1) * PX;
    return pat.map((v, i) => f2(i % 2 ? v * w + (cap ? w : 0) : Math.max(v * w - (cap ? w : 0), 0.01))).join(' ');
  }

  // --- path helpers (pixel space) ---
  const LV_TOKEN = /[A-Za-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;
  function lvScalePath(d, sx, sy) {
    const out = [];
    let cmd = '', k = 0;
    for (const t of String(d || '').match(LV_TOKEN) || []) {
      if (/^[A-Za-z]$/.test(t)) { cmd = t.toUpperCase(); k = 0; out.push(t); continue; }
      let s;
      if (cmd === 'H') s = sx; else if (cmd === 'V') s = sy;
      else if (cmd === 'A') { const i = k % 7; s = i === 0 || i === 5 ? sx : i === 1 || i === 6 ? sy : 1; } else s = k % 2 ? sy : sx;
      out.push(+(parseFloat(t) * s).toFixed(3));
      k++;
    }
    return out;
  }

  // Pull the start / end point of a path back along the line by s0 / s1 px so
  // that a filled arrowhead covers the end of the line. Only for paths of
  // absolute M, L, C and Q commands.
  function lvShorten(toks, s0, s1) {
    if (toks.some((t) => typeof t === 'string' && !'MLCQ'.includes(t))) return;
    const idx = [];
    toks.forEach((t, i) => { if (typeof t === 'number') idx.push(i); });
    if (idx.length < 4 || idx.length % 2) return;
    const pt = (n) => [toks[idx[n * 2]], toks[idx[n * 2 + 1]]];
    const set = (n, p) => { toks[idx[n * 2]] = +p[0].toFixed(3); toks[idx[n * 2 + 1]] = +p[1].toFixed(3); };
    const pull = (a, b, s) => {
      const [ax, ay] = pt(a), [bx, by] = pt(b);
      const dist = Math.hypot(bx - ax, by - ay);
      if (!s || dist < 0.01) return;
      const m = Math.min(s, dist * 0.45) / dist;
      set(a, [ax + (bx - ax) * m, ay + (by - ay) * m]);
    };
    const last = idx.length / 2 - 1;
    pull(0, 1, s0);
    pull(last, last - 1, s1);
  }

  function lvArrowLen(a, w) { return ({ S: 2, M: 3, L: 4.5 }[a.size] || 3) * (w + 2.5); }

  // Marker with its origin at the (shortened) end of the line, pointing along
  // +x; returns how far the line is pulled back.
  function lvMarker(defs, id, a, w, color) {
    const L = lvArrowLen(a, w);
    const m = document.createElementNS(SVGNS, 'marker');
    m.id = id;
    for (const [k, v] of [['markerUnits', 'userSpaceOnUse'], ['orient', 'auto-start-reverse'], ['overflow', 'visible'], ['refX', 0], ['refY', 0], ['markerWidth', f2(L)], ['markerHeight', f2(L)]]) m.setAttribute(k, v);
    let s = 0, inner;
    const hw = L * 0.4;
    if (a.type === 'open') {
      inner = `<path d="M${f2(-L)},${f2(-hw)} L0,0 L${f2(-L)},${f2(hw)}" fill="none" stroke="${color}" stroke-width="${f2(w)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    } else if (a.type === 'diamond') {
      inner = `<path d="M${f2(-L / 2)},0 L0,${f2(-hw)} L${f2(L / 2)},0 L0,${f2(hw)} Z" fill="${color}"/>`;
    } else if (a.type === 'circle') {
      inner = `<circle cx="0" cy="0" r="${f2(L * 0.36)}" fill="${color}"/>`;
    } else if (a.type === 'stealth') {
      s = L * 0.55;
      inner = `<path d="M${f2(s - L)},${f2(-hw)} L${f2(s)},0 L${f2(s - L)},${f2(hw)} L${f2(s - L * 0.7)},0 Z" fill="${color}"/>`;
    } else {
      s = L * 0.75;
      inner = `<path d="M${f2(s - L)},${f2(-hw)} L${f2(s)},0 L${f2(s - L)},${f2(hw)} Z" fill="${color}"/>`;
    }
    m.innerHTML = inner;
    defs.appendChild(m);
    return s;
  }

  // Compound lines and arrowheads need the stroke in pixel space (the shape's
  // own SVG is stretched to the box). The shape keeps its fill.
  function lvStrokeOverlay(d, o, path, open) {
    const W = o.strokeWidth * PX;
    const sx = Math.max(o.w, 0.5) * PX / (o.vw || 1), sy = Math.max(o.h, 0.5) * PX / (o.vh || 1);
    const toks = lvScalePath(o.d, sx, sy);
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('class', 'lv-stroke');
    const defs = document.createElementNS(SVGNS, 'defs');
    svg.appendChild(defs);
    const color = o.stroke, cap = lvCap(o);
    const as = open && o.arrowStart && o.arrowStart.type ? o.arrowStart : null;
    const ae = open && o.arrowEnd && o.arrowEnd.type ? o.arrowEnd : null;
    const ids = {};
    let s0 = 0, s1 = 0;
    if (as) { ids.s = 'lvm' + (++lvSeq); s0 = lvMarker(defs, ids.s, as, W, color); }
    if (ae) { ids.e = 'lvm' + (++lvSeq); s1 = lvMarker(defs, ids.e, ae, W, color); }
    if (as || ae) lvShorten(toks, s0, s1);
    const dd = toks.join(' ');
    const mk = (attrs) => { const p = document.createElementNS(SVGNS, 'path'); p.setAttribute('d', dd); for (const [k, v] of Object.entries(attrs)) if (v !== '' && v != null) p.setAttribute(k, v); return p; };
    const g = document.createElementNS(SVGNS, 'g');
    if (o.opacity !== undefined && o.opacity < 1) g.setAttribute('opacity', o.opacity);
    const line = mk({ fill: 'none', stroke: color, 'stroke-width': f2(W), 'stroke-dasharray': dashArray(o), 'stroke-linecap': cap });
    const comp = LV_COMPOUND[o.compound];
    if (comp) {
      const mask = document.createElementNS(SVGNS, 'mask');
      mask.id = 'lvk' + (++lvSeq);
      const pad = W * 4 + 20;
      for (const [k, v] of [['maskUnits', 'userSpaceOnUse'], ['x', f2(-pad)], ['y', f2(-pad)], ['width', f2(o.w * PX + 2 * pad)], ['height', f2(o.h * PX + 2 * pad)]]) mask.setAttribute(k, v);
      for (const [fw, on] of comp.mask) mask.appendChild(mk({ fill: 'none', stroke: on ? '#fff' : '#000', 'stroke-width': f2(W * fw), 'stroke-linecap': cap }));
      defs.appendChild(mask);
      line.setAttribute('mask', `url(#${mask.id})`);
    }
    g.appendChild(line);
    // markers on a path of their own, so that the compound mask leaves them whole
    if (as || ae) g.appendChild(mk({ fill: 'none', stroke: 'none', 'marker-start': ids.s && `url(#${ids.s})`, 'marker-end': ids.e && `url(#${ids.e})` }));
    svg.appendChild(g);
    path.setAttribute('stroke', 'none');
    d.appendChild(svg);
  }

  // Compound outline of a text box, picture or table: one rectangle per band.
  function lvCompoundRect(svg, r, o) {
    const comp = LV_COMPOUND[o.compound];
    const W = o.strokeWidth * PX;
    for (const [off, fw] of comp.bands) {
      const c = r.cloneNode(false);
      const inset = (off + fw / 2) * W;
      c.setAttribute('x', f2(inset)); c.setAttribute('y', f2(inset));
      c.style.width = `calc(100% - ${f2(2 * inset)}px)`; c.style.height = `calc(100% - ${f2(2 * inset)}px)`;
      c.setAttribute('stroke-width', f2(fw * W));
      svg.appendChild(c);
    }
    r.remove();
  }

  // Hook at the end of renderObj().
  function lvDecorate(d, o) {
    const art = o.borderArt && LV_ART[o.borderArt.name] ? o.borderArt : null;
    if (o.type === 'shape') {
      const path = $(':scope > svg:not(.border) path', d);
      if (path && art) path.setAttribute('stroke', 'none');
      else if (path && lvHasLine(o)) {
        const cap = lvCap(o);
        if (cap) path.setAttribute('stroke-linecap', cap);
        const open = lvIsOpen(o);
        const arrows = open && ((o.arrowStart && o.arrowStart.type) || (o.arrowEnd && o.arrowEnd.type));
        if (arrows || LV_COMPOUND[o.compound]) lvStrokeOverlay(d, o, path, open);
      }
    } else {
      const b = $(':scope > svg.border', d), r = b && $('rect', b);
      if (b && art) b.remove();
      else if (r) {
        const cap = lvCap(o);
        if (cap) r.setAttribute('stroke-linecap', cap);
        if (LV_COMPOUND[o.compound]) lvCompoundRect(b, r, o);
      }
    }
    if (art) lvRenderArt(d, o, art);
  }

  // --- BorderArt: own designs, drawn as tiles in a 100 × 100 box ---
  // edge: tile on the top edge (y = 0 is the outer side, it repeats along x);
  // corner: the top-left corner (outer sides at x = 0 and y = 0). The other
  // edges and corners are mirrored copies.
  const lvS = (w) => ` fill="none" stroke="currentColor" stroke-width="${w}"`;
  function lvStar(cx, cy, R, r, n) {
    const pts = [];
    for (let i = 0; i < n * 2; i++) { const a = -Math.PI / 2 + i * Math.PI / n, q = i % 2 ? r : R; pts.push(`${f2(cx + Math.cos(a) * q)},${f2(cy + Math.sin(a) * q)}`); }
    return `<polygon points="${pts.join(' ')}"/>`;
  }
  function lvFlower(cx, cy, R, n, pr) {
    let s = '';
    for (let i = 0; i < n; i++) { const a = i * 2 * Math.PI / n - Math.PI / 2; s += `<circle cx="${f2(cx + Math.cos(a) * R)}" cy="${f2(cy + Math.sin(a) * R)}" r="${pr}" fill-opacity=".55"/>`; }
    return s + `<circle cx="${cx}" cy="${cy}" r="${f2(pr * 0.75)}"/>`;
  }
  function lvRosette(cx, cy, R, n) {
    let s = '';
    for (let i = 0; i < n; i++) s += `<ellipse cx="${cx}" cy="${f2(cy - R / 2)}" rx="${f2(R / 5)}" ry="${f2(R / 2)}" transform="rotate(${f2(i * 360 / n)} ${cx} ${cy})"${i % 2 ? ' fill-opacity=".55"' : ''}/>`;
    return s + `<circle cx="${cx}" cy="${cy}" r="${f2(R / 5)}"/>`;
  }
  const LV_HEART = 'M50,85 C20,62 8,45 8,32 C8,18 20,10 31,10 C40,10 47,16 50,24 C53,16 60,10 69,10 C80,10 92,18 92,32 C92,45 80,62 50,85 Z';
  const LV_FLAKE = (() => {
    let s = '';
    for (let i = 0; i < 6; i++) s += `<g transform="rotate(${i * 60} 50 50)"><path d="M50,50 V12 M50,24 L40,16 M50,24 L60,16 M50,36 L43,30 M50,36 L57,30"${lvS(5)} stroke-linecap="round"/></g>`;
    return s;
  })();
  const LV_ART = {
    punkte: { name: 'Punkte', edge: '<circle cx="50" cy="50" r="24"/>', corner: `<circle cx="50" cy="50" r="30"${lvS(12)}/><circle cx="50" cy="50" r="9"/>` },
    kreise: { name: 'Kreise', edge: `<circle cx="50" cy="50" r="36"${lvS(7)}/><circle cx="50" cy="50" r="15" fill-opacity=".5"/>`, corner: `<circle cx="50" cy="50" r="44"${lvS(7)}/><circle cx="50" cy="50" r="27"${lvS(7)}/><circle cx="50" cy="50" r="10"/>` },
    sterne: { name: 'Sterne', edge: lvStar(50, 53, 40, 16, 5), corner: lvStar(50, 50, 48, 20, 8) },
    herzen: { name: 'Herzen', edge: `<path d="${LV_HEART}" transform="translate(12 10) scale(.76)"/>`, corner: `<path d="${LV_HEART}" transform="rotate(-45 50 50) translate(4 4) scale(.92)"/>` },
    rauten: { name: 'Rauten', edge: '<path d="M50,10 L90,50 L50,90 L10,50 Z"/>', corner: '<path fill-rule="evenodd" d="M50,2 L98,50 L50,98 L2,50 Z M50,30 L70,50 L50,70 L30,50 Z"/>' },
    zickzack: { name: 'Zickzack', edge: `<path d="M0,72 L25,28 L50,72 L75,28 L100,72"${lvS(11)} stroke-linejoin="round"/>`, corner: `<rect x="20" y="20" width="60" height="60"${lvS(11)}/><rect x="40" y="40" width="20" height="20"/>` },
    wellen: { name: 'Wellen', edge: `<path d="M0,50 C15,12 35,12 50,50 S85,88 100,50"${lvS(10)}/><path d="M0,90 H100"${lvS(4)}/>`, corner: `<circle cx="50" cy="50" r="27"${lvS(10)}/><circle cx="50" cy="50" r="9"/><path d="M90,100 V90 H100"${lvS(4)}/>` },
    kordel: { name: 'Kordel', edge: `<ellipse cx="50" cy="50" rx="52" ry="21" transform="rotate(-38 50 50)"${lvS(9)}/>`, corner: `<circle cx="50" cy="50" r="32"${lvS(9)}/><circle cx="50" cy="50" r="14"${lvS(9)}/>` },
    kette: { name: 'Kette', edge: `<ellipse cx="50" cy="50" rx="34" ry="17"${lvS(9)}/><ellipse cx="100" cy="50" rx="13" ry="24"${lvS(9)}/>`, corner: `<circle cx="50" cy="50" r="26"${lvS(9)}/>` },
    ranken: {
      name: 'Ranken',
      edge: `<path d="M0,60 C25,32 75,88 100,60"${lvS(6)}/><path d="M30,47 C29,27 42,18 54,13 C52,30 45,41 30,47 Z"/><path d="M70,73 C71,90 60,96 48,98 C50,85 57,77 70,73 Z" fill-opacity=".6"/>`,
      corner: `<path d="M100,60 C72,60 60,72 60,100"${lvS(6)}/><path d="M66,66 C50,50 30,56 26,40 C22,24 40,18 48,30 C54,40 42,46 38,38"${lvS(6)} stroke-linecap="round"/><path d="M78,62 C70,44 78,30 92,24 C94,40 88,54 78,62 Z"/><path d="M62,78 C44,70 30,78 24,92 C40,94 54,88 62,78 Z" fill-opacity=".6"/>`,
    },
    blumen: { name: 'Blumen', edge: lvFlower(50, 50, 20, 5, 15), corner: lvFlower(50, 50, 26, 8, 15) },
    schneeflocken: { name: 'Schneeflocken', edge: `<g transform="translate(8 8) scale(.84)">${LV_FLAKE}</g>`, corner: `<circle cx="50" cy="50" r="46" fill-opacity=".15"/>${LV_FLAKE}` },
    schleifen: { name: 'Schleifen', edge: '<path d="M50,50 L16,28 C10,40 10,60 16,72 Z M50,50 L84,28 C90,40 90,60 84,72 Z"/><circle cx="50" cy="50" r="9"/>', corner: '<g transform="rotate(45 50 50)"><path d="M50,50 L10,24 C2,40 2,60 10,76 Z M50,50 L90,24 C98,40 98,60 90,76 Z"/><path d="M50,50 L36,94 H46 Z M50,50 L64,94 H54 Z" fill-opacity=".6"/><circle cx="50" cy="50" r="11"/></g>' },
    doppelrahmen: { name: 'Doppelrahmen mit Eckquadraten', edge: '<rect x="0" y="16" width="100" height="16"/><rect x="0" y="62" width="100" height="8"/>', corner: '<path fill-rule="evenodd" d="M4,4 H96 V96 H4 Z M30,30 V70 H70 V30 Z"/><rect x="42" y="42" width="16" height="16"/>' },
    zierlinie: { name: 'Zierlinie', edge: '<rect x="0" y="46" width="100" height="8"/><path d="M50,32 L62,50 L50,68 L38,50 Z"/>', corner: lvRosette(50, 50, 46, 8) },
    ecken: { name: 'Ecken-Ornament', edge: `<path d="M0,30 H100"${lvS(6)}/><path d="M0,58 H100"${lvS(11)}/>`, corner: `<path d="M30,100 V46 A16,16 0 0 1 46,30 H100"${lvS(6)}/><path d="M58,100 V72 A14,14 0 0 1 72,58 H100"${lvS(11)}/><circle cx="17" cy="17" r="13"/><path d="M17,44 C17,30 30,17 44,17"${lvS(6)}/><circle cx="44" cy="44" r="7"/>` },
    schachbrett: { name: 'Schachbrett', edge: '<rect x="0" y="0" width="50" height="50"/><rect x="50" y="50" width="50" height="50"/>', corner: '<rect x="0" y="0" width="50" height="50"/><rect x="50" y="50" width="50" height="50"/>' },
    baender: { name: 'Schrägstreifen', edge: '<path d="M0,0 H25 L75,100 H50 Z M50,0 H75 L100,50 V0 Z M0,50 L25,100 H0 Z"/>', corner: '<rect x="0" y="0" width="100" height="100"/>' },
  };

  // Markup (inside an <svg>) of a BorderArt frame for a w × h px box, tiles t px.
  function lvArtMarkup(name, w, h, t) {
    const A = LV_ART[name];
    if (!A || !(w > 0) || !(h > 0) || !(t > 0)) return '';
    t = Math.min(t, w / 2, h / 2);
    const b = t / 100;
    const g = (m, body) => `<g transform="matrix(${m.map(f2).join(' ')})">${body}</g>`;
    let s = '';
    const edges = (len, fn) => {
      const L = len - 2 * t;
      if (L <= 0.5) return;
      const n = Math.max(1, Math.round(L / t)), a = L / n / 100;
      for (let i = 0; i < n; i++) fn(a, t + i * L / n);
    };
    edges(w, (a, x0) => { s += g([a, 0, 0, b, x0, 0], A.edge) + g([a, 0, 0, -b, x0, h], A.edge); });
    edges(h, (a, y0) => { s += g([0, a, b, 0, 0, y0], A.edge) + g([0, a, -b, 0, w, y0], A.edge); });
    s += g([b, 0, 0, b, 0, 0], A.corner) + g([-b, 0, 0, b, w, 0], A.corner) + g([b, 0, 0, -b, 0, h], A.corner) + g([-b, 0, 0, -b, w, h], A.corner);
    return `<g fill="currentColor">${s}</g>`;
  }

  function lvRenderArt(d, o, art) {
    const t = Math.max(1, +art.width || 16) * PX;
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('class', 'lv-art');
    svg.style.color = art.color || '#000000';
    svg.innerHTML = lvArtMarkup(art.name, Math.max(o.w, 0.5) * PX, Math.max(o.h, 0.5) * PX, t);
    d.appendChild(svg);
    if (o.type === 'text' && !o.wordart) {
      const wd = Math.min(+art.width || 16, o.w / 2, o.h / 2);
      d.style.padding = (o.pad || [3.6, 3.6, 3.6, 3.6]).map((v) => (v + wd) * PX + 'px').join(' ');
    }
  }

  // --- applying line settings ---
  function lvTargets(needOpen) {
    const sel = selObjs();
    if (!sel.length) { status('Bitte zuerst ein Objekt oder eine Linie markieren.'); return null; }
    if (needOpen) {
      const lines = sel.filter(lvIsOpen);
      if (!lines.length) { status('Pfeilspitzen gibt es nur bei Linien und offenen Formen.'); return null; }
      return lines;
    }
    return sel;
  }

  function lvSetProps(objs, fn) {
    if (!objs) return;
    checkpoint();
    for (const o of objs) {
      fn(o);
      if (!lvHasLine(o) && !o.borderArt) { o.stroke = o.stroke && o.stroke !== 'none' ? o.stroke : '#000000'; o.strokeWidth = o.strokeWidth || 1; }
      for (const k of ['cap', 'compound', 'arrowStart', 'arrowEnd']) if (!o[k] || (typeof o[k] === 'object' && !o[k].type)) delete o[k];
    }
    renderCanvas(); renderThumbs();
  }

  // --- previews for menus and dialogs ---
  function lvLinePreview(o, w, h) {
    const t = { type: 'shape', x: 0, y: 0, w: w / PX, h: h / PX, vw: w, vh: h, d: `M6,${h / 2} L${w - 6},${h / 2}`, fill: 'none', stroke: '#1f1f1f', strokeWidth: 2, ...o };
    const d = renderObj(t, {});
    d.style.position = 'relative'; d.style.left = '0'; d.style.top = '0';
    d.classList.add('lv-preview');
    return d;
  }

  function lvMenu(btn, title, items) {
    let m = $('#lv-menu');
    if (!m) {
      m = el('div', null, document.body); m.id = 'lv-menu';
      document.addEventListener('mousedown', (e) => { if (!e.target.closest('#lv-menu') && !e.target.closest('[data-cmd^="lv-"][data-cmd$="-menu"]')) m.hidden = true; });
      window.addEventListener('keydown', (e) => { if (e.key === 'Escape') m.hidden = true; });
    }
    if (!m.hidden && m.dataset.for === title) { m.hidden = true; return; }
    m.dataset.for = title;
    m.innerHTML = '';
    el('div', 'lv-menu-title', m).textContent = title;
    for (const it of items) {
      if (it === '-') { el('div', 'sep', m); continue; }
      const b = el('button', null, m);
      if (it.preview) b.appendChild(it.preview);
      el('span', 'lbl', b).textContent = it.label;
      if (it.on) b.classList.add('on');
      b.addEventListener('click', () => { m.hidden = true; it.run(); });
    }
    m.hidden = false;
    const r = btn.getBoundingClientRect();
    m.style.left = Math.max(4, Math.min(r.left, innerWidth - m.offsetWidth - 4)) + 'px';
    m.style.top = r.bottom + 2 + 'px';
  }

  const lvBtn = (cmd) => $(`.panel.active [data-cmd="${cmd}"]`) || $(`[data-cmd="${cmd}"]`);

  function lvDashMenu() {
    const o = selObjs()[0] || {};
    const items = LV_DASHES.map(([v, n]) => ({ label: n, on: (o.dash || 'solid') === v, preview: lvLinePreview({ dash: v }, 96, 14), run: () => lvSetProps(lvTargets(), (x) => { x.dash = v; }) }));
    items.push('-');
    for (const [v, n] of LV_COMPOUNDS) items.push({ label: n === 'Einfach' ? 'Einfache Linie' : n === 'Doppelt' ? 'Doppellinie' : 'Dreifachlinie', on: (o.compound || '') === v, preview: lvLinePreview({ compound: v, strokeWidth: v ? 4.5 : 2 }, 96, 14), run: () => lvSetProps(lvTargets(), (x) => { x.compound = v; if (v && (x.strokeWidth || 0) < 3) x.strokeWidth = 3; }) });
    items.push('-');
    for (const [v, n] of LV_CAPS) items.push({ label: 'Linienenden: ' + n, on: (o.cap || '') === v, run: () => lvSetProps(lvTargets(), (x) => { x.cap = v; }) });
    items.push('-', { label: 'Weitere Linien …', run: formatObjectDialog });
    lvMenu(lvBtn('lv-dash-menu'), 'Strichart', items);
  }

  const LV_ARROW_PRESETS = [
    ['Kein Pfeil', null, null], ['Pfeil am Ende', null, 'arrow'], ['Pfeil am Anfang', 'arrow', null], ['Pfeile an beiden Enden', 'arrow', 'arrow'],
    ['Offener Pfeil am Ende', null, 'open'], ['Spitzer Pfeil am Ende', null, 'stealth'], ['Offene Pfeile an beiden Enden', 'open', 'open'],
    ['Raute an beiden Enden', 'diamond', 'diamond'], ['Kreis an beiden Enden', 'circle', 'circle'], ['Kreis und Pfeil', 'circle', 'arrow'],
  ];

  function lvArrowMenu() {
    const items = LV_ARROW_PRESETS.map(([n, s, e]) => ({
      label: n,
      preview: lvLinePreview({ arrowStart: s ? { type: s, size: 'M' } : undefined, arrowEnd: e ? { type: e, size: 'M' } : undefined, strokeWidth: 1.5 }, 96, 16),
      run: () => lvSetProps(lvTargets(true), (x) => {
        x.arrowStart = s ? { type: s, size: (x.arrowStart && x.arrowStart.size) || 'M' } : null;
        x.arrowEnd = e ? { type: e, size: (x.arrowEnd && x.arrowEnd.size) || 'M' } : null;
      }),
    }));
    items.push('-');
    for (const [v, n] of LV_SIZES) items.push({ label: 'Pfeilgröße: ' + n, run: () => lvSetProps(lvTargets(true), (x) => { for (const k of ['arrowStart', 'arrowEnd']) if (x[k]) x[k] = { ...x[k], size: v }; }) });
    items.push('-', { label: 'Weitere Pfeile …', run: formatObjectDialog });
    lvMenu(lvBtn('lv-arrow-menu'), 'Pfeile', items);
  }

  // --- Objekt formatieren: line type, arrowheads, BorderArt ---
  function lvDialogHtml(sel) {
    const o = sel[0];
    const open = sel.some(lvIsOpen);
    const sel2 = (id, list, cur) => `<select id="${id}" class="lv-narrow">${lvOpts(list, cur)}</select>`;
    let h = `<h3>Linienart</h3><div class="fmt-row"><label>Linientyp ${sel2('lv-compound', LV_COMPOUNDS, o.compound)}</label><label>Enden ${sel2('lv-cap', LV_CAPS, o.cap)}</label></div>`;
    if (open) {
      const a = sel.find(lvIsOpen);
      const as = a.arrowStart || {}, ae = a.arrowEnd || {};
      h += `<h3>Pfeile</h3><div class="fmt-row"><label>Anfang ${sel2('lv-as-type', LV_ARROWS, as.type)}</label><label>Größe ${sel2('lv-as-size', LV_SIZES, as.size || 'M')}</label></div>
        <div class="fmt-row"><label>Ende ${sel2('lv-ae-type', LV_ARROWS, ae.type)}</label><label>Größe ${sel2('lv-ae-size', LV_SIZES, ae.size || 'M')}</label></div>`;
    }
    const art = o.borderArt || {};
    h += `<h3>Rahmenart</h3><div class="fmt-row"><label>Muster <select id="lv-art">${lvOpts([['', 'Keine'], ...Object.entries(LV_ART).map(([k, v]) => [k, v.name])], art.name)}</select></label></div>
      <div class="fmt-row"><label>Breite (pt) <input id="lv-art-w" type="number" min="4" max="72" step="1" value="${art.width || 16}"></label><label>Farbe <input id="lv-art-c" type="color" value="${toHex(art.color || o.stroke, '#000000')}"></label></div>`;
    return h;
  }

  function lvDialogApply(sel, touched) {
    const has = (id) => touched.has(id) && $('#' + id);
    for (const x of sel) {
      if (has('lv-compound')) { const v = $('#lv-compound').value; if (v) x.compound = v; else delete x.compound; }
      if (has('lv-cap')) { const v = $('#lv-cap').value; if (v) x.cap = v; else delete x.cap; }
      if (lvIsOpen(x)) {
        for (const [k, t, s] of [['arrowStart', 'lv-as-type', 'lv-as-size'], ['arrowEnd', 'lv-ae-type', 'lv-ae-size']]) {
          if (!has(t) && !has(s)) continue;
          const type = $('#' + t).value;
          if (type) x[k] = { type, size: $('#' + s).value || 'M' }; else delete x[k];
        }
      }
      if (has('lv-art') || has('lv-art-w') || has('lv-art-c')) {
        const name = $('#lv-art').value;
        if (name) x.borderArt = { name, width: Math.min(72, Math.max(4, +$('#lv-art-w').value || 16)), color: $('#lv-art-c').value };
        else delete x.borderArt;
      }
    }
  }

  // --- "Rahmenart" dialog with a gallery ---
  async function lvBorderArtDialog() {
    if (state.editing) finishEditing();
    const sel = selObjs().filter((o) => o.type !== 'table');
    if (!sel.length) { status('Bitte zuerst ein Textfeld, eine Form oder ein Bild markieren.'); return; }
    const cur = sel[0].borderArt || {};
    let pick = cur.name && LV_ART[cur.name] ? cur.name : '';
    const color = toHex(cur.color || sel[0].stroke, '#000000');
    const tiles = [['', 'Keine'], ...Object.entries(LV_ART).map(([k, v]) => [k, v.name])].map(([k, n]) =>
      `<button type="button" data-art="${k}" title="${n}"${k === pick ? ' class="on"' : ''}>${k ? `<svg width="76" height="52">${lvArtMarkup(k, 76, 52, 13)}</svg>` : '<span class="none">Keine</span>'}<span class="lbl">${n}</span></button>`).join('');
    const body = `<div class="lv-art-dlg"><div class="lv-art-grid" style="color:${color}">${tiles}</div>
      <div class="fmt-row"><label>Breite (pt) <input id="lv-artd-w" type="number" min="4" max="72" step="1" value="${cur.width || 16}"></label><label>Farbe <input id="lv-artd-c" type="color" value="${color}"></label></div>
      <div class="hint">Die Rahmenart wird innerhalb des Rahmens gezeichnet und ersetzt die einfache Linie. Sie wird mit gedruckt.</div></div>`;
    const r = await dialog('Rahmenart', body, ['OK', 'Abbrechen'], (b) => {
      b.addEventListener('click', (e) => {
        const t = e.target.closest('[data-art]');
        if (!t) return;
        pick = t.dataset.art;
        $$('[data-art]', b).forEach((x) => x.classList.toggle('on', x === t));
      });
      b.addEventListener('dblclick', (e) => { if (e.target.closest('[data-art]')) $('#dialog .buttons button.primary').click(); });
      $('#lv-artd-c', b).addEventListener('input', (e) => { $('.lv-art-grid', b).style.color = e.target.value; });
    });
    if (r !== 0) return;
    const width = Math.min(72, Math.max(4, +$('#lv-artd-w').value || 16)), c = $('#lv-artd-c').value;
    checkpoint();
    for (const o of sel) { if (pick) o.borderArt = { name: pick, width, color: c }; else delete o.borderArt; }
    renderCanvas(); renderThumbs();
  }

  // --- ruler guides dialog ---
  async function lvGuidesDialog() {
    if (!state.doc) return;
    if (state.editing) finishEditing();
    const g = state.doc.guides || {};
    const work = { x: [...(g.x || [])], y: [...(g.y || [])] };
    const pg = curPage();
    const cm = (pt) => (pt / 72 * 2.54).toFixed(2).replace('.', ',');
    let pending = false;
    const list = (b) => {
      const s = $('#lv-g-list', b);
      s.innerHTML = '';
      for (const ax of ['y', 'x']) {
        work[ax].map((v, i) => [v, i]).sort((p, q) => p[0] - q[0]).forEach(([v, i]) => s.add(new Option(`${ax === 'y' ? 'Waagerecht' : 'Senkrecht'}: ${cm(v)} cm ${ax === 'y' ? 'von oben' : 'von links'}`, ax + ':' + i)));
      }
      $('#lv-g-count', b).textContent = `${work.x.length + work.y.length} Führungslinien`;
    };
    const add = (b) => {
      const ax = $('#lv-g-axis', b).value;
      const v = parseFloat(String($('#lv-g-pos', b).value).replace(',', '.')) / 2.54 * 72;
      const max = ax === 'x' ? pg.w : pg.h;
      pending = false;
      if (!(v >= 0 && v <= max)) { $('#lv-g-msg', b).textContent = `Bitte eine Position zwischen 0 und ${cm(max)} cm eingeben.`; return; }
      $('#lv-g-msg', b).textContent = '';
      if (!work[ax].some((x) => Math.abs(x - v) < 0.01)) work[ax].push(Math.round(v * 100) / 100);
      list(b);
    };
    const body = `<div class="lv-guides">
      <div class="fmt-row"><label>Richtung <select id="lv-g-axis"><option value="y">Waagerecht</option><option value="x">Senkrecht</option></select></label></div>
      <div class="fmt-row"><label>Position (cm) <input id="lv-g-pos" type="number" step="0.1" min="0" value="1"></label><button type="button" id="lv-g-add">Hinzufügen</button></div>
      <div id="lv-g-msg" class="hint"></div>
      <select id="lv-g-list" size="8"></select>
      <div class="lv-g-btns"><span id="lv-g-count"></span><button type="button" id="lv-g-del">Entfernen</button><button type="button" id="lv-g-clear">Alle entfernen</button></div>
      <div class="hint">Position von der oberen (waagerecht) bzw. linken (senkrecht) Seitenkante. Führungslinien werden nicht gedruckt. Sie lassen sich auch aus den Linealen ziehen und zum Löschen von der Seite ziehen.</div></div>`;
    const r = await dialog('Linealführungslinien', body, ['OK', 'Abbrechen'], (b) => {
      list(b);
      $('#lv-g-pos', b).addEventListener('input', () => { pending = true; });
      $('#lv-g-add', b).addEventListener('click', () => add(b));
      $('#lv-g-del', b).addEventListener('click', () => {
        const s = $('#lv-g-list', b);
        const picked = [...s.selectedOptions].map((op) => op.value.split(':')).sort((p, q) => q[1] - p[1]);
        for (const [ax, i] of picked) work[ax].splice(+i, 1);
        list(b);
      });
      $('#lv-g-clear', b).addEventListener('click', () => { work.x = []; work.y = []; list(b); });
      $('#lv-g-list', b).addEventListener('change', (e) => {
        const [ax, i] = e.target.value.split(':');
        $('#lv-g-axis', b).value = ax; $('#lv-g-pos', b).value = (work[ax][+i] / 72 * 2.54).toFixed(2);
      });
    });
    if (r !== 0) return;
    if (pending) add($('#dialog .body'));
    const old = JSON.stringify({ x: g.x || [], y: g.y || [] });
    if (old === JSON.stringify(work)) return;
    checkpoint();
    state.doc.guides = work;
    $('#show-guides').checked = true; document.body.classList.remove('hide-guides');
    renderCanvas();
    status(`${work.x.length + work.y.length} Führungslinien.`);
  }

  // --- zoom levels, go to page ---
  function lvZoomSelection() {
    const sel = selObjs();
    if (!sel.length) { status('Bitte zuerst Objekte markieren.'); return; }
    const b = bboxOf(sel), wrap = $('#canvas-wrap');
    setZoom(Math.min((wrap.clientWidth - 80) / (Math.max(b.w, 12) * PX), (wrap.clientHeight - 80) / (Math.max(b.h, 12) * PX)));
    const pr = $('#current-page').getBoundingClientRect(), wr = wrap.getBoundingClientRect();
    const z = PX * state.zoom;
    wrap.scrollLeft += pr.left - wr.left + (b.x + b.w / 2) * z - wrap.clientWidth / 2;
    wrap.scrollTop += pr.top - wr.top + (b.y + b.h / 2) * z - wrap.clientHeight / 2;
    drawRulers();
  }

  function lvZoomTo(v) {
    if (v === 'page') zoomToPage();
    else if (v === 'width') zoomToWidth();
    else if (v === 'sel') lvZoomSelection();
    else if (+v > 0) setZoom(+v / 100);
  }

  async function lvGotoDialog() {
    if (!state.doc) return;
    if (state.editing) finishEditing();
    const n = state.doc.pages.length;
    const r = await dialog('Gehe zu Seite', `<label>Seitenzahl (1–${n}) <input id="lv-goto" type="number" min="1" max="${n}" step="1" value="${state.page + 1}"></label>`, ['OK', 'Abbrechen'], (b) => { $('#lv-goto', b).select(); });
    if (r !== 0) return;
    const v = Math.round(+$('#lv-goto').value);
    if (!(v >= 1 && v <= n)) { status(`Diese Seite gibt es nicht (1–${n}).`); return; }
    if (state.editMaster) toggleMaster();
    gotoPage(v - 1);
    lvScrollToCurrent();
  }

  function lvScrollToCurrent() {
    const p = $('#current-page'), wrap = $('#canvas-wrap');
    if (!p) return;
    const pr = p.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
    if (pr.top < wr.top || pr.bottom > wr.bottom) wrap.scrollTop += pr.top - wr.top - 20;
  }

  // --- two-page view: page 1 alone, then 2|3, 4|5 … like a brochure ---
  function lvFacingIndex() {
    if (!state.lvSpread || state.editMaster || !state.doc) return -1;
    const i = state.page, n = state.doc.pages.length;
    if (i === 0) return -1;
    const j = i % 2 ? i + 1 : i - 1;
    return j >= 1 && j < n ? j : -1;
  }

  // Factor for the page width when zooming to fit (two pages side by side).
  function lvViewPages() { return lvFacingIndex() >= 0 || polPairShown() ? 2 : 1; }

  // Hook in renderCanvas(), right after the current page was added.
  function lvSpreadCanvas(canvas, p) {
    canvas.classList.toggle('lv-spread', !!state.lvSpread && !state.editMaster);
    const j = lvFacingIndex();
    if (j < 0) return;
    const n = state.doc.pages.length, rec = previewRecord();
    const fp = renderPage(state.doc.pages[j], state.zoom, false);
    fp.classList.add('lv-facing');
    fp.dataset.page = j;
    fp.title = `Seite ${j + 1} (zum Bearbeiten klicken)`;
    const row = el('div', 'lv-spread-row');
    canvas.insertBefore(row, p);
    if (j < state.page) row.append(fp, p); else row.append(p, fp);
    fillFields(fp, rec);
    fillPageNumbers(fp, j + 1, n);
    layoutFlow(fp, rec);
    layoutTabs(fp);
  }

  function lvToggleSpread() {
    if (state.editing) finishEditing();
    state.lvSpread = !state.lvSpread;
    $$('[data-cmd="lv-spread"]').forEach((b) => b.classList.toggle('on', state.lvSpread));
    renderCanvas();
    zoomToPage();
    status(state.lvSpread ? 'Zwei-Seiten-Ansicht: Seite 1 einzeln, dann 2|3, 4|5 … Auf die Nachbarseite klicken, um sie zu bearbeiten.' : 'Einzelseitenansicht.');
  }

  function initLinesView() {
    Object.assign(commands, {
      'lv-dash-menu': lvDashMenu,
      'lv-arrow-menu': lvArrowMenu,
      'lv-borderart': lvBorderArtDialog,
      'lv-guides': lvGuidesDialog,
      'lv-goto': lvGotoDialog,
      'lv-spread': lvToggleSpread,
      'lv-zoom-sel': lvZoomSelection,
    });
    SHORTCUTS.splice(SHORTCUTS.length - 1, 0, ['Strg+G', 'Gehe zu Seite']);
    const zs = $('#lv-zoom');
    if (zs) zs.addEventListener('change', () => { const v = zs.value; zs.value = ''; if (v) lvZoomTo(v); });
    const wrap = $('#canvas-wrap');
    // A click on the facing page makes it the current page (and selects the object there).
    wrap.addEventListener('mousedown', (ev) => {
      const fp = ev.button === 0 && ev.target.closest('.lv-facing');
      if (!fp) return;
      ev.preventDefault(); ev.stopPropagation();
      polFacingDown(fp, ev); // 1.8: switch and go on with the same press
    }, true);
    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'g' && $('#dialog-backdrop').hidden) { e.preventDefault(); lvGotoDialog(); }
    });
  }
  // ---------- end of lines and view ----------

  // ---------- objects (1.7) ----------
  // Auswahlbereich (selection pane), smart guides, text in shapes, picture
  // effects, picture placeholders and more alignment.
  // Model (all optional; old documents load unchanged):
  //   o.name      own name shown in the selection pane (missing: automatic
  //               name like "Bild 2"; names are stored once the pane changes
  //               something on the page)
  //   o.hidden    not shown and not printed
  //   o.locked    cannot be selected, moved or resized on the canvas (the
  //               selection pane still selects it)
  //   shape: o.html, o.pad [t, r, b, l] pt, o.valign ('middle' default),
  //          o.shape (SHAPES key, used for the text area of the shape)
  //   image: o.clipShape  SHAPES key the picture is cropped to
  //          o.frame      'white' | 'polaroid' | 'rounded' | 'dark'
  //          o.reflect = { size: 0..1, opacity: 0..1, gap: pt }
  //          o.glow = { color, size: pt }
  //          o.soft       soft edges in pt
  //          o.placeholder  true: an empty picture frame ("Bild einfügen")
  //   Align commands use the whole page instead of the selection / margins
  //   while state.obAlignPage is on (view setting).

  let obSeq = 0;
  const obImgSrc = (o) => (state.doc && o.asset && assetData(o.asset)) || o.src || '';
  const obIsShapeText = (o) => !!o && o.type === 'shape' && !lvIsOpen(o);
  const obShapeText = (o) => obIsShapeText(o) && typeof o.html === 'string';

  // --- names ---
  function obKind(o) {
    if (o.type === 'image') return o.placeholder && !obImgSrc(o) ? 'Bildplatzhalter' : 'Bild';
    if (o.type === 'text') return o.wordart ? 'WordArt' : 'Textfeld';
    if (o.type === 'table') return 'Tabelle';
    if (o.type === 'shape') {
      if (lvIsOpen(o) && /^M[^A-Za-z]*L[^A-Za-z]*$/.test(String(o.d || '').trim())) return 'Linie';
      const s = o.shape && SHAPES[o.shape];
      return s ? s.name : 'Form';
    }
    return 'Objekt';
  }

  function obAutoNames(page) {
    const count = {}, out = new Map();
    for (const o of page.objects) { const k = obKind(o); count[k] = (count[k] || 0) + 1; out.set(o, k + ' ' + count[k]); }
    return out;
  }

  function obName(o, auto) { return o.name || (auto && auto.get(o)) || obKind(o); }

  // Store the automatic names so that they stay when the order changes.
  function obEnsureNames(page) {
    const auto = obAutoNames(page);
    for (const o of page.objects) if (!o.name) o.name = auto.get(o);
  }

  // --- selection pane ---
  const obExpanded = new Set();
  let obDragIds = null, obRenaming = false, obPaneSig = '';

  function obPaneEl() {
    let p = $('#ob-pane');
    if (p) return p;
    p = el('aside', null, $('#workspace')); p.id = 'ob-pane'; p.hidden = true;
    p.innerHTML = `<div class="ob-head"><b>Auswahl</b><button class="ob-close" data-ob="close" title="Schließen">&times;</button></div>
      <div class="ob-tools"><button data-ob="showall">Alle einblenden</button><button data-ob="hideall">Alle ausblenden</button></div>
      <div class="ob-list"></div>
      <div class="ob-foot"><span>Ziehen ändert die Reihenfolge</span><button data-ob="up" title="Eine Ebene nach vorne">&#9650;</button><button data-ob="down" title="Eine Ebene nach hinten">&#9660;</button></div>`;
    p.addEventListener('click', obPaneClick);
    p.addEventListener('dblclick', (e) => { const r = e.target.closest('.ob-row[data-id]'); if (r && e.target.closest('.ob-name')) obRename(r); });
    const list = $('.ob-list', p);
    list.addEventListener('dragstart', (e) => {
      const r = e.target.closest('.ob-row');
      if (!r) return;
      obDragIds = r.dataset.group ? groupMembers(r.dataset.group).map((o) => o.id) : [r.dataset.id];
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', obDragIds.join(',')); } catch (_) { /* ignore */ }
      r.classList.add('dragging');
    });
    list.addEventListener('dragover', (e) => {
      const r = e.target.closest('.ob-row');
      if (!r || !obDragIds) return;
      e.preventDefault();
      const above = e.clientY < r.getBoundingClientRect().top + r.offsetHeight / 2;
      $$('.ob-row', list).forEach((x) => x.classList.remove('drop-above', 'drop-below'));
      r.classList.add(above ? 'drop-above' : 'drop-below');
    });
    list.addEventListener('dragleave', (e) => { const r = e.target.closest('.ob-row'); if (r) r.classList.remove('drop-above', 'drop-below'); });
    list.addEventListener('drop', (e) => {
      const r = e.target.closest('.ob-row');
      e.preventDefault();
      const ids = obDragIds;
      obDragIds = null;
      if (!r || !ids) return;
      const above = e.clientY < r.getBoundingClientRect().top + r.offsetHeight / 2;
      const target = r.dataset.group ? groupMembers(r.dataset.group).map((o) => o.id) : [r.dataset.id];
      obMoveZ(ids, target, above);
    });
    list.addEventListener('dragend', () => { obDragIds = null; $$('.ob-row', list).forEach((x) => x.classList.remove('dragging', 'drop-above', 'drop-below')); });
    return p;
  }

  function obTogglePane(on) {
    const p = obPaneEl();
    state.obPane = on === undefined ? !state.obPane : !!on;
    p.hidden = !state.obPane;
    $$('[data-cmd="ob-pane"]').forEach((b) => b.classList.toggle('on', state.obPane));
    try { localStorage.setItem('ob-pane', state.obPane ? '1' : ''); } catch (_) { /* ignore */ }
    obPaneSig = '';
    obPaneRefresh();
    requestAnimationFrame(drawRulers);
  }

  // Rows top-first (front-most object first); a group is one row with its members below.
  function obRows(page) {
    const objs = page.objects, rows = [], done = new Set();
    for (let i = objs.length - 1; i >= 0; i--) {
      const o = objs[i];
      if (o.group && groupMembers(o.group).length > 1) {
        if (done.has(o.group)) continue;
        done.add(o.group);
        const mem = objs.filter((x) => x.group === o.group).reverse();
        rows.push({ group: o.group, members: mem });
        if (obExpanded.has(o.group)) for (const m of mem) rows.push({ obj: m, child: true });
      } else rows.push({ obj: o });
    }
    return rows;
  }

  function obPaneRefresh() {
    const p = $('#ob-pane');
    if (!p || p.hidden || !state.doc || obRenaming || obDragIds) return;
    const page = curPage();
    const auto = obAutoNames(page);
    const sel = new Set(selObjs().map((o) => o.id));
    const rows = obRows(page);
    let gi = 0;
    const gnames = {};
    for (let i = 0; i < page.objects.length; i++) { const g = page.objects[i].group; if (g && !gnames[g] && groupMembers(g).length > 1) gnames[g] = 'Gruppe ' + (++gi); }
    const data = rows.map((r) => (r.group
      ? { g: r.group, n: gnames[r.group], h: r.members.every((m) => m.hidden), l: r.members.every((m) => m.locked), s: r.members.every((m) => sel.has(m.id)), x: obExpanded.has(r.group) }
      : { id: r.obj.id, n: obName(r.obj, auto), h: !!r.obj.hidden, l: !!r.obj.locked, s: sel.has(r.obj.id), c: !!r.child }));
    const sig = JSON.stringify([state.page, !!state.editMaster, data]);
    if (sig === obPaneSig) return;
    obPaneSig = sig;
    const list = $('.ob-list', p);
    list.innerHTML = '';
    if (!data.length) { el('div', 'ob-empty', list).textContent = 'Keine Objekte auf dieser Seite.'; return; }
    for (const d of data) {
      const r = el('div', 'ob-row' + (d.s ? ' sel' : '') + (d.h ? ' hid' : '') + (d.l ? ' lock' : '') + (d.c ? ' child' : '') + (d.g ? ' grp' : ''), list);
      r.draggable = true;
      if (d.g) r.dataset.group = d.g; else r.dataset.id = d.id;
      const tw = el('span', 'ob-twisty', r);
      if (d.g) { tw.textContent = d.x ? '▾' : '▸'; tw.dataset.ob = 'expand'; tw.title = d.x ? 'Zuklappen' : 'Aufklappen'; }
      const nm = el('span', 'ob-name', r); nm.textContent = d.n; nm.title = d.g ? d.n : d.n + ' (Doppelklick: umbenennen)';
      const eye = el('button', 'ob-eye', r); eye.dataset.ob = 'eye'; eye.title = d.h ? 'Einblenden' : 'Ausblenden';
      el('i', 'ic ' + (d.h ? 'ic-obeyeoff' : 'ic-obeye'), eye);
      const lk = el('button', 'ob-lock', r); lk.dataset.ob = 'lock'; lk.title = d.l ? 'Entsperren' : 'Sperren (auf der Seite nicht mehr anklick- und verschiebbar)';
      el('i', 'ic ' + (d.l ? 'ic-oblock' : 'ic-obunlock'), lk);
    }
  }

  function obRowIds(r) { return r.dataset.group ? groupMembers(r.dataset.group).map((o) => o.id) : [r.dataset.id]; }

  function obPaneClick(e) {
    const act = e.target.closest('[data-ob]');
    const a = act && act.dataset.ob;
    if (a === 'close') { obTogglePane(false); return; }
    if (a === 'showall' || a === 'hideall') { obSetFlag(curPage().objects, 'hidden', a === 'hideall'); return; }
    if (a === 'up' || a === 'down') { if (selObjs().length) reorderStep(a === 'up' ? 1 : -1); return; }
    const r = e.target.closest('.ob-row');
    if (!r) return;
    const objs = obRowIds(r).map(findObj).filter(Boolean);
    if (a === 'expand') { const g = r.dataset.group; if (obExpanded.has(g)) obExpanded.delete(g); else obExpanded.add(g); obPaneSig = ''; obPaneRefresh(); return; }
    if (a === 'eye') { obSetFlag(objs, 'hidden', !objs.every((o) => o.hidden)); return; }
    if (a === 'lock') { obSetFlag(objs, 'locked', !objs.every((o) => o.locked)); return; }
    if (state.editing) finishEditing();
    let ids = objs.map((o) => o.id);
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      const cur = selObjs().map((o) => o.id);
      const all = ids.every((id) => cur.includes(id));
      ids = all ? cur.filter((id) => !ids.includes(id)) : cur.concat(ids.filter((id) => !cur.includes(id)));
    }
    state.selected = ids[0] || null;
    state.extra = ids.slice(1);
    updateSelection();
  }

  function obSetFlag(objs, key, on) {
    if (!objs.length) return;
    checkpoint();
    obEnsureNames(curPage());
    for (const o of objs) { if (on) o[key] = true; else delete o[key]; }
    renderCanvas(); renderThumbs();
    if (key === 'hidden') status(on ? 'Ausgeblendet: wird weder angezeigt noch gedruckt.' : 'Eingeblendet.');
    else status(on ? 'Gesperrt: auf der Seite nicht mehr anklick- und verschiebbar. Entsperren im Auswahlbereich.' : 'Entsperrt.');
  }

  function obRename(r) {
    const o = findObj(r.dataset.id);
    const nm = $('.ob-name', r);
    if (!o || !nm) return;
    obRenaming = true;
    const inp = el('input', 'ob-rename');
    inp.value = nm.textContent;
    nm.replaceWith(inp);
    inp.focus(); inp.select();
    let done = false;
    const end = (ok) => {
      if (done) return;
      done = true;
      obRenaming = false;
      const v = inp.value.trim();
      if (ok && v !== nm.textContent) {
        checkpoint();
        obEnsureNames(curPage());
        o.name = v || obAutoNames(curPage()).get(o);
        if (!v) delete o.name;
        renderThumbs();
      }
      obPaneSig = '';
      obPaneRefresh();
    };
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); });
    inp.addEventListener('blur', () => end(true));
  }

  // Move ids directly above (in front of) or below the target objects.
  function obMoveZ(ids, targetIds, above) {
    const arr = curPage().objects;
    const moving = arr.filter((o) => ids.includes(o.id));
    const tgt = arr.filter((o) => targetIds.includes(o.id) && !ids.includes(o.id));
    if (!moving.length || !tgt.length) return;
    checkpoint();
    obEnsureNames(curPage());
    for (const o of moving) arr.splice(arr.indexOf(o), 1);
    const idx = above ? Math.max(...tgt.map((o) => arr.indexOf(o))) + 1 : Math.min(...tgt.map((o) => arr.indexOf(o)));
    arr.splice(idx, 0, ...moving);
    renderCanvas(); renderThumbs();
  }

  // --- smart guides ---
  let obSnap = null;
  function obSnapShown(sx, sy) {
    if (!sx && !sy) { obSnap = null; const g = $('#current-page .ob-guides'); if (g) g.remove(); return; }
    obSnap = { sx, sy };
    $$('#current-page .snap-line').forEach((l) => { l.hidden = true; });
  }

  function obDrawGuides() {
    const page = $('#current-page');
    if (!page || !obSnap || !drag || !drag.moved) return;
    let g = $(':scope > .ob-guides', page);
    if (!g) g = el('div', 'ob-guides', page);
    g.innerHTML = '';
    const moving = selObjs();
    if (!moving.length) return;
    const b = bboxOf(moving), pg = curPage(), z = state.zoom * PX, eps = 0.05;
    const others = pg.objects.filter((o) => !moving.includes(o) && !o.hidden);
    const pos = (o, ax) => (ax === 'x' ? [o.x, o.x + o.w / 2, o.x + o.w] : [o.y, o.y + o.h / 2, o.y + o.h]);
    for (const ax of ['x', 'y']) {
      const s = ax === 'x' ? obSnap.sx : obSnap.sy;
      if (!s) continue;
      const mine = pos(b, ax);
      const vals = [s.at];
      for (const o of others) for (const v of pos(o, ax)) for (const m of mine) if (Math.abs(v - m) < eps && !vals.some((x) => Math.abs(x - m) < eps)) vals.push(m);
      for (const v of vals) {
        let lo = ax === 'x' ? b.y : b.x, hi = ax === 'x' ? b.y + b.h : b.x + b.w, hit = false;
        for (const o of others) {
          if (!pos(o, ax).some((p) => Math.abs(p - v) < eps)) continue;
          hit = true;
          lo = Math.min(lo, ax === 'x' ? o.y : o.x); hi = Math.max(hi, ax === 'x' ? o.y + o.h : o.x + o.w);
        }
        if (!hit) { lo = 0; hi = ax === 'x' ? pg.h : pg.w; }
        const centre = Math.abs(v - (ax === 'x' ? pg.w : pg.h) / 2) < eps;
        const line = el('div', 'ob-guide ' + ax + (hit ? '' : ' full') + (centre ? ' centre' : ''), g);
        if (ax === 'x') Object.assign(line.style, { left: v * z + 'px', top: (lo - 4) * z + 'px', height: (hi - lo + 8) * z + 'px' });
        else Object.assign(line.style, { top: v * z + 'px', left: (lo - 4) * z + 'px', width: (hi - lo + 8) * z + 'px' });
      }
    }
  }

  // --- text in shapes ---
  // Text area of a shape as fractions of the box [top, right, bottom, left].
  const OB_TEXT_INSET = {
    ellipse: [0.146, 0.146, 0.146, 0.146], triangle: [0.5, 0.25, 0, 0.25], diamond: [0.25, 0.25, 0.25, 0.25],
    star: [0.3, 0.3, 0.22, 0.3], star4: [0.3, 0.3, 0.3, 0.3], star6: [0.25, 0.25, 0.25, 0.25], star8: [0.2, 0.2, 0.2, 0.2],
    star16: [0.18, 0.18, 0.18, 0.18], star24: [0.16, 0.16, 0.16, 0.16], star32: [0.15, 0.15, 0.15, 0.15], seal: [0.15, 0.15, 0.15, 0.15],
    explosion1: [0.25, 0.25, 0.25, 0.25], explosion2: [0.28, 0.28, 0.28, 0.28], heart: [0.2, 0.2, 0.3, 0.2], round: [0.04, 0.04, 0.04, 0.04],
    hexagon: [0, 0.12, 0, 0.12], octagon: [0.08, 0.08, 0.08, 0.08], pentagon: [0.25, 0.15, 0, 0.15], plus: [0.33, 0, 0.33, 0],
    arrow: [0.3, 0.2, 0.3, 0], arrowl: [0.3, 0, 0.3, 0.2], bubble: [0, 0, 0.25, 0], rtriangle: [0.5, 0.5, 0, 0],
    parallelogram: [0, 0.15, 0, 0.15], trapezoid: [0, 0.12, 0, 0.12], donut: [0.2, 0.2, 0.2, 0.2], can: [0.3, 0, 0.1, 0],
    cloud: [0.15, 0.12, 0.25, 0.12], moon: [0.25, 0.3, 0.25, 0.1],
  };
  const OB_DEFAULT_TEXT = `<p style="text-align:center"><span style="font-family:'Calibri';font-size:11pt;color:#000000"><br></span></p>`;

  function obTextInset(o) {
    let k = o.shape;
    if (!k && /^M0,[-\d.e]+ A/.test(String(o.d || '').trim())) k = 'ellipse';
    return OB_TEXT_INSET[k] || [0, 0, 0, 0];
  }

  function obRenderShapeText(d, o) {
    const ins = obTextInset(o);
    const w = el('div', 'ob-stext', d);
    Object.assign(w.style, { top: ins[0] * 100 + '%', right: ins[1] * 100 + '%', bottom: ins[2] * 100 + '%', left: ins[3] * 100 + '%' });
    w.style.padding = (o.pad || [3.6, 3.6, 3.6, 3.6]).map((v) => v * PX + 'px').join(' ');
    const va = o.valign || 'middle';
    w.style.justifyContent = va === 'top' ? 'flex-start' : va === 'bottom' ? 'flex-end' : 'center';
    const c = el('div', 'content', w);
    c.innerHTML = o.html || '<p><br></p>';
  }

  function obEditShape(o, ev) {
    if (!obIsShapeText(o) || state.editing === o.id) return;
    if (state.editing) finishEditing();
    const snap = snapshot();
    const fresh = typeof o.html !== 'string' ? { id: o.id, valign: o.valign } : null;
    if (fresh) {
      o.html = OB_DEFAULT_TEXT;
      if (!o.valign) o.valign = 'middle';
      const old = objEl(o.id);
      if (old) old.replaceWith(renderObj(o, state.doc.assets));
    }
    startEditing(o, ev);
    state.editSnap = snap;
    state.obFresh = fresh;
    if (ev && !$('.content', objEl(o.id)).contains(getSelection().anchorNode)) {
      const c = $('.content', objEl(o.id)), r = document.createRange();
      r.selectNodeContents(c); r.collapse(false);
      getSelection().removeAllRanges(); getSelection().addRange(r);
    }
  }

  // --- pictures ---
  const OB_CLIP_SHAPES = ['ellipse', 'round', 'triangle', 'diamond', 'pentagon', 'hexagon', 'octagon', 'star', 'star6', 'star8', 'seal', 'heart', 'cloud', 'moon', 'arrow', 'bubble', 'wavebanner', 'plus'];
  const OB_FRAMES = [['', 'Kein Bildrahmen'], ['white', 'Weißer Rand mit Schatten'], ['polaroid', 'Sofortbild'], ['rounded', 'Abgerundet mit Rand'], ['dark', 'Dunkler Rahmen']];
  const obHasFx = (o) => o.type === 'image' && !!((o.clipShape && SHAPES[o.clipShape]) || (o.frame && o.frame !== '') || (o.reflect && o.reflect.size > 0) || (o.glow && o.glow.size > 0) || o.soft > 0);

  function obClipDef(d, k) {
    const id = 'obc' + (++obSeq);
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('class', 'ob-defs');
    svg.innerHTML = `<defs><clipPath id="${id}" clipPathUnits="objectBoundingBox"><path transform="scale(0.01)" d="${SHAPES[k].d(100, 100)}"/></clipPath></defs>`;
    d.appendChild(svg);
    return id;
  }

  function obFrameBox(o) {
    const s = Math.min(o.w, o.h);
    const b = Math.max(3, Math.min(16, s * 0.05));
    if (o.frame === 'polaroid') return { t: b, r: b, b: Math.min(s * 0.3, b * 3.6), l: b };
    if (o.frame === 'dark') { const t = Math.max(4, Math.min(20, s * 0.07)); return { t, r: t, b: t, l: t }; }
    if (o.frame) return { t: b, r: b, b, l: b };
    return { t: 0, r: 0, b: 0, l: 0 };
  }

  function obDecorateImage(d, o) {
    const img = $(':scope > img', d);
    if (!img) return;
    if (o.placeholder && !obImgSrc(o)) {
      img.removeAttribute('src'); img.hidden = true;
      d.classList.add('ob-placeholder');
      const ph = el('div', 'ob-ph', d);
      const b = el('button', 'ob-ph-btn', ph);
      b.title = 'Bild einfügen: Bild auswählen, es füllt den Rahmen';
      el('i', 'ic ic-obph', b);
      el('span', null, b).textContent = 'Bild einfügen';
      return;
    }
    if (!obHasFx(o)) return;
    d.classList.add('ob-pic');
    d.dataset.obsz = o.w + ',' + o.h;
    d.style.overflow = 'visible';
    const fx = el('div', 'ob-fx');
    d.insertBefore(fx, img);
    const clip = el('div', 'ob-clip', fx);
    const fb = obFrameBox(o);
    const W = o.w * PX, H = o.h * PX;
    const cw = Math.max(1, W - (fb.l + fb.r) * PX), ch = Math.max(1, H - (fb.t + fb.b) * PX);
    Object.assign(clip.style, { left: fb.l * PX + 'px', top: fb.t * PX + 'px', width: cw + 'px', height: ch + 'px' });
    // The picture keeps the geometry of the whole box (crop, old rotation)
    // and is scaled to cover the area inside the frame.
    const inner = el('div', 'ob-inner', clip);
    const sc = Math.max(cw / W, ch / H);
    Object.assign(inner.style, { width: W + 'px', height: H + 'px', left: (cw - W * sc) / 2 + 'px', top: (ch - H * sc) / 2 + 'px', transform: sc !== 1 ? `scale(${sc})` : '' });
    inner.appendChild(img);
    if (o.frame) fx.classList.add('ob-frame-' + o.frame);
    if (o.frame === 'rounded') { const r = Math.min(cw, ch) * 0.08; fx.style.borderRadius = r + fb.l * PX + 'px'; clip.style.borderRadius = r + 'px'; }
    if (o.clipShape && SHAPES[o.clipShape]) {
      const id = obClipDef(d, o.clipShape);
      clip.style.clipPath = `url(#${id})`;
      if (!o.frame) {
        const b = $(':scope > svg.border', d);
        if (b) {
          const sw = (o.strokeWidth || 1) * PX;
          b.setAttribute('viewBox', '0 0 100 100'); b.setAttribute('preserveAspectRatio', 'none');
          b.innerHTML = `<path d="${SHAPES[o.clipShape].d(100, 100)}" fill="none" stroke="${o.stroke}" stroke-width="${f2(sw)}" vector-effect="non-scaling-stroke"${dashArray(o) ? ` stroke-dasharray="${dashArray(o)}"` : ''}/>`;
        }
      }
    }
    if (o.soft > 0) {
      const s = Math.min(o.soft * PX, Math.min(cw, ch) / 2);
      let m;
      if (o.clipShape === 'ellipse') m = `radial-gradient(closest-side, #000 calc(100% - ${f2(s * 1.4)}px), transparent 100%)`;
      else m = `linear-gradient(to right, transparent, #000 ${f2(s)}px, #000 calc(100% - ${f2(s)}px), transparent), linear-gradient(to bottom, transparent, #000 ${f2(s)}px, #000 calc(100% - ${f2(s)}px), transparent)`;
      clip.style.setProperty('-webkit-mask-image', m);
      clip.style.setProperty('mask-image', m);
      if (o.clipShape !== 'ellipse') { clip.style.setProperty('-webkit-mask-composite', 'source-in'); clip.style.setProperty('mask-composite', 'intersect'); }
    }
    if (o.reflect && o.reflect.size > 0) {
      const r = fx.cloneNode(true);
      r.classList.add('ob-refl');
      const size = Math.min(1, o.reflect.size), op = o.reflect.opacity === undefined ? 0.5 : o.reflect.opacity;
      r.style.top = `calc(100% + ${f2((o.reflect.gap || 0) * PX)}px)`;
      const m = `linear-gradient(to top, rgba(0,0,0,${f2(op)}) 0%, rgba(0,0,0,0) ${f2(size * 100)}%)`;
      r.style.setProperty('-webkit-mask-image', m);
      r.style.setProperty('mask-image', m);
      d.insertBefore(r, fx);
    }
    if (o.glow && o.glow.size > 0) {
      const s = o.glow.size * PX, c = toHex(o.glow.color, '#ffc000');
      fx.style.filter = `drop-shadow(0 0 ${f2(s * 0.5)}px ${fxRgba(c, 0.9)}) drop-shadow(0 0 ${f2(s * 0.5)}px ${fxRgba(c, 0.7)})`;
    }
  }

  // Called from renderObj.
  function obDecorate(d, o) {
    if (o.hidden) d.classList.add('ob-hidden');
    if (o.locked) d.classList.add('ob-locked');
    if (o.type === 'shape' && obShapeText(o)) { d.classList.add('ob-has-text'); obRenderShapeText(d, o); }
    if (o.type === 'image') obDecorateImage(d, o);
    polDecorateObj(d, o); // 1.8
  }

  async function obPickImage() {
    if (api) return api.pickImage();
    return new Promise((resolve) => {
      const inp = $('#image-input');
      const old = inp.onchange;
      inp.onchange = (e) => { const f = e.target.files[0]; inp.onchange = old; if (!f) return resolve(null); const r = new FileReader(); r.onload = () => resolve(r.result); r.readAsDataURL(f); };
      inp.click();
    });
  }

  // The picture fills the frame (cut to the frame's proportions, centred).
  function obFillFrame(o, src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        checkpoint();
        o.asset = storeAsset(src); o.rot = 0; delete o.src; delete o.placeholder;
        const ia = img.naturalWidth / img.naturalHeight, fa = o.w / o.h;
        delete o.crop;
        if (ia > fa * 1.001) { const c = (1 - fa / ia) / 2; o.crop = { l: c, t: 0, r: c, b: 0 }; } else if (fa > ia * 1.001) { const c = (1 - ia / fa) / 2; o.crop = { l: 0, t: c, r: 0, b: c }; }
        renderCanvas(); renderThumbs();
        resolve(true);
      };
      img.onerror = () => resolve(false);
      img.src = src;
    });
  }

  async function obFillPlaceholder(o) {
    if (!o) return;
    const src = await obPickImage();
    if (src) await obFillFrame(o, src);
  }

  function obInsertPlaceholder() {
    if (state.editing) finishEditing();
    const pg = curPage();
    const w = Math.min(216, pg.w * 0.5), h = w * 0.75;
    checkpoint();
    const o = { id: freshId(), type: 'image', x: (pg.w - w) / 2, y: (pg.h - h) / 2, w, h, rot: 0, placeholder: true };
    pg.objects.push(o);
    state.selected = o.id; state.extra = [];
    renderCanvas(); renderThumbs();
    status('Bildplatzhalter eingefügt: auf „Bild einfügen“ klicken, um ein Bild zu wählen.');
  }

  const obImages = () => selObjs().filter((o) => o.type === 'image');

  function obSetImages(fn, msg) {
    const sel = obImages();
    if (!sel.length) { status('Bitte zuerst ein Bild markieren.'); return; }
    if (state.editing) finishEditing();
    checkpoint();
    for (const o of sel) fn(o);
    renderCanvas(); renderThumbs();
    if (msg) status(msg);
  }

  function obShapePreview(k) {
    const s = document.createElementNS(SVGNS, 'svg');
    s.setAttribute('viewBox', '-2 -2 24 24'); s.setAttribute('width', '20'); s.setAttribute('height', '20'); s.setAttribute('class', 'lv-preview');
    s.innerHTML = k ? `<path d="${SHAPES[k].d(20, 20)}" fill="#dce6f1" stroke="#2d4a6b" stroke-width="1.2"/>` : '<rect x="0" y="0" width="20" height="20" fill="#dce6f1" stroke="#2d4a6b" stroke-width="1.2"/>';
    return s;
  }

  function obClipMenu() {
    const cur = (obImages()[0] || {}).clipShape || '';
    const items = [{ label: 'Rechteck (nicht zuschneiden)', on: !cur, preview: obShapePreview(''), run: () => obSetImages((o) => { delete o.clipShape; }) }];
    for (const k of OB_CLIP_SHAPES) if (SHAPES[k]) items.push({ label: SHAPES[k].name, on: cur === k, preview: obShapePreview(k), run: () => obSetImages((o) => { o.clipShape = k; }) });
    lvMenu(lvBtn('ob-clip-menu'), 'Auf Form zuschneiden', items);
  }

  function obFrameMenu() {
    const cur = (obImages()[0] || {}).frame || '';
    lvMenu(lvBtn('ob-frame-menu'), 'Bildrahmen', OB_FRAMES.map(([k, n]) => ({ label: n, on: cur === k, run: () => obSetImages((o) => { if (k) o.frame = k; else delete o.frame; }) })));
  }

  function obReflectMenu() {
    const cur = (obImages()[0] || {}).reflect;
    const P = [['Keine Spiegelung', 0, 0, 0], ['Knapp, berührend', 0.3, 0.5, 0], ['Halb, berührend', 0.55, 0.5, 0], ['Voll, berührend', 0.9, 0.45, 0], ['Knapp, 4 pt Abstand', 0.3, 0.5, 4], ['Halb, 4 pt Abstand', 0.55, 0.5, 4], ['Voll, 8 pt Abstand', 0.9, 0.45, 8]];
    lvMenu(lvBtn('ob-reflect-menu'), 'Spiegelung', P.map(([n, size, opacity, gap]) => ({
      label: n, on: size ? !!(cur && cur.size === size && (cur.gap || 0) === gap) : !cur,
      run: () => obSetImages((o) => { if (size) o.reflect = { size, opacity, gap }; else delete o.reflect; }, size ? 'Spiegelung unter dem Bild.' : ''),
    })));
  }

  const OB_GLOW_COLORS = [['#ffc000', 'Gold'], ['#4f81bd', 'Blau'], ['#9bbb59', 'Grün'], ['#c0504d', 'Rot'], ['#8064a2', 'Lila'], ['#ffffff', 'Weiß']];
  function obGlowMenu() {
    const cur = (obImages()[0] || {}).glow;
    const sw = (c) => { const s = document.createElementNS(SVGNS, 'svg'); s.setAttribute('viewBox', '0 0 20 20'); s.setAttribute('width', '20'); s.setAttribute('height', '20'); s.setAttribute('class', 'lv-preview'); s.innerHTML = `<rect x="1" y="1" width="18" height="18" rx="4" fill="${c}" stroke="#999"/>`; return s; };
    const items = [{ label: 'Kein Leuchten', on: !cur, run: () => obSetImages((o) => { delete o.glow; }) }, '-'];
    for (const [c, n] of OB_GLOW_COLORS) items.push({ label: `${n}, 8 pt`, preview: sw(c), on: !!(cur && cur.color === c && cur.size === 8), run: () => obSetImages((o) => { o.glow = { color: c, size: 8 }; }) });
    items.push('-', { label: 'Farbe und Größe …', run: obGlowDialog });
    lvMenu(lvBtn('ob-glow-menu'), 'Leuchten', items);
  }

  async function obGlowDialog() {
    const sel = obImages();
    if (!sel.length) { status('Bitte zuerst ein Bild markieren.'); return; }
    const g = sel[0].glow || { color: '#ffc000', size: 8 };
    const r = await dialog('Leuchten', `<label>Farbe <input id="ob-gc" type="color" value="${toHex(g.color, '#ffc000')}"></label>
      <label>Größe (pt) <input id="ob-gs" type="number" min="0" max="72" step="1" value="${g.size}"></label>
      <div class="hint">Ein farbiger Schein um das Bild. 0 pt entfernt das Leuchten.</div>`, ['OK', 'Abbrechen']);
    if (r !== 0) return;
    const size = Math.max(0, Math.min(72, +$('#ob-gs').value || 0)), color = $('#ob-gc').value;
    obSetImages((o) => { if (size) o.glow = { color, size }; else delete o.glow; });
  }

  function obSoftMenu() {
    const cur = (obImages()[0] || {}).soft || 0;
    lvMenu(lvBtn('ob-soft-menu'), 'Weiche Kanten', [0, 2.5, 5, 10, 25, 50].map((v) => ({
      label: v ? `${String(v).replace('.', ',')} pt` : 'Keine weichen Kanten', on: cur === v,
      run: () => obSetImages((o) => { if (v) o.soft = v; else delete o.soft; }),
    })));
  }

  function obResetFx() {
    obSetImages((o) => { for (const k of ['clipShape', 'frame', 'reflect', 'glow', 'soft']) delete o[k]; }, 'Bildeffekte entfernt.');
  }

  // --- align and size ---
  function obAlignRef() {
    if (!state.obAlignPage || !state.doc) return null;
    const pg = curPage();
    return { x: 0, y: 0, w: pg.w, h: pg.h };
  }

  function obToggleAlignPage() {
    state.obAlignPage = !state.obAlignPage;
    $$('[data-cmd="ob-align-page"]').forEach((b) => b.classList.toggle('on', state.obAlignPage));
    status(state.obAlignPage ? 'Ausrichten an der Seite: Objekte werden an den Seitenkanten bzw. der Seitenmitte ausgerichtet.' : 'Ausrichten aneinander (ein einzelnes Objekt an den Seitenrändern).');
  }

  function obSameSize(which) {
    const sel = selObjs().filter((o) => o.type !== 'table');
    if (sel.length < 2) { status('Für gleiche Größe mindestens zwei Objekte markieren (das zuerst markierte gibt die Größe vor).'); return; }
    const ref = sel.find((o) => o.id === state.selected) || sel[0];
    checkpoint();
    for (const o of sel) {
      if (o === ref) continue;
      if (which !== 'h') o.w = ref.w;
      if (which !== 'w') o.h = ref.h;
    }
    renderCanvas(); renderThumbs();
  }

  function obSizeMenu() {
    lvMenu(lvBtn('ob-size-menu'), 'Gleiche Größe', [
      { label: 'Gleiche Breite', run: () => obSameSize('w') },
      { label: 'Gleiche Höhe', run: () => obSameSize('h') },
      { label: 'Gleiche Breite und Höhe', run: () => obSameSize('wh') },
      '-',
      { label: 'An Seite ausrichten', on: !!state.obAlignPage, run: obToggleAlignPage },
    ]);
  }

  // --- menus, ribbon state ---
  function obMenuItems() {
    const sel = selObjs();
    const one = sel.length === 1 ? sel[0] : null;
    const locked = sel.length && sel.every((o) => o.locked);
    return [
      '-',
      one && obIsShapeText(one) && { label: obShapeText(one) ? 'Text bearbeiten' : 'Text hinzufügen', key: 'F2', run: () => obEditShape(one) },
      one && one.type === 'image' && one.placeholder && !obImgSrc(one) && { label: 'Bild einfügen …', run: () => obFillPlaceholder(one) },
      sel.length && { label: locked ? 'Objekt entsperren' : 'Objekt sperren', run: () => obSetFlag(sel, 'locked', !locked) },
      sel.length && { label: 'Ausblenden', run: () => obSetFlag(sel, 'hidden', true) },
      sel.length > 1 && { label: 'Gleiche Größe', run: () => obSameSize('wh') },
      { label: 'Auswahlbereich', run: () => obTogglePane(true) },
    ];
  }

  function obPageMenuItems() {
    const objs = curPage().objects;
    return [
      '-',
      objs.some((o) => o.locked) && { label: 'Alle Objekte entsperren', run: () => obSetFlag(objs.filter((o) => o.locked), 'locked', false) },
      objs.some((o) => o.hidden) && { label: 'Alle Objekte einblenden', run: () => obSetFlag(objs.filter((o) => o.hidden), 'hidden', false) },
      { label: 'Auswahlbereich', run: () => obTogglePane(true) },
    ];
  }

  // Called from updateRibbonState().
  function obSync() {
    const sel = $('#selection');
    const objs = state.doc ? selObjs() : [];
    if (sel) sel.classList.toggle('ob-locked', objs.length > 0 && objs.some((o) => o.locked));
    // pictures with effects are drawn in px: redraw them when the size changed
    for (const o of objs) {
      if (!obHasFx(o)) continue;
      const d = objEl(o.id);
      if (d && d.dataset.obsz !== o.w + ',' + o.h) d.replaceWith(renderObj(o, state.doc.assets));
    }
    const tab = $('#ob-pic-tab');
    if (tab) {
      const on = objs.some((o) => o.type === 'image');
      tab.hidden = !on;
      if (!on && tab.classList.contains('active')) { const home = $('#ribbon-tabs .tab[data-tab="home"]'); if (home) home.click(); }
    }
    obDrawGuides();
    if (state.obPane) requestAnimationFrame(obPaneRefresh);
  }

  function initObjects() {
    Object.assign(commands, {
      'ob-pane': () => obTogglePane(),
      'ob-placeholder': obInsertPlaceholder,
      'ob-clip-menu': obClipMenu,
      'ob-frame-menu': obFrameMenu,
      'ob-reflect-menu': obReflectMenu,
      'ob-glow-menu': obGlowMenu,
      'ob-soft-menu': obSoftMenu,
      'ob-fx-reset': obResetFx,
      'ob-align-page': obToggleAlignPage,
      'ob-size-menu': obSizeMenu,
      'ob-same-w': () => obSameSize('w'),
      'ob-same-h': () => obSameSize('h'),
      'ob-same-size': () => obSameSize('wh'),
    });
    const replace = commands['replace-image'];
    commands['replace-image'] = () => { const o = state.selected && findObj(state.selected); if (o && o.type === 'image' && o.placeholder && !obImgSrc(o)) obFillPlaceholder(o); else replace(); };
    SHORTCUTS.splice(SHORTCUTS.length - 1, 0, ['Alt+F10', 'Auswahlbereich ein/aus'], ['Doppelklick auf Form', 'Text in die Form schreiben']);
    const wrap = $('#canvas-wrap');
    // "Bild einfügen" on an empty picture frame
    wrap.addEventListener('mousedown', (ev) => {
      const b = ev.button === 0 && ev.target.closest('#current-page .ob-ph-btn');
      if (!b) return;
      ev.preventDefault(); ev.stopPropagation();
      const d = b.closest('.obj');
      if (d.classList.contains('from-master')) return;
      const o = findObj(d.dataset.id);
      select(o.id);
      obFillPlaceholder(o);
    }, true);
    // Runs after onMouseDown: locked objects stay where they are.
    wrap.addEventListener('mousedown', () => {
      if (!drag) return;
      if (drag.mode === 'move' && drag.objs) {
        const keep = drag.objs.map((o, i) => [o, drag.origs[i]]).filter(([o]) => !o.locked);
        if (!keep.length) { drag = null; return; }
        drag.objs = keep.map((x) => x[0]); drag.origs = keep.map((x) => x[1]);
      } else if ((drag.mode === 'resize' || drag.mode === 'rotate') && drag.o && drag.o.locked) drag = null;
    });
    wrap.addEventListener('dblclick', (ev) => {
      if (state.tool) return;
      const d = ev.target.closest('#current-page .obj:not(.from-master)');
      if (!d) return;
      const o = findObj(d.dataset.id);
      if (!o || o.locked) return;
      if (o.type === 'image' && o.placeholder && !obImgSrc(o)) { obFillPlaceholder(o); return; }
      if (obIsShapeText(o) && state.editing !== o.id) obEditShape(o, ev);
    });
    window.addEventListener('mousemove', (ev) => { if (ev.altKey && obSnap) obSnapShown(null, null); }, true);
    window.addEventListener('keydown', (e) => {
      if (e.key === 'F10' && e.altKey) { e.preventDefault(); obTogglePane(); return; }
      if (state.editing || !state.doc || (e.target.closest && e.target.closest('input, select, textarea'))) return;
      const sel = selObjs();
      if (!sel.length) return;
      if (sel.some((o) => o.locked) && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Delete', 'Backspace'].includes(e.key)) {
        e.preventDefault(); e.stopImmediatePropagation();
        status('Das Objekt ist gesperrt. Entsperren im Auswahlbereich oder mit Rechtsklick.');
        return;
      }
      if (e.key === 'F2' && sel.length === 1 && obIsShapeText(sel[0])) { e.preventDefault(); e.stopImmediatePropagation(); obEditShape(sel[0]); }
    }, true);
    if (window.pubEditor) window.pubEditor.obFillFrame = (id, src) => obFillFrame(findObj(id), src);
    let open = false;
    try { open = localStorage.getItem('ob-pane') === '1'; } catch (_) { /* ignore */ }
    if (open) obTogglePane(true);
  }
  // ---------- end of objects ----------
  // ---------- pages and templates (1.7) ----------
  // Data model (all optional, old documents load unchanged):
  //   doc.master            master page "A" (may carry name, twoPage)
  //   doc.masters[]         further masters { id: 'B', name, w, h, objects, twoPage }
  //                         and the left halves of two-page masters { id: 'B<', leftOf: 'B', objects }
  //   page.master           id of the page's master ('A' when missing), page.noMaster = "Keine"
  //   doc.pageNum           { fmt: '1'|'i'|'I'|'a'|'A', start, hideFirst }
  //   o.hf                  'header' | 'footer' on the master's header/footer text box
  // Fields: #Seite, #Seiten, #Datum, #Dateiname. Print opts.booklet = { mode:
  // 'booklet' | 'booklet-a4' | 'card' } arranges pages for folding.

  const PG_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

  function pgMasterById(id) {
    if (!state.doc) return null;
    if (!id || id === 'A') return state.doc.master || null;
    return (state.doc.masters || []).find((m) => m && m.id === id && !m.leftOf) || null;
  }

  function pgLeftOf(id) {
    return (state.doc.masters || []).find((m) => m && m.leftOf === (id || 'A')) || null;
  }

  function pgIsMaster(page) {
    return page === state.doc.master || (state.doc.masters || []).includes(page);
  }

  // The master drawn behind a page: its own (or A), the left half on even pages.
  function pgMasterFor(page) {
    if (!state.doc || !page || page.noMaster || pgIsMaster(page)) return null;
    let m = pgMasterById(page.master);
    if (!m && page.master) m = state.doc.master || null;
    if (m && m.twoPage) {
      const i = state.doc.pages.indexOf(page);
      if (i >= 0 && i % 2 === 1) m = pgLeftOf(m.id || 'A') || m;
    }
    return m;
  }

  // The master that stands in for the page while master mode is on.
  function pgEditTarget() {
    const e = state.pgEdit;
    let m = null;
    if (e) m = e.left ? pgLeftOf(e.id) : pgMasterById(e.id);
    return m || state.doc.master;
  }

  // Masters as shown in lists: [{ id, name, m }] (A always, even before it exists).
  function pgMasterList() {
    const a = state.doc.master;
    const list = [{ id: 'A', name: (a && a.name) || 'A', m: a || null }];
    for (const m of state.doc.masters || []) if (m && m.id && !m.leftOf) list.push({ id: m.id, name: m.name || m.id, m });
    return list;
  }

  function pgPageMasterId(pg) {
    if (pg.noMaster) return '';
    return pg.master && pgMasterById(pg.master) ? pg.master : 'A';
  }

  function pgEnsureA() {
    const pg = state.doc.pages[state.page] || state.doc.pages[0];
    if (!state.doc.master) state.doc.master = { w: pg.w, h: pg.h, objects: [] };
    return state.doc.master;
  }

  function pgCopyObjects(list) {
    return JSON.parse(JSON.stringify(list || [])).map((o) => ({ ...o, id: freshId() + '_' + o.id }));
  }

  function pgEditMaster(id, left) {
    if (state.editing) finishEditing();
    if (!state.doc.master) { checkpoint(); pgEnsureA(); }
    state.pgEdit = { id: id || 'A', left: !!left };
    if (!state.editMaster) toggleMaster();
    else { state.selected = null; state.extra = []; renderAll(); }
  }

  function pgToggleEditMaster() {
    if (state.editMaster) { toggleMaster(); state.pgEdit = null; return; }
    const pg = state.doc.pages[state.page];
    const id = pgPageMasterId(pg) || 'A';
    const m = pgMasterById(id);
    pgEditMaster(id, !!(m && m.twoPage && state.page % 2 === 1));
  }

  // ---- page numbers and fields ----

  function pgRoman(n) {
    if (n <= 0 || n >= 4000) return String(n);
    const t = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
    let s = '';
    for (const [v, r] of t) while (n >= v) { s += r; n -= v; }
    return s;
  }

  function pgLetters(n) {
    if (n <= 0) return String(n);
    let s = '';
    while (n > 0) { n--; s = String.fromCharCode(97 + (n % 26)) + s; n = Math.floor(n / 26); }
    return s;
  }

  function pgFormatNum(n, fmt) {
    switch (fmt) {
      case 'i': return pgRoman(n);
      case 'I': return pgRoman(n).toUpperCase();
      case 'a': return pgLetters(n);
      case 'A': return pgLetters(n).toUpperCase();
      default: return String(n);
    }
  }

  function pgToday() { return new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }); }
  function pgFileName() { return String(state.name || '').replace(/\.pbe$/i, ''); }

  // A date field may carry data-fmt: index into dateFormats() (Datum und Uhrzeit dialog).
  function pgDate(f) {
    const i = f && f.dataset && f.dataset.fmt ? +f.dataset.fmt : 0;
    return (i && dateFormats(new Date())[i]) || pgToday();
  }

  function pgFieldPlaceholder(name, f) {
    if (name === '#Seite') return '#';
    if (name === '#Datum') return pgDate(f);
    if (name === '#Dateiname') return pgFileName();
    return '##';
  }

  // Replaces fillPageNumbers(): n is the position of the page (1 = first).
  function pgFillNumbers(root, n, total) {
    const pn = (state.doc && state.doc.pageNum) || {};
    const start = Number.isFinite(+pn.start) && pn.start !== '' && pn.start != null ? +pn.start : 1;
    const hide = pn.hideFirst && n === 1;
    for (const f of $$('.field[data-field="#Seite"]', root)) {
      f.textContent = hide ? '' : pgFormatNum(start + n - 1, pn.fmt);
      // a page number box from the master disappears on the first page
      const o = hide && f.closest('.obj.from-master');
      if (o) o.style.visibility = 'hidden';
    }
    for (const f of $$('.field[data-field="#Seiten"]', root)) f.textContent = String(total);
    for (const f of $$('.field[data-field="#Datum"]', root)) f.textContent = pgDate(f);
    for (const f of $$('.field[data-field="#Dateiname"]', root)) f.textContent = pgFileName();
    return true;
  }

  async function pgNumberFormatDialog() {
    const pn = state.doc.pageNum || {};
    const fmts = [['1', '1, 2, 3 …'], ['i', 'i, ii, iii …'], ['I', 'I, II, III …'], ['a', 'a, b, c …'], ['A', 'A, B, C …']];
    const r = await dialog('Seitenzahlen formatieren', `
      <label>Zahlenformat <select id="pg-nf">${fmts.map(([v, l]) => `<option value="${v}"${(pn.fmt || '1') === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Beginnen mit <input id="pg-ns" type="number" min="0" value="${pn.start != null ? pn.start : 1}"></label>
      <label class="check pg-check"><input type="checkbox" id="pg-nh"${pn.hideFirst ? ' checked' : ''}> Seitenzahl auf der ersten Seite nicht anzeigen</label>
      <div class="hint">Gilt für alle Felder „Seitenzahl“ im Dokument. Die Seitenanzahl zählt alle Seiten.</div>`, ['OK', 'Abbrechen']);
    if (r !== 0) return;
    const n = { fmt: $('#pg-nf').value, start: Math.max(0, Math.round(+$('#pg-ns').value || 0)), hideFirst: $('#pg-nh').checked };
    const def = n.fmt === '1' && n.start === 1 && !n.hideFirst;
    if (JSON.stringify(def ? null : n) === JSON.stringify(state.doc.pageNum || null)) return;
    checkpoint();
    if (def) delete state.doc.pageNum; else state.doc.pageNum = n;
    renderAll();
    status('Seitenzahlen geändert.');
  }

  const PG_FIELDS = [['#Seite', 'Seitenzahl'], ['#Seiten', 'Seitenanzahl'], ['#Datum', 'Datum'], ['#Dateiname', 'Dateiname']];

  function pgFieldMenu() {
    const items = PG_FIELDS.map(([f, l]) => ({ label: l, run: () => pgInsertField(f) }));
    items.push('-', { label: 'Seitenzahlen formatieren …', run: pgNumberFormatDialog }, { label: 'Kopf- und Fußzeile …', run: pgHeaderFooterDialog });
    lvMenu(lvBtn('pg-field-menu'), 'Feld einfügen', items);
  }

  function pgInsertField(name) {
    const o = state.selected && findObj(state.selected);
    if (o && o.type === 'text') { insertField(name); fillPageNumbers(objEl(o.id), state.page + 1, state.doc.pages.length); return; }
    status('Bitte zuerst in ein Textfeld klicken (oder Kopf- und Fußzeile verwenden).');
  }

  // ---- header and footer on the master ----

  const PG_TOKENS = { Seite: '#Seite', Seiten: '#Seiten', Datum: '#Datum', Dateiname: '#Dateiname' };

  function pgTokensToHtml(t) {
    return escHtml(t).replace(/\{(Seite|Seiten|Datum|Dateiname)\}/g, (_m, k) => `<span class="field" contenteditable="false" data-field="${PG_TOKENS[k]}">${pgFieldPlaceholder(PG_TOKENS[k])}</span>`);
  }

  function pgHtmlToTokens(html) {
    const t = document.createElement('template');
    t.innerHTML = html || '';
    for (const f of $$('.field', t.content)) {
      const k = Object.keys(PG_TOKENS).find((x) => PG_TOKENS[x] === f.dataset.field);
      f.replaceWith(document.createTextNode(k ? `{${k}}` : f.textContent));
    }
    return Array.from(t.content.querySelectorAll('p')).map((p) => p.textContent.replace(/​/g, '')).join(' ').trim() || t.content.textContent.trim();
  }

  async function pgHeaderFooterDialog() {
    if (state.editing) finishEditing();
    const pg = state.doc.pages[state.page];
    let id = state.editMaster ? ((state.pgEdit && state.pgEdit.id) || 'A') : (pgPageMasterId(pg) || 'A');
    if (!pgMasterById(id)) id = 'A';
    const m0 = pgMasterById(id);
    const find = (m, k) => m && m.objects.find((o) => o.hf === k);
    const cur = (k) => { const o = find(m0, k); return o ? { text: pgHtmlToTokens(o.html), align: (/text-align:\s*(left|center|right)/.exec(o.html) || [])[1] || 'center' } : { text: '', align: 'center' }; };
    const h = cur('header'), f = cur('footer');
    if (!m0 && !f.text) f.text = 'Seite {Seite} von {Seiten}';
    const al = (v) => ['left', 'center', 'right'].map((a, i) => `<option value="${a}"${v === a ? ' selected' : ''}>${['links', 'mittig', 'rechts'][i]}</option>`).join('');
    const name = (pgMasterList().find((x) => x.id === id) || {}).name || id;
    const r = await dialog('Kopf- und Fußzeile', `<div class="pg-hf">
      <label>Kopfzeile <input id="pg-hf-h" type="text" value="${escHtml(h.text)}"></label>
      <label>Ausrichtung <select id="pg-hf-ha">${al(h.align)}</select></label>
      <label>Fußzeile <input id="pg-hf-f" type="text" value="${escHtml(f.text)}"></label>
      <label>Ausrichtung <select id="pg-hf-fa">${al(f.align)}</select></label>
      <div class="pg-hf-fields">Feld einfügen: ${PG_FIELDS.map(([fl, l]) => `<button type="button" data-tok="${fl.slice(1)}">${l}</button>`).join('')}</div>
      <div class="hint">Felder stehen in geschweiften Klammern, z. B. {Seite}. Kopf- und Fußzeile liegen auf der Masterseite „${escHtml(name)}“ und erscheinen auf allen Seiten, die sie verwenden. Leer lassen entfernt sie.</div></div>`, ['OK', 'Abbrechen'], (b) => {
      let last = $('#pg-hf-f', b);
      for (const i of $$('input', b)) i.addEventListener('focus', () => { last = i; });
      for (const btn of $$('[data-tok]', b)) btn.addEventListener('click', () => {
        const tok = `{${btn.dataset.tok}}`, s = last.selectionStart ?? last.value.length, e = last.selectionEnd ?? s;
        last.value = last.value.slice(0, s) + tok + last.value.slice(e);
        last.focus(); last.setSelectionRange(s + tok.length, s + tok.length);
      });
    });
    if (r !== 0) return;
    const want = { header: { text: $('#pg-hf-h').value.trim(), align: $('#pg-hf-ha').value }, footer: { text: $('#pg-hf-f').value.trim(), align: $('#pg-hf-fa').value } };
    checkpoint();
    const master = id === 'A' ? pgEnsureA() : pgMasterById(id);
    const targets = [master, master.twoPage ? pgLeftOf(id) : null].filter(Boolean);
    const W = pg.w, H = pg.h, side = Math.min(36, W * 0.08), hh = 16;
    for (const m of targets) {
      for (const k of ['header', 'footer']) {
        const w = want[k];
        let o = find(m, k);
        if (!w.text) { if (o) m.objects.splice(m.objects.indexOf(o), 1); continue; }
        const html = `<p style="text-align:${w.align}"><span style="font-family:'Calibri';font-size:9pt;color:#595959">${pgTokensToHtml(w.text)}</span></p>`;
        if (o) { o.html = html; continue; }
        o = { id: freshId(), type: 'text', hf: k, x: side, y: k === 'header' ? Math.min(24, H * 0.04) : H - Math.min(24, H * 0.04) - hh, w: W - 2 * side, h: hh, pad: [0, 0, 0, 0], valign: k === 'header' ? 'top' : 'bottom', html };
        m.objects.push(o);
      }
    }
    renderAll();
    status(`Kopf- und Fußzeile auf Masterseite „${name}“ gespeichert.`);
  }

  // ---- managing masters ----

  async function pgMastersDialog() {
    if (state.editing) finishEditing();
    let changed = false, action = null;
    const touch = () => { if (!changed) { checkpoint(); changed = true; } };
    const cur = state.doc.pages[state.page];
    let sel = state.editMaster ? ((state.pgEdit && state.pgEdit.id) || 'A') : (pgPageMasterId(cur) || 'A');
    const usage = (id) => state.doc.pages.filter((p) => pgPageMasterId(p) === id).length;
    const body = `<div id="pg-mroot"><div class="pg-mdlg">
      <div id="pg-mlist"></div>
      <div class="pg-mbtns">
        <button type="button" data-pa="new">Neu</button>
        <button type="button" data-pa="dup">Duplizieren</button>
        <button type="button" data-pa="del">Löschen</button>
        <button type="button" data-pa="edit">Bearbeiten</button>
      </div></div>
      <label>Name <input id="pg-mname" type="text"></label>
      <label class="check pg-check"><input type="checkbox" id="pg-two"> Zweiseitige Masterseite (eigene linke und rechte Seite)</label>
      <div class="pg-apply"><b>Auf Seiten anwenden</b>
        <label>Masterseite <select id="pg-am"></select></label>
        <label>Seiten <select id="pg-as"><option value="cur">aktuelle Seite (${state.page + 1})</option><option value="all">alle Seiten</option><option value="range">von – bis</option><option value="odd">ungerade Seiten</option><option value="even">gerade Seiten</option></select></label>
        <label id="pg-ar" style="display:none">von <input id="pg-af" type="number" min="1" value="1" style="width:60px"> bis <input id="pg-at" type="number" min="1" value="${state.doc.pages.length}" style="width:60px"></label>
        <button type="button" data-pa="apply">Anwenden</button>
      </div>
      <div class="hint" id="pg-minfo"></div></div>`;
    await dialog('Masterseiten', body, ['Schließen'], (body) => {
      const b = $('#pg-mroot', body); // the dialog body element is reused: listen on our own element
      const draw = () => {
        const list = pgMasterList();
        if (!list.some((x) => x.id === sel)) sel = 'A';
        const box = $('#pg-mlist', b);
        box.innerHTML = '';
        for (const x of list) {
          const row = el('button', 'pg-mrow' + (x.id === sel ? ' on' : ''), box);
          row.type = 'button';
          const th = el('span', 'pg-mthumb', row);
          const pg = state.doc.pages[state.page];
          const sc = 44 / (pg.w * PX);
          th.style.width = pg.w * PX * sc + 'px'; th.style.height = pg.h * PX * sc + 'px';
          if (x.m) {
            const rp = renderPage({ w: pg.w, h: pg.h, objects: x.m.objects, noMaster: true }, sc, false);
            fillFields(rp, null);
            th.appendChild(rp);
          }
          const t = el('span', 'pg-mtxt', row);
          el('b', null, t).textContent = x.id + (x.name !== x.id ? ' · ' + x.name : '');
          el('span', null, t).textContent = `${usage(x.id)} Seite(n)${x.m && x.m.twoPage ? ' · zweiseitig' : ''}${x.m ? '' : ' · leer'}`;
          row.addEventListener('click', () => { sel = x.id; draw(); });
        }
        const m = pgMasterById(sel);
        $('#pg-mname', b).value = (m && m.name) || sel;
        $('#pg-two', b).checked = !!(m && m.twoPage);
        $('[data-pa="del"]', b).disabled = sel === 'A';
        const am = $('#pg-am', b), keep = am.value;
        am.innerHTML = list.map((x) => `<option value="${x.id}">${escHtml(x.id + (x.name !== x.id ? ' · ' + x.name : ''))}</option>`).join('') + '<option value="">Keine</option>';
        am.value = keep && [...am.options].some((o) => o.value === keep) ? keep : sel;
        $('#pg-minfo', b).textContent = `Seite ${state.page + 1} verwendet ${pgPageMasterId(state.doc.pages[state.page]) ? 'Masterseite ' + pgPageMasterId(state.doc.pages[state.page]) : 'keine Masterseite'}.`;
      };
      $('#pg-as', b).addEventListener('change', (e) => { $('#pg-ar', b).style.display = e.target.value === 'range' ? '' : 'none'; });
      $('#pg-mname', b).addEventListener('change', (e) => {
        const v = e.target.value.trim();
        touch();
        const m = sel === 'A' ? pgEnsureA() : pgMasterById(sel);
        if (m) { if (v && v !== sel) m.name = v; else delete m.name; }
        draw();
      });
      $('#pg-two', b).addEventListener('change', (e) => {
        touch();
        const m = sel === 'A' ? pgEnsureA() : pgMasterById(sel);
        const left = pgLeftOf(sel);
        state.doc.masters = state.doc.masters || [];
        if (e.target.checked) {
          m.twoPage = true;
          if (!left) state.doc.masters.push({ id: sel + '<', leftOf: sel, w: m.w, h: m.h, objects: pgCopyObjects(m.objects) });
        } else {
          delete m.twoPage;
          if (left) state.doc.masters.splice(state.doc.masters.indexOf(left), 1);
        }
        draw();
      });
      b.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-pa]');
        if (!btn) return;
        const a = btn.dataset.pa;
        const pg = state.doc.pages[state.page];
        const free = () => [...PG_LETTERS].find((L) => !pgMasterList().some((x) => x.id === L) && !(state.doc.masters || []).some((m) => m.id === L));
        if (a === 'new' || a === 'dup') {
          const L = free();
          if (!L) { status('Es sind bereits 26 Masterseiten vorhanden.'); return; }
          touch();
          state.doc.masters = state.doc.masters || [];
          const src = a === 'dup' ? (sel === 'A' ? state.doc.master : pgMasterById(sel)) : null;
          const m = { id: L, w: pg.w, h: pg.h, objects: src ? pgCopyObjects(src.objects) : [] };
          if (src && src.name) m.name = src.name + ' (Kopie)';
          state.doc.masters.push(m);
          if (src && src.twoPage) {
            m.twoPage = true;
            const sl = pgLeftOf(sel);
            state.doc.masters.push({ id: L + '<', leftOf: L, w: pg.w, h: pg.h, objects: pgCopyObjects(sl ? sl.objects : []) });
          }
          sel = L;
        } else if (a === 'del') {
          if (sel === 'A') return;
          touch();
          state.doc.masters = (state.doc.masters || []).filter((m) => m.id !== sel && m.leftOf !== sel);
          for (const p of state.doc.pages) if (p.master === sel) delete p.master;
          sel = 'A';
        } else if (a === 'apply') {
          const id = $('#pg-am', b).value, scope = $('#pg-as', b).value;
          const from = +$('#pg-af', b).value || 1, to = +$('#pg-at', b).value || state.doc.pages.length;
          touch();
          if (id === 'A') pgEnsureA();
          state.doc.pages.forEach((p, i) => {
            const k = i + 1;
            const hit = scope === 'all' || (scope === 'cur' && i === state.page) || (scope === 'range' && k >= from && k <= to) || (scope === 'odd' && k % 2 === 1) || (scope === 'even' && k % 2 === 0);
            if (!hit) return;
            if (!id) { p.noMaster = true; delete p.master; return; }
            delete p.noMaster;
            if (id === 'A') delete p.master; else p.master = id;
          });
          renderAll();
          status('Masterseite zugewiesen.');
        } else if (a === 'edit') {
          action = 'edit';
          $('#dialog .buttons button').click();
          return;
        }
        draw();
      });
      draw();
    });
    if (changed) renderAll();
    if (action === 'edit') pgEditMaster(sel, false);
  }

  // ---- page size and orientation ----

  const PG_SIZES = [
    ['A3', 297, 420], ['A4', 210, 297], ['A5', 148, 210], ['A6', 105, 148], ['DIN lang', 99, 210],
    ['Visitenkarte', 85, 55], ['Postkarte', 148, 105], ['US Letter', 215.9, 279.4], ['Banner', 1000, 300],
  ];

  function pgSetSize(wmm, hmm) {
    if (state.editing) finishEditing();
    const w = wmm / 25.4 * 72, h = hmm / 25.4 * 72;
    checkpoint();
    for (const p of state.doc.pages) { p.w = w; p.h = h; }
    const out = state.doc.pages.some((p) => p.objects.some((o) => o.x > w - 2 || o.y > h - 2));
    renderAll(); zoomToPage();
    status(`Seitengröße ${String(wmm).replace('.', ',')} × ${String(hmm).replace('.', ',')} mm.${out ? ' Einige Objekte liegen jetzt außerhalb der Seite.' : ''}`);
  }

  function pgSizeMenu() {
    const pg = curPage();
    const mmv = (pt) => pt / 72 * 25.4;
    const land = pg.w > pg.h;
    const items = PG_SIZES.map(([n, w, h]) => {
      // portrait sizes follow the current orientation, landscape formats stay as they are
      const [W, H] = land && w < h ? [h, w] : [w, h];
      const on = Math.abs(mmv(pg.w) - W) < 1 && Math.abs(mmv(pg.h) - H) < 1;
      return { label: `${n} (${String(W).replace('.', ',')} × ${String(H).replace('.', ',')} mm)`, on, run: () => pgSetSize(W, H) };
    });
    items.push('-', { label: 'Eigene Größe …', run: pageSizeDialog });
    lvMenu(lvBtn('page-size'), 'Seitengröße (alle Seiten)', items);
  }

  function pgSetOrientation(land) {
    if (state.editing) finishEditing();
    const pages = state.doc.pages.filter((p) => (p.w > p.h) !== land && p.w !== p.h);
    if (!pages.length) { status(land ? 'Die Seiten sind schon quer.' : 'Die Seiten sind schon hoch.'); return; }
    checkpoint();
    for (const p of pages) [p.w, p.h] = [p.h, p.w];
    renderAll(); zoomToPage();
    status((land ? 'Querformat' : 'Hochformat') + ' – Objekte behalten ihre Position.');
  }

  function pgOrientMenu() {
    const pg = curPage();
    lvMenu(lvBtn('orient'), 'Ausrichtung', [
      { label: 'Hochformat', on: pg.h >= pg.w, run: () => pgSetOrientation(false) },
      { label: 'Querformat', on: pg.w > pg.h, run: () => pgSetOrientation(true) },
    ]);
  }

  // ---- booklet and folded card printing ----

  function pgPrintOptsHtml() {
    return `<label>Falzen <select id="o-pg-imp"><option value="">nein, eine Seite pro Blatt</option><option value="booklet">Broschüre, Seitenfalz (doppelte Breite)</option><option value="booklet-a4">Broschüre auf A4 quer (verkleinert)</option><option value="card">Gefaltete Karte (Viertelfalz)</option></select></label>
      <div class="hint" id="o-pg-info" hidden></div>`;
  }

  function pgPrintOptsRead() {
    const s = $('#o-pg-imp');
    return s && s.value ? { mode: s.value } : null;
  }

  function pgPrintOptsChange() {
    const v = $('#o-pg-imp').value, info = $('#o-pg-info'), nup = $('#o-nup');
    if (nup) { nup.disabled = !!v; if (v) { nup.value = '0'; const o = $('#o-nup-opts'); if (o) o.style.display = 'none'; } }
    info.hidden = !v;
    const n = state.doc.pages.length;
    if (v === 'card') info.textContent = `Je 4 Seiten auf einem Blatt (Seiten 2 und 3 auf dem Kopf). Erst waagerecht, dann senkrecht falten. ${Math.ceil(n / 4)} Blatt.`;
    else if (v) {
      const N = Math.ceil(n / 4) * 4;
      info.textContent = `${n} Seiten → ${N / 4} Blatt (${N / 2} Druckseiten)${N > n ? `, ${N - n} leere Seite(n) am Ende` : ''}. Beidseitig drucken, an der kurzen Kante wenden, dann in der Mitte falten.`;
    }
  }

  function pgImpose(root, items, opt) {
    const { w, h } = items[0];
    const sheet = (W, H) => { const s = el('div', 'page sheet', root); s.style.width = W * PX + 'px'; s.style.height = H * PX + 'px'; return s; };
    const put = (parent, it, x, y, rot) => {
      if (!it) return;
      Object.assign(it.el.style, { position: 'absolute', left: x * PX + 'px', top: y * PX + 'px', breakAfter: 'auto', pageBreakAfter: 'auto', boxShadow: 'none' });
      if (rot) { it.el.style.transform = 'rotate(180deg)'; it.el.style.transformOrigin = '50% 50%'; }
      parent.appendChild(it.el);
    };
    if (opt.mode === 'card') {
      // folded first along the middle line, then along the vertical one:
      // bottom row 4 | 1 (back, front), top row upside down 3 | 2 (inside)
      for (let s = 0; s < items.length; s += 4) {
        const sh = sheet(2 * w, 2 * h);
        put(sh, items[s + 3], 0, h); put(sh, items[s], w, h);
        put(sh, items[s + 2], 0, 0, true); put(sh, items[s + 1], w, 0, true);
      }
      return { w: 2 * w, h: 2 * h };
    }
    const N = Math.ceil(items.length / 4) * 4;
    let W = 2 * w, H = h, sc = 1, ox = 0, oy = 0;
    if (opt.mode === 'booklet-a4') {
      W = SHEETS.A4[1]; H = SHEETS.A4[0];
      sc = Math.min(W / (2 * w), H / h);
      ox = (W - 2 * w * sc) / 2; oy = (H - h * sc) / 2;
    }
    for (let s = 0; s < N / 4; s++) {
      // front: last | first, back: second | second to last (0-based indices)
      for (const [l, r] of [[N - 1 - 2 * s, 2 * s], [2 * s + 1, N - 2 - 2 * s]]) {
        const sh = sheet(W, H);
        const box = el('div', 'pg-fit', sh);
        Object.assign(box.style, { position: 'absolute', left: ox * PX + 'px', top: oy * PX + 'px', width: 2 * w * PX + 'px', height: h * PX + 'px', transformOrigin: '0 0' });
        if (sc !== 1) box.style.transform = `scale(${sc})`;
        put(box, items[l], 0, 0); put(box, items[r], w, 0);
      }
    }
    return { w: W, h: H };
  }

  // ---- template gallery and own templates ----

  const PG_CATS = ['Leer', 'Flyer und Plakate', 'Karten', 'Urkunden', 'Büro', 'Etiketten und Schilder'];
  const PG_LOCAL_TPL = 'publitor.userTemplates';

  function pgThumb(parent, d, maxW, maxH) {
    const saved = state.doc;
    const mini = el('div', 'mini', parent);
    try {
      state.doc = extractAssets(d);
      const pg = d.pages[0];
      const scale = Math.min(maxW / (pg.w * PX), maxH / (pg.h * PX));
      mini.style.width = pg.w * PX * scale + 'px';
      mini.style.height = pg.h * PX * scale + 'px';
      const rp = asThumb(() => renderPage(pg, scale, false));
      fillFields(rp, null);
      for (const f of $$('.field.company.empty', rp)) f.textContent = f.dataset.field.slice(1); // sample text in the preview
      fillPageNumbers(rp, 1, d.pages.length);
      mini.appendChild(rp);
      layoutFlow(rp, null);
      layoutTabs(rp);
    } catch (e) {
      console.warn('Vorlage konnte nicht gezeigt werden', e);
    } finally { state.doc = saved; }
    return mini;
  }

  function pgGallery(box) {
    if (!box || !window.PubTemplates) return true;
    if (!box.dataset.done) {
      box.dataset.done = '1';
      box.classList.add('pg-gallery');
      const groups = {};
      for (const [key, t] of Object.entries(window.PubTemplates)) {
        const cat = t.cat || 'Weitere';
        if (!groups[cat]) groups[cat] = [];
        groups[cat].push([key, t]);
      }
      const order = PG_CATS.filter((c) => groups[c]).concat(Object.keys(groups).filter((c) => !PG_CATS.includes(c)));
      for (const cat of order) {
        el('h3', 'pg-cat', box).textContent = cat;
        const row = el('div', 'pg-row', box);
        for (const [key, t] of groups[cat]) {
          const b = el('button', 'tpl', row);
          b.title = t.name + ' – ' + t.size;
          pgThumb(b, t.make(), 150, 120);
          el('b', null, b).textContent = t.name;
          el('span', null, b).textContent = t.size;
          b.addEventListener('click', () => newFromTemplate(key));
        }
      }
      el('h3', 'pg-cat', box).textContent = 'Meine Vorlagen';
      const mine = el('div', 'pg-row', box); mine.id = 'pg-my-templates';
    }
    pgRenderMine();
    return true;
  }

  async function pgUserTemplates() {
    if (api && api.tplList) return api.tplList();
    try { return Object.keys(JSON.parse(localStorage.getItem(PG_LOCAL_TPL) || '{}')).map((k) => ({ id: k, name: k })); } catch (_) { return []; }
  }

  async function pgLoadUserTemplate(id) {
    if (api && api.tplLoad) return JSON.parse(await api.tplLoad(id));
    return JSON.parse(JSON.parse(localStorage.getItem(PG_LOCAL_TPL) || '{}')[id]);
  }

  let pgMineSeq = 0;
  async function pgRenderMine() {
    const box = $('#pg-my-templates');
    if (!box) return;
    const seq = ++pgMineSeq;
    const list = await pgUserTemplates().catch(() => []);
    if (seq !== pgMineSeq) return;
    box.innerHTML = '';
    const add = el('button', 'tpl pg-add', box);
    add.dataset.cmd = 'pg-save-template';
    el('div', 'mini pg-plus', add).textContent = '+';
    el('b', null, add).textContent = 'Aktuelles Dokument';
    el('span', null, add).textContent = 'als Vorlage speichern';
    for (const t of list.slice(0, 60)) {
      const b = el('button', 'tpl', box);
      b.title = t.name;
      let d = null;
      try { d = await pgLoadUserTemplate(t.id); } catch (_) { /* unreadable */ }
      if (seq !== pgMineSeq) return;
      if (d && d.pages && d.pages.length) pgThumb(b, d, 150, 120); else el('div', 'mini', b);
      el('b', null, b).textContent = t.name;
      el('span', null, b).textContent = 'Meine Vorlage';
      const del = el('span', 'pg-del', b); del.textContent = '×'; del.title = 'Vorlage löschen';
      del.addEventListener('click', async (e) => {
        e.stopPropagation();
        const r = await dialog('Vorlage löschen', `<p>Die Vorlage „${escHtml(t.name)}“ löschen?</p>`, ['Löschen', 'Abbrechen']);
        if (r !== 0) return;
        if (api && api.tplDelete) await api.tplDelete(t.id);
        else { try { const all = JSON.parse(localStorage.getItem(PG_LOCAL_TPL) || '{}'); delete all[t.id]; localStorage.setItem(PG_LOCAL_TPL, JSON.stringify(all)); } catch (_) { /* ignore */ } }
        pgRenderMine();
      });
      b.addEventListener('click', async () => {
        hideBackstage();
        if (polOpenInNewWindow(async () => ({ doc: { json: JSON.stringify(await pgLoadUserTemplate(t.id)), name: t.name + '.pbe' } }))) return; // 1.8
        if (!(await confirmUnsaved())) return;
        try { loadDoc(await pgLoadUserTemplate(t.id), t.name + '.pbe', null); status(`Neues Dokument aus Vorlage „${t.name}“.`); } catch (e) { status('Vorlage konnte nicht geöffnet werden: ' + e.message); }
      });
    }
  }

  async function pgSaveTemplate() {
    if (!state.doc) return;
    if (state.editing) finishEditing();
    const def = pgFileName() || 'Meine Vorlage';
    const r = await dialog('Als Vorlage speichern', `<label>Name der Vorlage <input id="pg-tname" type="text" value="${escHtml(def)}"></label>
      <div class="hint">Die Vorlage erscheint unter Datei → Neu → „Meine Vorlagen“. Seriendruckdaten werden nicht mitgespeichert.</div>`, ['Speichern', 'Abbrechen']);
    if (r !== 0) return;
    const name = $('#pg-tname').value.trim().replace(/[\\/:*?"<>|]/g, '_').slice(0, 80);
    if (!name) return;
    const d = { ...state.doc };
    delete d.merge;
    try {
      const existing = await pgUserTemplates();
      if (existing.some((t) => t.id === name)) {
        const o = await dialog('Vorlage ersetzen?', `<p>Eine Vorlage „${escHtml(name)}“ gibt es schon. Ersetzen?</p>`, ['Ersetzen', 'Abbrechen']);
        if (o !== 0) return;
      }
      if (api && api.tplSaveDoc) {
        const { body, ids } = docBody(d);
        const res = await writeWithAssets(() => api.tplSaveDoc(name, body, ids), ids);
        if (res && res.missing) throw new Error('Bilder fehlen');
      } else if (api && api.tplSave) await api.tplSave(name, docFile(d));
      else { const all = JSON.parse(localStorage.getItem(PG_LOCAL_TPL) || '{}'); all[name] = docFile(d); localStorage.setItem(PG_LOCAL_TPL, JSON.stringify(all)); }
      status(`Vorlage „${name}“ gespeichert.`);
      pgRenderMine();
    } catch (e) { status('Vorlage konnte nicht gespeichert werden: ' + e.message); }
  }

  // ---- ribbon state, banner, thumbnails ----

  function pgSync() {
    if (!state.doc) return;
    const sel = $('#pg-msel');
    if (sel) {
      const list = pgMasterList();
      const html = list.map((x) => `<option value="${x.id}">Master ${escHtml(x.id + (x.name !== x.id ? ' · ' + x.name : ''))}</option>`).join('') + '<option value="">Keine Masterseite</option>';
      if (sel.dataset.html !== html) { sel.innerHTML = html; sel.dataset.html = html; }
      sel.value = pgPageMasterId(state.doc.pages[state.page] || {});
      sel.disabled = !!state.editMaster;
    }
    const ban = $('#master-banner');
    if (ban && state.editMaster) {
      const e = state.pgEdit || { id: 'A' };
      const m = pgMasterById(e.id) || state.doc.master;
      const x = pgMasterList().find((y) => y.id === e.id) || { id: 'A', name: 'A' };
      const two = m && m.twoPage;
      const html = `<span>Masterseite ${escHtml(x.id + (x.name !== x.id ? ' „' + x.name + '“' : ''))}${two ? (e.left ? ' – linke Seite' : ' – rechte Seite') : ''}: alles hier erscheint auf jeder Seite, die diese Masterseite verwendet.</span> `
        + (two ? `<button data-cmd="pg-master-side">${e.left ? 'Rechte Seite' : 'Linke Seite'}</button> ` : '')
        + '<button data-cmd="pg-masters">Masterseiten …</button> <button data-cmd="edit-master">Masterseite schließen</button>';
      if (ban.dataset.html !== html) { ban.innerHTML = html; ban.dataset.html = html; }
    }
  }

  function pgBadges() {
    if (!state.doc) return;
    const multi = pgMasterList().length > 1 || state.doc.pages.some((p) => p.noMaster);
    $$('#thumbs .thumb').forEach((t, i) => {
      const p = state.doc.pages[i];
      let b = $('.pg-badge', t);
      if (!multi || !p) { if (b) b.remove(); return; }
      if (!b) b = el('span', 'pg-badge', t);
      const id = pgPageMasterId(p);
      b.textContent = id || '–';
      b.title = id ? 'Masterseite ' + id : 'Keine Masterseite';
    });
  }

  function initPagesTemplates() {
    const addPage = commands['add-page'];
    Object.assign(commands, {
      'edit-master': pgToggleEditMaster,
      'pg-masters': pgMastersDialog,
      'pg-master-side': () => { const e = state.pgEdit || { id: 'A' }; pgEditMaster(e.id, !e.left); },
      'pg-headfoot': pgHeaderFooterDialog,
      'pg-numformat': pgNumberFormatDialog,
      'pg-field-menu': pgFieldMenu,
      'pg-save-template': () => { hideBackstage(); pgSaveTemplate(); },
      'page-size': pgSizeMenu,
      'page-size-custom': pageSizeDialog,
      orient: pgOrientMenu,
      'add-page': () => {
        const prev = state.doc.pages[state.page];
        addPage();
        const np = state.doc.pages[state.page];
        if (np && prev && np !== prev && (prev.master || prev.noMaster)) { if (prev.master) np.master = prev.master; if (prev.noMaster) np.noMaster = true; renderAll(); }
      },
    });
    const ms = $('#pg-msel');
    if (ms) ms.addEventListener('change', () => {
      const pg = state.doc.pages[state.page], v = ms.value;
      checkpoint();
      if (!v) { pg.noMaster = true; delete pg.master; } else { delete pg.noMaster; if (v === 'A') { pgEnsureA(); delete pg.master; } else pg.master = v; }
      renderAll();
    });
    document.addEventListener('change', (e) => { if (e.target && e.target.id === 'o-pg-imp') pgPrintOptsChange(); });
    if (window.MutationObserver) {
      const canvas = $('#canvas'), thumbs = $('#thumbs');
      if (canvas) new MutationObserver(pgSync).observe(canvas, { childList: true });
      if (thumbs) new MutationObserver(pgBadges).observe(thumbs, { childList: true });
    }
    window.pubPages = { pgMasterFor, pgMasterList, pgEditMaster, pgImpose, pgFormatNum, pgSetSize, pgSetOrientation, pgSaveTemplate, pgMastersDialog, pgHeaderFooterDialog };
  }
  // ---------- end of pages and templates ----------

  // ---------- polish (1.8) ----------
  // Several windows, objects between windows, editing on the facing page,
  // two-page masters side by side, baseline grid, autofit and overflow for
  // text in shapes, find in table cells and shapes, the "Überprüfen" tab
  // (spelling, design check, thesaurus, word count).
  // Model (all optional; old documents load unchanged):
  //   doc.layout.baseline = { step: pt, offset: pt from the top margin, hide? }
  //   o.baseline   true: the text box lines snap to the baseline grid
  //   o.autofit    also on shapes with text ('shrink' | 'grow' | 'best')
  //   doc.proof = { spell: false (default on), lang: 'de-DE' | 'en-US' }

  const polSecondWindow = () => /[?&]w=2\b/.test(location.search);

  // --- several windows ---

  // An empty, untouched document: Neu/Öffnen may replace it in this window.
  function polIsPristine() {
    if (!state.doc || state.dirty || state.path || state.undo.length) return false;
    const d = state.doc;
    return d.pages.length === 1 && !d.pages[0].objects.length && !(d.master && d.master.objects.length) && !(d.masters || []).some((m) => m && m.objects && m.objects.length);
  }

  // Hook for Neu/Öffnen: true when the request went to a new window.
  // req: { dialog: true } | { path } | { doc: { json, name } } | {} or a
  // (possibly async) function returning one of these.
  function polOpenInNewWindow(req) {
    if (!api || !api.winOpen || polIsPristine()) return false;
    hideBackstage();
    Promise.resolve(typeof req === 'function' ? req() : req)
      .then((r) => r && api.winOpen(r))
      .catch((e) => status('Öffnen fehlgeschlagen: ' + e.message));
    return true;
  }

  async function polWindowsMenu(ev) {
    if (!api || !api.winList) { status('Mehrere Fenster gibt es nur im installierten Programm.'); return; }
    const { list, self } = await api.winList();
    const b = ev && ev.target && ev.target.closest ? ev.target.closest('button') : null;
    const r = (b || $('#ribbon')).getBoundingClientRect();
    const items = list.map((w, i) => ({ label: `${i + 1}  ${(w.title || 'Publitor').replace(/ – Publitor$/, '')}${w.id === self ? '  ✓' : ''}`, run: () => api.winFocus(w.id) }));
    items.push('-', { label: 'Neues Fenster', key: 'Strg+N', run: () => api.winOpen({}) });
    showContextMenu(r.left, r.bottom, items);
  }

  async function polNextWindow(step) {
    if (!api || !api.winList) return;
    const { list, self } = await api.winList();
    if (list.length < 2) return;
    const i = list.findIndex((w) => w.id === self);
    api.winFocus(list[(i + step + list.length) % list.length].id);
  }

  // --- objects between windows (clipboard) ---

  // Every asset key used anywhere inside the objects.
  function polAssetKeys(objs) {
    const keys = new Set();
    const walk = (v) => {
      if (!v || typeof v !== 'object') return;
      if (Array.isArray(v)) { v.forEach(walk); return; }
      for (const [k, x] of Object.entries(v)) { if (k === 'asset' && typeof x === 'string') keys.add(x); else walk(x); }
    };
    walk(objs);
    return keys;
  }

  // Hook in shareClipboard(): the objects go to the system clipboard (via
  // the main process) so that another window can paste them.
  function polClipShare(sel, text) {
    if (!api || !api.clipWrite || !state.clipboard) return false;
    const objs = JSON.parse(state.clipboard);
    const assets = {};
    for (const k of polAssetKeys(objs)) if (state.doc.assets && state.doc.assets[k] !== undefined) assets[k] = state.doc.assets[k];
    const json = JSON.stringify({ publitor: 1, doc: state.docId, objs, assets });
    state.polClipJson = json;
    api.clipWrite(json, text).then(() => { state.clipText = text; }, () => {});
    return true;
  }

  // Objects copied in another window (or another document) become this
  // window's clipboard; their pictures are added to this document.
  function polTakeClip(json) {
    let p;
    try { p = JSON.parse(json); } catch (_) { return false; }
    if (!p || p.publitor !== 1 || !Array.isArray(p.objs)) return false;
    if (json === state.polClipJson && state.clipboard) return true; // our own copy
    // 1.8: pictures are stored by content id, so the same picture gets the
    // same key in every window (keys from older copies are mapped).
    const map = {};
    for (const [k, src] of Object.entries(p.assets || {})) {
      if (typeof src !== 'string' || !src) continue;
      const key = storeAsset(src);
      if (key !== k) map[k] = key;
    }
    const fix = (v) => {
      if (!v || typeof v !== 'object') return;
      if (Array.isArray(v)) { v.forEach(fix); return; }
      for (const [k, x] of Object.entries(v)) { if (k === 'asset' && typeof x === 'string') { if (map[x]) v[k] = map[x]; } else fix(x); }
    };
    fix(p.objs);
    state.clipboard = JSON.stringify(p.objs);
    state.polClipJson = json;
    // pasted into another document: keep the position on the first paste
    state.pasteCount = p.doc === state.docId ? 0 : -1;
    return true;
  }

  // Hook in onPaste(): ask the main process for objects first. The event's
  // data is captured now; without objects the normal paste runs with it.
  function polPaste(e) {
    if (e.polReplay || !api || !api.clipRead) return false;
    e.preventDefault();
    const cd = e.clipboardData;
    const items = cd ? [...cd.items].map((i) => ({ kind: i.kind, type: i.type, file: i.kind === 'file' ? i.getAsFile() : null })) : [];
    const text = cd ? cd.getData('text/plain') : '';
    const target = e.target;
    api.clipRead().then((json) => {
      const img = items.some((i) => i.kind === 'file' && i.type.startsWith('image/'));
      if (json && !img && polTakeClip(json)) { pasteObj(); return; }
      onPaste({
        polReplay: true, target, preventDefault() {},
        clipboardData: { items: items.map((i) => ({ kind: i.kind, type: i.type, getAsFile: () => i.file })), getData: (t) => (t === 'text/plain' ? text : '') },
      });
    }, () => {});
    return true;
  }

  async function polPasteCommand(orig) {
    if (state.editing || !api || !api.clipRead) { orig(); return; }
    const json = await api.clipRead().catch(() => null);
    if (json && polTakeClip(json)) pasteObj(); else orig();
  }

  // --- two-page view: edit on the facing page; two-page masters side by side ---

  // Hook in the facing page's mousedown: switch to that page (or master
  // half) and hand the same mouse press to it, so a drag or a click on an
  // object works right away.
  function polFacingDown(fp, ev) {
    const x = ev.clientX, y = ev.clientY;
    if (fp.dataset.polLeft !== undefined) pgEditMaster(state.pgEdit ? state.pgEdit.id : 'A', fp.dataset.polLeft === '1');
    else gotoPage(+fp.dataset.page);
    const t = document.elementFromPoint(x, y);
    if (!t || !t.closest('#current-page')) return;
    t.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, screenX: ev.screenX, screenY: ev.screenY,
      button: 0, buttons: 1, detail: ev.detail, shiftKey: ev.shiftKey, ctrlKey: ev.ctrlKey, altKey: ev.altKey, metaKey: ev.metaKey,
    }));
  }

  // The other half of the two-page master being edited (null if none).
  function polMasterPartner() {
    if (!state.editMaster || !state.doc || !state.pgEdit) return null;
    const right = pgMasterById(state.pgEdit.id);
    if (!right || !right.twoPage) return null;
    const left = pgLeftOf(state.pgEdit.id);
    if (!left) return null;
    return state.pgEdit.left ? { page: right, left: false } : { page: left, left: true };
  }

  function polPairShown() { return !!polMasterPartner(); }

  // Hook in renderCanvas(), after lvSpreadCanvas().
  function polMasterPair(canvas, p) {
    const pr = polMasterPartner();
    if (!pr) return;
    const cur = curPage();
    pr.page.w = cur.w; pr.page.h = cur.h;
    const fp = renderPage(pr.page, state.zoom, false);
    fp.classList.add('lv-facing', 'pol-master-facing');
    fp.dataset.polLeft = pr.left ? '1' : '0';
    fp.title = (pr.left ? 'Linke' : 'Rechte') + ' Masterseite (hier klicken, um sie zu bearbeiten)';
    canvas.classList.add('lv-spread');
    const row = el('div', 'lv-spread-row');
    canvas.insertBefore(row, p);
    if (pr.left) row.append(fp, p); else row.append(p, fp);
    layoutTabs(fp);
  }

  // --- baseline grid ---

  function polBaseline() {
    const b = state.doc && state.doc.layout && state.doc.layout.baseline;
    return b && +b.step > 0 ? { step: +b.step, offset: +b.offset || 0, hide: !!b.hide } : null;
  }

  // Hook in renderLayoutGuides(): the grid lines inside the margins.
  function polBaselineGuides(inner, page) {
    const b = polBaseline();
    if (!b || b.hide) return;
    const L = docLayout();
    const top = L.m[0] + b.offset;
    const g = el('div', 'pol-baseline', inner);
    const h = page.h - L.m[2] - top;
    if (h <= 0) return;
    Object.assign(g.style, {
      left: L.m[3] * PX + 'px', top: (top - 0.5) * PX + 'px', width: Math.max(1, page.w - L.m[1] - L.m[3]) * PX + 'px', height: (h + 1) * PX + 'px',
      backgroundSize: `100% ${b.step * PX}px`,
    });
  }

  // Hook in renderObj(): text boxes that snap to the grid get whole-step line heights.
  function polDecorateObj(d, o) {
    if (o.type === 'text' && o.baseline) {
      const b = polBaseline();
      if (b) { d.classList.add('pol-bl'); d.style.setProperty('--pol-bl', (b.step * PX).toFixed(3) + 'px'); }
    }
  }

  // Move each paragraph's first baseline down onto the next grid line (with
  // extra space above it). Runs after layout, on screen and in print.
  function polBaselineApply(root) {
    const b = polBaseline();
    if (!root || !b) return;
    const L = docLayout();
    const origin = L.m[0] + b.offset;
    for (const d of $$('.obj.text.pol-bl', root)) {
      const old = $(':scope > style.pol-bl-adj', d);
      if (old) old.remove();
      const c = $(':scope > .content', d);
      const inner = d.parentElement;
      if (!c || !inner || /rotate|matrix/.test(d.style.transform || '') || d.classList.contains('editing')) continue;
      const ir = inner.getBoundingClientRect();
      const scale = d.offsetWidth ? d.getBoundingClientRect().width / d.offsetWidth : 0;
      if (!scale) continue;
      const st = el('style', 'pol-bl-adj', d);
      const sel = `.obj[data-id="${CSS.escape(d.dataset.id)}"] > .content > `;
      const kids = [...c.children];
      const base = kids.map((p) => parseFloat(getComputedStyle(p).paddingTop) || 0);
      let rules = '';
      kids.forEach((p, k) => {
        if (p.tagName !== 'P' && p.tagName !== 'DIV') return;
        const probe = document.createElement('span');
        probe.style.cssText = 'display:inline-block;width:0;height:0;margin:0;padding:0';
        p.insertBefore(probe, p.firstChild);
        const y = (probe.getBoundingClientRect().bottom - ir.top) / scale / PX;
        probe.remove();
        const rel = (y - origin) / b.step;
        const delta = (Math.ceil(rel - 0.02) - rel) * b.step;
        if (delta < 0.05) return;
        rules += `${sel}*:nth-child(${k + 1}) { padding-top: ${(base[k] + delta * PX).toFixed(2)}px !important; }\n`;
        st.textContent = rules;
      });
      if (!rules) st.remove();
    }
  }

  async function polBaselineDialog() {
    const b = polBaseline() || { step: 12, offset: 0 };
    const sel = polTextTargets();
    const r = await dialog('Grundlinienraster', `<div class="fmt">
      <div class="fmt-row"><label>Abstand (pt) <input id="pol-bl-step" type="number" min="2" max="144" step="0.5" value="${b.step}"></label>
      <label>Versatz (pt) <input id="pol-bl-off" type="number" min="0" max="144" step="0.5" value="${b.offset}"></label></div>
      <label class="check"><input type="checkbox" id="pol-bl-show"${b.hide ? '' : ' checked'} style="width:auto"> Grundlinien anzeigen</label>
      <label class="check"><input type="checkbox" id="pol-bl-on"${polBaseline() || sel.length ? ' checked' : ''} style="width:auto"> Grundlinienraster verwenden</label>
      ${sel.length ? `<label class="check"><input type="checkbox" id="pol-bl-box"${sel.every((o) => o.baseline) ? ' checked' : ''} style="width:auto"> Markierte Textfelder am Raster ausrichten</label>` : ''}
      </div><div class="hint">Der Versatz zählt vom oberen Seitenrand. Textfelder mit „An Grundlinienraster ausrichten“ (hier oder im Kontextmenü des Textfelds) setzen ihre Zeilen auf diese Linien. Grundlinien werden nicht gedruckt.</div>`, ['OK', 'Abbrechen']);
    if (r !== 0) return;
    const step = Math.min(144, Math.max(2, +$('#pol-bl-step').value || 12));
    const offset = Math.min(144, Math.max(0, +$('#pol-bl-off').value || 0));
    checkpoint();
    const lay = state.doc.layout = state.doc.layout || {};
    if ($('#pol-bl-on').checked) {
      lay.baseline = { step, offset };
      if (!$('#pol-bl-show').checked) lay.baseline.hide = true;
      $('#show-guides').checked = true; document.body.classList.remove('hide-guides');
    } else delete lay.baseline;
    if (!Object.keys(lay).length) delete state.doc.layout;
    const bx = $('#pol-bl-box');
    if (bx) for (const o of sel) { if (bx.checked) o.baseline = true; else delete o.baseline; }
    renderCanvas(); renderThumbs();
    status(lay.baseline ? `Grundlinienraster: ${step} pt.` : 'Kein Grundlinienraster.');
  }

  function polTextTargets() {
    const sel = selObjs().filter((o) => o.type === 'text');
    return sel;
  }

  function polToggleBaseline() {
    const list = polTextTargets();
    if (!list.length) { status('Bitte ein Textfeld auswählen.'); return; }
    if (state.editing) finishEditing();
    const on = !list.every((o) => o.baseline);
    checkpoint();
    for (const o of list) { if (on) o.baseline = true; else delete o.baseline; }
    if (on && !polBaseline()) {
      const lay = state.doc.layout = state.doc.layout || {};
      lay.baseline = { step: 12, offset: 0 };
    }
    renderCanvas(); renderThumbs();
    polSyncUi();
    status(on ? 'Text am Grundlinienraster ausgerichtet.' : 'Text nicht mehr am Grundlinienraster ausgerichtet.');
  }

  function polObjMenuItems(one) {
    if (!one || one.type !== 'text') return [];
    return [{ label: (one.baseline ? '✓ ' : '') + 'An Grundlinienraster ausrichten', run: polToggleBaseline }];
  }

  // --- text in shapes: autofit and overflow ---

  function polShapeSel() {
    const o = state.selected && findObj(state.selected);
    return o && o.type === 'shape' && obShapeText(o) ? o : null;
  }

  // Hook in applyAutofit() for shapes.
  function polShapeAutofit(o) {
    if (!o || !obShapeText(o) || !o.autofit || o.autofit === 'none') return false;
    const d = objEl(o.id);
    const w = d && $('.ob-stext', d), c = w && $('.content', w);
    if (!c) return false;
    const pad = o.pad || [3.6, 3.6, 3.6, 3.6];
    const ins = obTextInset(o);
    const frac = Math.max(0.1, 1 - ins[0] - ins[2]);
    if (o.autofit === 'grow') {
      const h = Math.max((c.scrollHeight / PX + pad[0] + pad[2]) / frac, 12);
      if (Math.abs(h - o.h) < 0.25) return false;
      o.h = h;
      placeObj(d, o);
      updateSelection();
      return true;
    }
    const avail = (o.h * frac - pad[0] - pad[2]) * PX;
    if (o.autofit === 'shrink' && c.scrollHeight <= avail + 0.5) return false;
    const blocks = $$(':scope > *', c).filter((e) => !e.style.fontSize);
    const sized = [...blocks, ...$$('[style*="font-size"]', c)];
    const base = sized.map((e) => parseFloat(getComputedStyle(e).fontSize));
    const apply = (f) => { sized.forEach((e, i) => { e.style.fontSize = (base[i] * f / PX).toFixed(2) + 'pt'; }); };
    let lo = 0.1, hi = o.autofit === 'shrink' ? 1 : 5;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      apply(mid);
      if (c.scrollHeight <= avail) lo = mid; else hi = mid;
    }
    apply(lo);
    layoutTabs(d);
    o.html = placeholderHtml(c);
    return true;
  }

  // Hook at the end of markOverflow(): shapes whose text does not fit.
  function polShapeOverflow(root) {
    if (!root) return;
    const list = root.matches && root.matches('.obj.shape') ? [root] : $$('.obj.shape.ob-has-text', root);
    for (const d of list) {
      const w = $('.ob-stext', d), c = w && $('.content', w);
      if (!c) { d.classList.remove('overflow'); continue; }
      const cs = getComputedStyle(w);
      const lim = w.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) + 2;
      const over = c.scrollHeight > lim && lastBaseline(c) > lim;
      d.classList.toggle('overflow', over);
      d.title = over ? 'Der Text passt nicht in die Form. Form vergrößern oder „Text automatisch anpassen“ wählen.' : '';
    }
  }

  // --- find and replace: text boxes, table cells and shapes ---

  // Every searchable text: { pi, o, cell: [r, c] | null }. pi is the page
  // index (-1 on masters); pagesOnly leaves out the masters.
  function polFindTargets(pagesOnly) {
    const out = [];
    const add = (p, pi) => {
      for (const o of p.objects) {
        if (o.type === 'text' && typeof o.html === 'string') out.push({ pi, o, cell: null });
        else if (o.type === 'shape' && typeof o.html === 'string') out.push({ pi, o, cell: null });
        else if (o.type === 'table' && Array.isArray(o.cells)) {
          o.cells.forEach((row, r) => (row || []).forEach((cell, c) => { if (cell && !cell.m && typeof cell.html === 'string') out.push({ pi, o, cell: [r, c] }); }));
        }
      }
    };
    state.doc.pages.forEach((p, pi) => add(p, pi));
    if (!pagesOnly) for (const p of allPages()) if (!state.doc.pages.includes(p)) add(p, -1);
    return out;
  }

  function polFindHtml(t) { return t.cell ? t.o.cells[t.cell[0]][t.cell[1]].html : t.o.html; }
  function polFindSetHtml(t, html) { if (t.cell) t.o.cells[t.cell[0]][t.cell[1]].html = html; else t.o.html = html; }
  function polSameCell(a, b) { return (!a && !b) || (a && b && a[0] === b[0] && a[1] === b[1]); }

  // The element holding the text of a find target.
  function polFindContent(d, cell) {
    if (cell) return $(`.cell[data-r="${cell[0]}"][data-c="${cell[1]}"] .content`, d) || $('.content', d);
    return $('.content', d);
  }

  // --- spelling, thesaurus, word count ---

  function polSpellApply() {
    const pr = (state.doc && state.doc.proof) || {};
    const on = pr.spell !== false;
    const lang = pr.lang || 'de-DE';
    const cv = $('#canvas');
    if (cv) { cv.spellcheck = on; cv.lang = lang.slice(0, 2); }
    $$('[data-cmd="pol-spell"]').forEach((b) => b.classList.toggle('on', on));
    const ls = $('#pol-spell-lang');
    if (ls) ls.value = lang;
    if (api && api.spellSet) api.spellSet(lang).catch(() => {});
  }

  function polSetProof(key, val) {
    const pr = state.doc.proof = { ...(state.doc.proof || {}) };
    pr[key] = val;
    if (pr.spell !== false) delete pr.spell;
    if (pr.lang === 'de-DE') delete pr.lang;
    if (!Object.keys(pr).length) delete state.doc.proof;
    state.dirty = true;
    updateTitle();
    polSpellApply();
    // existing marks go away once a box is edited again
    if (state.editing) { const c = $('.content', objEl(state.editing)); if (c) { c.blur(); c.focus(); } }
  }

  function polToggleSpell() {
    const on = !(state.doc.proof && state.doc.proof.spell === false);
    polSetProof('spell', !on);
    status(on ? 'Rechtschreibprüfung für dieses Dokument ausgeschaltet.' : 'Rechtschreibprüfung eingeschaltet (rot unterstrichene Wörter: Rechtsklick für Vorschläge).');
  }

  // Thesaurus: OpenThesaurus text export (LGPL, thesaurus/NOTICE.txt), loaded on first use.
  let polThes = null;
  async function polThesLoad() {
    if (polThes) return polThes;
    let text = null;
    if (api && api.thesaurusLoad) text = await api.thesaurusLoad().catch(() => null);
    else text = await fetch('thesaurus/openthesaurus.txt').then((r) => (r.ok ? r.text() : null)).catch(() => null);
    if (!text) return null;
    const sets = [], index = new Map();
    for (const line of text.split(/\r?\n/)) {
      if (!line || line[0] === '#') continue;
      const words = line.split(';').map((w) => w.trim()).filter(Boolean);
      if (words.length < 2) continue;
      const n = sets.push(words) - 1;
      for (const w of words) {
        const k = polThesKey(w);
        if (!k) continue;
        const l = index.get(k);
        if (l) { if (l[l.length - 1] !== n) l.push(n); } else index.set(k, [n]);
      }
    }
    polThes = { sets, index };
    return polThes;
  }

  // Look-up key: without notes in brackets like "(ugs.)", lower case.
  function polThesKey(w) { return w.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase(); }

  function polThesLookup(th, word) {
    const k = polThesKey(word);
    let ids = th.index.get(k);
    if (!ids && k.length > 4) {
      // simple inflections: Häuser → (no), gehst → (no) … try common endings
      for (const end of ['en', 'n', 'e', 's', 'es', 'er', 'em', 'st', 't']) {
        if (k.endsWith(end) && th.index.get(k.slice(0, -end.length))) { ids = th.index.get(k.slice(0, -end.length)); break; }
      }
    }
    return (ids || []).slice(0, 40).map((i) => th.sets[i]);
  }

  // The selected word, or the word at the caret, while text is edited.
  function polWordAtCaret() {
    if (!state.editing) return '';
    const s = getSelection();
    if (!s.rangeCount) return '';
    if (!s.isCollapsed) return s.toString().trim();
    try {
      s.modify('move', 'backward', 'word');
      s.modify('extend', 'forward', 'word');
      let t = s.toString();
      const trail = t.length - t.replace(/[\s.,;:!?)"“”»«]+$/, '').length;
      for (let i = 0; i < trail; i++) s.modify('extend', 'backward', 'character');
      t = s.toString().trim();
      if (s.rangeCount) state.lastRange = s.getRangeAt(0).cloneRange();
      return t;
    } catch (_) { return ''; }
  }

  async function polThesaurusDialog() {
    const word = polWordAtCaret();
    const range = state.editing && state.lastRange ? state.lastRange.cloneRange() : null;
    const editId = state.editing;
    let chosen = null;
    const r = await dialog('Thesaurus', `<div class="pol-thes">
      <div class="fmt-row"><label>Suchen nach <input id="pol-th-q" type="text" value="${escHtml(word)}" spellcheck="false"></label><button type="button" id="pol-th-go">Nachschlagen</button></div>
      <div id="pol-th-res" class="pol-th-res"><p class="hint">Daten werden geladen …</p></div>
      <div class="hint">Klick auf ein Wort wählt es, Doppelklick schlägt es nach. Synonyme: OpenThesaurus.de (LGPL).</div></div>`,
    [range ? 'Ersetzen' : 'Kopieren', 'Schließen'], (b) => {
      const res = $('#pol-th-res', b);
      const show = async () => {
        const q = $('#pol-th-q', b).value.trim();
        const th = await polThesLoad();
        res.innerHTML = '';
        if (!th) { res.innerHTML = '<p class="hint">Die Synonymdaten fehlen.</p>'; return; }
        if (!q) { res.innerHTML = '<p class="hint">Bitte ein Wort eingeben.</p>'; return; }
        const sets = polThesLookup(th, q);
        if (!sets.length) { el('p', 'hint', res).textContent = `Keine Synonyme für „${q}“ gefunden.`; return; }
        for (const set of sets) {
          const row = el('div', 'pol-th-set', res);
          for (const w of set) {
            if (polThesKey(w) === polThesKey(q)) continue;
            const bt = el('button', 'pol-th-w', row);
            bt.type = 'button';
            bt.textContent = w;
            bt.addEventListener('click', () => { $$('.pol-th-w.on', res).forEach((x) => x.classList.remove('on')); bt.classList.add('on'); chosen = w.replace(/\s*\([^)]*\)\s*/g, ' ').trim(); });
            bt.addEventListener('dblclick', () => { $('#pol-th-q', b).value = w.replace(/\s*\([^)]*\)\s*/g, ' ').trim(); chosen = null; show(); });
          }
        }
      };
      $('#pol-th-go', b).addEventListener('click', show);
      $('#pol-th-q', b).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); show(); } });
      show();
    });
    if (r !== 0 || !chosen) return;
    if (range && editId && state.editing === editId) {
      const c = $('.content', objEl(editId));
      if (c && c.contains(range.startContainer)) {
        c.focus();
        const s = getSelection(); s.removeAllRanges(); s.addRange(range);
        let w = chosen;
        const old = range.toString();
        if (old && old[0] === old[0].toUpperCase() && old[0] !== old[0].toLowerCase()) w = w[0].toUpperCase() + w.slice(1);
        document.execCommand('insertText', false, w);
        status(`„${old}“ durch „${w}“ ersetzt.`);
        return;
      }
    }
    try { await navigator.clipboard.writeText(chosen); status(`„${chosen}“ kopiert.`); } catch (_) { status(chosen); }
  }

  function polCountText(str) {
    const words = (str.match(/[\p{L}\p{N}]+(?:[-'’.,][\p{L}\p{N}]+)*/gu) || []).length;
    return { words, chars: str.replace(/[\r\n\u0001]/g, '').length, charsNoSpace: str.replace(/\s|\u0001/g, '').length };
  }

  async function polWordCount() {
    if (state.editing) finishEditing();
    const all = polFindTargets(true);
    const sum = (list) => {
      let w = 0, c = 0, cn = 0, paras = 0, boxes = new Set();
      for (const t of list) {
        const ix = textIndex(parseHtml(polFindHtml(t)).content);
        const n = polCountText(ix.str.replace(/​/g, ''));
        if (!n.chars) continue;
        w += n.words; c += n.chars; cn += n.charsNoSpace;
        paras += ix.str.split('\u0001').filter((x) => x.trim()).length;
        boxes.add(t.o.id);
      }
      return { w, c, cn, paras, boxes: boxes.size };
    };
    const doc = sum(all);
    const pg = sum(all.filter((t) => t.pi === state.page));
    const selIds = new Set(selObjs().map((o) => o.id));
    const sel = selIds.size ? sum(all.filter((t) => selIds.has(t.o.id))) : null;
    const row = (name, k) => `<tr><td>${name}</td><td>${doc[k].toLocaleString('de-DE')}</td><td>${pg[k].toLocaleString('de-DE')}</td>${sel ? `<td>${sel[k].toLocaleString('de-DE')}</td>` : ''}</tr>`;
    await dialog('Wörter zählen', `<table class="pol-wc"><tr><th></th><th>Dokument</th><th>Seite ${state.page + 1}</th>${sel ? '<th>Auswahl</th>' : ''}</tr>
      ${row('Wörter', 'w')}${row('Zeichen (ohne Leerzeichen)', 'cn')}${row('Zeichen (mit Leerzeichen)', 'c')}${row('Absätze', 'paras')}${row('Textfelder, Formen, Tabellen', 'boxes')}</table>
      <div class="hint">${state.doc.pages.length} ${state.doc.pages.length === 1 ? 'Seite' : 'Seiten'}. Gezählt wird der Text in Textfeldern, Tabellenzellen und Formen (ohne Masterseiten).</div>`, ['Schließen']);
  }

  // --- wiring ---

  function polSyncUi() {
    const list = state.doc ? polTextTargets() : [];
    $$('[data-cmd="pol-baseline-box"]').forEach((b) => { b.classList.toggle('on', !!list.length && list.every((o) => o.baseline)); b.disabled = !list.length; });
  }

  // Hook at the end of loadDoc().
  function polDocLoaded() {
    polSpellApply();
    polSyncUi();
  }

  function initPolish() {
    Object.assign(window.pubEditor || {}, { isPristine: polIsPristine, openInNewWindow: polOpenInNewWindow });
    const origPaste = commands.paste;
    Object.assign(commands, {
      'pol-windows': () => polWindowsMenu(window.event),
      'pol-new-window': () => { if (api && api.winOpen) api.winOpen({}); else status('Mehrere Fenster gibt es nur im installierten Programm.'); },
      'pol-baseline': polBaselineDialog,
      'pol-baseline-box': polToggleBaseline,
      'pol-spell': polToggleSpell,
      'pol-thesaurus': polThesaurusDialog,
      'pol-wordcount': polWordCount,
      paste: () => polPasteCommand(origPaste),
    });
    SHORTCUTS.splice(SHORTCUTS.length - 1, 0, ['Strg+F6', 'Zum nächsten Fenster wechseln'], ['Umschalt+F7', 'Thesaurus (Synonyme)']);
    const ls = $('#pol-spell-lang');
    if (ls) ls.addEventListener('change', () => { polSetProof('lang', ls.value); status(`Sprache für die Rechtschreibprüfung: ${ls.options[ls.selectedIndex].text}.`); });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'F7' && e.shiftKey && $('#dialog-backdrop').hidden) { e.preventDefault(); polThesaurusDialog(); }
      if (e.key === 'F6' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); polNextWindow(e.shiftKey ? -1 : 1); }
    }, true);
    document.addEventListener('selectionchange', () => { if (!state.editing) polSyncUi(); });
    $('#canvas-wrap').addEventListener('mouseup', () => setTimeout(polSyncUi, 0));
    if (api && api.onOpenDoc) {
      api.onOpenDoc((d) => {
        try { loadDoc(JSON.parse(d.json), d.name || 'Unbenannt.pbe', null); if (d.name) status(`Neues Dokument „${d.name.replace(/\.pbe$/i, '')}“.`); } catch (e) { status('Öffnen fehlgeschlagen: ' + e.message); }
      });
    }
    // pick up objects copied in another window when this one gets the focus
    window.addEventListener('focus', () => {
      if (!api || !api.clipRead || !state.doc) return;
      api.clipRead().then((json) => { if (json && json !== state.polClipJson) polTakeClip(json); }, () => {});
    });
  }
  // ---------- end of polish ----------

  // ---------- help (1.9) ----------
  // Offline user guide (help/index.html) in a panel over the window, shown
  // in an iframe. F1 and Datei > Hilfe open it. The chapter "Tastenkürzel"
  // is filled from SHORTCUTS (sent with postMessage), so it lists exactly
  // the keys the editor handles. The help page asks to close with
  // { type: 'publitor-help-close' }.

  let helpPanel = null;

  function helpSend() {
    const f = helpPanel && $('iframe', helpPanel);
    if (f && f.contentWindow) f.contentWindow.postMessage({ type: 'publitor-help-init', shortcuts: SHORTCUTS }, '*');
  }

  function helpOpen(topic) {
    hideBackstage();
    hideContextMenu();
    if (!helpPanel) {
      helpPanel = el('div', null, document.body);
      helpPanel.id = 'help-panel';
      helpPanel.innerHTML = '<div class="help-bar"><b>Hilfe</b><span class="help-hint">Esc schließt die Hilfe</span><button type="button" data-help="close" title="Hilfe schließen (Esc)">&times;</button></div><iframe title="Hilfe"></iframe>';
      $('[data-help="close"]', helpPanel).addEventListener('click', helpClose);
      $('iframe', helpPanel).addEventListener('load', helpSend);
    }
    const f = $('iframe', helpPanel);
    const url = 'help/index.html' + (topic ? '#' + topic : '');
    if (!f.getAttribute('src')) f.setAttribute('src', url);
    else if (topic) f.contentWindow.postMessage({ type: 'publitor-help-show', topic }, '*');
    helpPanel.hidden = false;
    setTimeout(() => { try { f.contentWindow.focus(); } catch (_) { /* not loaded yet */ } }, 50);
  }

  function helpClose() {
    if (!helpPanel || helpPanel.hidden) return;
    helpPanel.hidden = true;
    window.focus();
  }

  function initHelp() {
    // keys the editor handles that were not in the list yet (checked in the handlers above)
    SHORTCUTS[SHORTCUTS.length - 1] = ['F1', 'Hilfe öffnen'];
    SHORTCUTS.splice(SHORTCUTS.length - 1, 0,
      ['Strg+Umschalt+F6', 'Zum vorherigen Fenster wechseln'],
      ['Umschalt+F10 oder Menütaste', 'Kontextmenü für die markierten Objekte'],
      ['F2 oder Eingabetaste (Zellen markiert)', 'Erste markierte Zelle bearbeiten'],
      ['Umschalt beim Drehen', 'In 15°-Schritten drehen'],
      ['Umschalt beim Ziehen an einer Ecke', 'Seitenverhältnis beibehalten'],
      ['Strg+Klick auf einen Link', 'Linkadresse in der Statusleiste anzeigen']);
    Object.assign(commands, {
      help: () => helpOpen(),
      shortcuts: () => helpOpen('tastenkuerzel'),
    });
    // capture phase: runs before the editor's own F1 and Esc handling
    window.addEventListener('keydown', (e) => {
      const open = helpPanel && !helpPanel.hidden;
      if (e.key === 'F1') { e.preventDefault(); e.stopImmediatePropagation(); helpOpen(); return; }
      if (!open || !$('#dialog-backdrop').hidden) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); helpClose(); return; }
      // the document is hidden behind the help: keys must not change it
      e.stopImmediatePropagation();
    }, true);
    window.addEventListener('message', (e) => {
      const f = helpPanel && $('iframe', helpPanel);
      if (!f || e.source !== f.contentWindow || !e.data) return;
      if (e.data.type === 'publitor-help-close') helpClose();
      if (e.data.type === 'publitor-help-ready') helpSend();
    });
  }
  // ---------- end of help ----------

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
    if ($('#line-dash')) $('#line-dash').addEventListener('change', (e) => { if (e.target.value) setLine('dash', e.target.value); e.target.value = ''; });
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

    initExtras();
    initSeitenentwurf();
    initGroupsTables();
    initEffects();
    initTextFlow();
    initTextFormatting();
    initPublishing();
    initLinesView();
    initObjects();
    initPagesTemplates();
    initPolish();
    initHelp();

    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && k === 's') { e.preventDefault(); save(e.shiftKey); return; }
      if (ctrl && k === 'o') { e.preventDefault(); openFile(); return; }
      if (ctrl && k === 'p') { e.preventDefault(); print(); return; }
      if (ctrl && k === 'n') { e.preventDefault(); commands.new(); return; }
      if (e.key === 'F1') { e.preventDefault(); showShortcuts(); return; }
      // A dialog is open: its fields get the keys (Backspace, Strg+Z, Strg+A …),
      // never the document behind it.
      if (!$('#dialog-backdrop').hidden) return;
      if (ctrl && (e.key === '+' || e.key === '=')) { e.preventDefault(); setZoom(state.zoom * 1.2); return; }
      if (ctrl && (e.key === '-' || e.key === '_')) { e.preventDefault(); setZoom(state.zoom / 1.2); return; }
      if (ctrl && e.key === '0') { e.preventDefault(); zoomToPage(); return; }
      const inField = !!(e.target.closest && e.target.closest('input, select, textarea'));
      if (ctrl && k === 'z' && !state.editing && !inField) { e.preventDefault(); undo(); return; }
      if (ctrl && k === 'y' && !state.editing && !inField) { e.preventDefault(); redo(); return; }
      if (e.key === 'Escape') { if (state.tool) setTool(null); else if (state.editing) finishEditing(); else select(null); hideBackstage(); return; }
      if (state.editing) {
        if (e.key === 'Tab') { e.preventDefault(); document.execCommand('insertHTML', false, '<span class="tab">\t</span>'); layoutTabs(objEl(state.editing)); }
        return;
      }
      if (inField) return;
      if (ctrl && k === 'c') { if (copySelected(false)) e.preventDefault(); return; }
      if (ctrl && k === 'x') { if (copySelected(true)) e.preventDefault(); return; }
      if (ctrl && k === 'v') return; // handled by the paste event (own objects, pictures or text)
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
        if (polOpenInNewWindow({ path: api.pathForFile(f) })) return; // 1.8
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

    // Text widths change when a font finishes loading: redo the tab layout
    // and the overflow marks (they were measured with the fallback font).
    const relayout = () => { flowFontsChanged(); const cp = $('#current-page'); if (cp) { layoutTabs(cp); markOverflow(cp); } renderThumbs(false, true); };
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

  // ---------- paragraph dialogs: Absatz, Tabstopps, Aufzählung (1.4) ----------
  // Paragraph formatting stays inline CSS on <p> exactly as the importer
  // writes it: indents as margin-left/-right and text-indent, space before as
  // padding-top, space after as margin-bottom, tab stops as data-tabs tokens
  // and list markers as <span class="list-marker"> + tab with a hanging indent.
  // New lists also carry data-list (bullet | num) so they can be renumbered.

  const pdCm = (pt) => +(pt / 72 * 2.54).toFixed(2);
  const pdPt = (cm) => (parseFloat(cm) || 0) * 72 / 2.54;
  const pdFmt = (v, d = 2) => (+v.toFixed(d)).toString().replace('.', ',');
  const pxPt = (v) => (parseFloat(v) || 0) / PX;

  // Selected text box, the remembered selection and the paragraphs it touches.
  function paraContext() {
    const o = selectedText();
    if (!o) { status('Bitte ein Textfeld auswählen.'); return null; }
    const saved = state.lastRange;
    const c = $('.content', objEl(o.id));
    let paras = $$('p, li', c);
    if (state.editing === o.id && saved && c.contains(saved.startContainer)) {
      const hit = paras.filter((p) => saved.intersectsNode(p));
      if (hit.length) paras = hit;
    }
    return { o, saved, paras, first: paras[0] || null };
  }

  function applyParas(ctx, fn) {
    state.lastRange = ctx.saved;
    restoreEditRange();
    withText((c) => {
      fn(selectedParas(c), c);
      renumberLists(c);
    });
    requestAnimationFrame(drawRulers);
  }

  async function paragraphDialog() {
    const ctx = paraContext();
    if (!ctx || !ctx.first) return;
    const p = ctx.first;
    const cs = getComputedStyle(p);
    const align = cs.textAlign === 'start' ? 'left' : cs.textAlign === 'end' ? 'right' : cs.textAlign;
    const lhRaw = p.style.lineHeight || '';
    let lhVal = 1, lhUnit = 'lines';
    if (/pt$/.test(lhRaw)) { lhVal = parseFloat(lhRaw); lhUnit = 'pt'; } else if (/px$/.test(lhRaw)) { lhVal = pxPt(lhRaw); lhUnit = 'pt'; } else if (parseFloat(lhRaw)) lhVal = parseFloat(lhRaw);
    const before = p.style.paddingTop ? pxPt(cs.paddingTop) : pxPt(cs.marginTop);
    const num = (id, label, val, step = '0.01', extra = '') => `<label>${label} <input id="${id}" type="number" step="${step}" value="${val}"${extra}></label>`;
    const sel = (id, label, opts, cur) => `<label>${label} <select id="${id}">${opts.map(([v, n]) => `<option value="${v}"${v === cur ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`;
    const r = await dialog('Absatz', `<div class="fmt para-dlg">
      <h3>Allgemein</h3><div class="fmt-row">${sel('pd-align', 'Ausrichtung', [['left', 'Links'], ['center', 'Zentriert'], ['right', 'Rechts'], ['justify', 'Blocksatz']], align)}</div>
      <h3>Einzüge (cm)</h3>
      <div class="fmt-row">${num('pd-left', 'Links', pdCm(pxPt(cs.marginLeft)))}${num('pd-right', 'Rechts', pdCm(pxPt(cs.marginRight)))}</div>
      <div class="fmt-row">${num('pd-first', 'Erste Zeile', pdCm(pxPt(cs.textIndent)))}<span></span></div>
      <h3>Abstand</h3>
      <div class="fmt-row">${num('pd-before', 'Vor (pt)', +before.toFixed(1), '0.5', ' min="0"')}${num('pd-after', 'Nach (pt)', +pxPt(cs.marginBottom).toFixed(1), '0.5', ' min="0"')}</div>
      <div class="fmt-row">${num('pd-lh', 'Zeilenabstand', +lhVal.toFixed(2), '0.05', ' min="0"')}${sel('pd-lhu', 'in', [['lines', 'Zeilen (Vielfaches)'], ['pt', 'pt (genau)']], lhUnit)}</div>
      <div class="hint">Gilt für die markierten Absätze, sonst für alle Absätze im Textfeld. Ein negativer Wert bei „Erste Zeile“ ergibt einen hängenden Einzug.</div></div>`,
    ['OK', 'Tabstopps …', 'Abbrechen']);
    if (r === 2) return;
    const v = (id) => parseFloat($('#' + id).value);
    const vals = {
      align: $('#pd-align').value, left: pdPt(v('pd-left')), right: pdPt(v('pd-right')), first: pdPt(v('pd-first')),
      before: Math.max(0, v('pd-before') || 0), after: Math.max(0, v('pd-after') || 0), lh: v('pd-lh'), lhu: $('#pd-lhu').value,
    };
    applyParas(ctx, (ps) => {
      for (const q of ps) {
        q.style.textAlign = vals.align;
        q.style.marginLeft = vals.left.toFixed(2) + 'pt';
        q.style.marginRight = vals.right.toFixed(2) + 'pt';
        q.style.textIndent = vals.first.toFixed(2) + 'pt';
        q.style.paddingTop = vals.before.toFixed(2) + 'pt';
        q.style.marginTop = '';
        q.style.marginBottom = vals.after.toFixed(2) + 'pt';
        if (vals.lh > 0) q.style.lineHeight = vals.lhu === 'pt' ? vals.lh.toFixed(2) + 'pt' : String(+vals.lh.toFixed(3));
      }
    });
    if (r === 1) tabsDialog();
  }

  // ---- tab stops ----

  const TAB_ALIGN = { l: 'Links', c: 'Zentriert', r: 'Rechts', d: 'Dezimal' };
  const TAB_LEADER = { '': 'Ohne', '.': 'Punkte', '-': 'Striche', _: 'Linie' };

  function tabStopsOf(p) {
    return (p.dataset.tabs || '').split(' ').filter(Boolean).map((tok) => {
      const m = /^(-?[0-9.]+)([lrcd]?)(.?)$/.exec(tok);
      return m ? { pos: parseFloat(m[1]), align: m[2] || 'l', leader: m[3] || '' } : null;
    }).filter((s) => s && !isNaN(s.pos)).sort((a, b) => a.pos - b.pos);
  }

  // Same token format as the importer: "200.0r." (pt, alignment, leader).
  function tabStopToken(s) {
    return s.pos.toFixed(1) + (s.align !== 'l' ? s.align : s.leader ? 'l' : '') + s.leader;
  }

  async function tabsDialog() {
    const ctx = paraContext();
    if (!ctx || !ctx.first) return;
    let stops = tabStopsOf(ctx.first);
    const label = (s) => `${pdFmt(pdCm(s.pos))} cm – ${TAB_ALIGN[s.align] || s.align}${s.leader ? ', ' + (TAB_LEADER[s.leader] || s.leader) : ''}`;
    const radios = (name, map, cur) => Object.entries(map).map(([k, n]) => `<label class="check"><input type="radio" name="${name}" value="${escHtml(k)}"${k === cur ? ' checked' : ''}> ${n}</label>`).join('');
    const body = `<div class="fmt tabs-dlg">
      <div class="fmt-row"><label>Position (cm) <input id="td-pos" type="number" step="0.01" min="0"></label></div>
      <div class="fmt-row"><select id="td-list" size="6"></select>
        <div class="td-btns"><button type="button" id="td-set">Festlegen</button><button type="button" id="td-del">Löschen</button><button type="button" id="td-clear">Alle löschen</button></div></div>
      <h3>Ausrichtung</h3><div class="fmt-row radios">${radios('td-align', TAB_ALIGN, 'l')}</div>
      <h3>Füllzeichen</h3><div class="fmt-row radios">${radios('td-leader', TAB_LEADER, '')}</div>
      <div class="hint">Positionen zählen vom linken Rand des Textbereichs. Ohne eigene Tabstopps springt der Tabulator alle 1,27 cm weiter.</div></div>`;
    const read = () => ({
      pos: pdPt($('#td-pos').value),
      align: ($('input[name="td-align"]:checked') || {}).value || 'l',
      leader: ($('input[name="td-leader"]:checked') || {}).value || '',
    });
    const fill = (keep) => {
      const list = $('#td-list');
      list.innerHTML = stops.map((s, i) => `<option value="${i}">${escHtml(label(s))}</option>`).join('');
      if (keep >= 0 && keep < stops.length) list.value = String(keep);
    };
    const set = () => {
      const s = read();
      if ($('#td-pos').value === '' || !(s.pos >= 0)) return -1;
      // the shown cm value of an existing stop keeps its exact position
      const same = stops.find((x) => pdCm(x.pos) === +$('#td-pos').value);
      if (same) s.pos = same.pos;
      stops = stops.filter((x) => Math.abs(x.pos - s.pos) > 0.3); // 0.01 cm
      stops.push(s);
      stops.sort((a, b) => a.pos - b.pos);
      return stops.indexOf(s);
    };
    const show = () => {
      const s = stops[+$('#td-list').value];
      if (!s) return;
      $('#td-pos').value = pdCm(s.pos);
      for (const [n, val] of [['td-align', s.align], ['td-leader', s.leader]]) {
        const x = $$(`input[name="${n}"]`).find((i) => i.value === val);
        if (x) x.checked = true;
      }
    };
    const r = await dialog('Tabstopps', body, ['OK', 'Abbrechen'], (b) => {
      fill(0);
      $('#td-list', b).addEventListener('change', show);
      $('#td-set', b).addEventListener('click', () => { fill(set()); $('#td-pos').focus(); });
      $('#td-del', b).addEventListener('click', () => {
        let i = +$('#td-list').value;
        if (!stops[i] || $('#td-list').selectedIndex < 0) i = stops.findIndex((x) => Math.abs(x.pos - read().pos) <= 0.3);
        if (i >= 0) stops.splice(i, 1);
        fill(Math.min(i, stops.length - 1));
        show();
      });
      $('#td-clear', b).addEventListener('click', () => { stops = []; fill(-1); });
      show();
    });
    if (r !== 0) return;
    set(); // a position typed but not yet set counts too
    const tokens = stops.map(tabStopToken).join(' ');
    applyParas(ctx, (ps) => {
      for (const q of ps) { if (tokens) q.dataset.tabs = tokens; else q.removeAttribute('data-tabs'); }
    });
  }

  // ---- bullets and numbering ----

  const LIST_BULLETS = ['•', '◦', '▪', '■', '–', '✓', '✔', '☐', '☑', '☒', '➔', '►', '★', '♦', '○', '●'];
  const LIST_FORMATS = { 1: '1, 2, 3', a: 'a, b, c', A: 'A, B, C', i: 'i, ii, iii', I: 'I, II, III' };
  const LIST_SEPS = [['', '.', '1.'], ['', ')', '1)'], ['(', ')', '(1)'], ['', ':', '1:'], ['', '', '1']];

  function listNum(fmt, n) {
    const roman = (k) => { let s = ''; for (const [v, c] of [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]) while (k >= v) { s += c; k -= v; } return s; };
    const letters = (k) => { let s = ''; while (k > 0) { k--; s = String.fromCharCode(65 + (k % 26)) + s; k = Math.floor(k / 26); } return s; };
    switch (fmt) {
      case 'I': return roman(n);
      case 'i': return roman(n).toLowerCase();
      case 'A': return letters(n);
      case 'a': return letters(n).toLowerCase();
      default: return String(n);
    }
  }

  function listMarkerOf(p) {
    const m = p.firstElementChild;
    if (!m || !m.classList.contains('list-marker')) return null;
    // nothing but whitespace may come before the marker
    for (let n = p.firstChild; n && n !== m; n = n.nextSibling) if (n.nodeType !== 3 || /\S/.test(n.data)) return null;
    return m;
  }

  // List settings of a paragraph, also for imported lists without data-list.
  function listInfo(p) {
    const m = listMarkerOf(p);
    if (!m) return null;
    const indent = pxPt(getComputedStyle(p).marginLeft);
    if (p.dataset.list === 'num') {
      return { type: 'num', fmt: p.dataset.listFmt || '1', pre: p.dataset.listPre || '', suf: p.dataset.listSuf || '', start: +(p.dataset.listStart || 1), indent };
    }
    if (p.dataset.list === 'bullet') return { type: 'bullet', char: m.textContent, indent };
    const t = m.textContent.trim();
    const nm = /^(\(?)([0-9]+|[ivxlm]+|[IVXLM]+|[a-z]|[A-Z])([.):]?)$/.exec(t);
    if (nm) {
      const s = nm[2];
      const fmt = /^[0-9]+$/.test(s) ? '1' : /^[ivxlm]{2,}$|^[ivx]$/.test(s) ? 'i' : /^[IVXLM]{2,}$|^[IVX]$/.test(s) ? 'I' : /[a-z]/.test(s) ? 'a' : 'A';
      return { type: 'num', fmt, pre: nm[1], suf: nm[3], start: fmt === '1' ? parseInt(s, 10) : 1, indent, imported: true };
    }
    return { type: 'bullet', char: t || '•', indent };
  }

  function removeList(p) {
    const m = listMarkerOf(p);
    if (m) {
      const t = m.nextElementSibling;
      if (t && t.classList.contains('tab') && t.previousSibling === m) t.remove();
      m.remove();
      p.style.marginLeft = '';
      p.style.textIndent = '';
      if (!p.firstChild) p.appendChild(document.createElement('br'));
    }
    for (const k of ['list', 'listFmt', 'listPre', 'listSuf', 'listStart']) delete p.dataset[k];
  }

  function setList(p, info, label) {
    removeList(p);
    const m = el('span', 'list-marker');
    m.contentEditable = 'false';
    m.textContent = label;
    // the marker takes the look of the paragraph's first character
    const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (/\S/.test(n.data) && !n.parentElement.closest('.tab, .field') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP) });
    const tn = w.nextNode();
    if (tn && tn.parentElement !== p) {
      const cs = getComputedStyle(tn.parentElement);
      m.style.fontSize = (parseFloat(cs.fontSize) / PX).toFixed(1) + 'pt';
      if (info.type === 'num') { m.style.fontFamily = cs.fontFamily; m.style.fontWeight = cs.fontWeight; }
      m.style.color = cs.color;
    }
    const t = el('span', 'tab');
    t.textContent = '\t';
    if (p.childNodes.length === 1 && p.firstChild.nodeName === 'BR') p.firstChild.remove();
    p.prepend(m, t);
    if (p.lastChild === t) p.appendChild(document.createElement('br'));
    p.style.marginLeft = info.indent.toFixed(2) + 'pt';
    p.style.textIndent = (-info.indent).toFixed(2) + 'pt';
    p.dataset.list = info.type;
    if (info.type === 'num') {
      p.dataset.listFmt = info.fmt;
      p.dataset.listPre = info.pre;
      p.dataset.listSuf = info.suf;
    }
  }

  // Number consecutive numbered paragraphs (data-list="num") again.
  function renumberLists(c) {
    let prev = null, n = 0;
    for (const p of $$('p', c)) {
      const m = listMarkerOf(p);
      if (!m || p.dataset.list !== 'num') { prev = null; continue; }
      const key = [p.dataset.listFmt, p.dataset.listPre, p.dataset.listSuf].join('|');
      if (p.dataset.listStart) n = +p.dataset.listStart;
      else if (prev === key) n++;
      else n = 1;
      prev = key;
      const label = (p.dataset.listPre || '') + listNum(p.dataset.listFmt || '1', n) + (p.dataset.listSuf || '');
      if (m.textContent !== label) m.textContent = label;
    }
  }

  function applyList(ctx, info) {
    applyParas(ctx, (ps) => {
      ps.filter((p) => p.tagName === 'P').forEach((p, i) => {
        if (info.type === 'none') { removeList(p); return; }
        setList(p, info, info.type === 'bullet' ? info.char : info.pre + listNum(info.fmt, info.start + i) + info.suf);
        if (info.type === 'num' && i === 0) p.dataset.listStart = String(info.start);
      });
    });
  }

  // Ribbon buttons: switch bullets / numbering on or off for the selection.
  function toggleList(type) {
    const ctx = paraContext();
    if (!ctx) return;
    const ps = ctx.paras.filter((p) => p.tagName === 'P');
    const on = ps.length && ps.every((p) => { const i = listInfo(p); return i && i.type === type; });
    const cur = ps.length ? listInfo(ps[0]) : null;
    const indent = (cur && cur.indent) || 18;
    if (on) applyList(ctx, { type: 'none' });
    else if (type === 'bullet') applyList(ctx, { type, char: '•', indent });
    else applyList(ctx, { type, fmt: '1', pre: '', suf: '.', start: 1, indent });
  }

  async function bulletsDialog() {
    const ctx = paraContext();
    if (!ctx || !ctx.first) return;
    const cur = listInfo(ctx.first) || { type: 'none', indent: 18 };
    let char = cur.type === 'bullet' ? cur.char : '•';
    const sepIdx = Math.max(0, LIST_SEPS.findIndex(([a, b]) => a === (cur.pre || '') && b === (cur.type === 'num' ? cur.suf : '.')));
    const chars = LIST_BULLETS.includes(char) ? LIST_BULLETS : [char, ...LIST_BULLETS];
    const r = await dialog('Aufzählungszeichen und Nummerierung', `<div class="fmt list-dlg">
      <div class="fmt-row radios">${[['none', 'Keine'], ['bullet', 'Aufzählungszeichen'], ['num', 'Nummerierung']].map(([v, n]) => `<label class="check"><input type="radio" name="ld-type" value="${v}"${v === cur.type ? ' checked' : ''}> ${n}</label>`).join('')}</div>
      <div class="ld-bullet"><h3>Aufzählungszeichen</h3>
        <div class="symbol-grid ld-chars">${chars.map((s) => `<button type="button" data-ch="${escHtml(s)}"${s === char ? ' class="on"' : ''}>${escHtml(s)}</button>`).join('')}</div>
        <div class="fmt-row"><label>Anderes Zeichen <input id="ld-char" type="text" maxlength="2" value=""></label></div></div>
      <div class="ld-num"><h3>Nummerierung</h3>
        <div class="fmt-row"><label>Format <select id="ld-fmt">${Object.entries(LIST_FORMATS).map(([k, n]) => `<option value="${k}"${k === (cur.fmt || '1') ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div>
        <div class="fmt-row"><label>Trennzeichen <select id="ld-sep">${LIST_SEPS.map((s, i) => `<option value="${i}"${i === sepIdx ? ' selected' : ''}>${s[2]}</option>`).join('')}</select></label></div>
        <div class="fmt-row"><label>Beginnen mit <input id="ld-start" type="number" min="1" step="1" value="${cur.start || 1}"></label></div></div>
      <h3>Einzug</h3><div class="fmt-row"><label>Einzug (cm) <input id="ld-indent" type="number" step="0.01" min="0" value="${pdCm(cur.indent || 18)}"></label></div>
      <div class="hint">Vorschau: <b id="ld-preview"></b><br>Der Einzug ist der Abstand vom Rand bis zum Text; das Zeichen steht davor (hängender Einzug).</div></div>`,
    ['OK', 'Abbrechen'], (b) => {
      const sync = () => {
        const t = $('input[name="ld-type"]:checked', b).value;
        $('.ld-bullet', b).classList.toggle('dim', t !== 'bullet');
        $('.ld-num', b).classList.toggle('dim', t !== 'num');
        const [pre, suf] = LIST_SEPS[+$('#ld-sep', b).value];
        const st = Math.max(1, parseInt($('#ld-start', b).value, 10) || 1);
        $('#ld-preview', b).textContent = t === 'none' ? 'keine' : t === 'bullet' ? `${char} Text` : [0, 1, 2].map((k) => pre + listNum($('#ld-fmt', b).value, st + k) + suf).join('   ');
      };
      const pickType = (t) => { const x = $(`input[name="ld-type"][value="${t}"]`, b); if (x) x.checked = true; };
      $('.ld-chars', b).addEventListener('click', (e) => {
        const btn = e.target.closest('[data-ch]');
        if (!btn) return;
        char = btn.dataset.ch;
        $$('.ld-chars button', b).forEach((x) => x.classList.toggle('on', x === btn));
        pickType('bullet'); sync();
      });
      $('#ld-char', b).addEventListener('input', (e) => {
        const ch = [...e.target.value.trim()][0];
        if (ch) { char = ch; $$('.ld-chars button', b).forEach((x) => x.classList.remove('on')); pickType('bullet'); }
        sync();
      });
      for (const id of ['#ld-fmt', '#ld-sep', '#ld-start']) $(id, b).addEventListener('input', () => { pickType('num'); sync(); });
      b.addEventListener('change', sync);
      sync();
    });
    if (r !== 0) return;
    const [pre, suf] = LIST_SEPS[+$('#ld-sep').value];
    applyList(ctx, {
      type: $('input[name="ld-type"]:checked').value, char, fmt: $('#ld-fmt').value, pre, suf,
      start: Math.max(1, parseInt($('#ld-start').value, 10) || 1),
      indent: Math.max(0, pdPt($('#ld-indent').value)),
    });
  }

  // Enter in a list paragraph continues the list in the new paragraph.
  function continueList(ev) {
    if (ev.inputType !== 'insertParagraph' || !state.editing) return;
    const d = objEl(state.editing);
    const sel = getSelection();
    if (!d || !sel.rangeCount || !d.contains(sel.anchorNode)) return;
    const n = sel.anchorNode.nodeType === 3 ? sel.anchorNode.parentElement : sel.anchorNode;
    const p = n && n.closest('p');
    const prev = p && p.previousElementSibling;
    if (!p || !prev || prev.tagName !== 'P' || !listMarkerOf(prev)) return;
    delete p.dataset.listStart;
    if (!listMarkerOf(p)) {
      const info = listInfo(prev);
      if (info.imported) {
        // imported numbering: from now on renumber it like a new list
        const head = !prev.previousElementSibling || !listMarkerOf(prev.previousElementSibling);
        Object.assign(prev.dataset, { list: 'num', listFmt: info.fmt, listPre: info.pre, listSuf: info.suf });
        if (head || !prev.previousElementSibling.dataset.list) prev.dataset.listStart = String(info.start);
      }
      const keepTabs = p.dataset.tabs;
      // an empty new paragraph types in the look of the previous one
      if (!/\S/.test(p.textContent)) {
        let last = null;
        const w = document.createTreeWalker(prev, NodeFilter.SHOW_TEXT);
        for (let t; (t = w.nextNode());) if (/\S/.test(t.data) && !t.parentElement.closest('.list-marker, .tab')) last = t;
        if (last && last.parentElement !== prev) {
          const cs = getComputedStyle(last.parentElement);
          Object.assign(p.style, { fontSize: (parseFloat(cs.fontSize) / PX).toFixed(1) + 'pt', fontFamily: cs.fontFamily, color: cs.color });
        }
      }
      setList(p, info, info.type === 'bullet' ? info.char : '');
      if (keepTabs) p.dataset.tabs = keepTabs;
      const r = document.createRange();
      r.setStartAfter(listMarkerOf(p).nextElementSibling);
      r.collapse(true);
      sel.removeAllRanges(); sel.addRange(r);
    }
    renumberLists($('.content', d));
    layoutTabs(d);
  }

  // Horizontal ruler: indents and tab stops of the paragraph being edited.
  function drawRulerTabs(ctx, origin, h) {
    if (!state.editing) return;
    const o = findObj(state.editing);
    const d = objEl(state.editing);
    if (!o || !d || o.type !== 'text' || objAngle(o)) return;
    let n = state.lastRange && state.lastRange.startContainer;
    if (n && n.nodeType === 3) n = n.parentElement;
    const p = (n && d.contains(n) && n.closest('p, li')) || $('.content p, .content li', d);
    if (!p) return;
    const pad = o.pad || [3.6, 3.6, 3.6, 3.6];
    const z = PX * state.zoom;
    const x0 = origin + (o.x + pad[3]) * z, x1 = origin + (o.x + o.w - pad[1]) * z;
    const cs = getComputedStyle(p);
    const left = pxPt(cs.marginLeft), right = pxPt(cs.marginRight), first = pxPt(cs.textIndent);
    ctx.save();
    ctx.fillStyle = '#4a4a4a'; ctx.strokeStyle = '#333'; ctx.lineWidth = 1.5;
    const tri = (x, up) => {
      ctx.beginPath();
      if (up) { ctx.moveTo(x - 4, h); ctx.lineTo(x + 4, h); ctx.lineTo(x, h - 5); } else { ctx.moveTo(x - 4, 0); ctx.lineTo(x + 4, 0); ctx.lineTo(x, 5); }
      ctx.closePath(); ctx.fill();
    };
    tri(x0 + (left + first) * z, false); // first line indent
    tri(x0 + left * z, true); // left indent
    tri(x1 - right * z, true); // right indent
    for (const s of tabStopsOf(p)) {
      const x = Math.round(x0 + s.pos * z) + 0.5, b = h - 2;
      ctx.beginPath();
      ctx.moveTo(x, b - 7); ctx.lineTo(x, b);
      if (s.align === 'l') ctx.lineTo(x + 5, b);
      else if (s.align === 'r') ctx.lineTo(x - 5, b);
      else { ctx.moveTo(x - 4, b); ctx.lineTo(x + 4, b); }
      ctx.stroke();
      if (s.align === 'd') ctx.fillRect(x + 2, b - 6, 2, 2);
    }
    ctx.restore();
  }

  Object.assign(commands, {
    'para-dialog': paragraphDialog,
    'tabs-dialog': tabsDialog,
    'bullets-dialog': bulletsDialog,
    bullets: () => toggleList('bullet'),
    numbering: () => toggleList('num'),
  });
  $('#canvas-wrap').addEventListener('input', continueList);
  // entries of the native right-click menu while typing (main.js)
  const PARA_MENU_CMDS = ['para-dialog', 'tabs-dialog', 'bullets-dialog'];
  if (api && api.onRunCommand) api.onRunCommand((c) => { if (PARA_MENU_CMDS.includes(c)) commands[c](); });
  document.addEventListener('selectionchange', () => { if (state.editing) requestAnimationFrame(drawRulers); });
  // ---------- end paragraph dialogs ----------

  // ---------- Publisher parity (1.10) ----------
  // Functions found missing when Publisher's ribbon was gone through tab by tab:
  // colour menu (scheme colours, tints, recent, more colours with RGB/CMYK/HSL,
  // eyedropper), format painter, clear formatting, change case, select menu,
  // spelling dialog (F7), text direction and columns, picture fit/fill/reset
  // crop, caption, compress, shape styles, size boxes, view options, snapping
  // switches, address block, greeting line and recipient list.
  // Model additions (optional): o.vertical (text box reads top to bottom),
  // doc.merge.exclude [row indices left out of the merge].

  const PT_CM = 72 / 2.54;
  const STD_COLORS = ['#c00000', '#ff0000', '#ffc000', '#ffff00', '#92d050', '#00b050', '#00b0f0', '#0070c0', '#002060', '#7030a0'];
  const BASE_COLORS = ['#ffffff', '#000000', '#e7e6e6', '#44546a', '#4472c4', '#ed7d31', '#a5a5a5', '#ffc000', '#5b9bd5', '#70ad47'];
  const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  const rgbHex = (r, g, b) => '#' + hex2(r) + hex2(g) + hex2(b);
  function hexRgb(h) {
    const m = /^#?([0-9a-f]{6})$/i.exec(h || '');
    if (!m) return null;
    return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  }
  // lighter (t > 0) or darker (t < 0) shade, like Office's tint rows
  function tint(h, t) {
    const c = hexRgb(h);
    if (!c) return h;
    return rgbHex(...c.map((v) => (t > 0 ? v + (255 - v) * t : v * (1 + t))));
  }
  function rgbCmyk([r, g, b]) {
    const k = 1 - Math.max(r, g, b) / 255;
    if (k >= 1) return [0, 0, 0, 100];
    const f = (v) => Math.round(((1 - v / 255 - k) / (1 - k)) * 100);
    return [f(r), f(g), f(b), Math.round(k * 100)];
  }
  const cmykHex = (c, m, y, k) => rgbHex(...[c, m, y].map((v) => 255 * (1 - v / 100) * (1 - k / 100)));
  function rgbHsl([r, g, b]) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    let h = 0, s = 0;
    if (mx !== mn) {
      const d = mx - mn;
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h *= 60;
    }
    return [Math.round(h), Math.round(s * 100), Math.round(l * 100)];
  }
  function hslHex(h, s, l) {
    s /= 100; l /= 100;
    const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return rgbHex(f(0) * 255, f(8) * 255, f(4) * 255);
  }

  function recentColors() { try { return JSON.parse(localStorage.getItem('recent-colors') || '[]').filter((c) => hexRgb(c)); } catch (_) { return []; } }
  function addRecentColor(c) {
    const l = [c, ...recentColors().filter((x) => x.toLowerCase() !== c.toLowerCase())].slice(0, 10);
    try { localStorage.setItem('recent-colors', JSON.stringify(l)); } catch (_) { /* ignore */ }
  }
  // "Keine Farbe" for the colour inputs where it means something
  const NO_COLOR = { 'fill-color': 'no-fill', 'fill-color2': 'no-fill', 'line-color': 'no-line', 'line-color2': 'no-line', 'tb-fill': 'table-fill-none' };

  function closeColorMenu() { const m = $('#color-menu'); if (m) m.remove(); }

  // Set the input and tell its listeners, keeping the text selection.
  function pickColor(input, c, range) {
    closeColorMenu();
    if (range && state.editing) { const s = getSelection(); s.removeAllRanges(); s.addRange(range); }
    input.value = c;
    addRecentColor(c);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function colorMenu(input) {
    closeColorMenu();
    const s = getSelection();
    const range = state.editing && s.rangeCount ? s.getRangeAt(0).cloneRange() : null;
    const m = el('div', 'color-menu', document.body);
    m.id = 'color-menu';
    m.addEventListener('mousedown', (e) => { if (e.target.tagName !== 'INPUT') e.preventDefault(); });
    const swatch = (parent, c, title) => {
      const b = el('button', 'cm-sw', parent);
      b.style.background = c; b.title = title || c.toUpperCase(); b.dataset.c = c;
      if (input.value && input.value.toLowerCase() === c.toLowerCase() && !$('.cm-sw.on', m)) b.classList.add('on');
      b.addEventListener('click', () => pickColor(input, c, range));
    };
    const cs = state.doc && state.doc.scheme && Array.isArray(state.doc.scheme.c) ? state.doc.scheme.c : DEFAULT_SCHEME;
    el('div', 'cm-h', m).textContent = 'Schemafarben';
    const grid = el('div', 'cm-grid', m);
    const cols = [...BASE_COLORS.slice(0, 2), ...cs].slice(0, 7);
    // like Office: white gets darker shades, black lighter ones, the rest both
    const lum = (c) => { const v = hexRgb(c) || [0, 0, 0]; return (0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]) / 255; };
    const steps = (c) => (lum(c) > 0.92 ? [0, -0.05, -0.15, -0.25, -0.35, -0.5] : lum(c) < 0.12 ? [0, 0.5, 0.35, 0.25, 0.15, 0.05] : [0, 0.8, 0.6, 0.4, -0.25, -0.5]);
    for (let row = 0; row < 6; row++) {
      for (const c of cols) {
        const t = steps(c)[row];
        swatch(grid, tint(c, t), t ? `${tint(c, t).toUpperCase()} (${t > 0 ? Math.round(t * 100) + ' % heller' : Math.round(-t * 100) + ' % dunkler'})` : `${c.toUpperCase()}${cs.includes(c) ? ' – ' + SCHEME_SLOTS[cs.indexOf(c)] : ''}`);
      }
    }
    el('div', 'cm-h', m).textContent = 'Standardfarben';
    const std = el('div', 'cm-row', m);
    for (const c of STD_COLORS) swatch(std, c);
    const rec = recentColors();
    if (rec.length) {
      el('div', 'cm-h', m).textContent = 'Zuletzt verwendete Farben';
      const r = el('div', 'cm-row', m);
      for (const c of rec) swatch(r, c);
    }
    const act = (label, ic, fn) => {
      const b = el('button', 'cm-act', m);
      if (ic) el('i', 'ic ic-' + ic, b);
      el('span', null, b).textContent = label;
      b.addEventListener('click', () => { closeColorMenu(); fn(); });
    };
    if (NO_COLOR[input.id] && commands[NO_COLOR[input.id]]) act(input.id.startsWith('line') ? 'Keine Linie' : 'Keine Füllung', null, () => commands[NO_COLOR[input.id]]());
    act('Weitere Farben …', 'fill', () => moreColorsDialog(input, range));
    if (window.EyeDropper) act('Pipette (Farbe vom Bildschirm)', 'eyedrop', async () => {
      try { const r = await new window.EyeDropper().open(); if (r && r.sRGBHex) pickColor(input, hexRgb(r.sRGBHex) ? r.sRGBHex : '#000000', range); } catch (_) { /* cancelled */ }
    });
    const r = input.getBoundingClientRect();
    m.style.left = Math.max(2, Math.min(r.left, innerWidth - m.offsetWidth - 4)) + 'px';
    m.style.top = (r.bottom + m.offsetHeight + 4 > innerHeight ? Math.max(2, r.top - m.offsetHeight - 2) : r.bottom + 2) + 'px';
    setTimeout(() => document.addEventListener('mousedown', function off(e) {
      if (e.target.closest('#color-menu')) return;
      closeColorMenu(); document.removeEventListener('mousedown', off, true);
    }, true));
  }

  async function moreColorsDialog(input, range) {
    const start = hexRgb(input.value) || [0, 0, 0];
    const body = `<div class="mc-wrap"><div class="mc-prev"><div id="mc-new"></div><div id="mc-old" style="background:${rgbHex(...start)}"></div><small>Neu / Aktuell</small></div>
      <div class="mc-fields">
        <label>Farbmodell <select id="mc-model"><option value="rgb">RGB</option><option value="cmyk">CMYK</option><option value="hsl">HSL</option></select></label>
        <div id="mc-vals"></div>
        <label>Hex <input id="mc-hex" type="text" maxlength="7" style="width:90px"></label>
        <label>Farbspektrum <input id="mc-native" type="color" data-native="1" style="width:60px"></label>
      </div></div>
      <div class="hint">CMYK-Werte werden für Bildschirm und PDF in RGB umgerechnet.</div>`;
    let cur = start.slice();
    const r = await dialog('Farben', body, ['OK', 'Abbrechen'], (b) => {
      const model = $('#mc-model', b), vals = $('#mc-vals', b), hex = $('#mc-hex', b), nat = $('#mc-native', b);
      const show = (skip) => {
        const h = rgbHex(...cur);
        $('#mc-new', b).style.background = h;
        if (skip !== 'hex') hex.value = h.toUpperCase();
        if (skip !== 'nat') nat.value = h;
        if (skip === 'vals') return;
        const mdl = model.value;
        const spec = mdl === 'rgb' ? [['Rot', 255], ['Grün', 255], ['Blau', 255]] : mdl === 'cmyk' ? [['Cyan %', 100], ['Magenta %', 100], ['Gelb %', 100], ['Schwarz %', 100]] : [['Farbton °', 360], ['Sättigung %', 100], ['Helligkeit %', 100]];
        const v = mdl === 'rgb' ? cur : mdl === 'cmyk' ? rgbCmyk(cur) : rgbHsl(cur);
        vals.innerHTML = spec.map(([n, mx], i) => `<label>${n} <input type="number" min="0" max="${mx}" value="${v[i]}" data-i="${i}" style="width:70px"></label>`).join('');
      };
      vals.addEventListener('input', () => {
        const v = $$('input', vals).map((x) => +x.value || 0);
        const mdl = model.value;
        cur = hexRgb(mdl === 'rgb' ? rgbHex(...v) : mdl === 'cmyk' ? cmykHex(...v) : hslHex(...v));
        show('vals');
      });
      model.addEventListener('change', () => show());
      hex.addEventListener('input', () => { const c = hexRgb(hex.value.trim().replace(/^([^#])/, '#$1')); if (c) { cur = c; show('hex'); } });
      nat.addEventListener('input', () => { const c = hexRgb(nat.value); if (c) { cur = c; show('nat'); } });
      show();
    });
    if (r === 0) pickColor(input, rgbHex(...cur), range);
  }

  // every colour box opens the colour menu instead of the system picker
  document.addEventListener('click', (e) => {
    const inp = e.target.closest && e.target.closest('input[type="color"]');
    if (!inp || inp.dataset.native || inp.disabled) return;
    e.preventDefault();
    if ($('#color-menu')) { closeColorMenu(); return; }
    colorMenu(inp);
  }, true);
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#color-menu')) { e.stopPropagation(); closeColorMenu(); } }, true);

  // --- Format übertragen ---
  let painter = null;
  function readTextFormat() {
    const s = getSelection();
    let n = s.rangeCount ? s.anchorNode : null;
    const o = state.selected && findObj(state.selected);
    if (!n || !objEl(o && o.id) || !objEl(o.id).contains(n)) n = o && objEl(o.id) ? ($('.content span', objEl(o.id)) || $('.content p', objEl(o.id)) || $('.content', objEl(o.id))) : null;
    if (!n) return null;
    if (n.nodeType === 3) n = n.parentElement;
    const cs = getComputedStyle(n);
    return {
      family: cs.fontFamily.split(',')[0].replace(/["']/g, '').trim(), size: Math.round(parseFloat(cs.fontSize) / PX * 2) / 2,
      bold: +cs.fontWeight >= 600, italic: cs.fontStyle === 'italic', underline: /underline/.test(cs.textDecorationLine), color: cs.color,
      spacing: cs.letterSpacing !== 'normal' ? parseFloat(cs.letterSpacing) / PX : 0,
    };
  }
  function cssHex(c) {
    const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c || '');
    return m ? rgbHex(+m[1], +m[2], +m[3]) : c;
  }
  function applyTextFormat(f) {
    withText(() => {
      document.execCommand('fontName', false, f.family);
      for (const [k, cmd] of [['bold', 'bold'], ['italic', 'italic'], ['underline', 'underline']]) if (document.queryCommandState(cmd) !== f[k]) document.execCommand(cmd);
      document.execCommand('foreColor', false, cssHex(f.color));
    });
    setFontSize(f.size);
  }
  const OBJ_FMT_KEYS = ['fill', 'fillFx', 'stroke', 'strokeWidth', 'dash', 'lv', 'shadow', 'opacity', 'borderArt', 'pad'];
  function formatPainter() {
    hideContextMenu();
    const o = state.selected && findObj(state.selected);
    if (!o) { status('Bitte zuerst ein Objekt oder Text markieren, dessen Format übertragen werden soll.'); return; }
    if (state.editing === o.id) {
      painter = { kind: 'text', f: readTextFormat() };
    } else {
      painter = { kind: 'obj', type: o.type, f: Object.fromEntries(OBJ_FMT_KEYS.filter((k) => o[k] !== undefined).map((k) => [k, JSON.parse(JSON.stringify(o[k]))])), text: o.type === 'text' ? readTextFormat() : null };
    }
    document.body.classList.add('painter');
    $$('[data-cmd="format-painter"]').forEach((b) => b.classList.add('on'));
    status(painter.kind === 'text' ? 'Format übertragen: Text markieren, der das Format bekommen soll (Esc bricht ab).' : 'Format übertragen: auf das Objekt klicken, das das Format bekommen soll (Esc bricht ab).');
  }
  function stopPainter() {
    painter = null;
    document.body.classList.remove('painter');
    $$('[data-cmd="format-painter"]').forEach((b) => b.classList.remove('on'));
  }
  $('#canvas-wrap').addEventListener('mouseup', () => {
    if (!painter) return;
    const p = painter;
    setTimeout(() => {
      if (painter !== p) return;
      if (p.kind === 'text') {
        const s = getSelection();
        if (!state.editing || !s.rangeCount || s.isCollapsed) return; // wait for a selection
        if (p.f) applyTextFormat(p.f);
        stopPainter();
        status('Format übertragen.');
        return;
      }
      const t = state.selected && findObj(state.selected);
      if (!t) return;
      checkpoint();
      for (const x of selObjs()) {
        for (const k of OBJ_FMT_KEYS) { if (k in p.f) x[k] = JSON.parse(JSON.stringify(p.f[k])); else if (x.type === p.type) delete x[k]; }
        if (x.type === 'image') delete x.fill;
      }
      renderCanvas(); renderThumbs();
      if (p.text && t.type === 'text') { select(t.id); applyTextFormat(p.text); }
      stopPainter();
      status('Format übertragen.');
    }, 30);
  });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && painter) { stopPainter(); status('Format übertragen abgebrochen.'); } }, true);

  // --- Formatierung löschen, Groß-/Kleinschreibung ---
  function clearFormat() {
    if (!withText(() => { document.execCommand('removeFormat'); document.execCommand('unlink'); })) status('Bitte zuerst Text oder ein Textfeld markieren.');
    else status('Zeichenformatierung entfernt.');
  }
  // Text nodes inside the current selection, split at its ends.
  function selectedTextNodes(root) {
    const s = getSelection();
    if (!s.rangeCount) return [];
    const r = s.getRangeAt(0);
    const out = [];
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n; (n = tw.nextNode());) {
      if (!r.intersectsNode(n) || (n.parentElement && n.parentElement.closest('.field'))) continue;
      let a = n === r.startContainer ? r.startOffset : 0, b = n === r.endContainer ? r.endOffset : n.data.length;
      if (b > a) out.push([n, a, b]);
    }
    return out;
  }
  const CASES = [
    ['sentence', 'Satzanfang groß'],
    ['lower', 'kleinbuchstaben'],
    ['upper', 'GROSSBUCHSTABEN'],
    ['title', 'Ersten Buchstaben Im Wort Groß'],
    ['toggle', 'uMSCHALTEN'],
  ];
  function changeCase(kind) {
    const ok = withText((c) => {
      const parts = selectedTextNodes(c);
      const text = parts.map(([n, a, b]) => n.data.slice(a, b)).join('');
      const one = (ch, up) => { const t = up ? ch.toUpperCase() : ch.toLowerCase(); return t.length === 1 ? t : ch; };
      let out = '';
      let start = true, wordStart = true;
      for (const ch of text) {
        const letter = /\p{L}/u.test(ch);
        if (kind === 'lower') out += one(ch, false);
        else if (kind === 'upper') out += one(ch, true);
        else if (kind === 'toggle') out += one(ch, ch === ch.toLowerCase());
        else if (kind === 'title') out += letter ? one(ch, wordStart) : ch;
        else out += letter ? one(ch, start) : ch;
        if (letter) { start = false; wordStart = false; }
        if (/[.!?]/.test(ch)) start = true;
        if (/[\s\-–/]/.test(ch)) wordStart = true;
      }
      let i = 0;
      for (const [n, a, b] of parts) { n.data = n.data.slice(0, a) + out.slice(i, i + b - a) + n.data.slice(b); i += b - a; }
    });
    if (!ok) status('Bitte zuerst Text oder ein Textfeld markieren.');
  }
  function caseMenu(btn) {
    const r = (btn || $('[data-cmd="case-menu"]')).getBoundingClientRect();
    showContextMenu(r.left, r.bottom + 1, CASES.map(([k, n]) => ({ label: n, run: () => changeCase(k) })));
  }

  // --- Markieren ---
  function selectWhere(pred, what) {
    if (state.editing) finishEditing();
    const ids = curPage().objects.filter((o) => !o.hidden && !o.locked && pred(o)).map((o) => o.id);
    setSelection(ids);
    status(ids.length ? `${ids.length} ${what} markiert.` : `Keine ${what} auf dieser Seite.`);
  }
  function selectMenu(btn) {
    const r = (btn || $('[data-cmd="select-menu"]')).getBoundingClientRect();
    showContextMenu(r.left, r.bottom + 1, [
      { label: 'Alle Objekte markieren', key: 'Strg+A', run: () => selectWhere(() => true, 'Objekte') },
      { label: 'Alle Textfelder markieren', run: () => selectWhere((o) => o.type === 'text' && !o.wordart, 'Textfelder') },
      { label: 'Alle Bilder markieren', run: () => selectWhere((o) => o.type === 'image', 'Bilder') },
      { label: 'Alle Formen markieren', run: () => selectWhere((o) => ['shape', 'rect', 'ellipse', 'line'].includes(o.type), 'Formen') },
      { label: 'Alle Tabellen markieren', run: () => selectWhere((o) => o.type === 'table', 'Tabellen') },
      { label: 'Alle WordArt markieren', run: () => selectWhere((o) => !!o.wordart, 'WordArt-Objekte') },
      '-',
      { label: 'Auswahlbereich …', key: 'Alt+F10', run: () => commands['ob-pane']() },
    ]);
  }

  // --- Rechtschreibung (F7) ---
  const WORD_RE = /[\p{L}][\p{L}'’-]*[\p{L}]|[\p{L}]/gu;
  async function spellDialog() {
    if (state.editing) finishEditing();
    if (!api || !api.spellCheckWords) { status('Die Rechtschreibprüfung gibt es nur im installierten Programm.'); return; }
    const ignore = new Set(), changeAll = new Map();
    let changed = 0, found = 0, cancelled = false;
    const pages = state.doc.pages;
    let snapDone = false;
    for (let pi = 0; pi < pages.length && !cancelled; pi++) {
      for (const o of pages[pi].objects) {
        if (cancelled) break;
        if (o.type !== 'text' || !o.html || o.wordart) continue;
        const div = document.createElement('div');
        div.innerHTML = o.html;
        const nodes = [];
        const tw = document.createTreeWalker(div, NodeFilter.SHOW_TEXT);
        for (let n; (n = tw.nextNode());) if (!(n.parentElement && n.parentElement.closest('.field'))) nodes.push(n);
        const words = [...new Set(nodes.flatMap((n) => (n.data.replace(/­/g, '').match(WORD_RE) || [])))].filter((w) => w.length > 1 && !/\d/.test(w));
        if (!words.length) continue;
        const bad = new Set(await api.spellCheckWords(words));
        if (!bad.size) continue;
        let touched = false;
        for (const n of nodes) {
          if (cancelled) break;
          let txt = n.data, out = '', last = 0;
          for (const mt of txt.matchAll(WORD_RE)) {
            const w = mt[0];
            out += txt.slice(last, mt.index);
            last = mt.index + w.length;
            if (!bad.has(w) || ignore.has(w)) { out += w; continue; }
            if (changeAll.has(w)) { out += changeAll.get(w); touched = true; changed++; continue; }
            found++;
            if (state.page !== pi) gotoPage(pi);
            select(o.id);
            const sugg = (await api.spellSuggest(w)) || [];
            const ctx = escHtml(txt.slice(Math.max(0, mt.index - 40), mt.index)) + `<b class="sp-bad">${escHtml(w)}</b>` + escHtml(txt.slice(last, last + 40));
            let val = sugg[0] || w;
            const r = await dialog('Rechtschreibung: Deutsch', `<div class="hint">Nicht im Wörterbuch:</div><div class="sp-ctx">…${ctx}…</div>
              <label>Ändern in <input id="sp-to" type="text" value="${escHtml(val)}"></label>
              <label>Vorschläge <select id="sp-sugg" size="5" style="width:100%">${sugg.map((s) => `<option>${escHtml(s)}</option>`).join('') || '<option disabled>(keine Vorschläge)</option>'}</select></label>`,
            ['Ändern', 'Alle ändern', 'Ignorieren', 'Alle ignorieren', 'Hinzufügen', 'Abbrechen'], (b) => {
              const sel = $('#sp-sugg', b);
              sel.addEventListener('change', () => { $('#sp-to', b).value = sel.value; });
              sel.addEventListener('dblclick', () => { $('#sp-to', b).value = sel.value; $('#dialog .buttons button').click(); });
            });
            val = ($('#sp-to') && $('#sp-to').value) || val;
            if (r === 0 || r === 1) {
              if (!snapDone) { checkpoint(); snapDone = true; }
              out += val; touched = true; changed++;
              if (r === 1) changeAll.set(w, val);
            } else {
              out += w;
              if (r === 3) ignore.add(w);
              if (r === 4) { ignore.add(w); if (api.spellAdd) api.spellAdd(w); }
              if (r === 5) { cancelled = true; out += txt.slice(last); last = txt.length; break; }
            }
          }
          out += txt.slice(last);
          if (out !== txt) n.data = out;
        }
        if (touched) { o.html = div.innerHTML; renderCanvas(); renderThumbs(); }
      }
    }
    if (!cancelled) await dialog('Rechtschreibung', `<p>Die Rechtschreibprüfung ist abgeschlossen.</p><p class="hint">${found ? `${found} unbekannte Wörter, ${changed} geändert.` : 'Keine Fehler gefunden.'}</p>`, ['OK']);
  }

  // --- Textrichtung, Spalten ---
  function textObjs() { return selObjs().filter((o) => o.type === 'text' && !o.wordart); }
  function toggleTextDir() {
    const objs = textObjs();
    if (!objs.length) { status('Bitte zuerst ein Textfeld markieren.'); return; }
    if (state.editing) finishEditing();
    checkpoint();
    const on = !objs[0].vertical;
    for (const o of objs) { if (on) o.vertical = true; else delete o.vertical; }
    renderCanvas(); renderThumbs();
    status(on ? 'Text läuft jetzt von oben nach unten.' : 'Text läuft wieder waagerecht.');
  }
  function setTextCols(n, gap) {
    const objs = textObjs();
    if (!objs.length) { status('Bitte zuerst ein Textfeld markieren.'); return; }
    if (state.editing) finishEditing();
    checkpoint();
    for (const o of objs) {
      if (n > 1) { o.cols = n; o.colGap = gap !== undefined ? gap : (o.colGap || 0.5 * PT_CM); } else { delete o.cols; delete o.colGap; }
    }
    renderCanvas(); renderThumbs();
  }
  async function textColsDialog() {
    const o = textObjs()[0];
    if (!o) { status('Bitte zuerst ein Textfeld markieren.'); return; }
    const r = await dialog('Spalten', `<label>Anzahl <input id="tc-n" type="number" min="1" max="10" value="${o.cols || 1}"></label>
      <label>Abstand (cm) <input id="tc-gap" type="number" min="0" step="0.05" value="${(((o.colGap ?? 0.5 * PT_CM)) / PT_CM).toFixed(2)}"></label>`, ['OK', 'Abbrechen']);
    if (r !== 0) return;
    setTextCols(Math.max(1, Math.min(10, Math.round(+$('#tc-n').value || 1))), Math.max(0, +$('#tc-gap').value || 0) * PT_CM);
  }
  function textColsMenu(btn) {
    const r = (btn || $('[data-cmd="text-cols"]')).getBoundingClientRect();
    showContextMenu(r.left, r.bottom + 1, [
      ...[1, 2, 3].map((n) => ({ label: n === 1 ? 'Eine Spalte' : `${n} Spalten`, run: () => setTextCols(n) })),
      '-',
      { label: 'Weitere Spalten …', run: textColsDialog },
    ]);
  }

  // --- Bild: einpassen, ausfüllen, Zuschnitt löschen, Beschriftung, komprimieren ---
  function imgObj() {
    const o = selObjs().find((x) => x.type === 'image');
    if (!o) status('Bitte zuerst ein Bild markieren.');
    return o;
  }
  function imgNatural(o) {
    const img = objEl(o.id) && $('img', objEl(o.id));
    if (img && img.naturalWidth) return { w: img.naturalWidth, h: img.naturalHeight };
    return null;
  }
  function imgFrame(mode) {
    const o = imgObj();
    if (!o) return;
    const n = imgNatural(o);
    if (!n) { status('Das Bild ist noch nicht geladen.'); return; }
    checkpoint();
    const a = n.w / n.h, A = o.w / o.h;
    if (mode === 'reset') {
      delete o.crop;
      o.h = o.w / a;
    } else if (mode === 'fit') {
      // whole picture visible, empty bands at the sides (negative crop)
      if (a > A) { const fh = A / a; o.crop = { l: 0, r: 0, t: -(1 / fh - 1) / 2, b: -(1 / fh - 1) / 2 }; } else { const fw = a / A; o.crop = { t: 0, b: 0, l: -(1 / fw - 1) / 2, r: -(1 / fw - 1) / 2 }; }
    } else {
      // frame filled, the rest cut away
      if (a > A) { const fw = A / a; o.crop = { t: 0, b: 0, l: (1 - fw) / 2, r: (1 - fw) / 2 }; } else { const fh = a / A; o.crop = { l: 0, r: 0, t: (1 - fh) / 2, b: (1 - fh) / 2 }; }
    }
    renderCanvas(); renderThumbs();
  }
  function imgCaption() {
    const o = imgObj();
    if (!o) return;
    checkpoint();
    const t = { id: freshId(), type: 'text', x: o.x, y: o.y + o.h + 3, w: o.w, h: 22, pad: [2, 3.6, 2, 3.6], html: '<p style="text-align:center"><span style="font-size:10pt;font-style:italic">Beschriftung</span></p>' };
    const objs = curPage().objects;
    objs.splice(objs.indexOf(o) + 1, 0, t);
    const g = o.group || newGroupId();
    o.group = g; t.group = g;
    renderCanvas(); renderThumbs();
    select(t.id);
    startEditing(t);
    const c = $('.content', objEl(t.id));
    if (c) { const r = document.createRange(); r.selectNodeContents(c); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
    status('Beschriftung eingefügt und mit dem Bild gruppiert – einfach lostippen.');
  }
  async function imgCompress() {
    const all = state.doc.pages.flatMap((p) => p.objects).concat((state.doc.master || { objects: [] }).objects).filter((o) => o.type === 'image');
    if (!all.length) { status('Das Dokument enthält keine Bilder.'); return; }
    const r = await dialog('Bilder komprimieren', `<p>Große Bilder werden auf die angegebene Auflösung verkleinert und als JPEG gespeichert (Bilder mit Transparenz bleiben PNG). Das macht die Datei kleiner.</p>
      <label>Zielauflösung <select id="ic-dpi"><option value="300">300 dpi – Druckerei</option><option value="220" selected>220 dpi – Drucken</option><option value="150">150 dpi – Bildschirm</option><option value="96">96 dpi – E-Mail</option></select></label>
      <label><input id="ic-sel" type="checkbox" style="width:auto"${selObjs().some((o) => o.type === 'image') ? ' checked' : ''}> Nur markierte Bilder</label>`, ['Komprimieren', 'Abbrechen']);
    if (r !== 0) return;
    const dpi = +$('#ic-dpi').value;
    const list = $('#ic-sel').checked ? selObjs().filter((o) => o.type === 'image') : all;
    let before = 0, after = 0, n = 0;
    const done = new Map();
    let cp = false;
    for (const o of list) {
      const src = o.asset ? assetData(o.asset) : o.src;
      if (!src || !/^data:image\/(png|jpe?g|webp|gif|bmp)/i.test(src)) continue;
      const img = new Image();
      img.src = src;
      try { await img.decode(); } catch (_) { continue; }
      const crop = o.crop || { l: 0, r: 0, t: 0, b: 0 };
      const showW = o.w / Math.max(0.05, 1 - Math.max(0, crop.l) - Math.max(0, crop.r)), showH = o.h / Math.max(0.05, 1 - Math.max(0, crop.t) - Math.max(0, crop.b));
      const k = Math.min(1, (showW / 72 * dpi) / img.naturalWidth, (showH / 72 * dpi) / img.naturalHeight);
      const key = (o.asset || src.slice(0, 200)) + '|' + Math.round(k * 1000);
      if (done.has(key)) { if (!cp) { checkpoint(); cp = true; } Object.assign(o, done.get(key)); continue; }
      const oldSize = Math.round((src.length - src.indexOf(',') - 1) * 0.75);
      const W = Math.max(1, Math.round(img.naturalWidth * k)), H = Math.max(1, Math.round(img.naturalHeight * k));
      const cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      const ctx = cv.getContext('2d');
      ctx.drawImage(img, 0, 0, W, H);
      let alpha = false;
      try { const d = ctx.getImageData(0, 0, W, H).data; for (let i = 3; i < d.length; i += 4 * 7) if (d[i] < 250) { alpha = true; break; } } catch (_) { alpha = true; }
      const url = alpha ? cv.toDataURL('image/png') : cv.toDataURL('image/jpeg', 0.86);
      const newSize = Math.round((url.length - url.indexOf(',') - 1) * 0.75);
      if (!oldSize || newSize >= oldSize * 0.95) continue;
      if (!cp) { checkpoint(); cp = true; }
      const upd = { asset: storeAsset(url) };
      delete o.src;
      Object.assign(o, upd);
      done.set(key, upd);
      before += oldSize; after += newSize; n++;
    }
    if (cp) { renderCanvas(); renderThumbs(); }
    status(n ? `${n} Bilder komprimiert: ${(before / 1048576).toFixed(1)} MB → ${(after / 1048576).toFixed(1)} MB.` : 'Die Bilder sind bereits klein genug.');
  }

  // --- Formenarten ---
  function shapeStyles() {
    const cs = state.doc && state.doc.scheme && Array.isArray(state.doc.scheme.c) ? state.doc.scheme.c : DEFAULT_SCHEME;
    const out = [];
    for (const c of [cs[0], cs[1], cs[2], '#ed7d31', '#70ad47', '#7f7f7f']) {
      out.push({ n: 'Kontur', fill: '#ffffff', stroke: c, strokeWidth: 1.5 });
      out.push({ n: 'Fläche', fill: c, stroke: tint(c, -0.3), strokeWidth: 1 });
      out.push({ n: 'Hell', fill: tint(c, 0.75), stroke: c, strokeWidth: 1 });
      out.push({ n: 'Verlauf', fill: tint(c, 0.4), fillFx: { type: 'linear', color2: tint(c, -0.25), angle: 90 }, stroke: 'none', strokeWidth: 0 });
      out.push({ n: 'Schatten', fill: c, stroke: 'none', strokeWidth: 0, shadow: { x: 3, y: 3, blur: 4, color: '#000000', opacity: 0.4 } });
    }
    return out;
  }
  function shapeStyleMenu(btn) {
    const objs = selObjs().filter((o) => o.type !== 'image' && o.type !== 'table');
    if (!objs.length) { status('Bitte zuerst eine Form oder ein Textfeld markieren.'); return; }
    closeColorMenu();
    const m = el('div', 'color-menu ss-menu', document.body);
    m.id = 'color-menu';
    el('div', 'cm-h', m).textContent = 'Formenarten';
    const grid = el('div', 'ss-grid', m);
    for (const st of shapeStyles()) {
      const b = el('button', 'ss-sw', grid);
      b.title = st.n;
      b.style.background = st.fillFx ? `linear-gradient(${st.fill}, ${st.fillFx.color2})` : st.fill;
      b.style.border = st.stroke !== 'none' ? `${Math.max(1, st.strokeWidth)}px solid ${st.stroke}` : '1px solid transparent';
      if (st.shadow) b.style.boxShadow = '2px 2px 3px rgba(0,0,0,.45)';
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => {
        closeColorMenu();
        checkpoint();
        for (const o of selObjs().filter((x) => x.type !== 'image' && x.type !== 'table')) {
          o.fill = st.fill; o.stroke = st.stroke; o.strokeWidth = st.strokeWidth;
          if (st.fillFx) o.fillFx = { ...st.fillFx }; else delete o.fillFx;
          if (st.shadow) o.shadow = { ...st.shadow }; else delete o.shadow;
          delete o.dash; delete o.lv;
        }
        renderCanvas(); renderThumbs();
      });
    }
    const r = (btn || $('[data-cmd="shape-styles"]')).getBoundingClientRect();
    m.style.left = Math.max(2, Math.min(r.left, innerWidth - m.offsetWidth - 4)) + 'px';
    m.style.top = r.bottom + 2 + 'px';
    setTimeout(() => document.addEventListener('mousedown', function off(e) {
      if (e.target.closest('#color-menu')) return;
      closeColorMenu(); document.removeEventListener('mousedown', off, true);
    }, true));
  }

  // --- Größe im Menüband ---
  function sizeSync() {
    const objs = selObjs();
    const o = objs.length === 1 ? objs[0] : (objs.length ? bboxOf(objs) : null);
    for (const [id, k] of [['#size-h', 'h'], ['#size-w', 'w']]) {
      const inp = $(id);
      if (!inp || document.activeElement === inp) continue;
      inp.disabled = !o;
      inp.value = o ? (o[k] / PT_CM).toFixed(2).replace('.', ',') : '';
    }
  }
  function sizeSet(k, txt) {
    const v = parseFloat(String(txt).replace(',', '.')) * PT_CM;
    const objs = selObjs();
    if (!objs.length || !(v > 0.5)) { sizeSync(); return; }
    checkpoint();
    if (objs.length === 1) {
      const o = objs[0];
      if (o.type === 'table' && Array.isArray(k === 'w' ? o.cols : o.rows)) { const arr = k === 'w' ? o.cols : o.rows; const s = v / arr.reduce((a, b) => a + b, 0); for (let i = 0; i < arr.length; i++) arr[i] *= s; }
      o[k] = v;
    } else {
      const b = bboxOf(objs), s = v / b[k];
      for (const o of objs) { if (k === 'w') { o.x = b.x + (o.x - b.x) * s; o.w *= s; } else { o.y = b.y + (o.y - b.y) * s; o.h *= s; } }
    }
    renderCanvas(); renderThumbs();
  }
  for (const [id, k] of [['#size-h', 'h'], ['#size-w', 'w']]) {
    const inp = $(id);
    if (!inp) continue;
    inp.addEventListener('change', () => sizeSet(k, inp.value));
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const v = (parseFloat(inp.value.replace(',', '.')) || 0) + (e.key === 'ArrowUp' ? 0.1 : -0.1); inp.value = v.toFixed(2).replace('.', ','); sizeSet(k, inp.value); } });
  }

  // --- Ansicht: Felder, Seitennavigation, Grafik-Manager; Ausrichten an ---
  const viewPref = (k, def) => { try { const v = localStorage.getItem('view-' + k); return v === null ? def : v === '1'; } catch (_) { return def; } };
  const setViewPref = (k, on) => { try { localStorage.setItem('view-' + k, on ? '1' : '0'); } catch (_) { /* ignore */ } };
  function applyViewPrefs() {
    document.body.classList.toggle('hide-fields', !viewPref('fields', true));
    const pane = $('#pages-pane');
    if (pane) pane.hidden = !viewPref('pages', true);
    $$('[data-cmd="view-fields"]').forEach((b) => b.classList.toggle('on', viewPref('fields', true)));
    $$('[data-cmd="view-pages"]').forEach((b) => b.classList.toggle('on', viewPref('pages', true)));
    $$('[data-cmd="snap-guides"]').forEach((b) => b.classList.toggle('on', viewPref('snap-guides', true)));
    $$('[data-cmd="snap-objects"]').forEach((b) => b.classList.toggle('on', viewPref('snap-objects', true)));
  }
  const toggleView = (k, msgOn, msgOff) => () => { const on = !viewPref(k, true); setViewPref(k, on); applyViewPrefs(); status(on ? msgOn : msgOff); };
  async function graphicsManager() {
    const rows = [];
    state.doc.pages.forEach((p, i) => p.objects.forEach((o) => { if (o.type === 'image') rows.push({ o, page: i }); }));
    if (!rows.length) { await dialog('Grafik-Manager', '<p>Das Dokument enthält keine Bilder.</p>', ['OK']); return; }
    const info = await Promise.all(rows.map(async ({ o }) => {
      const src = o.asset ? assetData(o.asset) : o.src;
      const img = new Image();
      if (src) { img.src = src; try { await img.decode(); } catch (_) { /* ignore */ } }
      const crop = o.crop || {};
      const fw = Math.max(0.05, 1 - Math.max(0, crop.l || 0) - Math.max(0, crop.r || 0));
      const dpi = img.naturalWidth ? Math.round(img.naturalWidth / ((o.w / fw) / 72)) : 0;
      return { src, w: img.naturalWidth, h: img.naturalHeight, dpi };
    }));
    const body = `<div class="gm-list">${rows.map(({ o, page }, i) => `<div class="gm-row" data-i="${i}"><img src="${escHtml(imgUrl(o, null, 'thumb') || '')}" alt=""><div><b>${escHtml(o.name || 'Bild ' + (i + 1))}</b><br>Seite ${page + 1} · ${info[i].w} × ${info[i].h} Pixel · ${info[i].dpi} dpi${info[i].dpi && info[i].dpi < 150 ? ' <span class="gm-warn">niedrige Auflösung</span>' : ''}</div></div>`).join('')}</div>
      <div class="hint">Klick auf ein Bild springt dorthin.</div>`;
    let pick = -1;
    await dialog('Grafik-Manager', body, ['Schließen'], (b) => {
      $$('.gm-row', b).forEach((r) => r.addEventListener('click', () => { pick = +r.dataset.i; $('#dialog .buttons button').click(); }));
    });
    if (pick >= 0) { gotoPage(rows[pick].page); select(rows[pick].o.id); }
  }

  // --- Sendungen: Adressblock, Grußzeile, Empfängerliste ---
  function mergeCols() {
    const m = state.doc.merge;
    return m && m.columns ? m.columns : [];
  }
  function findCol(...names) {
    const cols = mergeCols();
    for (const n of names) { const c = cols.find((x) => x.toLowerCase().replace(/[\s._-]/g, '') === n); if (c) return c; }
    for (const n of names) { const c = cols.find((x) => x.toLowerCase().replace(/[\s._-]/g, '').includes(n)); if (c) return c; }
    return null;
  }
  function fieldSpan(n) { return `<span class="field" contenteditable="false" data-field="${escHtml(n)}">«${escHtml(n)}»</span>`; }
  function insertMergeHtml(html) {
    const o = state.selected && findObj(state.selected);
    if (!o || o.type !== 'text') { status('Bitte zuerst in ein Textfeld klicken.'); return false; }
    if (state.editing !== o.id) {
      startEditing(o);
      const c = $('.content', objEl(o.id));
      const r = document.createRange(); r.selectNodeContents(c); r.collapse(false);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    } else if (state.lastRange) {
      const c = $('.content', objEl(o.id));
      c.focus();
      if (c.contains(state.lastRange.startContainer)) { const s = getSelection(); s.removeAllRanges(); s.addRange(state.lastRange); }
    }
    document.execCommand('insertHTML', false, html + '&#8203;');
    fillFields(objEl(o.id), previewRecord());
    return true;
  }
  async function addressBlock() {
    if (!mergeCols().length) { status('Bitte zuerst eine Datenquelle oder Adressliste wählen (Sendungen › Datenquelle).'); return; }
    const parts = {
      anrede: findCol('anrede', 'titel'), firma: findCol('firma', 'unternehmen', 'company'), vor: findCol('vorname', 'firstname'), nach: findCol('nachname', 'familienname', 'lastname', 'name'),
      str: findCol('straße', 'strasse', 'adresszeile1', 'adresse', 'anschrift', 'street'), plz: findCol('plz', 'postleitzahl', 'zip'), ort: findCol('ort', 'stadt', 'wohnort', 'city'), land: findCol('land', 'country'),
    };
    const opts = (cur) => `<option value="">–</option>` + mergeCols().map((c) => `<option${c === cur ? ' selected' : ''}>${escHtml(c)}</option>`).join('');
    const L = [['anrede', 'Anrede'], ['firma', 'Firma'], ['vor', 'Vorname'], ['nach', 'Nachname'], ['str', 'Straße'], ['plz', 'PLZ'], ['ort', 'Ort'], ['land', 'Land']];
    const r = await dialog('Adressblock einfügen', `<div class="hint">Die Felder sind der Datenquelle zugeordnet; leere Felder werden weggelassen.</div>
      <div class="ab-grid">${L.map(([k, n]) => `<label>${n} <select id="ab-${k}">${opts(parts[k])}</select></label>`).join('')}</div>`, ['Einfügen', 'Abbrechen']);
    if (r !== 0) return;
    const v = Object.fromEntries(L.map(([k]) => [k, $('#ab-' + k).value]));
    const line = (...ks) => ks.filter((k) => v[k]).map((k) => fieldSpan(v[k])).join(' ');
    const lines = [line('anrede'), line('firma'), line('vor', 'nach'), line('str'), line('plz', 'ort'), line('land')].filter(Boolean);
    if (!lines.length) return;
    insertMergeHtml(lines.join('<br>'));
  }
  async function greetingLine() {
    const cols = mergeCols();
    const vor = findCol('vorname', 'firstname'), nach = findCol('nachname', 'familienname', 'lastname', 'name'), anr = findCol('anrede');
    const r = await dialog('Grußzeile einfügen', `<label>Grußformel <select id="gl-hello"><option>Sehr geehrte(r)</option><option>Liebe(r)</option><option>Hallo</option><option>Guten Tag</option><option value="">(keine)</option></select></label>
      <label>Name <select id="gl-name">${[[anr && nach ? `${anr}|${nach}` : '', 'Anrede Nachname'], [vor && nach ? `${vor}|${nach}` : '', 'Vorname Nachname'], [vor || '', 'Vorname'], [nach || '', 'Nachname']].filter(([k]) => k).map(([k, n]) => `<option value="${escHtml(k)}">${n}</option>`).join('')}${cols.map((c) => `<option value="${escHtml(c)}">Feld: ${escHtml(c)}</option>`).join('')}</select></label>
      <label>Satzzeichen <select id="gl-punct"><option>,</option><option>!</option><option value="">(keins)</option></select></label>
      <div class="hint">${cols.length ? '' : 'Noch keine Datenquelle gewählt: es wird das Feld «Vorname» eingesetzt.'}</div>`, ['Einfügen', 'Abbrechen']);
    if (r !== 0) return;
    const hello = $('#gl-hello').value, punct = $('#gl-punct').value;
    const names = ($('#gl-name') && $('#gl-name').value ? $('#gl-name').value.split('|') : ['Vorname']);
    insertMergeHtml(`${hello ? escHtml(hello) + ' ' : ''}${names.map(fieldSpan).join(' ')}${escHtml(punct)}`);
  }
  async function recipientsDialog() {
    const m = state.doc.merge;
    if (!m || !m.rows || !m.rows.length) { status('Bitte zuerst eine Datenquelle oder Adressliste wählen (Sendungen › Datenquelle).'); return; }
    const ex = new Set(m.exclude || []);
    const cols = m.columns.slice(0, 6);
    const body = `<label>Suchen <input id="rc-find" type="text" placeholder="Name, Ort …"></label>
      <div class="rc-wrap"><table class="rc-table"><thead><tr><th><input id="rc-all" type="checkbox" style="width:auto" checked title="Alle"></th>${cols.map((c) => `<th>${escHtml(c)}</th>`).join('')}</tr></thead>
      <tbody>${m.rows.map((row, i) => `<tr data-i="${i}"><td><input type="checkbox" style="width:auto"${ex.has(i) ? '' : ' checked'}></td>${cols.map((c) => `<td>${escHtml(row[c] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <div class="hint" id="rc-count"></div>`;
    const r = await dialog('Empfängerliste bearbeiten', body, ['OK', 'Abbrechen'], (b) => {
      const count = () => { const n = $$('tbody input', b).filter((x) => x.checked).length; $('#rc-count', b).textContent = `${n} von ${m.rows.length} Empfängern ausgewählt.`; };
      $('#rc-all', b).addEventListener('change', (e) => { $$('tbody tr', b).forEach((tr) => { if (!tr.hidden) $('input', tr).checked = e.target.checked; }); count(); });
      $('tbody', b).addEventListener('change', count);
      $('#rc-find', b).addEventListener('input', (e) => { const q = e.target.value.trim().toLowerCase(); $$('tbody tr', b).forEach((tr) => { tr.hidden = q && !tr.textContent.toLowerCase().includes(q); }); });
      count();
    });
    if (r !== 0) return;
    const nex = $$('#dialog tbody tr').filter((tr) => !$('input', tr).checked).map((tr) => +tr.dataset.i);
    checkpoint();
    if (nex.length) m.exclude = nex; else delete m.exclude;
    state.record = 0;
    renderCanvas(); renderThumbs();
    status(`${m.rows.length - nex.length} von ${m.rows.length} Empfängern werden verwendet.`);
  }

  // --- Verknüpfte Textfelder: Weiter / Zurück (Publisher: Textfeld > Verknüpfen) ---
  function flowStep(dir) {
    const o = selectedText();
    if (!o) { status('Bitte ein verknüpftes Textfeld auswählen.'); return; }
    const chain = flowChain(o);
    const t = chain[chain.indexOf(o) + dir];
    if (chain.length < 2 || !t) { status(chain.length < 2 ? 'Dieses Textfeld ist nicht verknüpft.' : dir > 0 ? 'Das ist das letzte Feld der Verknüpfung.' : 'Das ist das erste Feld der Verknüpfung.'); return; }
    const pi = state.doc.pages.indexOf(pageOfObj(t));
    if (pi >= 0 && (pi !== state.page || state.editMaster)) { state.editMaster = false; gotoPage(pi); renderThumbs(); }
    setSelection([t.id]);
    status(`Textfeld ${chain.indexOf(t) + 1} von ${chain.length} der Verknüpfung.`);
  }

  // --- Typografie: Ligaturen, Stil-Sets, Ziffern, Schwungschrift (OpenType) ---
  // Stored as font-feature-settings / font-variant-ligatures on the spans, so
  // they are kept, printed and saved like any other character format.
  function featMap(v) {
    const m = new Map();
    for (const part of String(v || '').split(',')) {
      const x = part.trim().match(/^["']([a-z0-9]{4})["']\s*(\d+|on|off)?$/i);
      if (x) m.set(x[1], x[2] === undefined || x[2] === 'on' ? 1 : x[2] === 'off' ? 0 : +x[2]);
    }
    return m;
  }
  function featCss(m) {
    return [...m].map(([k, v]) => `"${k}" ${v}`).join(', ');
  }
  function curFeatures() {
    const o = selectedText();
    if (!o) return { m: new Map(), lig: '' };
    let node = null;
    if (state.editing) { const s = getSelection(); node = s.rangeCount ? s.getRangeAt(0).startContainer : null; }
    if (!node) { const c = $('.content', objEl(o.id)); const w = c && document.createTreeWalker(c, NodeFilter.SHOW_TEXT); node = w && w.nextNode(); }
    const e = node && (node.nodeType === 1 ? node : node.parentElement);
    if (!e) return { m: new Map(), lig: '' };
    const cs = getComputedStyle(e);
    return { m: featMap(cs.fontFeatureSettings === 'normal' ? '' : cs.fontFeatureSettings), lig: cs.fontVariantLigatures };
  }
  function applyTypo(fn, msg) {
    const o = selectedText();
    if (!o) { status('Bitte ein Textfeld auswählen.'); return; }
    restoreEditRange();
    withText((c) => {
      const s = getSelection();
      if (!s.rangeCount) return;
      const touched = styleTextRange(c, s.getRangeAt(0), (e) => {
        const m = featMap(e.style.fontFeatureSettings);
        fn(e, m);
        e.style.fontFeatureSettings = m.size ? featCss(m) : '';
      });
      if (state.editing && touched.length) {
        const r = document.createRange();
        r.setStartBefore(touched[0]); r.setEndAfter(touched[touched.length - 1]);
        s.removeAllRanges(); s.addRange(r);
      }
    });
    status(msg);
  }
  const TYPO_NUMS = [['', 'Standard'], ['lnum', 'Versalziffern'], ['onum', 'Mediävalziffern']];
  const TYPO_SPACE = [['', 'Standard'], ['pnum', 'Proportional'], ['tnum', 'Tabellenziffern (gleich breit)']];
  function typoMenu(btn) {
    const r = (btn || $('[data-cmd="typo-menu"]')).getBoundingClientRect();
    const { m, lig } = curFeatures();
    const ligOn = !/none|no-common/.test(lig || '');
    const ss = [...m].filter(([k, v]) => /^ss\d\d$/.test(k) && v).map(([k]) => k)[0] || '';
    const items = [
      { label: 'Ligaturen', key: ligOn ? '✓' : '', run: () => applyTypo((e) => { e.style.fontVariantLigatures = ligOn ? 'no-common-ligatures' : 'common-ligatures'; }, ligOn ? 'Ligaturen ausgeschaltet.' : 'Ligaturen eingeschaltet.') },
      { label: 'Bedingte Ligaturen', key: m.get('dlig') ? '✓' : '', run: () => applyTypo((e, f) => { if (f.get('dlig')) f.delete('dlig'); else f.set('dlig', 1); }, 'Bedingte Ligaturen umgeschaltet.') },
      { label: 'Schwungschrift', key: m.get('swsh') ? '✓' : '', run: () => applyTypo((e, f) => { if (f.get('swsh')) f.delete('swsh'); else f.set('swsh', 1); }, 'Schwungschrift umgeschaltet.') },
      '-',
      ...TYPO_NUMS.map(([k, n]) => ({ label: 'Ziffern: ' + n, key: (k ? m.get(k) : !m.get('lnum') && !m.get('onum')) ? '✓' : '', run: () => applyTypo((e, f) => { f.delete('lnum'); f.delete('onum'); if (k) f.set(k, 1); }, 'Zahlenformat: ' + n + '.') })),
      ...TYPO_SPACE.map(([k, n]) => ({ label: 'Ziffernabstand: ' + n, key: (k ? m.get(k) : !m.get('pnum') && !m.get('tnum')) ? '✓' : '', run: () => applyTypo((e, f) => { f.delete('pnum'); f.delete('tnum'); if (k) f.set(k, 1); }, 'Ziffernabstand: ' + n + '.') })),
      '-',
      { label: 'Stil-Set: Standard', key: ss ? '' : '✓', run: () => applyTypo((e, f) => { for (const k of [...f.keys()]) if (/^ss\d\d$/.test(k)) f.delete(k); }, 'Stil-Set zurückgesetzt.') },
      ...[1, 2, 3, 4, 5, 6].map((i) => { const k = 'ss0' + i; return { label: 'Stil-Set ' + i, key: ss === k ? '✓' : '', run: () => applyTypo((e, f) => { for (const x of [...f.keys()]) if (/^ss\d\d$/.test(x)) f.delete(x); f.set(k, 1); }, `Stil-Set ${i} (nur bei Schriften, die es enthalten).`) }; }),
    ];
    showContextMenu(r.left, r.bottom + 1, items);
  }

  // --- Punkte bearbeiten (Formformat > Form bearbeiten) ---
  // The shape's path becomes absolute M/L/C/Q/Z segments (arcs as curves);
  // its corner points get handles that can be dragged, added (double-click
  // on the outline) and deleted (Entf or right-click). The object's box and
  // view box follow the new outline when a drag ends.
  function ptParse(d) {
    const toks = String(d || '').match(/[A-Za-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || [];
    const segs = [];
    let i = 0, cmd = '', cx = 0, cy = 0, sx = 0, sy = 0, lc = null, lq = null;
    const num = () => parseFloat(toks[i++]);
    while (i < toks.length) {
      if (/^[A-Za-z]$/.test(toks[i])) cmd = toks[i++];
      else if (!cmd) { i++; continue; }
      const rel = cmd === cmd.toLowerCase() && cmd !== 'z' ? 1 : 0, C = cmd.toUpperCase();
      const ox = rel ? cx : 0, oy = rel ? cy : 0;
      if (C === 'Z') { segs.push({ c: 'Z', p: [] }); cx = sx; cy = sy; lc = lq = null; cmd = ''; continue; }
      if (i >= toks.length || /^[A-Za-z]$/.test(toks[i])) { cmd = ''; continue; }
      if (C === 'M') { cx = num() + ox; cy = num() + oy; sx = cx; sy = cy; segs.push({ c: 'M', p: [[cx, cy]] }); cmd = rel ? 'l' : 'L'; lc = lq = null; }
      else if (C === 'L') { cx = num() + ox; cy = num() + oy; segs.push({ c: 'L', p: [[cx, cy]] }); lc = lq = null; }
      else if (C === 'H') { cx = num() + ox; segs.push({ c: 'L', p: [[cx, cy]] }); lc = lq = null; }
      else if (C === 'V') { cy = num() + oy; segs.push({ c: 'L', p: [[cx, cy]] }); lc = lq = null; }
      else if (C === 'C' || C === 'S') {
        const c1 = C === 'C' ? [num() + ox, num() + oy] : lc ? [2 * cx - lc[0], 2 * cy - lc[1]] : [cx, cy];
        const c2 = [num() + ox, num() + oy];
        cx = num() + ox; cy = num() + oy;
        segs.push({ c: 'C', p: [c1, c2, [cx, cy]] }); lc = c2; lq = null;
      } else if (C === 'Q' || C === 'T') {
        const q = C === 'Q' ? [num() + ox, num() + oy] : lq ? [2 * cx - lq[0], 2 * cy - lq[1]] : [cx, cy];
        cx = num() + ox; cy = num() + oy;
        segs.push({ c: 'Q', p: [q, [cx, cy]] }); lq = q; lc = null;
      } else if (C === 'A') {
        const rx = num(), ry = num(), phi = num(), fa = num(), fs = num();
        const x = num() + ox, y = num() + oy;
        for (const c of ptArc(cx, cy, rx, ry, phi, fa, fs, x, y)) segs.push({ c: 'C', p: c });
        cx = x; cy = y; lc = lq = null;
      } else { i++; }
    }
    return segs;
  }
  // SVG arc to cubic curves (SVG 1.1 F.6.5 / F.6.6).
  function ptArc(x1, y1, rx, ry, phi, fa, fs, x2, y2) {
    if (!rx || !ry) return [[[x1, y1], [x2, y2], [x2, y2]]];
    rx = Math.abs(rx); ry = Math.abs(ry);
    const f = phi * Math.PI / 180, cf = Math.cos(f), sf = Math.sin(f);
    const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
    const x1p = cf * dx + sf * dy, y1p = -sf * dx + cf * dy;
    const lam = x1p * x1p / (rx * rx) + y1p * y1p / (ry * ry);
    if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
    const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
    const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
    let co = Math.sqrt(Math.max(0, num / den));
    if (fa === fs) co = -co;
    const cxp = co * rx * y1p / ry, cyp = -co * ry * x1p / rx;
    const ccx = cf * cxp - sf * cyp + (x1 + x2) / 2, ccy = sf * cxp + cf * cyp + (y1 + y2) / 2;
    const ang = (ux, uy, vx, vy) => { const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy); return a; };
    const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
    let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
    if (!fs && dt > 0) dt -= 2 * Math.PI; else if (fs && dt < 0) dt += 2 * Math.PI;
    const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2)));
    const step = dt / n, k = 4 / 3 * Math.tan(step / 4);
    const pt = (t) => [ccx + rx * Math.cos(t) * cf - ry * Math.sin(t) * sf, ccy + rx * Math.cos(t) * sf + ry * Math.sin(t) * cf];
    const dv = (t) => [-rx * Math.sin(t) * cf - ry * Math.cos(t) * sf, -rx * Math.sin(t) * sf + ry * Math.cos(t) * cf];
    const out = [];
    for (let j = 0; j < n; j++) {
      const a = t1 + j * step, b = a + step, pa = pt(a), pb = pt(b), da = dv(a), db = dv(b);
      out.push([[pa[0] + k * da[0], pa[1] + k * da[1]], [pb[0] - k * db[0], pb[1] - k * db[1]], j === n - 1 ? [x2, y2] : pb]);
    }
    return out;
  }
  const ptF = (v) => +(+v).toFixed(3);
  function ptSerialize(segs) {
    return segs.map((g) => g.c + (g.p.length ? g.p.map((q) => ptF(q[0]) + ',' + ptF(q[1])).join(' ') : '')).join(' ');
  }
  // Anchor list: [segment index] for every segment that ends in a point.
  function ptAnchors(segs) {
    const out = [];
    segs.forEach((g, i) => {
      if (g.c === 'Z' || !g.p.length) return;
      // the closing point of a closed subpath equals its start: skip it
      const nx = segs[i + 1];
      const start = (() => { for (let j = i; j >= 0; j--) if (segs[j].c === 'M') return segs[j].p[0]; return null; })();
      const end = g.p[g.p.length - 1];
      if (g.c !== 'M' && nx && nx.c === 'Z' && start && Math.abs(start[0] - end[0]) < 1e-6 && Math.abs(start[1] - end[1]) < 1e-6) return;
      out.push(i);
    });
    return out;
  }
  function ptLocalToPage(o, x, y) {
    const sx = o.w / (o.vw || 1), sy = o.h / (o.vh || 1);
    let px = x * sx - o.w / 2, py = y * sy - o.h / 2;
    const a = objAngle(o) * Math.PI / 180;
    if (a) { const c = Math.cos(a), s2 = Math.sin(a); [px, py] = [px * c - py * s2, px * s2 + py * c]; }
    return [o.x + o.w / 2 + px, o.y + o.h / 2 + py];
  }
  function ptPageToLocal(o, X, Y) {
    let px = X - o.x - o.w / 2, py = Y - o.y - o.h / 2;
    const a = -objAngle(o) * Math.PI / 180;
    if (a) { const c = Math.cos(a), s2 = Math.sin(a); [px, py] = [px * c - py * s2, px * s2 + py * c]; }
    return [(px + o.w / 2) * (o.vw || 1) / o.w, (py + o.h / 2) * (o.vh || 1) / o.h];
  }
  function ptObj() { const o = state.ptEdit && findObj(state.ptEdit.id); return o && o.type === 'shape' ? o : null; }
  function ptStart() {
    const sel = selObjs();
    const o = sel.length === 1 ? sel[0] : null;
    if (!o || o.type !== 'shape') { status('Punkte bearbeiten geht bei einer markierten Form oder Linie.'); return; }
    if (state.ptEdit && state.ptEdit.id === o.id) { ptEnd(); return; }
    if (state.editing) finishEditing();
    const segs = ptParse(o.d);
    if (!segs.length) { status('Diese Form hat keine bearbeitbaren Punkte.'); return; }
    state.ptEdit = { id: o.id, segs, active: -1 };
    document.body.classList.add('pt-editing');
    ptDraw();
    status('Punkte bearbeiten: Punkte ziehen, Doppelklick auf die Kontur fügt einen Punkt ein, Entf löscht den markierten Punkt. Esc oder Eingabe beendet.');
  }
  function ptEnd() {
    if (!state.ptEdit) return;
    state.ptEdit = null;
    document.body.classList.remove('pt-editing');
    const ov = $('#pt-edit'); if (ov) ov.remove();
    $$('[data-cmd="edit-points"]').forEach((b) => b.classList.remove('on'));
    status('Punkte bearbeiten beendet.');
  }
  function ptCommit(o, segs, fitBox) {
    o.d = ptSerialize(segs);
    if (fitBox) {
      // box and view box follow the new outline
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const g of segs) for (const q of g.p) { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
      if (isFinite(x0) && (x1 - x0 > 1e-6 || y1 - y0 > 1e-6)) {
        const sx = o.w / (o.vw || 1), sy = o.h / (o.vh || 1);
        const W = Math.max((x1 - x0) * sx, 0.5), H = Math.max((y1 - y0) * sy, 0.5);
        const [cX, cY] = ptLocalToPage(o, (x0 + x1) / 2, (y0 + y1) / 2);
        for (const g of segs) for (const q of g.p) { q[0] -= x0; q[1] -= y0; }
        o.vw = ptF(Math.max(x1 - x0, 0.5 / sx)); o.vh = ptF(Math.max(y1 - y0, 0.5 / sy));
        o.w = W; o.h = H; o.x = cX - W / 2; o.y = cY - H / 2;
        o.d = ptSerialize(segs);
      }
    }
    if (o.shape) delete o.shape; // now a freeform
  }
  function ptDraw() {
    const o = ptObj();
    if (!o || state.selected !== o.id || state.extra.length) { if (state.ptEdit) ptEnd(); return; }
    if (!state.ptEdit.dragging) state.ptEdit.segs = ptParse(o.d);
    const page = $('#current-page');
    if (!page || !objEl(o.id)) return;
    $$('[data-cmd="edit-points"]').forEach((b) => b.classList.add('on'));
    let ov = $('#pt-edit');
    if (!ov || ov.parentElement !== page) { if (ov) ov.remove(); ov = el('div', null, page); ov.id = 'pt-edit'; }
    ov.innerHTML = '';
    const z = state.zoom * PX;
    const { segs, active } = state.ptEdit;
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('class', 'pt-outline');
    // outline in page pixels
    const dd = segs.map((g) => g.c + g.p.map((q) => { const [X, Y] = ptLocalToPage(o, q[0], q[1]); return (X * z).toFixed(1) + ',' + (Y * z).toFixed(1); }).join(' ')).join(' ');
    const path = document.createElementNS(SVGNS, 'path');
    path.setAttribute('d', dd);
    svg.appendChild(path);
    const hit = path.cloneNode(); hit.setAttribute('class', 'pt-hit'); svg.appendChild(hit);
    hit.addEventListener('dblclick', (e) => { e.stopPropagation(); e.preventDefault(); ptInsert(e); });
    hit.addEventListener('mousedown', (e) => { e.stopPropagation(); });
    ov.appendChild(svg);
    for (const i of ptAnchors(segs)) {
      const q = segs[i].p[segs[i].p.length - 1];
      const [X, Y] = ptLocalToPage(o, q[0], q[1]);
      const h = el('div', 'pt-h' + (i === active ? ' on' : ''), ov);
      h.dataset.i = i;
      h.style.left = X * z + 'px'; h.style.top = Y * z + 'px';
      h.title = 'Punkt ziehen; Entf löscht ihn';
      h.addEventListener('mousedown', (e) => ptDrag(e, i));
      h.addEventListener('contextmenu', (e) => {
        e.preventDefault(); e.stopPropagation();
        state.ptEdit.active = i; ptDraw();
        showContextMenu(e.clientX, e.clientY, [
          { label: 'Punkt löschen', key: 'Entf', run: () => ptDelete(i) },
          { label: 'Segment begradigen', disabled: !/[CQ]/.test(segs[i].c), run: () => ptStraighten(i) },
          '-',
          { label: 'Punkte bearbeiten beenden', key: 'Esc', run: ptEnd },
        ]);
      });
    }
  }
  function ptDrag(e, i) {
    if (e.button !== 0) return;
    e.stopPropagation(); e.preventDefault();
    const o = ptObj(); if (!o) return;
    checkpoint();
    const st = state.ptEdit;
    st.active = i;
    const segs = st.segs, g = segs[i], end = g.p[g.p.length - 1];
    const ox = end[0], oy = end[1];
    // control points next to the anchor move with it
    const ctrls = [];
    if (g.c === 'C') ctrls.push(g.p[1]); else if (g.c === 'Q') ctrls.push(g.p[0]);
    let ni = i + 1; if (segs[ni] && segs[ni].c === 'Z') { for (let j = i; j >= 0; j--) if (segs[j].c === 'M') { ni = j + 1; break; } }
    if (g.c === 'M') { for (let j = segs.length - 1; j > i; j--) { if (segs[j].c === 'Z') { const pz = segs[j - 1]; if (pz && pz.c !== 'M') { const pe = pz.p[pz.p.length - 1]; if (Math.abs(pe[0] - ox) < 1e-6 && Math.abs(pe[1] - oy) < 1e-6) ctrls.push(pe, ...(pz.c === 'C' ? [pz.p[1]] : pz.c === 'Q' ? [pz.p[0]] : [])); } break; } } }
    const nx = segs[ni];
    if (nx && nx.c === 'C' && ni !== i) ctrls.push(nx.p[0]); else if (nx && nx.c === 'Q' && ni !== i && !ctrls.includes(nx.p[0])) ctrls.push(nx.p[0]);
    const base = ctrls.map((q) => [q[0], q[1]]);
    st.dragging = true;
    const move = (ev) => {
      const pt = toPagePt(ev);
      const [lx, ly] = ptPageToLocal(o, pt.x, pt.y);
      const dx = lx - ox, dy = ly - oy;
      end[0] = lx; end[1] = ly;
      ctrls.forEach((q, k) => { q[0] = base[k][0] + dx; q[1] = base[k][1] + dy; });
      ptCommit(o, segs, false);
      const p = objEl(o.id) && objEl(o.id).querySelector('path'); if (p) p.setAttribute('d', o.d);
      ptDraw();
    };
    const up = () => {
      window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up);
      st.dragging = false;
      ptCommit(o, segs, true);
      renderCanvas(); renderThumbs();
    };
    window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
    ptDraw();
  }
  function ptDelete(i) {
    const o = ptObj(); if (!o) return;
    const segs = state.ptEdit.segs;
    if (ptAnchors(segs).length <= 2) { status('Eine Form braucht mindestens zwei Punkte.'); return; }
    checkpoint();
    if (segs[i].c === 'M') {
      // the next point starts the subpath
      const n = segs[i + 1];
      if (!n || n.c === 'Z' || n.c === 'M') return;
      segs.splice(i, 2, { c: 'M', p: [n.p[n.p.length - 1]] });
    } else segs.splice(i, 1);
    state.ptEdit.active = -1;
    ptCommit(o, segs, true);
    renderCanvas(); renderThumbs();
  }
  function ptStraighten(i) {
    const o = ptObj(); if (!o) return;
    const segs = state.ptEdit.segs;
    checkpoint();
    segs[i] = { c: 'L', p: [segs[i].p[segs[i].p.length - 1]] };
    ptCommit(o, segs, true);
    renderCanvas(); renderThumbs();
  }
  function ptInsert(e) {
    const o = ptObj(); if (!o) return;
    const segs = state.ptEdit.segs;
    const pt = toPagePt(e);
    const [lx, ly] = ptPageToLocal(o, pt.x, pt.y);
    const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    let best = null, cur = null, start = null;
    segs.forEach((g, i) => {
      if (g.c === 'M') { cur = start = g.p[0]; return; }
      const P = g.c === 'Z' ? [cur, start] : [cur, ...g.p];
      for (let k = 1; k < 40; k++) {
        const t = k / 40;
        let q = P;
        while (q.length > 1) q = q.slice(1).map((b, j) => lerp(q[j], b, t));
        const dd = Math.hypot(q[0][0] - lx, q[0][1] - ly);
        if (!best || dd < best.d) best = { d: dd, i, t, P };
      }
      cur = g.c === 'Z' ? start : g.p[g.p.length - 1];
    });
    if (!best) return;
    checkpoint();
    const { i, t, P } = best, g = segs[i];
    if (g.c === 'Z' || g.c === 'L') {
      const m = lerp(P[0], P[1], t);
      segs.splice(i, 0, { c: 'L', p: [m] });
    } else {
      // de Casteljau split
      const left = [P[0]], right = [P[P.length - 1]];
      let q = P;
      while (q.length > 1) { q = q.slice(1).map((b, j) => lerp(q[j], b, t)); left.push(q[0]); right.unshift(q[q.length - 1]); }
      segs.splice(i, 1, { c: g.c, p: left.slice(1) }, { c: g.c, p: right.slice(1) });
    }
    state.ptEdit.active = i;
    ptCommit(o, segs, true);
    renderCanvas(); renderThumbs();
    status('Punkt eingefügt.');
  }
  document.addEventListener('keydown', (e) => {
    if (!state.ptEdit || state.editing) return;
    if (e.target && e.target.closest && e.target.closest('input, select, textarea, [contenteditable="true"], #dialog')) return;
    if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); ptEnd(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && state.ptEdit.active >= 0) { e.preventDefault(); e.stopPropagation(); ptDelete(state.ptEdit.active); }
  }, true);

  function paritySync() {
    sizeSync();
    if (state.ptEdit) ptDraw();
    const t = textObjs()[0];
    $$('[data-cmd="text-dir"]').forEach((b) => b.classList.toggle('on', !!(t && t.vertical)));
  }

  Object.assign(commands, {
    'format-painter': formatPainter,
    'clear-format': clearFormat,
    'case-menu': () => caseMenu(window.event && window.event.target && window.event.target.closest && window.event.target.closest('button')),
    'select-menu': () => selectMenu(window.event && window.event.target && window.event.target.closest && window.event.target.closest('button')),
    'spell-dialog': spellDialog,
    'text-dir': toggleTextDir,
    'text-cols': () => textColsMenu(window.event && window.event.target && window.event.target.closest && window.event.target.closest('button')),
    'img-fit': () => imgFrame('fit'),
    'img-fill': () => imgFrame('fill'),
    'img-crop-reset': () => imgFrame('reset'),
    'img-caption': imgCaption,
    'img-compress': imgCompress,
    'shape-styles': () => shapeStyleMenu(window.event && window.event.target && window.event.target.closest && window.event.target.closest('button')),
    'view-fields': toggleView('fields', 'Felder werden schattiert angezeigt.', 'Feldschattierung ausgeblendet.'),
    'view-pages': toggleView('pages', 'Seitennavigation eingeblendet.', 'Seitennavigation ausgeblendet.'),
    'graphics-manager': graphicsManager,
    'snap-guides': toggleView('snap-guides', 'Objekte richten sich an Führungslinien und Seitenrändern aus.', 'Ausrichten an Führungslinien ausgeschaltet.'),
    'snap-objects': toggleView('snap-objects', 'Objekte richten sich an anderen Objekten aus.', 'Ausrichten an Objekten ausgeschaltet.'),
    'merge-addrblock': addressBlock,
    'merge-greeting': greetingLine,
    'merge-recipients': recipientsDialog,
    'edit-points': ptStart,
    'flow-next': () => flowStep(1),
    'flow-prev': () => flowStep(-1),
    'typo-menu': () => typoMenu(window.event && window.event.target && window.event.target.closest && window.event.target.closest('button')),
  });
  SHORTCUTS.splice(SHORTCUTS.length - 1, 0, ['F7', 'Rechtschreibprüfung'], ['Strg+Umschalt+C / V', 'Format kopieren / übertragen']);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'F7' && !e.shiftKey && !e.ctrlKey && !e.altKey && $('#dialog-backdrop').hidden) { e.preventDefault(); spellDialog(); return; }
    if (e.ctrlKey && e.shiftKey && !e.altKey && (e.code === 'KeyC' || e.code === 'KeyV')) {
      e.preventDefault();
      if (e.code === 'KeyC') formatPainter();
      else if (painter) {
        const p = painter;
        if (p.kind === 'text' || (p.text && !state.editing)) { applyTextFormat(p.f || p.text); stopPainter(); }
        else $('#canvas-wrap').dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      }
    }
  }, true);
  applyViewPrefs();
  // ---------- end Publisher parity ----------

  window.pubEditor = { checkpoint, assets: PA, state, commands, confirmUnsaved, startEditing: (id) => startEditing(findObj(id)), select, finishEditing, gotoPage, setZoom, newFromTemplate, preparePrint, extractAssets, autoSave, loadGoogleFonts, collectFonts, loadPrintFonts };
  init();
})();
