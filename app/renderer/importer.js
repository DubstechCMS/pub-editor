// Turns the event list produced by pub2json (librevenge drawing calls)
// into a pub-editor document. All lengths in the document are points.
(function (global) {
  'use strict';

  function len(v, fallback) {
    if (v === undefined || v === null || v === '') return fallback === undefined ? 0 : fallback;
    const m = /^(-?[0-9.]+)\s*(in|pt|cm|mm|px|%|)$/.exec(String(v).trim());
    if (!m) return parseFloat(v) || 0;
    const n = parseFloat(m[1]);
    switch (m[2]) {
      case 'in': return n * 72;
      case 'cm': return n * 72 / 2.54;
      case 'mm': return n * 72 / 25.4;
      case 'px': return n * 0.75;
      default: return n;
    }
  }

  // "0.50pt solid #000000" -> { c: '#000000', w: 0.5 } (a table line segment)
  function borderSeg(v) {
    const m = /^\s*(\S+)\s+(\w+)\s+(#[0-9a-fA-F]{6})\s*$/.exec(v || '');
    if (!m || m[2] === 'none') return null;
    const w = len(m[1]);
    return w > 0 ? { c: m[3].toLowerCase(), w: Math.round(w * 100) / 100 } : null;
  }

  // Wingdings, Symbol & Co. -> Unicode (symbol-fonts.js; loaded before this
  // file in the app, required in Node tests).
  const SYM = global.SymbolFonts || (() => {
    try { return typeof require === 'function' ? require('./symbol-fonts.js') : null; } catch (_) { return null; }
  })();

  function esc(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // Publisher line spacing. libmspub reports "sp" values as a percentage
  // (1sp = 100%) and fixed values in points. Measured on PDFs printed by
  // Publisher: the baseline-to-baseline distance for N sp is
  // N x (the font's own single line height) x font size, where the single
  // line height is the font's ascent + descent + line gap (Calibri: 1.2207
  // em). Fixed point values are exact.
  // Single line heights in em, measured in Publisher 2021 (7 lines at 60 pt,
  // relative to Calibri). They follow the OS/2 typo metrics (ascender -
  // descender + line gap), not the win metrics: Arial 1.089, not 1.15.
  const FONT_LINE = {
    'calibri': 1.2207, 'calibri light': 1.2207, 'carlito': 1.2207, 'cambria': 1.1731,
    'arial': 1.0894, 'liberation sans': 1.0894, 'helvetica': 1.0894, 'arial narrow': 1.0894,
    'arial black': 1.0717, 'times new roman': 1.0614, 'liberation serif': 1.0614,
    'courier new': 1.1338, 'impact': 1.0717, 'verdana': 1.0717, 'tahoma': 1.0024,
    'georgia': 1.0717, 'trebuchet ms': 0.9455, 'comic sans ms': 1.0769, 'segoe ui': 1.0717,
    'century gothic': 1.2269, 'garamond': 1.1266, 'book antiqua': 1.1704, 'franklin gothic medium': 1.1338,
    'agency fb': 1.1845, 'constantia': 1.2207, 'berlin sans fb': 1.1007, 'berlin sans fb demi': 1.1297,
    'bradley hand itc': 1.2476,
  };
  function fontLine(name) {
    return FONT_LINE[String(name || '').replace(/'/g, '').trim().toLowerCase()] || 1.22;
  }
  // Returns the CSS line-height for a paragraph. For "sp" values the result is
  // unitless (a factor of the paragraph's font size) so it follows later font
  // size changes; maxLine is the largest (single line height x size) of the
  // paragraph's runs and size the paragraph's font size.
  function lineHeight(v, maxLine, size) {
    const s = v ? String(v) : '100%';
    if (s.endsWith('%')) {
      const sp = parseFloat(s) / 100;
      const unit = maxLine && size ? maxLine / size : fontLine('calibri');
      return (sp * unit).toFixed(4);
    }
    return len(s).toFixed(2) + 'pt';
  }

  // Position of the first line of a frame. Measured on a Publisher PDF: the
  // first baseline lies one ascent below the top of the text area when the
  // line spacing is 1 sp or more (the extra spacing goes below the line),
  // and sp x ascent when it is less. CSS centres the line in its line height
  // instead, so the first paragraph moves up by the difference. Later lines
  // and paragraphs are spaced alike in both. maxLine: single line height of
  // the paragraph's largest run in pt. Always writes padding-top, so that
  // the paragraph dialog reads "space before" from it, not the margin.
  function firstLineShift(p, maxLine) {
    if (!maxLine) return '';
    const v = p['fo:line-height'] ? String(p['fo:line-height']) : '100%';
    const sp = v.endsWith('%') ? parseFloat(v) / 100 : len(v) / maxLine;
    if (!(sp > 0)) return '';
    const h = sp >= 1 ? (sp - 1) * maxLine / 2 : (1 - sp) * 0.28 * maxLine;
    if (h < 0.05) return '';
    return (p['fo:margin-top'] ? '' : ';padding-top:0.00pt') + `;margin-top:-${h.toFixed(2)}pt`;
  }

  // Bullets and numbering (libmspub: librevenge:list-type, text:bullet-char,
  // style:num-format/-prefix/-suffix, text:start-value).
  function roman(n) {
    const t = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
    let r = '';
    for (const [v, c] of t) while (n >= v) { r += c; n -= v; }
    return r;
  }
  function letters(n) {
    let r = '';
    while (n > 0) { n--; r = String.fromCharCode(65 + (n % 26)) + r; n = Math.floor(n / 26); }
    return r;
  }
  function listNumber(fmt, n) {
    switch (fmt) {
      case 'I': return roman(n);
      case 'i': return roman(n).toLowerCase();
      case 'A': return letters(n);
      case 'a': return letters(n).toLowerCase();
      case '01': return String(n).padStart(2, '0');
      default: return String(n);
    }
  }
  function listKey(p) {
    const t = p['librevenge:list-type'];
    if (!t) return null;
    return t === 'unordered' ? 'u' : `o${p['style:num-format'] || '1'}${p['style:num-prefix'] || ''}${p['style:num-suffix'] || ''}`;
  }

  // Tab stops as tokens for data-tabs: position in pt, then an optional
  // alignment letter (r right, c center, d decimal) and leader character.
  // parseFloat() of a token still yields the position.
  function tabToken(t) {
    const pos = len(t['style:position']);
    const type = t['style:type'];
    const a = type === 'right' ? 'r' : type === 'center' ? 'c' : type === 'char' ? 'd' : '';
    const lead = t['style:leader-text'] && t['style:leader-text'] !== ' ' ? t['style:leader-text'][0] : '';
    return pos.toFixed(1) + (a || (lead ? 'l' : '')) + lead;
  }

  function bboxOf(points) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of points) {
      x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
    }
    if (!isFinite(x0)) return { x: 0, y: 0, w: 0, h: 0 };
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  function pathFrom(list, closed) {
    const pts = [];
    let d = '';
    for (const a of list || []) {
      const act = a['librevenge:path-action'] || (d ? 'L' : 'M');
      const x = len(a['svg:x']), y = len(a['svg:y']);
      if (act === 'Z') { d += 'Z '; continue; }
      if (act === 'C') {
        const x1 = len(a['svg:x1']), y1 = len(a['svg:y1']), x2 = len(a['svg:x2']), y2 = len(a['svg:y2']);
        pts.push({ x: x1, y: y1 }, { x: x2, y: y2 }, { x, y });
        d += `C${x1},${y1} ${x2},${y2} ${x},${y} `;
      } else if (act === 'A') {
        const rx = len(a['svg:rx']), ry = len(a['svg:ry']);
        const rot = parseFloat(a['librevenge:rotate'] || '0') || 0;
        const large = ['1', 'true'].includes(a['librevenge:large-arc']) ? 1 : 0;
        const sweep = ['1', 'true'].includes(a['librevenge:sweep']) ? 1 : 0;
        // The bbox of an arc is not just its end points: include the whole ellipse
        // around the chord midpoint when it is a half ellipse (Publisher ellipses).
        const prev = pts.length ? pts[pts.length - 1] : { x, y };
        const cx = (prev.x + x) / 2, cy = (prev.y + y) / 2;
        pts.push({ x: cx - rx, y: cy - ry }, { x: cx + rx, y: cy + ry }, { x, y });
        d += `A${rx} ${ry} ${rot} ${large} ${sweep} ${x},${y} `; // radii space-separated so relativePath leaves them alone
      } else if (act === 'Q') {
        const x1 = len(a['svg:x1']), y1 = len(a['svg:y1']);
        pts.push({ x: x1, y: y1 }, { x, y });
        d += `Q${x1},${y1} ${x},${y} `;
      } else {
        pts.push({ x, y });
        d += `${act === 'M' ? 'M' : 'L'}${x},${y} `;
      }
    }
    if (closed) d += 'Z';
    return { d: d.trim(), bbox: bboxOf(pts) };
  }

  // Shift path coordinates so that they are relative to the bbox origin.
  function relativePath(d, bx, by) {
    return d.replace(/(-?[0-9.]+(?:e-?\d+)?),(-?[0-9.]+(?:e-?\d+)?)/g,
      (_m, x, y) => `${+(parseFloat(x) - bx).toFixed(3)},${+(parseFloat(y) - by).toFixed(3)}`);
  }

  function spanStyle(p) {
    const css = [];
    let size = p['fo:font-size'] ? len(p['fo:font-size']) : null;
    if (p['style:font-name']) css.push(`font-family:'${p['style:font-name'].replace(/'/g, '')}'`);
    if (p['fo:font-size']) css.push(`font-size:${len(p['fo:font-size']).toFixed(1)}pt`);
    // Publisher kerns letter pairs only from 14 pt up (its default); PDF
    // word widths below that match the font without kerning.
    if (size && size < 14) css.push('font-kerning:none');
    if (p['fo:font-weight'] === 'bold') css.push('font-weight:bold');
    if (p['fo:font-style'] === 'italic') css.push('font-style:italic');
    if (p['fo:color']) css.push(`color:${p['fo:color']}`);
    const deco = [];
    if (p['style:text-underline-type'] && p['style:text-underline-type'] !== 'none') deco.push('underline');
    if (p['style:text-line-through-type'] && p['style:text-line-through-type'] !== 'none') deco.push('line-through');
    if (deco.length) css.push(`text-decoration:${deco.join(' ')}`);
    if (p['fo:text-transform']) css.push(`text-transform:${p['fo:text-transform']}`);
    if (p['fo:font-variant'] === 'small-caps') css.push('font-variant:small-caps');
    if (p['fo:text-shadow'] && p['fo:text-shadow'] !== 'none') css.push(`text-shadow:${p['fo:text-shadow']} rgba(0,0,0,0.5)`);
    if (p['fo:background-color']) css.push(`background-color:${p['fo:background-color']}`);
    // Publisher tracking (character spacing). libmspub gives an approximate
    // fo:letter-spacing; keep the raw percentage so it survives editing.
    if (p['fo:letter-spacing']) css.push(`letter-spacing:${len(p['fo:letter-spacing']).toFixed(2)}pt`);
    if (p['librevenge:tracking']) css.push(`--pub-tracking:${parseFloat(p['librevenge:tracking'])}`);
    const pos = p['style:text-position'];
    if (pos) {
      const parts = pos.split(/\s+/);
      // Shift with position:relative so raised text does not grow the line.
      // Measured on a Publisher PDF: raised and lowered text is 65 % of the
      // run's size (10 pt -> 6.5 pt, 14 pt -> 9.1 pt), raised by 0.47 x size.
      const small = size ? `font-size:${(size * 0.65).toFixed(2)}pt` : 'font-size:0.65em';
      const up = size ? `${(size * 0.47).toFixed(2)}pt` : '0.72em';
      if (parts[0] === 'super' || parseFloat(parts[0]) > 0) css.push(`position:relative;top:-${up};${small}`);
      else if (parts[0] === 'sub' || parseFloat(parts[0]) < 0) css.push(`position:relative;top:0.25em;${small}`);
    }
    // size: the run's nominal size. Publisher sets the line height of raised
    // text from it, not from the reduced size.
    return { css: css.join(';'), size };
  }

  function paraStyle(p, maxLine, size) {
    const css = [];
    const align = p['fo:text-align'];
    if (align) css.push(`text-align:${align === 'end' ? 'right' : align === 'start' ? 'left' : align}`);
    css.push(`line-height:${lineHeight(p['fo:line-height'], maxLine, size)}`);
    // Publisher adds space before and space after (CSS margins between
    // paragraphs would collapse to the larger one), so space before
    // becomes padding.
    if (p['fo:margin-top']) css.push(`padding-top:${len(p['fo:margin-top']).toFixed(2)}pt`);
    for (const k of ['margin-bottom', 'margin-left', 'margin-right', 'text-indent']) {
      if (p['fo:' + k]) css.push(`${k}:${len(p['fo:' + k]).toFixed(2)}pt`);
    }
    return css.join(';');
  }

  // Dash style of a librevenge stroke, in the editor's names (dash, dot,
  // dashdot; since 1.6 also rounddot, sysdash, longdash, longdashdot, dashdotdot).
  function dashOf(st) {
    if (st['draw:stroke'] !== 'dash') return undefined;
    const w = len(st['svg:stroke-width'], 0.75) || 0.75;
    const l = (v) => (String(v || '').trim().endsWith('%') ? w * parseFloat(v) / 100 : len(v));
    const l1 = l(st['draw:dots1-length']), l2 = l(st['draw:dots2-length']);
    if (st['draw:dots2'] && st['draw:dots1']) {
      if (+st['draw:dots1'] >= 2 || +st['draw:dots2'] >= 2) return 'dashdotdot';
      return Math.max(l1 || 0, l2 || 0) >= w * 6 ? 'longdashdot' : 'dashdot';
    }
    // dots without a length and round ends: round dots
    if (!l1) return st['svg:stroke-linecap'] === 'round' ? 'rounddot' : 'dash';
    if (l1 <= w * 1.5) return 'dot';
    if (l1 >= w * 6) return 'longdash';
    return l1 <= w * 3 ? 'sysdash' : 'dash';
  }

  // Line ends and arrowheads (1.6): o.cap, o.arrowStart / o.arrowEnd. libmspub
  // writes arrowheads as draw:marker-start-* / draw:marker-end-* (path, view
  // box, width); the kind is told apart by the shape of the path.
  function arrowTypeOf(path, viewbox) {
    const n = (String(path).match(/-?[\d.]+/g) || []).length;
    const vb = String(viewbox || '').trim().split(/[\s,]+/).map(Number);
    const square = vb.length === 4 && vb[3] > 0 && Math.abs(vb[2] / vb[3] - 1) < 0.15;
    if (n <= 6) return 'arrow';
    if (n <= 10) return 'diamond';
    if (square) return 'circle';
    return n <= 24 ? 'stealth' : 'open';
  }

  // Compound lines (pub:line-style from our libmspub, OfficeArt lineStyle):
  // the editor draws double and triple lines; thick-thin and thin-thick
  // become double lines.
  function compoundOf(st) {
    const v = st['pub:line-style'];
    return v === 'triple' ? 'triple' : v ? 'double' : undefined;
  }

  function lineEndsOf(st, dash) {
    const out = {};
    if (st['draw:stroke'] !== 'none' && compoundOf(st)) out.compound = compoundOf(st);
    const cap = st['svg:stroke-linecap'];
    if (cap === 'round' && dash !== 'rounddot') out.cap = 'round';
    else if (cap === 'square') out.cap = 'square';
    const w = len(st['svg:stroke-width'], 0.75) || 0.75;
    for (const [k, prop] of [['start', 'arrowStart'], ['end', 'arrowEnd']]) {
      const path = st['draw:marker-' + k + '-path'];
      if (!path) continue;
      const mw = len(st['draw:marker-' + k + '-width']) || w * 3;
      out[prop] = { type: arrowTypeOf(path, st['draw:marker-' + k + '-viewbox']), size: mw <= w * 2.5 ? 'S' : mw <= w * 4.5 ? 'M' : 'L' };
    }
    return out;
  }

  // Shadow and gradient fill of a shape style (effects, 1.5): o.shadow and
  // o.fillFx as the editor draws them.
  function shadowOf(st) {
    if (st['draw:shadow'] !== 'visible') return null;
    const op = st['draw:shadow-opacity'] !== undefined ? parseFloat(st['draw:shadow-opacity']) / 100 : 1;
    return { x: len(st['draw:shadow-offset-x']), y: len(st['draw:shadow-offset-y']), blur: 0, color: st['draw:shadow-color'] || '#808080', opacity: isNaN(op) ? 1 : op };
  }
  function gradientOf(st) {
    const stops = (st['svg:linearGradient'] || []).map((s) => [parseFloat(s['svg:offset']) / 100 || 0, s['svg:stop-color'] || '#ffffff',
      s['svg:stop-opacity'] !== undefined ? parseFloat(s['svg:stop-opacity']) / 100 : 1]);
    if (st['draw:fill'] !== 'gradient' || !stops.length) return null;
    const fx = { type: st['libmspub:shade'] === 'center' || st['libmspub:shade'] === 'shape' ? 'radial' : 'linear',
      color2: stops[stops.length - 1][1], angle: (((90 - (parseFloat(st['draw:angle']) || 0)) % 360) + 360) % 360 };
    if (stops.length > 2) fx.stops = stops;
    return { fill: stops[0][1], fillFx: fx };
  }
  function effectsOf(st, closed) {
    const sh = shadowOf(st);
    const g = closed !== false ? gradientOf(st) : null;
    return { ...(g || {}), ...(sh ? { shadow: sh } : {}) };
  }

  // Publisher WordArt (pub:wordart* properties from our libmspub): outline as
  // text CSS, the shadow as o.shadow. Gradient fills are drawn by the editor (fill2).
  function wordArtOf(p) {
    if (!p['pub:wordart']) return null;
    // Publisher stretches WordArt text to fill its frame in both directions,
    // also for the plain shape (fit: drawn like the other shapes, as SVG).
    const wa = { shape: p['pub:wordart'], fill: p['pub:wordart-fill'] || '#000000', fit: true };
    if (p['pub:wordart-fill2']) wa.fill2 = p['pub:wordart-fill2'];
    if (p['pub:wordart-stroke']) { wa.stroke = p['pub:wordart-stroke']; wa.strokeWidth = len(p['pub:wordart-stroke-width'], 0.75); }
    if (p['pub:wordart-shadow']) {
      wa.shadow = p['pub:wordart-shadow'];
      wa.shadowDx = len(p['pub:wordart-shadow-dx'], 2); wa.shadowDy = len(p['pub:wordart-shadow-dy'], 2);
    }
    return wa;
  }

  function wordArtCss(wa) {
    const css = [];
    if (wa.stroke && wa.strokeWidth) css.push(`-webkit-text-stroke:${wa.strokeWidth.toFixed(2)}pt ${wa.stroke};paint-order:stroke fill`);
    return css.join(';');
  }

  // Publisher date fields update themselves; the file keeps the text of the
  // last save. Known layouts become a live #Datum field (data-fmt = index in
  // the Datum-und-Uhrzeit list), anything else stays as the stored text.
  function dateFieldHtml(p) {
    const v = String(p['librevenge:field-value'] || '').trim();
    const fmts = [
      [/^\d{2}\.\d{2}\.\d{4}$/, 0],
      [/^\d{1,2}\. [^\d\s,]+ \d{4}$/, 1],
      [/^[^\d\s,]+, \d{1,2}\. [^\d\s,]+ \d{4}$/, 2],
      [/^\d{2}\.\d{2}\.\d{2}$/, 3],
      [/^\d{4}-\d{2}-\d{2}$/, 4],
      [/^[^\d\s,]+ \d{4}$/, 5],
    ];
    const hit = fmts.find(([re]) => re.test(v));
    if (!hit) return esc(p['librevenge:field-value'] || '');
    const fa = hit[1] ? ` data-fmt="${hit[1]}"` : '';
    return `<span class="field" contenteditable="false" data-field="#Datum"${fa}>${esc(v)}</span>`;
  }

  // Publisher "Bild neu einfärben": black becomes the colour, white stays.
  function recolorOf(style) {
    if (style['draw:color-mode'] !== 'greyscale') return {};
    const ch = (k) => Math.round(Math.max(0, Math.min(1, (parseFloat(style['draw:' + k]) || 0) / 100)) * 255);
    const hex = '#' + ['red', 'green', 'blue'].map((k) => ch(k).toString(16).padStart(2, '0')).join('');
    return { adjust: { bright: 0, contrast: 0, color: '', recolor: hex } };
  }

  // Picture crop from Publisher (fractions of the picture per side) as o.crop.
  function cropOf(style) {
    const f = (k) => Math.max(0, Math.min(0.95, parseFloat(style['pub:crop-' + k]) || 0));
    const c = { l: f('left'), t: f('top'), r: f('right'), b: f('bottom') };
    return c.l || c.t || c.r || c.b ? { crop: c } : {};
  }

  function fieldHtml(p) {
    const t = p['librevenge:field-type'];
    if (t === 'text:date') return dateFieldHtml(p);
    const f = t === 'text:page-count' ? '#Seiten' : '#Seite';
    return `<span class="field" contenteditable="false" data-field="${f}">${f === '#Seite' ? '#' : '##'}</span>`;
  }

  // Joins a frame's paragraphs into o.html. Empty paragraphs at the end of a
  // frame get no line: Publisher does not count them as overflowing text,
  // and the templates often have more of them than fit.
  function finishText(t) {
    const ps = t.paras || [];
    let n = ps.length;
    while (n > 0 && ps[n - 1].empty) n--;
    t.html = ps.map((x, i) => (i >= n ? x.tail : x.html)).join('');
    delete t.paras;
    return t;
  }

  // assets: pictures already taken out of the events (main process); events
  // straight from pub2json are normalized here (see assets.js).
  // Windows metafiles (WMF/EMF clip art, common in older Publisher files)
  // cannot be shown by the browser: draw them as SVG with WMFJS/EMFJS
  // (rtf.js, MIT). Returns a data: URL, or null when that is not possible.
  function metafileToSvg(src) {
    const m = /^data:image\/(x-)?(wmf|emf);base64,(.*)$/i.exec(src || '');
    if (!m || typeof document === 'undefined') return null;
    try {
      const bin = atob(m[3]);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const dv = new DataView(bytes.buffer);
      let svg;
      if (m[2].toLowerCase() === 'wmf') {
        if (!global.WMFJS) return null;
        let w = 1000, h = 1000, inch = 1440;
        if (dv.getUint32(0, true) === 0x9AC6CDD7) { // placeable header: bounding box and units per inch
          w = Math.abs(dv.getInt16(10, true) - dv.getInt16(6, true)) || w;
          h = Math.abs(dv.getInt16(12, true) - dv.getInt16(8, true)) || h;
          inch = dv.getUint16(14, true) || inch;
        }
        const pw = Math.max(1, Math.round(w / inch * 96)), ph = Math.max(1, Math.round(h / inch * 96));
        svg = new global.WMFJS.Renderer(bytes.buffer).render({ width: pw + 'px', height: ph + 'px', xExt: w, yExt: h, mapMode: 8 });
      } else {
        if (!global.EMFJS) return null;
        // EMF header: bounds (device units) at 8..24
        const w = Math.abs(dv.getInt32(16, true) - dv.getInt32(8, true)) + 1 || 100;
        const h = Math.abs(dv.getInt32(20, true) - dv.getInt32(12, true)) + 1 || 100;
        svg = new global.EMFJS.Renderer(bytes.buffer).render({ width: w + 'px', height: h + 'px', wExt: w, hExt: h, xExt: w, yExt: h, mapMode: 8 });
      }
      if (!svg) return null;
      const W = parseFloat(svg.getAttribute('width')) || 100, H = parseFloat(svg.getAttribute('height')) || 100;
      if (!svg.getAttribute('viewBox')) svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      svg.setAttribute('preserveAspectRatio', 'none');
      svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      const xml = new XMLSerializer().serializeToString(svg);
      return 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(xml)));
    } catch (_) {
      return null;
    }
  }

  function convert(events, name, assets) {
    let pics = Object.assign({}, assets || {});
    if (global.PubAssets) {
      const n = global.PubAssets.normalizeEvents(events);
      events = n.events;
      Object.assign(pics, n.assets);
    }
    // Default tab stops: measured on a Publisher PDF (German Publisher),
    // tabs without a tab stop of their own jump to the next full centimetre
    // of the text area. The interval is not stored in the file.
    const doc = { format: 'pub-editor', version: 1, name: name || 'Dokument', pages: [], masters: [], defaultTab: 72 / 2.54, assets: pics };
    let page = null;
    let style = {};
    let text = null;
    let para = null;
    let nextId = 1;
    const id = () => 'o' + (nextId++);
    let master = false;
    const mastersByName = {};
    let table = null;
    let listCount = {};

    // Grouped shapes arrive between startLayer and endLayer: the outermost
    // layer becomes one group (nested groups are flattened).
    let layerDepth = 0;
    let layerGroup = null;
    let layerCount = 0;

    function push(obj) {
      if (!page) return;
      if (layerGroup) { obj.group = layerGroup; layerCount++; }
      page.objects.push(obj);
    }

    for (const ev of events) {
      const p = ev.p || {};
      switch (ev.e) {
        case 'startPage':
        case 'startMasterPage':
          page = { w: len(p['svg:width'], 595), h: len(p['svg:height'], 842), objects: [] };
          master = ev.e === 'startMasterPage';
          if (p['librevenge:master-page-name']) page.masterName = p['librevenge:master-page-name'];
          break;
        case 'endPage':
        case 'endMasterPage':
          if (page) {
            if (master) mastersByName[page.masterName || ('M' + Object.keys(mastersByName).length)] = page;
            else doc.pages.push(page);
          }
          page = null;
          break;
        case 'setStyle':
          style = p;
          break;
        case 'startLayer':
          if (layerDepth++ === 0) { layerGroup = 'g' + id(); layerCount = 0; }
          break;
        case 'endLayer':
          if (layerDepth > 0 && --layerDepth === 0) {
            if (layerCount < 2 && page) for (const o of page.objects) if (o.group === layerGroup) delete o.group;
            layerGroup = null;
          }
          break;
        case 'polygon':
        case 'polyline':
        case 'path': {
          // Publisher lines arrive as two-point polygons: draw them open.
          const closed = ev.e === 'polygon' ? (p['svg:points'] || []).length > 2
            : ev.e === 'path' && (p['svg:d'] || []).some((a) => a['librevenge:path-action'] === 'Z');
          const r = ev.e === 'path' ? pathFrom(p['svg:d'], false) : pathFrom(p['svg:points'], closed);
          if (style['draw:fill'] === 'bitmap' && style['draw:fill-image']) {
            const rot = parseFloat(style['librevenge:rotate'] || '0') || 0;
            const fi = style['draw:fill-image'];
            push({
              id: id(), type: 'image', x: r.bbox.x, y: r.bbox.y, w: r.bbox.w, h: r.bbox.h,
              ...(fi.startsWith('asset:') ? { asset: fi.slice(6) }
                : { src: (() => { const u = `data:${style['librevenge:mime-type'] || 'image/png'};base64,${fi}`; return metafileToSvg(u) || u; })() }),
              rot: ((rot % 360) + 360) % 360,
              ...cropOf(style),
              ...recolorOf(style),
              ...effectsOf(style, false),
            });
            break;
          }
          const fx = effectsOf(style, closed);
          const fill = style['draw:fill'] === 'solid' && closed ? (style['draw:fill-color'] || '#ffffff') : (fx.fill || 'none');
          const stroke = style['draw:stroke'] === 'none' ? 'none' : (style['svg:stroke-color'] || '#000000');
          if (fill === 'none' && stroke === 'none') break;
          push({
            id: id(), type: 'shape', x: r.bbox.x, y: r.bbox.y, w: r.bbox.w, h: r.bbox.h,
            vw: r.bbox.w, vh: r.bbox.h, d: relativePath(r.d, r.bbox.x, r.bbox.y),
            fill, stroke, strokeWidth: stroke === 'none' ? 0 : len(style['svg:stroke-width'], 0.75) || 0.75,
            opacity: style['draw:opacity'] ? parseFloat(style['draw:opacity']) / 100 : 1,
            ...(stroke !== 'none' && dashOf(style) ? { dash: dashOf(style) } : {}),
            ...(stroke !== 'none' ? lineEndsOf(style, dashOf(style)) : {}),
            ...(fx.fillFx ? { fillFx: fx.fillFx } : {}), ...(fx.shadow ? { shadow: fx.shadow } : {}),
          });
          break;
        }
        case 'rect':
        case 'ellipse': {
          const x = len(p['svg:x']), y = len(p['svg:y']), w = len(p['svg:width']), h = len(p['svg:height']);
          const d = ev.e === 'rect' ? `M0,0 L${w},0 L${w},${h} L0,${h} Z`
            : `M0,${h / 2} A${w / 2},${h / 2} 0 1 0 ${w},${h / 2} A${w / 2},${h / 2} 0 1 0 0,${h / 2} Z`;
          push({
            id: id(), type: 'shape', x, y, w, h, vw: w, vh: h, d,
            fill: style['draw:fill'] === 'solid' ? (style['draw:fill-color'] || '#ffffff') : 'none',
            stroke: style['draw:stroke'] === 'none' ? 'none' : (style['svg:stroke-color'] || '#000000'),
            strokeWidth: len(style['svg:stroke-width'], 0.75) || 0.75, opacity: 1,
            ...(dashOf(style) ? { dash: dashOf(style) } : {}),
            ...(style['draw:stroke'] !== 'none' && dashOf(style) ? lineEndsOf(style, dashOf(style)) : {}),
            ...(style['draw:stroke'] !== 'none' && compoundOf(style) ? { compound: compoundOf(style) } : {}),
            ...effectsOf(style),
          });
          break;
        }
        case 'startText':
          listCount = {};
          text = {
            id: id(), type: 'text',
            x: len(p['svg:x']), y: len(p['svg:y']), w: len(p['svg:width']), h: len(p['svg:height']),
            pad: [len(p['fo:padding-top']), len(p['fo:padding-right']), len(p['fo:padding-bottom']), len(p['fo:padding-left'])],
            valign: p['draw:textarea-vertical-align'] || 'top',
            rot: parseFloat(p['librevenge:rotate'] || '0') || 0,
            html: '',
            // Publisher hyphenates text boxes automatically unless switched off
            // (the switch is not read from the file yet), e.g. "Zah-lungseingang".
            hyphen: true,
          };
          if (p['fo:background-color']) text.fill = p['fo:background-color'];
          if (parseInt(p['fo:column-count'], 10) > 1) {
            text.cols = parseInt(p['fo:column-count'], 10);
            text.colGap = len(p['fo:column-gap'], 5.67);
          }
          if (wordArtOf(p)) {
            const wa = text.wordart = wordArtOf(p);
            if (wa.shadow) { text.shadow = { x: wa.shadowDx, y: wa.shadowDy, blur: 0, color: wa.shadow, opacity: 1 }; delete wa.shadow; delete wa.shadowDx; delete wa.shadowDy; }
          }
          break;
        case 'endText':
          if (text) push(finishText(text));
          text = null;
          break;
        // Tables become one table object; the cell text is collected like a
        // text frame per cell. Cell borders (fo:border-*) become the table's
        // line segments, cell fills (fo:background-color) the cell fill.
        case 'startTable': {
          const cols = (p['librevenge:table-columns'] || []).map((c) => len(c['style:column-width']));
          table = {
            id: id(), type: 'table', x: len(p['svg:x']), y: len(p['svg:y']),
            w: len(p['svg:width']), h: len(p['svg:height']),
            cols, rows: [], cells: [], pad: [3.6, 3.6, 3.6, 3.6],
          };
          const rot = parseFloat(p['librevenge:rotate'] || '0') || 0;
          if (rot) table.angle = ((360 - rot) % 360 + 360) % 360;
          break;
        }
        case 'openRow':
          if (table) { table.rows.push(len(p['librevenge:row-height'])); table.cells.push([]); }
          break;
        case 'openCell': {
          if (!table || !table.rows.length) break;
          const c = parseInt(p['librevenge:column'], 10) || 0;
          const r = table.rows.length - 1;
          const cs = parseInt(p['table:number-columns-spanned'], 10) || 1;
          const rs = parseInt(p['table:number-rows-spanned'], 10) || 1;
          text = { id: '', type: 'text', html: '', cellOf: { r, c, rs, cs } };
          if (p['fo:background-color']) text.cellFill = p['fo:background-color'];
          text.cellBorders = ['top', 'right', 'bottom', 'left'].map((s) => borderSeg(p['fo:border-' + s]));
          if (p['style:vertical-align'] && p['style:vertical-align'] !== 'top') text.cellValign = p['style:vertical-align'];
          break;
        }
        case 'closeCell':
          if (table && text && text.cellOf) {
            finishText(text);
            const { r, c, rs, cs } = text.cellOf;
            const cell = { html: text.html || '<p><br></p>' };
            if (rs > 1) cell.rs = rs;
            if (cs > 1) cell.cs = cs;
            if (text.cellFill) cell.fill = text.cellFill;
            if (text.cellValign) cell.valign = text.cellValign;
            table.cells[r][c] = cell;
            // cell sides -> the table's line segments (editor model: borders.h/v)
            const [top, right, bottom, left] = text.cellBorders || [];
            if (top || right || bottom || left) {
              const b = table.borders || (table.borders = { h: [], v: [] });
              const put = (lines, i, j, seg) => { if (seg) (lines[i] || (lines[i] = []))[j] = { ...seg }; };
              for (let d = 0; d < cs; d++) { put(b.h, r, c + d, top); put(b.h, r + rs, c + d, bottom); }
              for (let d = 0; d < rs; d++) { put(b.v, c, r + d, left); put(b.v, c + cs, r + d, right); }
            }
          }
          text = null;
          break;
        case 'endTable':
          if (table && table.rows.length && table.cols.length) {
            const R = table.rows.length, C = table.cols.length;
            for (let r = 0; r < R; r++) {
              const row = table.cells[r] || (table.cells[r] = []);
              for (let c = 0; c < C; c++) if (!row[c]) row[c] = { m: 1 };
              row.length = C;
            }
            // cells that no merged cell covers (broken spans) get emptied, not lost
            const cover = table.cells.map((row) => row.map(() => false));
            table.cells.forEach((row, r) => row.forEach((cell, c) => {
              if (cell.m) return;
              for (let dr = 0; dr < (cell.rs || 1); dr++) for (let dc = 0; dc < (cell.cs || 1); dc++) if (cover[r + dr]) cover[r + dr][c + dc] = true;
            }));
            table.cells.forEach((row, r) => row.forEach((cell, c) => { if (cell.m && !cover[r][c]) row[c] = { html: '<p><br></p>' }; }));
            if (table.borders) {
              const fix = (lines, n, segs) => Array.from({ length: n }, (_, i) =>
                Array.from({ length: segs }, (_, j) => (lines[i] && lines[i][j]) || null));
              table.borders = { h: fix(table.borders.h, R + 1, C), v: fix(table.borders.v, C + 1, R) };
            }
            const sw = table.cols.reduce((t, v) => t + v, 0), sh = table.rows.reduce((t, v) => t + v, 0);
            if (sw > 0) table.w = sw;
            if (sh > 0) table.h = sh;
            push(table);
          }
          table = null;
          break;
        case 'openPara': {
          if (!text) break;
          const tabs = (p['style:tab-stops'] || []).filter((t) => len(t['style:position']) > 0).map(tabToken);
          // List marker: a bullet or number, then a tab to the hanging indent.
          let marker = '';
          const key = listKey(p);
          if (key) {
            let label;
            if (key === 'u') label = p['text:bullet-char'] || '\u2022';
            else {
              const start = p['text:start-value'] !== undefined ? parseInt(p['text:start-value'], 10) : null;
              const n = start !== null && !isNaN(start) ? start : (listCount[key] || 0) + 1;
              listCount = { [key]: n };
              label = (p['style:num-prefix'] || '') + listNumber(p['style:num-format'], n) + (p['style:num-suffix'] || '');
            }
            marker = `<span class="list-marker" contenteditable="false">${esc(label)}</span><span class="tab">\t</span>`;
          } else listCount = {};
          para = { p, tabs, marker, body: '' };
          break;
        }
        case 'closePara':
          if (text && para) {
            const tabsAttr = para.tabs.length ? ` data-tabs="${para.tabs.join(' ')}"` : '';
            // Publisher sizes each line by the runs on it. The paragraph's own
            // font size sets a minimum line height in CSS (the strut), so it
            // is the smallest run size; the line height factor comes from the
            // largest run.
            const fsz = para.maxSize || para.cur;
            const minSz = para.minSize || fsz;
            const maxLine = para.maxLine || (para.curLine && para.cur ? para.curLine * para.cur : 0);
            let pst = paraStyle(para.p, maxLine, fsz) + (minSz ? `;font-size:${minSz.toFixed(1)}pt` : '');
            if (!(text.paras && text.paras.length)) pst += firstLineShift(para.p, maxLine);
            // The paragraph's own font is the strut of every line in CSS. When
            // it differs from the text's font, the two baselines do not line
            // up and each line grows (Impact in Calibri: 1.8 pt per 12-pt
            // line), so a paragraph in one font gets that font.
            const fam = para.fams && para.fams.size === 1 ? [...para.fams][0] : '';
            if (fam) pst += `;font-family:${fam}`;
            // A line break at the end of a paragraph makes an empty last line
            // in Publisher; in HTML a trailing <br> makes none, so add one.
            let body = para.body;
            // The empty line has the size of the paragraph mark (last run).
            if (/<br>(<\/span>)*$/.test(body)) body += para.cur ? `<span style="font-size:${para.cur.toFixed(1)}pt"><br></span>` : '<br>';
            // Empty paragraphs keep their line (<br>), except at the end of
            // the frame (see finishText).
            const empty = !para.marker && !/[^\s]/.test(body.replace(/<[^>]*>/g, ''));
            (text.paras || (text.paras = [])).push({ empty, html: `<p style="${pst}"${tabsAttr}>${para.marker}${empty ? '<br>' : body}</p>`,
              tail: `<p style="${pst}"${tabsAttr}></p>` });
          }
          para = null;
          break;
        case 'openSpan':
          if (para) {
            const st = spanStyle(p);
            // A symbol font: its characters become Unicode signs in a font
            // that has them.
            para.sym = SYM && SYM.isSymbolFont(p['style:font-name']) ? p['style:font-name'] : null;
            if (para.sym) st.css = st.css.replace(/font-family:'[^']*'/, 'font-family:' + SYM.convert(para.sym, '').family);
            const wa = text && text.wordart ? wordArtCss(text.wordart) : '';
            para.spanAt = para.body.length;
            para.body += `<span style="${st.css}${wa ? ';' + wa : ''}">`;
            para.spanEnd = para.body.length;
            para.cur = st.size;
            para.curLine = fontLine(p['style:font-name'] || 'calibri');
            para.curFam = (st.css.match(/font-family:([^;]+)/) || [])[1] || '';
          }
          break;
        case 'closeSpan':
          if (!para) break;
          // A run without content (often the paragraph mark's own size)
          // must not set the height of the line in the browser: Publisher
          // ignores it unless the paragraph is empty, and an empty paragraph
          // takes the size from para.cur.
          if (para.spanEnd === para.body.length) para.body = para.body.slice(0, para.spanAt);
          else para.body += '</span>';
          para.sym = null;
          break;
        case 'text':
          if (para) {
            // Publisher shows merge fields as «Name»: turn them into fields.
            para.body += esc(para.sym ? SYM.convert(para.sym, ev.t || '').text : ev.t || '').replace(/«([^«»<>]{1,60})»/g,
              (_m, f) => `<span class="field" contenteditable="false" data-field="${f.replace(/"/g, '&quot;')}">«${f}»</span>`);
            if (para.cur && ev.t) {
              (para.fams || (para.fams = new Set())).add(para.curFam || '');
              para.maxSize = Math.max(para.maxSize || 0, para.cur);
              para.minSize = Math.min(para.minSize || Infinity, para.cur);
              para.maxLine = Math.max(para.maxLine || 0, para.cur * (para.curLine || 1.22));
            }
          }
          break;
        case 'tab':
          if (para) para.body += '<span class="tab">\t</span>';
          break;
        case 'br':
          if (para) para.body += '<br>';
          break;
        case 'field':
          if (para) {
            para.body += fieldHtml(p);
            if (para.cur) {
              para.maxSize = Math.max(para.maxSize || 0, para.cur);
              para.minSize = Math.min(para.minSize || Infinity, para.cur);
              para.maxLine = Math.max(para.maxLine || 0, para.cur * (para.curLine || 1.22));
            }
          }
          break;
        default:
          break;
      }
    }
    if (!doc.pages.length) doc.pages.push({ w: 595.3, h: 841.9, objects: [] });
    // Master pages: the one the first page uses becomes master A (doc.master),
    // further masters in use become B, C … in doc.masters (page.master = id).
    const names = Object.keys(mastersByName);
    if (names.length) {
      const mainName = (doc.pages.find((pg) => pg.masterName && mastersByName[pg.masterName]) || {}).masterName || names[0];
      const main = mastersByName[mainName];
      doc.master = { w: main.w, h: main.h, objects: main.objects };
      const extra = new Map();
      for (const pg of doc.pages) {
        const m = pg.masterName ? mastersByName[pg.masterName] : null;
        if (!m) pg.noMaster = true;
        else if (m !== main) {
          if (!extra.has(m) && extra.size < 25) {
            const mid = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[extra.size + 1];
            extra.set(m, mid);
            doc.masters.push({ id: mid, w: m.w, h: m.h, objects: m.objects });
          }
          if (extra.has(m)) pg.master = extra.get(m);
          else {
            pg.objects = m.objects.map((o) => ({ ...JSON.parse(JSON.stringify(o)), id: id() })).concat(pg.objects);
            pg.noMaster = true;
          }
        }
      }
    }
    for (const pg of doc.pages) delete pg.masterName;
    return doc;
  }

  global.PubImporter = { convert, len, metafileToSvg };
})(typeof window !== 'undefined' ? window : globalThis);
