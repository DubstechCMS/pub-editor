// Built-in templates for File > New. All sizes are given in millimetres.
(function (global) {
  'use strict';

  const mm = (v) => v / 25.4 * 72;
  let n = 0;
  const id = () => 't' + (++n);

  function span(text, size, opts = {}) {
    const css = [`font-family:'${opts.font || 'Calibri'}'`, `font-size:${size}pt`, `color:${opts.color || '#000000'}`];
    if (opts.bold) css.push('font-weight:bold');
    if (opts.italic) css.push('font-style:italic');
    return `<span style="${css.join(';')}">${text}</span>`;
  }

  function para(content, align = 'left', extra = '') {
    return `<p style="text-align:${align};${extra}">${content}</p>`;
  }

  function field(name) {
    return `<span class="field" contenteditable="false" data-field="${name}">«${name}»</span>`;
  }

  function text(x, y, w, h, html, opts = {}) {
    return Object.assign({ id: id(), type: 'text', x: mm(x), y: mm(y), w: mm(w), h: mm(h), pad: [2, 2, 2, 2], valign: opts.valign || 'top', html }, opts.fill ? { fill: opts.fill } : {});
  }

  function rect(x, y, w, h, fill, stroke, sw = 1, extra = {}) {
    const W = mm(w), H = mm(h);
    return Object.assign({ id: id(), type: 'shape', x: mm(x), y: mm(y), w: W, h: H, vw: W, vh: H, d: `M0,0 L${W},0 L${W},${H} L0,${H} Z`, fill: fill || 'none', stroke: stroke || 'none', strokeWidth: stroke ? sw : 0 }, extra);
  }

  function line(x1, y1, x2, y2, stroke = '#000000', sw = 0.75, extra = {}) {
    const x = Math.min(x1, x2), y = Math.min(y1, y2);
    const W = Math.max(mm(Math.abs(x2 - x1)), 0.5), H = Math.max(mm(Math.abs(y2 - y1)), 0.5);
    return Object.assign({ id: id(), type: 'shape', x: mm(x), y: mm(y), w: W, h: H, vw: W, vh: H, d: `M${mm(x1 - x)},${mm(y1 - y)} L${mm(x2 - x)},${mm(y2 - y)}`, fill: 'none', stroke, strokeWidth: sw }, extra);
  }

  function star(cx, cy, r, fill) {
    const W = mm(r * 2), H = mm(r * 2);
    let d = '';
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5, k = i % 2 ? 0.4 : 1;
      d += `${i ? 'L' : 'M'}${(W / 2 + Math.cos(a) * k * W / 2).toFixed(2)},${(H / 2 + Math.sin(a) * k * H / 2).toFixed(2)} `;
    }
    return { id: id(), type: 'shape', x: mm(cx - r), y: mm(cy - r), w: W, h: H, vw: W, vh: H, d: d + 'Z', fill, stroke: 'none', strokeWidth: 0 };
  }

  function doc(wmm, hmm, objects, extra = {}) {
    return Object.assign({ format: 'pub-editor', version: 1, pages: [{ w: mm(wmm), h: mm(hmm), objects }], masters: [], assets: {} }, extra);
  }

  const accent = '#2d4a6b', pink = '#d75ed6', blue = '#85b2e6';

  const templates = {
    'blank-a4': { name: 'Leere Seite A4', size: 'A4 hoch', make: () => doc(210, 297, []) },
    'blank-a4-land': { name: 'Leere Seite A4 quer', size: 'A4 quer', make: () => doc(297, 210, []) },
    flyer: {
      name: 'Flyer A5', size: 'A5 hoch',
      make: () => doc(148, 210, [
        rect(0, 0, 148, 58, accent),
        rect(0, 58, 148, 3, pink),
        text(12, 14, 124, 22, para(span('Ihre Veranstaltung', 30, { bold: true, color: '#ffffff' }), 'left')),
        text(12, 36, 124, 14, para(span('Samstag, 1. Januar · 15:00 Uhr', 14, { color: '#dce6f1' }))),
        rect(12, 72, 124, 62, '#e9eef5', '#b9c7d8', 0.75),
        text(12, 98, 124, 10, para(span('Bild hier einfügen (Einfügen → Bild)', 10, { color: '#7a8ca3', italic: true }), 'center')),
        text(12, 142, 124, 40, para(span('Beschreiben Sie hier, was die Gäste erwartet. Doppelklicken Sie in ein Textfeld, um den Text zu ändern.', 12)) + para(span('<br>', 12)) + para(span('Eintritt frei · Anmeldung erwünscht', 12, { bold: true }))),
        rect(0, 192, 148, 18, blue),
        text(12, 195, 124, 12, para(span('Ort · Straße 1 · 12345 Stadt · www.beispiel.de', 10, { color: '#1f3550' }), 'center'), { valign: 'middle' }),
      ]),
    },
    certificate: {
      name: 'Urkunde', size: 'A4 quer',
      make: () => doc(297, 210, [
        rect(8, 8, 281, 194, 'none', accent, 4),
        rect(13, 13, 271, 184, 'none', pink, 1.5),
        star(40, 40, 12, '#f2c14e'), star(257, 40, 12, '#f2c14e'),
        star(40, 170, 9, blue), star(257, 170, 9, blue),
        text(40, 34, 217, 30, para(span('URKUNDE', 54, { font: 'Cambria', bold: true, color: accent }), 'center')),
        text(40, 68, 217, 12, para(span('für besondere Leistungen', 16, { color: '#555555' }), 'center')),
        text(60, 95, 177, 16, para(span(field('Name'), 28, { font: 'Cambria', italic: true }), 'center')),
        line(60, 113, 237, 113, '#555555', 0.75),
        text(50, 120, 197, 24, para(span('hat erfolgreich teilgenommen und erhält diese Urkunde.', 14), 'center')),
        line(45, 175, 115, 175, '#555555', 0.75),
        line(182, 175, 252, 175, '#555555', 0.75),
        text(45, 177, 70, 8, para(span('Ort, Datum', 10, { color: '#555555' }), 'center')),
        text(182, 177, 70, 8, para(span('Unterschrift', 10, { color: '#555555' }), 'center')),
      ]),
    },
    ticket: {
      name: 'Eintrittskarte', size: '210 × 74 mm',
      make: () => doc(210, 74, [
        rect(0, 0, 210, 74, '#1f2a44'),
        rect(0, 0, 52, 74, '#2d4a6b'),
        line(52, 0, 52, 74, '#ffffff', 1, { dash: 'dash' }),
        text(4, 8, 44, 10, para(span('Eintrittskarte', 11, { bold: true, color: '#ffffff' }), 'center')),
        text(4, 28, 44, 12, para(span('Nr. ' + field('Nummer'), 14, { bold: true, color: '#f2c14e' }), 'center')),
        text(4, 56, 44, 10, para(span('Abschnitt', 9, { color: '#c8d3e3' }), 'center')),
        text(60, 8, 140, 18, para(span('Name der Veranstaltung', 24, { bold: true, color: '#ffffff' }))),
        text(60, 28, 140, 10, para(span('Sa., 1. Januar · Einlass 14:30 · Beginn 15:00', 12, { color: '#c8d3e3' }))),
        text(60, 42, 140, 10, para(span('Veranstaltungsort, Straße 1, 12345 Stadt', 11, { color: '#c8d3e3' }))),
        text(60, 58, 70, 10, para(span('Nr. ' + field('Nummer'), 12, { bold: true, color: '#f2c14e' }))),
        text(160, 56, 44, 14, para(span('5 €', 22, { bold: true, color: '#ffffff' }), 'right')),
      ]),
    },
    card: {
      name: 'Visitenkarte', size: '85 × 55 mm',
      make: () => doc(85, 55, [
        rect(0, 0, 6, 55, accent),
        rect(6, 0, 2, 55, pink),
        text(13, 9, 68, 10, para(span('Vorname Nachname', 14, { bold: true, color: accent }))),
        text(13, 19, 68, 7, para(span('Funktion · Firma', 9, { color: '#555555' }))),
        line(13, 29, 79, 29, '#b9c7d8', 0.5),
        text(13, 32, 68, 20, para(span('Telefon 0123 456789', 8)) + para(span('mail@beispiel.de', 8)) + para(span('www.beispiel.de', 8)) + para(span('Straße 1 · 12345 Stadt', 8))),
      ]),
    },
    letter: {
      name: 'Brief (DIN 5008)', size: 'A4 hoch',
      make: () => doc(210, 297, [
        text(125, 15, 65, 24, para(span('Firma', 14, { bold: true, color: accent }), 'right') + para(span('Straße 1 · 12345 Stadt', 9, { color: '#555555' }), 'right') + para(span('Tel. 0123 456789', 9, { color: '#555555' }), 'right')),
        text(20, 45, 85, 5, para(span('Firma · Straße 1 · 12345 Stadt', 7, { color: '#555555' }))),
        text(20, 51, 85, 35, para(span(field('Name'), 11)) + para(span(field('Straße'), 11)) + para(span(field('PLZ') + ' ' + field('Ort'), 11))),
        text(125, 98, 65, 6, para(span('Stadt, 1. Januar', 11), 'right')),
        text(25, 105, 165, 8, para(span('Betreff', 11, { bold: true }))),
        text(25, 118, 165, 140, para(span('Sehr geehrte Damen und Herren,', 11)) + para(span('<br>', 11)) + para(span('hier steht Ihr Text.', 11)) + para(span('<br>', 11)) + para(span('Mit freundlichen Grüßen', 11))),
        line(25, 280, 190, 280, '#b9c7d8', 0.5),
        text(25, 282, 165, 8, para(span('Bank · IBAN DE00 0000 0000 0000 0000 00 · BIC XXXXXXXX', 7, { color: '#777777' }), 'center')),
      ]),
    },
  };

  global.PubTemplates = templates;
})(typeof window !== 'undefined' ? window : globalThis);
