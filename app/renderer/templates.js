// Built-in templates for File > New. All sizes are given in millimetres.
// Every template is our own design: colours come from the document's colour
// scheme (Standard), contact details are company-information fields (@Firma …)
// so they fill in from "Unternehmensinformationen".
(function (global) {
  'use strict';

  const mm = (v) => v / 25.4 * 72;
  let n = 0;
  const id = () => 't' + (++n);

  // Standard colour scheme (same as the editor's default scheme).
  const SCHEME = ['#2d4a6b', '#85b2e6', '#d75ed6', '#262626', '#f2f2f2'];
  const [accent, blue, pink, dark, light] = SCHEME;
  const gold = '#f2c14e', grey = '#595959';
  const HEAD = 'Cambria', BODY = 'Calibri';

  function span(text, size, opts = {}) {
    const css = [`font-family:'${opts.font || BODY}'`, `font-size:${size}pt`, `color:${opts.color || '#000000'}`];
    if (opts.bold) css.push('font-weight:bold');
    if (opts.italic) css.push('font-style:italic');
    if (opts.spacing) css.push(`letter-spacing:${opts.spacing}pt`);
    return `<span style="${css.join(';')}">${text}</span>`;
  }

  function para(content, align = 'left', extra = '') {
    return `<p style="text-align:${align};${extra}">${content}</p>`;
  }

  const empty = (size = 11) => para(span('<br>', size));

  function field(name) {
    return `<span class="field" contenteditable="false" data-field="${name}">«${name}»</span>`;
  }

  // Company information field (filled from Seitenentwurf > Unternehmensinformationen).
  function company(key) {
    return `<span class="field" contenteditable="false" data-field="@${key}">«${key}»</span>`;
  }

  function pageNo() {
    return '<span class="field" contenteditable="false" data-field="#Seite">#</span>';
  }

  function text(x, y, w, h, html, opts = {}) {
    const o = { id: opts.id || id(), type: 'text', x: mm(x), y: mm(y), w: mm(w), h: mm(h), pad: opts.pad || [2, 2, 2, 2], valign: opts.valign || 'top', html };
    if (opts.fill) o.fill = opts.fill;
    if (opts.rot) o.rot = opts.rot;
    if (opts.next) o.next = opts.next;
    if (opts.columns) o.columns = opts.columns;
    return o;
  }

  function rect(x, y, w, h, fill, stroke, sw = 1, extra = {}) {
    const W = mm(w), H = mm(h);
    return Object.assign({ id: id(), type: 'shape', x: mm(x), y: mm(y), w: W, h: H, vw: W, vh: H, d: `M0,0 L${W},0 L${W},${H} L0,${H} Z`, fill: fill || 'none', stroke: stroke || 'none', strokeWidth: stroke ? sw : 0 }, extra);
  }

  function ellipse(x, y, w, h, fill, stroke, sw = 1) {
    const W = mm(w), H = mm(h);
    return { id: id(), type: 'shape', x: mm(x), y: mm(y), w: W, h: H, vw: W, vh: H, d: `M0,${H / 2} A${W / 2},${H / 2} 0 1 0 ${W},${H / 2} A${W / 2},${H / 2} 0 1 0 0,${H / 2} Z`, fill: fill || 'none', stroke: stroke || 'none', strokeWidth: stroke ? sw : 0 };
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

  // Decorative frame (BorderArt of the editor) on an empty rectangle.
  function artFrame(x, y, w, h, name, width, color) {
    return rect(x, y, w, h, 'none', color, 1, { borderArt: { name, width, color } });
  }

  // Simple table: rows of cell texts; opts.head colours the first row.
  function table(x, y, colsMm, rowH, rows, opts = {}) {
    const fs = opts.size || 10;
    const cells = rows.map((r, ri) => r.map((t, ci) => {
      const head = opts.head && ri === 0;
      const align = (opts.align && opts.align[ci]) || 'left';
      const c = { html: para(span(t || '<br>', fs, { bold: head, color: head ? '#ffffff' : dark }), align), valign: 'middle' };
      if (head) c.fill = accent;
      else if (opts.zebra && ri % 2 === 0) c.fill = light;
      return c;
    }));
    const R = rows.length, C = colsMm.length, ln = { c: '#bfbfbf', w: 0.5 };
    const borders = {
      h: Array.from({ length: R + 1 }, () => Array.from({ length: C }, () => ({ ...ln }))),
      v: Array.from({ length: C + 1 }, () => Array.from({ length: R }, () => (opts.noVertical ? null : { ...ln }))),
    };
    const cols = colsMm.map(mm), rowsPt = Array(R).fill(mm(rowH));
    return { id: id(), type: 'table', x: mm(x), y: mm(y), w: cols.reduce((a, b) => a + b, 0), h: rowsPt.reduce((a, b) => a + b, 0), cols, rows: rowsPt, cells, borders, pad: [2, 4, 2, 4] };
  }

  function page(wmm, hmm, objects, extra = {}) {
    return Object.assign({ w: mm(wmm), h: mm(hmm), objects }, extra);
  }

  function doc(wmm, hmm, objects, extra = {}) {
    return multi([page(wmm, hmm, objects)], extra);
  }

  function multi(pages, extra = {}) {
    return Object.assign({ format: 'pub-editor', version: 1, pages, masters: [], assets: {}, scheme: { colors: 'Standard', c: SCHEME.slice() } }, extra);
  }

  const filler = 'Hier steht Ihr Text. Klicken Sie doppelt in das Textfeld und schreiben Sie los – Schrift, Größe und Farbe ändern Sie oben im Menüband.';
  const article = [
    'Liebe Mitglieder, ein ereignisreiches Halbjahr liegt hinter uns. In dieser Ausgabe blicken wir zurück auf das Sommerfest, stellen neue Gesichter im Vorstand vor und geben einen Ausblick auf die Termine bis zum Jahresende.',
    'Das Sommerfest war mit über zweihundert Gästen gut besucht. Ein großer Dank gilt allen Helferinnen und Helfern, die beim Aufbau, am Grill und an der Kuchentheke mit angepackt haben. Der Erlös kommt in diesem Jahr der Jugendarbeit zugute.',
    'Neu im Vorstand: Bei der Mitgliederversammlung wurden zwei Ämter neu besetzt. Beide stellen sich auf der nächsten Seite kurz vor und freuen sich über Anregungen aus dem Verein.',
    'Termine: Der Herbstputz findet am ersten Samstag im Oktober statt, die Weihnachtsfeier am zweiten Adventswochenende. Anmeldungen nimmt die Geschäftsstelle ab sofort entgegen.',
    'Dieser Text läuft automatisch von Spalte zu Spalte weiter. Wenn Sie hier mehr schreiben, wandert der Rest in das nächste verknüpfte Textfeld.',
  ];

  const templates = {
    'blank-a4': { cat: 'Leer', name: 'Leere Seite A4', size: 'A4 hoch', make: () => doc(210, 297, []) },
    'blank-a4-land': { cat: 'Leer', name: 'Leere Seite A4 quer', size: 'A4 quer', make: () => doc(297, 210, []) },
    'blank-a5': { cat: 'Leer', name: 'Leere Seite A5', size: 'A5 hoch', make: () => doc(148, 210, []) },

    flyer: {
      cat: 'Flyer und Plakate', name: 'Flyer A5', size: 'A5 hoch',
      make: () => doc(148, 210, [
        rect(0, 0, 148, 58, accent),
        rect(0, 58, 148, 3, pink),
        text(12, 14, 124, 22, para(span('Ihre Veranstaltung', 30, { bold: true, color: '#ffffff', font: HEAD }), 'left')),
        text(12, 36, 124, 14, para(span('Samstag, 1. Januar · 15:00 Uhr', 14, { color: '#dce6f1' }))),
        rect(12, 72, 124, 62, light, '#b9c7d8', 0.75),
        text(12, 98, 124, 10, para(span('Bild hier einfügen (Einfügen → Bild)', 10, { color: '#7a8ca3', italic: true }), 'center')),
        text(12, 142, 124, 40, para(span('Beschreiben Sie hier, was die Gäste erwartet. Doppelklicken Sie in ein Textfeld, um den Text zu ändern.', 12)) + empty(12) + para(span('Eintritt frei · Anmeldung erwünscht', 12, { bold: true }))),
        rect(0, 192, 148, 18, blue),
        text(12, 195, 124, 12, para(span(company('Firma') + ' · ' + company('Web'), 10, { color: '#1f3550' }), 'center'), { valign: 'middle' }),
      ]),
    },
    'flyer-a4': {
      cat: 'Flyer und Plakate', name: 'Flyer A4', size: 'A4 hoch',
      make: () => doc(210, 297, [
        rect(0, 0, 210, 297, light),
        rect(0, 0, 70, 297, accent),
        rect(70, 0, 3, 297, pink),
        text(10, 20, 52, 60, para(span('Neu', 40, { bold: true, color: gold, font: HEAD })) + para(span('in Ihrer Stadt', 16, { color: '#ffffff' }))),
        text(10, 200, 52, 80, para(span(company('Firma'), 12, { bold: true, color: '#ffffff' })) + para(span(company('Adresse'), 10, { color: '#dce6f1' })) + empty(10) + para(span(company('Telefon'), 10, { color: '#dce6f1' })) + para(span(company('Web'), 10, { color: '#dce6f1' })), { valign: 'bottom' }),
        text(85, 22, 112, 30, para(span('Große Überschrift', 34, { bold: true, color: accent, font: HEAD }))),
        text(85, 54, 112, 12, para(span('Eine Unterzeile, die neugierig macht', 15, { color: grey, italic: true }))),
        rect(85, 74, 112, 80, '#ffffff', '#b9c7d8', 0.75),
        text(85, 109, 112, 10, para(span('Bild hier einfügen', 10, { color: '#7a8ca3', italic: true }), 'center')),
        text(85, 164, 112, 70, para(span(filler, 12)) + empty(12) + para(span('✔ Erster Vorteil', 12, { color: accent, bold: true })) + para(span('✔ Zweiter Vorteil', 12, { color: accent, bold: true })) + para(span('✔ Dritter Vorteil', 12, { color: accent, bold: true }))),
        rect(85, 248, 112, 26, pink),
        text(85, 248, 112, 26, para(span('Jetzt informieren!', 20, { bold: true, color: '#ffffff' }), 'center'), { valign: 'middle' }),
      ]),
    },
    poster: {
      cat: 'Flyer und Plakate', name: 'Plakat A3', size: 'A3 hoch',
      make: () => doc(297, 420, [
        rect(0, 0, 297, 420, accent),
        ellipse(150, -60, 220, 220, blue),
        ellipse(-50, 300, 160, 160, pink),
        text(20, 40, 257, 30, para(span('SOMMER', 20, { color: gold, bold: true, spacing: 8 }))),
        text(20, 70, 257, 110, para(span('Fest', 120, { bold: true, color: '#ffffff', font: HEAD }))),
        text(20, 190, 257, 30, para(span('Samstag, 12. Juli · ab 14 Uhr', 30, { color: '#ffffff' }))),
        line(20, 228, 120, 228, gold, 3),
        text(20, 240, 257, 80, para(span('Musik · Spiele für Kinder · Kaffee und Kuchen · Grillstand · Tombola', 22, { color: '#dce6f1' }))),
        text(110, 360, 167, 40, para(span(company('Firma'), 18, { bold: true, color: '#ffffff' }), 'right') + para(span(company('Adresse'), 13, { color: '#dce6f1' }), 'right'), { valign: 'bottom' }),
      ]),
    },
    banner: {
      cat: 'Flyer und Plakate', name: 'Banner', size: '100 × 30 cm',
      make: () => doc(1000, 300, [
        rect(0, 0, 1000, 300, accent),
        rect(0, 240, 1000, 60, pink),
        star(110, 120, 70, gold),
        text(220, 40, 740, 170, para(span('Herzlich willkommen', 150, { bold: true, color: '#ffffff', font: HEAD })), { valign: 'middle' }),
        text(220, 246, 740, 48, para(span(company('Firma') + ' · ' + company('Web'), 60, { color: '#ffffff' })), { valign: 'middle' }),
      ]),
    },
    notice: {
      cat: 'Flyer und Plakate', name: 'Aushang / Hinweisschild', size: 'A4 hoch',
      make: () => doc(210, 297, [
        rect(10, 10, 190, 277, 'none', accent, 3),
        rect(10, 10, 190, 60, accent),
        text(15, 18, 180, 44, para(span('HINWEIS', 60, { bold: true, color: '#ffffff', spacing: 6 }), 'center'), { valign: 'middle' }),
        text(25, 90, 160, 120, para(span('Wegen Renovierung bleibt der Raum vom 1. bis 14. März geschlossen.', 32, { bold: true, color: dark }), 'center'), { valign: 'middle' }),
        line(50, 225, 160, 225, pink, 2),
        text(25, 232, 160, 30, para(span('Vielen Dank für Ihr Verständnis!', 18, { color: grey, italic: true }), 'center')),
        text(25, 262, 160, 18, para(span(company('Firma') + ' · ' + company('Telefon'), 11, { color: grey }), 'center')),
      ]),
    },

    certificate: {
      cat: 'Urkunden', name: 'Urkunde', size: 'A4 quer',
      make: () => doc(297, 210, [
        artFrame(8, 8, 281, 194, 'sterne', 18, accent),
        rect(22, 22, 253, 166, 'none', pink, 1),
        text(40, 34, 217, 30, para(span('URKUNDE', 54, { font: HEAD, bold: true, color: accent }), 'center')),
        text(40, 68, 217, 12, para(span('für besondere Leistungen', 16, { color: grey }), 'center')),
        text(60, 95, 177, 16, para(span(field('Name'), 28, { font: HEAD, italic: true }), 'center')),
        line(60, 113, 237, 113, grey, 0.75),
        text(50, 120, 197, 24, para(span('hat erfolgreich teilgenommen und erhält diese Urkunde.', 14), 'center')),
        line(45, 170, 115, 170, grey, 0.75),
        line(182, 170, 252, 170, grey, 0.75),
        text(45, 172, 70, 8, para(span('Ort, Datum', 10, { color: grey }), 'center')),
        text(182, 172, 70, 8, para(span(company('Firma'), 10, { color: grey }), 'center')),
      ]),
    },
    honor: {
      cat: 'Urkunden', name: 'Ehrenurkunde', size: 'A4 hoch',
      make: () => doc(210, 297, [
        artFrame(10, 10, 190, 277, 'ranken', 22, '#9a7d0a'),
        star(105, 52, 14, gold),
        text(25, 72, 160, 24, para(span('Ehrenurkunde', 40, { font: HEAD, bold: true, color: '#7a5c00' }), 'center')),
        text(25, 104, 160, 10, para(span('verliehen an', 14, { color: grey, italic: true }), 'center')),
        text(25, 120, 160, 18, para(span(field('Name'), 30, { font: HEAD, italic: true, color: dark }), 'center')),
        line(45, 140, 165, 140, '#9a7d0a', 0.75),
        text(30, 150, 150, 50, para(span('in Anerkennung und Dankbarkeit für langjährige, treue Mitgliedschaft und großen Einsatz für die Gemeinschaft.', 14, { color: dark }), 'center')),
        line(40, 245, 95, 245, grey, 0.75), line(115, 245, 170, 245, grey, 0.75),
        text(40, 247, 55, 8, para(span('Ort, Datum', 10, { color: grey }), 'center')),
        text(115, 247, 55, 8, para(span('Vorsitz', 10, { color: grey }), 'center')),
        text(25, 262, 160, 8, para(span(company('Firma'), 11, { color: '#7a5c00', bold: true }), 'center')),
      ]),
    },
    voucher: {
      cat: 'Urkunden', name: 'Gutschein', size: '210 × 99 mm',
      make: () => doc(210, 99, [
        rect(0, 0, 210, 99, light),
        rect(0, 0, 60, 99, pink),
        star(30, 34, 16, '#ffffff'),
        text(4, 60, 52, 30, para(span('Wert', 11, { color: '#ffffff' }), 'center') + para(span('25 €', 28, { bold: true, color: '#ffffff' }), 'center')),
        text(70, 10, 130, 22, para(span('Gutschein', 38, { bold: true, color: accent, font: HEAD }))),
        text(70, 36, 130, 10, para(span('für ' + field('Name'), 14, { color: dark }))),
        line(70, 50, 200, 50, '#b9c7d8', 0.5),
        text(70, 54, 130, 22, para(span('einzulösen bei ' + company('Firma') + ', ' + company('Adresse'), 10, { color: grey }))),
        text(70, 80, 70, 10, para(span('Gültig bis: __________', 10, { color: grey }))),
        text(145, 80, 55, 10, para(span('Nr. ' + field('Nummer'), 10, { color: grey, bold: true }), 'right')),
      ]),
    },

    card: {
      cat: 'Karten', name: 'Visitenkarte', size: '85 × 55 mm · 10 pro A4',
      make: () => doc(85, 55, [
        rect(0, 0, 6, 55, accent),
        rect(6, 0, 2, 55, pink),
        text(13, 8, 68, 10, para(span(company('Ansprechpartner'), 14, { bold: true, color: accent }))),
        text(13, 18, 68, 7, para(span(company('Position') + ' · ' + company('Firma'), 8.5, { color: grey }))),
        line(13, 28, 79, 28, '#b9c7d8', 0.5),
        text(13, 31, 68, 22, para(span(company('Telefon'), 8)) + para(span(company('E-Mail'), 8)) + para(span(company('Web'), 8)) + para(span(company('Adresse'), 8))),
      ]),
    },
    invite: {
      cat: 'Karten', name: 'Einladung (Klappkarte)', size: 'A6 · 4 Seiten, Viertelfalz auf A4',
      make: () => multi([
        page(105, 148, [
          rect(0, 0, 105, 148, accent),
          star(52.5, 40, 16, gold),
          text(8, 64, 89, 26, para(span('Einladung', 30, { font: HEAD, bold: true, color: '#ffffff' }), 'center')),
          text(8, 92, 89, 12, para(span('zu unserer Feier', 14, { color: '#dce6f1', italic: true }), 'center')),
        ]),
        page(105, 148, [
          text(10, 20, 85, 100, para(span('Liebe Familie, liebe Freunde,', 12, { italic: true })) + empty() + para(span('wir freuen uns, mit euch einen besonderen Tag zu feiern, und laden euch herzlich ein.', 12)), { valign: 'middle' }),
        ]),
        page(105, 148, [
          text(10, 15, 85, 14, para(span('Wann und wo', 16, { bold: true, color: accent, font: HEAD }), 'center')),
          line(30, 31, 75, 31, pink, 1.5),
          text(10, 38, 85, 60, para(span('Samstag, 1. Januar', 12, { bold: true }), 'center') + para(span('ab 18:00 Uhr', 12), 'center') + empty() + para(span('Gasthaus Beispiel', 12), 'center') + para(span('Straße 1, 12345 Stadt', 12), 'center')),
          text(10, 112, 85, 24, para(span('Bitte gebt uns bis zum 15. Dezember Bescheid.', 10, { italic: true, color: grey }), 'center')),
        ]),
        page(105, 148, [
          text(10, 128, 85, 10, para(span(company('Firma'), 8, { color: grey }), 'center')),
        ]),
      ]),
    },
    greeting: {
      cat: 'Karten', name: 'Grußkarte', size: 'A6 · 4 Seiten, Viertelfalz auf A4',
      make: () => multi([
        page(105, 148, [
          rect(0, 0, 105, 148, light),
          ellipse(17, 20, 70, 70, pink),
          ellipse(32, 35, 40, 40, '#ffffff'),
          text(8, 98, 89, 30, para(span('Alles Gute!', 30, { font: HEAD, bold: true, color: accent }), 'center')),
        ]),
        page(105, 148, []),
        page(105, 148, [
          text(12, 30, 81, 90, para(span('Herzliche Glückwünsche und alles Liebe für das neue Lebensjahr!', 14, { italic: true, color: dark }), 'center') + empty(14) + para(span('Deine …', 14, { color: dark }), 'center'), { valign: 'middle' }),
        ]),
        page(105, 148, [
          text(10, 128, 85, 10, para(span(company('Firma'), 8, { color: grey }), 'center')),
        ]),
      ]),
    },
    postcard: {
      cat: 'Karten', name: 'Postkarte A6', size: '148 × 105 mm · 2 Seiten',
      make: () => multi([
        page(148, 105, [
          rect(0, 0, 148, 105, blue),
          rect(0, 70, 148, 35, accent),
          text(8, 74, 132, 26, para(span('Grüße aus …', 26, { font: HEAD, bold: true, color: '#ffffff' })), { valign: 'middle' }),
          text(8, 30, 132, 10, para(span('Bild hier einfügen', 10, { color: '#1f3550', italic: true }), 'center')),
        ]),
        page(148, 105, [
          line(80, 10, 80, 95, '#b9c7d8', 0.75),
          text(8, 10, 66, 85, para(span(filler, 10, { color: dark }))),
          rect(122, 8, 18, 22, 'none', '#b9c7d8', 0.75, { dash: 'dash' }),
          line(86, 50, 140, 50, '#b9c7d8', 0.5), line(86, 62, 140, 62, '#b9c7d8', 0.5), line(86, 74, 140, 74, '#b9c7d8', 0.5), line(86, 86, 140, 86, '#b9c7d8', 0.5),
          text(86, 96, 54, 6, para(span(company('Firma'), 6, { color: grey }), 'right')),
        ]),
      ]),
    },
    ticket: {
      cat: 'Karten', name: 'Eintrittskarte', size: '210 × 74 mm',
      make: () => doc(210, 74, [
        rect(0, 0, 210, 74, '#1f2a44'),
        rect(0, 0, 52, 74, accent),
        line(52, 0, 52, 74, '#ffffff', 1, { dash: 'dash' }),
        text(4, 8, 44, 10, para(span('Eintrittskarte', 11, { bold: true, color: '#ffffff' }), 'center')),
        text(4, 28, 44, 12, para(span('Nr. ' + field('Nummer'), 14, { bold: true, color: gold }), 'center')),
        text(4, 56, 44, 10, para(span('Abschnitt', 9, { color: '#c8d3e3' }), 'center')),
        text(60, 8, 140, 18, para(span('Name der Veranstaltung', 24, { bold: true, color: '#ffffff' }))),
        text(60, 28, 140, 10, para(span('Sa., 1. Januar · Einlass 14:30 · Beginn 15:00', 12, { color: '#c8d3e3' }))),
        text(60, 42, 140, 10, para(span(company('Firma') + ' · ' + company('Adresse'), 11, { color: '#c8d3e3' }))),
        text(60, 58, 70, 10, para(span('Nr. ' + field('Nummer'), 12, { bold: true, color: gold }))),
        text(160, 56, 44, 14, para(span('5 €', 22, { bold: true, color: '#ffffff' }), 'right')),
      ]),
    },
    tent: {
      cat: 'Karten', name: 'Tischkarte', size: '100 × 100 mm, in der Mitte falten',
      make: () => doc(100, 100, [
        rect(0, 0, 100, 50, light), rect(0, 50, 100, 50, light),
        line(0, 50, 100, 50, '#b9c7d8', 0.5, { dash: 'dash' }),
        rect(0, 92, 100, 8, accent),
        rect(0, 0, 100, 8, accent),
        text(5, 62, 90, 24, para(span(field('Name'), 22, { font: HEAD, italic: true, color: accent }), 'center'), { valign: 'middle' }),
        text(5, 14, 90, 24, para(span(field('Name'), 22, { font: HEAD, italic: true, color: accent }), 'center'), { valign: 'middle', rot: 180 }),
      ]),
    },

    letter: {
      cat: 'Büro', name: 'Brief mit Absender (DIN 5008)', size: 'A4 hoch, Form B, Fensterumschlag',
      make: () => doc(210, 297, [
        text(115, 12, 75, 30, para(span(company('Firma'), 15, { bold: true, color: accent, font: HEAD }), 'right') + para(span(company('Slogan'), 9, { color: grey, italic: true }), 'right')),
        // return address and address field (window of a DL/C6 envelope, form B)
        text(20, 45, 85, 5, para(span(company('Firma') + ' · ' + company('Adresse'), 7, { color: grey })), { pad: [0, 0, 0, 0], valign: 'bottom' }),
        text(20, 50.5, 85, 39.5, para(span(field('Name'), 11)) + para(span(field('Straße'), 11)) + para(span(field('PLZ') + ' ' + field('Ort'), 11))),
        text(125, 50, 65, 36, para(span('Ihr Zeichen:', 8, { color: grey })) + para(span('Telefon: ' + company('Telefon'), 8, { color: grey })) + para(span('E-Mail: ' + company('E-Mail'), 8, { color: grey })) + empty(8) + para(span('Datum: <span class="field" contenteditable="false" data-field="#Datum">#Datum</span>', 8, { color: grey }))),
        text(25, 98.4, 165, 8, para(span('Betreff', 11, { bold: true }))),
        text(25, 112, 165, 140, para(span('Sehr geehrte Damen und Herren,', 11)) + empty() + para(span('hier steht Ihr Text.', 11)) + empty() + para(span('Mit freundlichen Grüßen', 11)) + empty() + empty() + para(span(company('Ansprechpartner'), 11))),
        // fold marks (105 / 210 mm) and punch mark (148.5 mm)
        line(3, 105, 8, 105, '#7f7f7f', 0.5), line(3, 210, 8, 210, '#7f7f7f', 0.5), line(3, 148.5, 9, 148.5, '#7f7f7f', 0.5),
        line(25, 276, 190, 276, '#b9c7d8', 0.5),
        text(25, 278, 80, 14, para(span(company('Firma'), 7, { color: '#777777', bold: true })) + para(span(company('Adresse'), 7, { color: '#777777' }))),
        text(110, 278, 80, 14, para(span(company('Telefon') + ' · ' + company('Web'), 7, { color: '#777777' }), 'right') + para(span('Bank · IBAN DE00 0000 0000 0000 0000 00', 7, { color: '#777777' }), 'right')),
      ]),
    },
    menu: {
      cat: 'Büro', name: 'Speisekarte', size: 'A4 hoch',
      make: () => {
        const dish = (y, name, desc, price) => [
          text(30, y, 120, 8, para(span(name, 13, { bold: true, color: dark }))),
          text(150, y, 30, 8, para(span(price, 13, { bold: true, color: accent }), 'right')),
          text(30, y + 7, 140, 7, para(span(desc, 10, { italic: true, color: grey }))),
        ];
        const head = (y, t) => [text(30, y, 150, 12, para(span(t, 20, { font: HEAD, bold: true, color: accent }), 'center')), line(80, y + 13, 130, y + 13, pink, 1.2)];
        return doc(210, 297, [
          rect(0, 0, 210, 297, '#fffdf8'),
          rect(12, 12, 186, 273, 'none', accent, 1.5),
          rect(15, 15, 180, 267, 'none', accent, 0.5),
          text(25, 25, 160, 22, para(span('Speisekarte', 36, { font: HEAD, bold: true, color: accent }), 'center')),
          text(25, 47, 160, 8, para(span(company('Firma'), 12, { color: grey, italic: true }), 'center')),
          ...head(66, 'Vorspeisen'),
          ...dish(86, 'Tomatensuppe', 'mit Basilikum und Croûtons', '5,50 €'),
          ...dish(102, 'Gemischter Salat', 'mit Hausdressing', '6,90 €'),
          ...head(124, 'Hauptgerichte'),
          ...dish(144, 'Schnitzel', 'mit Bratkartoffeln und Salat', '14,90 €'),
          ...dish(160, 'Gemüsepfanne', 'mit Reis und Kräuterquark', '12,50 €'),
          ...dish(176, 'Lachsfilet', 'mit Zitronenbutter und Kartoffeln', '17,90 €'),
          ...head(198, 'Nachspeisen'),
          ...dish(218, 'Apfelstrudel', 'mit Vanillesoße', '5,90 €'),
          ...dish(234, 'Eis', 'drei Kugeln nach Wahl', '4,50 €'),
          text(25, 262, 160, 12, para(span(company('Adresse') + ' · ' + company('Telefon'), 9, { color: grey }), 'center')),
        ]);
      },
    },
    prices: {
      cat: 'Büro', name: 'Preisliste', size: 'A4 hoch, Tabelle',
      make: () => doc(210, 297, [
        rect(0, 0, 210, 40, accent),
        text(20, 12, 170, 18, para(span('Preisliste', 30, { bold: true, color: '#ffffff', font: HEAD }))),
        text(120, 14, 70, 14, para(span(company('Firma'), 11, { color: '#dce6f1' }), 'right') + para(span('gültig ab 1. Januar', 9, { color: '#dce6f1' }), 'right')),
        table(20, 55, [25, 100, 45], 9, [
          ['Nr.', 'Leistung', 'Preis'],
          ['1', 'Grundpaket', '49,00 €'], ['2', 'Erweiterung', '19,00 €'], ['3', 'Einzelstunde', '15,00 €'],
          ['4', 'Zehnerkarte', '130,00 €'], ['5', 'Monatsbeitrag', '39,00 €'], ['6', 'Jahresbeitrag', '420,00 €'],
          ['7', 'Anmeldegebühr', '10,00 €'], ['8', 'Leihgebühr', '5,00 €'],
        ], { head: true, zebra: true, size: 11, align: ['center', 'left', 'right'], noVertical: true }),
        text(20, 150, 170, 30, para(span('Alle Preise inklusive der gesetzlichen Mehrwertsteuer. Änderungen vorbehalten.', 9, { italic: true, color: grey }))),
        line(20, 270, 190, 270, '#b9c7d8', 0.5),
        text(20, 272, 170, 10, para(span(company('Adresse') + ' · ' + company('Telefon') + ' · ' + company('Web'), 8, { color: grey }), 'center')),
      ]),
    },
    newsletter: {
      cat: 'Büro', name: 'Vereinszeitung (2 Spalten)', size: 'A4 · 2 Seiten, Masterseite',
      make: () => {
        const c1 = id(), c2 = id(), c3 = id(), c4 = id();
        const body = article.map((t) => para(span(t, 10.5, { color: dark }), 'justify') + empty(6)).join('');
        const master = {
          id: 'A', name: 'Zeitung', w: mm(210), h: mm(297), objects: [
            line(18, 284, 192, 284, blue, 0.75),
            text(18, 285, 120, 7, para(span(company('Firma') + ' · Vereinszeitung', 8, { color: grey }))),
            text(150, 285, 42, 7, para(span('Seite ' + pageNo(), 8, { color: grey }), 'right')),
          ],
        };
        return multi([
          page(210, 297, [
            rect(0, 0, 210, 52, accent),
            text(18, 10, 174, 26, para(span('Vereinsblatt', 40, { bold: true, color: '#ffffff', font: HEAD }))),
            text(18, 38, 174, 9, para(span('Ausgabe 1 · ' + company('Firma'), 11, { color: '#dce6f1' }))),
            text(18, 62, 174, 16, para(span('Rückblick auf ein bewegtes Halbjahr', 22, { bold: true, color: accent, font: HEAD }))),
            text(18, 84, 84, 190, body + body, { id: c1, next: c2 }),
            text(108, 84, 84, 190, '', { id: c2, next: c3 }),
          ]),
          page(210, 297, [
            text(18, 18, 84, 256, '', { id: c3, next: c4 }),
            text(108, 18, 84, 120, '', { id: c4 }),
            rect(108, 146, 84, 128, light, '#b9c7d8', 0.5),
            text(112, 150, 76, 120, para(span('Termine', 16, { bold: true, color: accent, font: HEAD })) + para(span('04.10. Herbstputz', 10.5)) + para(span('15.11. Mitgliederversammlung', 10.5)) + para(span('07.12. Weihnachtsfeier', 10.5))),
          ]),
        ], { master });
      },
    },
    calendar: {
      cat: 'Büro', name: 'Monatskalender', size: 'A4 quer',
      make: () => {
        const now = new Date();
        const objs = [
          rect(0, 0, 297, 30, accent),
          text(15, 7, 200, 18, para(span('Kalender', 28, { bold: true, color: '#ffffff', font: HEAD }))),
          text(180, 9, 102, 14, para(span(company('Firma'), 12, { color: '#dce6f1' }), 'right')),
        ];
        const P = global.pubPublishing;
        if (P && P.calendarTable) {
          const t = P.calendarTable(now.getFullYear(), now.getMonth(), mm(267), { head: HEAD, body: BODY, c: SCHEME });
          Object.assign(t, { id: id(), x: mm(15), y: mm(40) });
          objs.push(t);
        } else {
          objs.push(text(15, 40, 267, 20, para(span('Kalender über Einfügen → Kalender einfügen', 14, { color: grey }))));
        }
        return doc(297, 210, objs);
      },
    },

    badge: {
      cat: 'Etiketten und Schilder', name: 'Namensschild', size: '90 × 55 mm · 10 pro A4',
      make: () => doc(90, 55, [
        rect(0, 0, 90, 12, accent),
        text(4, 2, 82, 8, para(span(company('Firma'), 10, { bold: true, color: '#ffffff' }), 'center'), { valign: 'middle' }),
        text(4, 18, 82, 16, para(span(field('Name'), 22, { bold: true, color: dark }), 'center'), { valign: 'middle' }),
        text(4, 36, 82, 8, para(span(field('Funktion'), 11, { color: grey }), 'center')),
        rect(0, 51, 90, 4, pink),
      ]),
    },
  };

  // Address labels on common A4 label sheets (generic sizes). The page is one
  // label; Sendungen > Katalog puts one address per label on the sheet.
  const LABELS = [
    ['labels-70x36', 'Etiketten 70 × 36 mm', 70, 36, 3, 8, 4.5],
    ['labels-105x48', 'Etiketten 105 × 48 mm', 105, 48, 2, 6, 4.5],
    ['labels-63x38', 'Etiketten 63,5 × 38,1 mm', 63.5, 38.1, 3, 7, 15.15, 7.2, 2.5],
  ];
  for (const [key, name, w, h, cols, rows, top, left, gap] of LABELS) {
    const gx = gap || 0, ml = left !== undefined ? left : (210 - cols * w - (cols - 1) * gx) / 2;
    templates[key] = {
      cat: 'Etiketten und Schilder', name, size: `${cols * rows} pro A4-Bogen`,
      make: () => doc(w, h, [
        text(5, 4, w - 10, h - 8, para(span(field('Name'), 11, { bold: true })) + para(span(field('Straße'), 10)) + para(span(field('PLZ') + ' ' + field('Ort'), 10)), { valign: 'middle' }),
      ], { catalog: { mode: 'page', sheet: 'A4', land: false, rows, cols, gx: mm(gx), gy: 0, ml: mm(ml), mt: mm(top), cw: mm(w), ch: mm(h), marks: false } }),
    };
  }

  global.PubTemplates = templates;
})(typeof window !== 'undefined' ? window : globalThis);
