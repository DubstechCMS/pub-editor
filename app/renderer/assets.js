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
// needs (and a small one for thumbnails). Print and PDF use the full size.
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

  // Longest side of the smaller copies, in pixels: 'screen' for the page
  // being edited, 'thumb' for page thumbnails and previews. Pictures that are
  // not larger than that are shown as they are.
  const TIERS = { screen: 2048, thumb: 320 };
  const reg = new Map(); // id -> { data, mime, blob, full, copies: { tier: url }, w, h, busy: { tier } }
  const listeners = [];
  const queue = [];
  let running = false;

  const mimeOf = (data) => { const m = /^data:([^;,]+)/i.exec(data || ''); return m ? m[1].toLowerCase() : ''; };
  const scalable = (e) => /^image\/(jpe?g|png|webp|bmp)$/.test(e.mime) && typeof createImageBitmap === 'function';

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
    if (!reg.has(id)) reg.set(id, { data, mime: mimeOf(data), blob: null, full: null, copies: {}, w: 0, h: 0, busy: {} });
    return id;
  }

  function put(data) { return register(idOf(data), data); }
  const has = (id) => reg.has(id);
  const data = (id) => (reg.get(id) || {}).data || '';
  const mime = (id) => (reg.get(id) || {}).mime || '';
  const size = (id) => { const e = reg.get(id); return e && e.w ? { w: e.w, h: e.h } : null; };

  function fullUrl(e) {
    if (!e.full) {
      try { e.blob = blobOf(e.data); e.full = URL.createObjectURL(e.blob); } catch (_) { e.full = e.data; }
    }
    return e.full;
  }

  // URL for the DOM. tier: true = full size (print, PDF), 'thumb' = thumbnail,
  // otherwise the screen. While a smaller copy is being made the screen gets
  // the full picture and a thumbnail gets '' (listeners fill it in).
  function url(id, tier) {
    const e = reg.get(id);
    if (!e) return '';
    const f = fullUrl(e);
    if (tier === true) return f;
    const t = tier === 'thumb' ? 'thumb' : 'screen';
    if (e.copies[t]) return e.copies[t];
    if (!scalable(e) || !e.blob) return f;
    if (!e.busy[t]) { e.busy[t] = true; queue.push([id, t]); pump(); }
    return t === 'thumb' ? '' : f;
  }

  async function pump() {
    if (running) return;
    running = true;
    while (queue.length) {
      const [id, t] = queue.shift();
      const e = reg.get(id);
      if (!e || e.copies[t]) continue;
      try { await makeCopy(e, t); } catch (_) { e.copies[t] = e.full; }
      if (!reg.has(id)) continue;
      for (const fn of listeners) { try { fn(id, t, e.copies[t]); } catch (_) { /* ignore */ } }
    }
    running = false;
  }

  async function makeCopy(e, t) {
    const max = TIERS[t];
    if (e.w && Math.max(e.w, e.h) <= max) { e.copies[t] = e.full; return; }
    const bmp = await createImageBitmap(e.blob);
    e.w = bmp.width; e.h = bmp.height;
    const big = Math.max(bmp.width, bmp.height);
    if (big <= max) { bmp.close(); e.copies[t] = e.full; return; }
    const s = max / big;
    const w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
    const cv = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
    const ctx = cv.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    const type = /jpe?g/.test(e.mime) ? 'image/jpeg' : 'image/png';
    const out = cv.convertToBlob ? await cv.convertToBlob({ type, quality: 0.9 })
      : await new Promise((r) => cv.toBlob(r, type, 0.9));
    e.copies[t] = out ? URL.createObjectURL(out) : e.full;
  }

  // Forget everything not in keep (a Set of ids) and free its URLs.
  function prune(keep) {
    for (const [id, e] of reg) {
      if (keep.has(id)) continue;
      const urls = new Set([e.full, ...Object.values(e.copies)]);
      for (const u of urls) if (u && u.startsWith('blob:')) URL.revokeObjectURL(u);
      e.blob = null;
      reg.delete(id);
    }
  }

  // Wait until the copies asked for so far are made (tests, measurements).
  function idle() {
    return new Promise((resolve) => { const t = () => (running || queue.length ? setTimeout(t, 30) : resolve()); t(); });
  }

  Object.assign(api, {
    register, put, has, data, mime, size, url, prune, idle, ids: () => [...reg.keys()],
    onCopy: (fn) => listeners.push(fn), TIERS,
  });
  return api;
}));
