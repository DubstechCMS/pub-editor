// Shared helpers for the Google Fonts bundle (see docs/fonts-contract.md).
// Pure functions except writeManifest(); no npm dependencies.

export const RAW_BASE = 'https://raw.githubusercontent.com/google/fonts/main';

/**
 * Parse protobuf text format (as used by METADATA.pb) into plain objects.
 * Every field becomes an array, because any field may be repeated:
 *   name: "Roboto"          -> { name: ["Roboto"] }
 *   fonts { weight: 400 }   -> { fonts: [{ weight: [400] }] }
 * Strings are unescaped, numbers become numbers, other bare words
 * (enums, true/false) stay strings. Comments (#...) are ignored.
 */
export function parseTextProto(text) {
  let i = 0;
  const n = text.length;
  const ws = () => {
    while (i < n) {
      const c = text[i];
      if (c === '#') { while (i < n && text[i] !== '\n') i++; }
      else if (c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === ',' || c === ';') i++;
      else break;
    }
  };
  const ident = () => {
    const s = i;
    while (i < n && /[A-Za-z0-9_.\-+]/.test(text[i])) i++;
    if (s === i) throw new Error(`METADATA.pb: unexpected "${text[i]}" at ${i}`);
    return text.slice(s, i);
  };
  const enc = new TextEncoder();
  const str = () => {
    // Collect UTF-8 bytes so octal/hex byte escapes (e.g. \303\274 = "ü") decode correctly.
    const q = text[i++];
    const bytes = [];
    const push = (s) => { for (const b of enc.encode(s)) bytes.push(b); };
    while (i < n && text[i] !== q) {
      const c = text[i++];
      if (c !== '\\') { push(c); continue; }
      const e = text[i++];
      const map = { n: '\n', t: '\t', r: '\r', '\\': '\\', '"': '"', "'": "'" };
      if (e in map) push(map[e]);
      else if (/[0-7]/.test(e)) {
        let oct = e;
        while (oct.length < 3 && /[0-7]/.test(text[i])) oct += text[i++];
        bytes.push(parseInt(oct, 8) & 0xff);
      } else if (e === 'x' && /[0-9a-fA-F]/.test(text[i])) {
        let hex = '';
        while (hex.length < 2 && /[0-9a-fA-F]/.test(text[i])) hex += text[i++];
        bytes.push(parseInt(hex, 16));
      } else push(e);
    }
    i++; // closing quote
    return new TextDecoder().decode(Uint8Array.from(bytes));
  };
  const scalar = () => {
    if (text[i] === '"' || text[i] === "'") {
      let s = str();
      for (;;) { // adjacent string literals concatenate
        const save = i; ws();
        if (text[i] === '"' || text[i] === "'") s += str(); else { i = save; break; }
      }
      return s;
    }
    const w = ident();
    return /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(w) ? Number(w) : w;
  };
  const message = (closing) => {
    const obj = {};
    for (;;) {
      ws();
      if (i >= n) { if (closing) throw new Error('METADATA.pb: missing }'); return obj; }
      if (text[i] === closing) { i++; return obj; }
      const key = ident();
      ws();
      let val;
      if (text[i] === ':') { i++; ws(); }
      if (text[i] === '{' || text[i] === '<') { const close = text[i] === '{' ? '}' : '>'; i++; val = message(close); }
      else val = scalar();
      (obj[key] ||= []).push(val);
    }
  };
  return message(null);
}

const first = (a, d = undefined) => (Array.isArray(a) && a.length ? a[0] : d);

/** Extract the fields Publitor needs from a METADATA.pb text. */
export function parseMetadata(text) {
  const pb = parseTextProto(text);
  return {
    family: first(pb.name, ''),
    license: first(pb.license, 'OFL'),
    category: first(pb.category, ''),
    subsets: pb.subsets || [],
    fonts: (pb.fonts || []).map((f) => ({
      style: first(f.style, 'normal'),
      weight: first(f.weight, 400),
      filename: first(f.filename, ''),
      copyright: first(f.copyright, ''),
    })).filter((f) => f.filename),
    axes: (pb.axes || []).map((a) => ({
      tag: first(a.tag, ''),
      min: first(a.min_value, 0),
      max: first(a.max_value, 0),
    })),
  };
}

/** Candidate license file names for a METADATA license value, best first. */
export function licenseFileNames(license) {
  switch (String(license).toUpperCase()) {
    case 'APACHE2': return ['LICENSE.txt', 'LICENSE', 'OFL.txt'];
    case 'UFL': return ['UFL.txt', 'LICENCE.txt', 'LICENSE.txt', 'OFL.txt'];
    default: return ['OFL.txt', 'LICENSE.txt'];
  }
}

/**
 * Build an OFL.txt for a family whose directory lacks one (e.g. ofl/tinos),
 * from its METADATA copyright line and the OFL body of another family's OFL.txt.
 */
export function synthesizeOflText(meta, referenceOflText) {
  const at = referenceOflText.indexOf('This Font Software is licensed under');
  if (at < 0) throw new Error('reference OFL.txt has an unexpected format');
  const copyrights = [...new Set(meta.fonts.map((f) => f.copyright).filter(Boolean))];
  return `${copyrights.join('\n') || `Copyright the ${meta.family} Project Authors`}\n\n${referenceOflText.slice(at)}`;
}

/** The weight string for fonts.json: "min max" for variable wght, else "400". */
export function weightString(font, axes) {
  const wght = axes.find((a) => a.tag === 'wght');
  if (wght && font.filename.includes('[')) {
    const lo = Math.round(wght.min), hi = Math.round(wght.max);
    return lo === hi ? String(lo) : `${lo} ${hi}`;
  }
  return String(font.weight);
}

/**
 * Build one fonts.json family entry.
 * @param {string} path  e.g. "ofl/roboto"
 * @param {ReturnType<typeof parseMetadata>} meta
 * @param {string[]} [presentFiles] if given, only files in this list are listed
 */
export function toManifestEntry(path, meta, presentFiles) {
  const seen = new Set();
  const files = [];
  for (const f of meta.fonts) {
    if (seen.has(f.filename)) continue; // variable fonts list the same file per named instance in some dirs
    if (presentFiles && !presentFiles.includes(f.filename)) continue;
    seen.add(f.filename);
    files.push({ file: f.filename, style: f.style === 'italic' ? 'italic' : 'normal', weight: weightString(f, meta.axes) });
  }
  return {
    family: meta.family,
    path,
    license: String(meta.license).toUpperCase(),
    category: meta.category,
    files,
  };
}

/** Assemble the whole manifest object, families sorted by name. */
export function buildManifest(entries, source = `github.com/google/fonts@${new Date().toISOString().slice(0, 10)}`) {
  return {
    version: 1,
    source,
    families: [...entries].filter((e) => e && e.files.length).sort((a, b) => a.family.localeCompare(b.family)),
  };
}

/** Write fonts.json into dir (atomically via a temp file). */
export async function writeManifest(dir, manifest) {
  const { writeFile, rename, mkdir } = await import('node:fs/promises');
  const { join } = await import('node:path');
  await mkdir(dir, { recursive: true });
  const target = join(dir, 'fonts.json');
  const tmp = `${target}.tmp`;
  await writeFile(tmp, JSON.stringify(manifest, null, 1) + '\n', 'utf8');
  await rename(tmp, target);
  return target;
}

/** Raw URL of a file inside a google/fonts directory. */
export function rawUrl(path, file, base = RAW_BASE) {
  return `${base}/${path.split('/').map(encodeURIComponent).join('/')}/${encodeURIComponent(file)}`;
}
