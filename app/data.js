// Data sources for mail merge (CSV, Excel, Access) and the system font list.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

function decodeText(buf) {
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return buf.slice(3).toString('utf8');
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.slice(2).toString('utf16le');
  const utf8 = buf.toString('utf8');
  // Excel on Windows writes CSV in Windows-1252; latin1 is close enough.
  return utf8.includes('�') ? buf.toString('latin1') : utf8;
}

function parseCsv(text) {
  const first = text.split(/\r?\n/, 1)[0] || '';
  const counts = [';', ',', '\t'].map((d) => [d, first.split(d).length]);
  const delim = counts.sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim() !== ''));
}

function toTable(name, matrix) {
  const header = (matrix[0] || []).map((h, i) => String(h ?? '').trim() || `Spalte ${i + 1}`);
  const rows = matrix.slice(1).map((r) => {
    const o = {};
    header.forEach((h, i) => { o[h] = cellText(r[i]); });
    return o;
  });
  return { name, columns: header, rows };
}

function cellText(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toLocaleDateString('de-DE');
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v).replace('.', ',');
  return String(v);
}

async function loadTables(file) {
  const ext = path.extname(file).toLowerCase();
  const name = path.basename(file);
  if (ext === '.csv' || ext === '.txt') {
    return { name, tables: [toTable(name, parseCsv(decodeText(fs.readFileSync(file))))] };
  }
  if (ext === '.xlsx') {
    const readXlsx = require('read-excel-file/node').default;
    const sheets = await readXlsx(fs.readFileSync(file));
    return { name, tables: sheets.map((s) => toTable(s.sheet, s.data)).filter((t) => t.columns.length) };
  }
  if (ext === '.mdb' || ext === '.accdb') {
    const MDBReader = require('mdb-reader').default;
    const db = new MDBReader(fs.readFileSync(file));
    const tables = db.getTableNames().map((t) => {
      const table = db.getTable(t);
      const columns = table.getColumnNames();
      const rows = table.getData().map((r) => {
        const o = {};
        for (const c of columns) o[c] = cellText(r[c]);
        return o;
      });
      return { name: t, columns, rows };
    });
    return { name, tables };
  }
  throw new Error('Dateityp wird nicht unterstützt');
}

// Installed font families. Windows keeps them in the registry; elsewhere use fontconfig.
function listFonts() {
  return new Promise((resolve) => {
    if (process.platform === 'win32') {
      const keys = ['HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts',
        'HKCU\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts'];
      const names = new Set();
      let pending = keys.length;
      for (const k of keys) {
        execFile('reg', ['query', k], { windowsHide: true }, (err, out) => {
          if (!err) {
            for (const line of out.split(/\r?\n/)) {
              const m = /^\s+(.+?)\s+REG_SZ\s+/.exec(line);
              if (!m) continue;
              const label = m[1].replace(/\s*\((TrueType|OpenType|All res)\)\s*$/i, '');
              for (const part of label.split(' & ')) {
                const fam = part.replace(/\s+(Bold Italic|Bold Oblique|Bold|Italic|Oblique|Fett Kursiv|Fett|Kursiv|Regular)$/i, '').trim();
                if (fam && !/^\d/.test(fam)) names.add(fam);
              }
            }
          }
          if (--pending === 0) resolve([...names].sort((a, b) => a.localeCompare(b, 'de')));
        });
      }
    } else {
      execFile('fc-list', [':', 'family'], (err, out) => {
        if (err) return resolve([]);
        const names = new Set(out.split('\n').map((l) => l.split(',')[0].trim()).filter(Boolean));
        resolve([...names].sort((a, b) => a.localeCompare(b, 'de')));
      });
    }
  });
}

module.exports = { loadTables, listFonts, parseCsv };
