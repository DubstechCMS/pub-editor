// Publitor image store (1.8 "Große Dateien und Tempo").
//
// Pictures live once per document in doc.assets ({ id: data URL }), keyed by
// a hash of their content ("h" + 16 hex digits), so that the same picture
// used on many pages or pasted from another document is stored only once.
// Objects refer to them with o.asset (page backgrounds with bg.asset).
//
// The pure part (hash, normalizeDoc, normalizeEvents) is shared by the main
// process (require) and the renderer. In the renderer, PubAssets also keeps a
// registry that hands out blob: URLs for the DOM instead of data URLs, and a
// smaller copy for the screen when a picture is far larger than any screen
// needs. Print and PDF use the full-size picture.
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.PubAssets = m;
}(typeof window !== 'undefined' ? window : globalThis, () => {
  'use strict';

  // 64-bit content hash (two multiplicative lanes, cyrb53 style), 16 hex digits.
  function hash(s) {
    let h1 = 0xdeadbeef ^ s.length, h2 = 0x41c6ce57 ^ s.length;
    for (let i = 0, n = s.length; i < n; i++) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
  }
  const idOf = (data) => 'h' + hash(data);
  const isId = (k) => /^h[0-9a-f]{16}$/.test(k);

  function docPages(doc) {
    return (doc.pages || []).concat(doc.masters || [], doc.master ? [doc.master] : []);
  }

  // Bring a document to the current form: every picture in doc.assets under
  // its content id, inline pictures (o.src / bg.src of older files and
  // building blocks) moved there. Works in place, returns doc.
  function normalizeDoc(doc) {
    if (!doc || typeof doc !== 'object') return doc;
    const assets = doc.assets && typeof doc.assets === 'object' ? doc.assets : {};
    const out = {};
    const map = {};
    for (const k of Object.keys(assets)) {
      const v = assets[k];
      if (typeof v !== 'string' || !v) continue;
      const id = isId(k) ? k : idOf(v);
      map[k] = id;
      if (!out[id]) out[id] = v;
    }
    const inline = new Map();
    const take = (src) => {
      let id = inline.get(src);
      if (!id) { id = idOf(src); inline.set(src, id); if (!out[id]) out[id] = src; }
      return id;
    };
    for (const p of docPages(doc)) {
      for (const o of p.objects || []) {
        if (o.asset && map[o.asset]) o.asset = map[o.asset];
        if (o.type === 'image' && typeof o.src === 'string' && o.src) {
          if (!o.asset || !out[o.asset]) o.asset = take(o.src);
          delete o.src;
        }
      }
      const bg = p.bg;
      if (bg) {
        if (bg.asset && map[bg.asset]) bg.asset = map[bg.asset];
        if (typeof bg.src === 'string' && bg.src) { if (!bg.asset || !out[bg.asset]) bg.asset = take(bg.src); delete bg.src; }
      }
    }
    doc.assets = out;
    return doc;
  }

  // pub2json output: pictures may come as {"e":"binary","p":{"id","data"}}
  // events referred to as "pubbin:<id>" (current converter) or inline in every
  // style that uses them (older converter). Picture fills become "asset:<id>"
  // with the data URL in the returned assets; binary events are dropped.
  // Calling it again on its own result changes nothing.
  function normalizeEvents(events) {
    const assets = {};
    if (!Array.isArray(events)) return { events, assets };
    const bins = Object.create(null);
    let hasBin = false;
    for (const ev of events) if (ev && ev.e === 'binary' && ev.p) { bins[ev.p.id] = ev.p.data || ''; hasBin = true; }
    const seen = new Map();
    const resolve = (v) => (typeof v === 'string' && v.startsWith('pubbin:') && v.slice(7) in bins ? bins[v.slice(7)] : v);
    for (const ev of events) {
      const p = ev && ev.p;
      if (!p || ev.e === 'binary') continue;
      if (hasBin) for (const k of Object.keys(p)) if (typeof p[k] === 'string' && p[k].startsWith('pubbin:')) { if (k !== 'draw:fill-image') p[k] = resolve(p[k]); }
      const fi = p['draw:fill-image'];
      if (typeof fi !== 'string' || !fi || fi.startsWith('asset:')) continue;
      const mime = p['librevenge:mime-type'] || 'image/png';
      // keyed by the value itself (no long temporary strings for old output)
      let byMime = seen.get(fi);
      if (!byMime) { byMime = new Map(); seen.set(fi, byMime); }
      let id = byMime.get(mime);
      if (!id) {
        const data = `data:${mime};base64,${resolve(fi)}`;
        id = idOf(data);
        assets[id] = data;
        byMime.set(mime, id);
      }
      p['draw:fill-image'] = 'asset:' + id;
    }
    return { events: hasBin ? events.filter((ev) => !(ev && ev.e === 'binary')) : events, assets };
  }

  // Asset ids a (serialized) document refers to.
  function usedIds(json) {
    const set = new Set();
    for (const m of json.matchAll(/"asset":"(h[0-9a-f]{16})"/g)) set.add(m[1]);
    return [...set];
  }

  const api = { hash, idOf, isId, normalizeDoc, normalizeEvents, usedIds };
  if (typeof window === 'undefined' || typeof document === 'undefined') return api;

  // ---------- renderer registry ----------

  const DISP_MAX = 2560; // longest side of the screen copy, in pixels
  const reg = new Map(); // id -> { data, mime, full, disp, w, h, busy }
  const listeners = [];
  const queue = [];
  let running = false;

  const mimeOf = (data) => { const m = /^data:([^;,]+)/i.exec(data || ''); return m ? m[1].toLowerCase() : ''; };

  function blobOf(data) {
    const comma = data.indexOf(',');
    const head = data.slice(5, comma);
    const mime = head.split(';')[0] || 'application/octet-stream';
    if (/;base64$/i.test(head)) {
      const bin = atob(data.slice(comma + 1));
      const n = bin.length, bytes = new Uint8Array(n);
      for (let i = 0; i < n; i++) bytes[i] = bin.charCodeAt(i);
      return new Blob([bytes], { type: mime });
    }
    return new Blob([decodeURIComponent(data.slice(comma + 1))], { type: mime });
  }

  // Register data under id (already a content id). Returns id.
  function register(id, data) {
    if (!id || typeof data !== 'string' || !data) return id;
    if (!reg.has(id)) reg.set(id, { data, mime: mimeOf(data), full: null, disp: null, w: 0, h: 0 });
    return id;
  }

  function put(data) { return register(idOf(data), data); }
  const has = (id) => reg.has(id);
  const data = (id) => (reg.get(id) || {}).data || '';
  const mime = (id) => (reg.get(id) || {}).mime || '';
  const size = (id) => { const e = reg.get(id); return e && e.w ? { w: e.w, h: e.h } : null; };

  function fullUrl(e) {
    if (!e.full) {
      try { e.full = URL.createObjectURL(blobOf(e.data)); } catch (_) { e.full = e.data; }
    }
    return e.full;
  }

  // URL for the DOM: the screen copy when there is one (print: full size).
  function url(id, full) {
    const e = reg.get(id);
    if (!e) return '';
    const f = fullUrl(e);
    if (full) return f;
    if (e.disp) return e.disp;
    if (!e.busy) { e.busy = true; queue.push(id); pump(); }
    return f;
  }

  async function pump() {
    if (running) return;
    running = true;
    while (queue.length) {
      const id = queue.shift();
      const e = reg.get(id);
      if (!e || e.disp) continue;
      try { await makeScreenCopy(e); } catch (_) { e.disp = e.full; }
      if (e.disp !== e.full) for (const fn of listeners) { try { fn(id, e.disp); } catch (_) { /* ignore */ } }
    }
    running = false;
  }

  async function makeScreenCopy(e) {
    if (!/^image\/(jpe?g|png|webp|bmp)$/.test(e.mime) || typeof createImageBitmap !== 'function') { e.disp = e.full; return; }
    const blob = await fetch(e.full).then((r) => r.blob());
    const bmp = await createImageBitmap(blob);
    e.w = bmp.width; e.h = bmp.height;
    const big = Math.max(bmp.width, bmp.height);
    if (big <= DISP_MAX) { bmp.close(); e.disp = e.full; return; }
    const s = DISP_MAX / big;
    const w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
    const cv = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
    const ctx = cv.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    const type = /jpe?g/.test(e.mime) ? 'image/jpeg' : 'image/png';
    const out = cv.convertToBlob ? await cv.convertToBlob({ type, quality: 0.92 })
      : await new Promise((r) => cv.toBlob(r, type, 0.92));
    e.disp = out ? URL.createObjectURL(out) : e.full;
  }

  // Forget everything not in keep (a Set of ids) and free its URLs.
  function prune(keep) {
    for (const [id, e] of reg) {
      if (keep.has(id)) continue;
      if (e.full && e.full.startsWith('blob:')) URL.revokeObjectURL(e.full);
      if (e.disp && e.disp !== e.full && e.disp.startsWith('blob:')) URL.revokeObjectURL(e.disp);
      reg.delete(id);
    }
  }

  // Wait until the screen copies asked for so far are made (tests, measurements).
  function idle() {
    return new Promise((resolve) => { const t = () => (running || queue.length ? setTimeout(t, 30) : resolve()); t(); });
  }

  Object.assign(api, {
    register, put, has, data, mime, size, url, prune, idle, ids: () => [...reg.keys()],
    onScreenCopy: (fn) => listeners.push(fn), DISP_MAX,
  });
  return api;
}));
