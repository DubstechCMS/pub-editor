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

  function esc(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // Publisher line spacing ("sp"). The values libmspub reports are smaller
  // than what Publisher renders; this mapping is a rough fit to the
  // measurements in docs/import-changes.md.
  function lineHeight(v) {
    if (!v) return null;
    const s = String(v);
    if (s.endsWith('%')) {
      const p = parseFloat(s) / 100;
      const f = p <= 1 ? 0.95 + 0.3 * p : 1.22 * p;
      return f.toFixed(3);
    }
    return len(s).toFixed(2) + 'pt';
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
    if (p['fo:font-weight'] === 'bold') css.push('font-weight:bold');
    if (p['fo:font-style'] === 'italic') css.push('font-style:italic');
    if (p['fo:color']) css.push(`color:${p['fo:color']}`);
    if (p['style:text-underline-type'] && p['style:text-underline-type'] !== 'none') css.push('text-decoration:underline');
    if (p['style:text-line-through-type'] && p['style:text-line-through-type'] !== 'none') css.push('text-decoration:line-through');
    if (p['fo:text-transform']) css.push(`text-transform:${p['fo:text-transform']}`);
    if (p['fo:background-color']) css.push(`background-color:${p['fo:background-color']}`);
    const pos = p['style:text-position'];
    if (pos) {
      const parts = pos.split(/\s+/);
      // Shift with position:relative so raised text does not grow the line.
      const small = size ? `font-size:${(size * 0.67).toFixed(1)}pt` : 'font-size:0.67em';
      if (parts[0] === 'super' || parseFloat(parts[0]) > 0) css.push(`position:relative;top:-0.5em;${small}`);
      else if (parts[0] === 'sub' || parseFloat(parts[0]) < 0) css.push(`position:relative;top:0.25em;${small}`);
    }
    return { css: css.join(';'), size: pos && size ? size * 0.67 : size };
  }

  function paraStyle(p) {
    const css = [];
    const align = p['fo:text-align'];
    if (align) css.push(`text-align:${align === 'end' ? 'right' : align === 'start' ? 'left' : align}`);
    const lh = lineHeight(p['fo:line-height']);
    if (lh) css.push(`line-height:${lh}`);
    for (const k of ['margin-top', 'margin-bottom', 'margin-left', 'margin-right', 'text-indent']) {
      if (p['fo:' + k]) css.push(`${k}:${len(p['fo:' + k]).toFixed(2)}pt`);
    }
    return css.join(';');
  }

  function convert(events, name) {
    const doc = { format: 'pub-editor', version: 1, name: name || 'Dokument', pages: [], masters: [] };
    let page = null;
    let style = {};
    let text = null;
    let para = null;
    let nextId = 1;
    const id = () => 'o' + (nextId++);
    let master = false;

    function push(obj) {
      if (page) page.objects.push(obj);
    }

    for (const ev of events) {
      const p = ev.p || {};
      switch (ev.e) {
        case 'startPage':
        case 'startMasterPage':
          page = { w: len(p['svg:width'], 595), h: len(p['svg:height'], 842), objects: [] };
          master = ev.e === 'startMasterPage';
          break;
        case 'endPage':
        case 'endMasterPage':
          if (page) (master ? doc.masters : doc.pages).push(page);
          page = null;
          break;
        case 'setStyle':
          style = p;
          break;
        case 'polygon':
        case 'polyline':
        case 'path': {
          const closed = ev.e === 'polygon';
          const r = ev.e === 'path' ? pathFrom(p['svg:d'], false) : pathFrom(p['svg:points'], closed);
          if (style['draw:fill'] === 'bitmap' && style['draw:fill-image']) {
            const rot = parseFloat(style['librevenge:rotate'] || '0') || 0;
            push({
              id: id(), type: 'image', x: r.bbox.x, y: r.bbox.y, w: r.bbox.w, h: r.bbox.h,
              src: `data:${style['librevenge:mime-type'] || 'image/png'};base64,${style['draw:fill-image']}`,
              rot: ((360 - rot) % 360),
            });
            break;
          }
          const fill = style['draw:fill'] === 'solid' && closed ? (style['draw:fill-color'] || '#ffffff') : 'none';
          const stroke = style['draw:stroke'] === 'none' ? 'none' : (style['svg:stroke-color'] || '#000000');
          if (fill === 'none' && stroke === 'none') break;
          push({
            id: id(), type: 'shape', x: r.bbox.x, y: r.bbox.y, w: r.bbox.w, h: r.bbox.h,
            vw: r.bbox.w, vh: r.bbox.h, d: relativePath(r.d, r.bbox.x, r.bbox.y),
            fill, stroke, strokeWidth: stroke === 'none' ? 0 : len(style['svg:stroke-width'], 0.75) || 0.75,
            opacity: style['draw:opacity'] ? parseFloat(style['draw:opacity']) / 100 : 1,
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
          });
          break;
        }
        case 'startText':
          text = {
            id: id(), type: 'text',
            x: len(p['svg:x']), y: len(p['svg:y']), w: len(p['svg:width']), h: len(p['svg:height']),
            pad: [len(p['fo:padding-top']), len(p['fo:padding-right']), len(p['fo:padding-bottom']), len(p['fo:padding-left'])],
            valign: p['draw:textarea-vertical-align'] || 'top',
            rot: parseFloat(p['librevenge:rotate'] || '0') || 0,
            html: '',
          };
          if (p['fo:background-color']) text.fill = p['fo:background-color'];
          break;
        case 'endText':
          if (text) push(text);
          text = null;
          break;
        case 'openPara': {
          if (!text) break;
          const tabs = (p['style:tab-stops'] || []).map((t) => len(t['style:position'])).filter((v) => v > 0);
          para = { style: paraStyle(p), tabs, body: '' };
          break;
        }
        case 'closePara':
          if (text && para) {
            const tabsAttr = para.tabs.length ? ` data-tabs="${para.tabs.map((t) => t.toFixed(1)).join(' ')}"` : '';
            // The paragraph's own font size sets the minimum line height.
            const fsz = para.maxSize || para.cur;
            const pst = para.style + (fsz ? `;font-size:${fsz.toFixed(1)}pt` : '');
            text.html += `<p style="${pst}"${tabsAttr}>${para.body || '<br>'}</p>`;
          }
          para = null;
          break;
        case 'openSpan':
          if (para) {
            const st = spanStyle(p);
            para.body += `<span style="${st.css}">`;
            para.cur = st.size;
          }
          break;
        case 'closeSpan':
          if (para) para.body += '</span>';
          break;
        case 'text':
          if (para) {
            // Publisher shows merge fields as «Name»: turn them into fields.
            para.body += esc(ev.t || '').replace(/«([^«»<>]{1,60})»/g,
              (_m, f) => `<span class="field" contenteditable="false" data-field="${f.replace(/"/g, '&quot;')}">«${f}»</span>`);
            if (para.cur && ev.t) para.maxSize = Math.max(para.maxSize || 0, para.cur);
          }
          break;
        case 'tab':
          if (para) para.body += '<span class="tab">\t</span>';
          break;
        case 'br':
          if (para) para.body += '<br>';
          break;
        case 'field':
          if (para) para.body += '<span class="field">#</span>';
          break;
        default:
          break;
      }
    }
    if (!doc.pages.length) doc.pages.push({ w: 595.3, h: 841.9, objects: [] });
    return doc;
  }

  global.PubImporter = { convert, len };
})(typeof window !== 'undefined' ? window : globalThis);
