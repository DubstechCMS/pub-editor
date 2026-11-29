// Google Fonts for Publitor (main process): bundled and downloaded font
// folders, the pubfont:// protocol that serves them to the renderer, the
// generated @font-face CSS and the "Alle Google Fonts herunterladen"
// downloader. Folder layout and fonts.json: docs/fonts-contract.md.
const { app, protocol, ipcMain, net } = require('electron');
const path = require('path');
const fs = require('fs');

const SCHEME = 'pubfont';
const TREE_URL = process.env.PUBLITOR_FONTS_TREE_URL || 'https://api.github.com/repos/google/fonts/git/trees/main?recursive=1';
const RAW_BASE = (process.env.PUBLITOR_FONTS_RAW_BASE || 'https://raw.githubusercontent.com/google/fonts/main').replace(/\/$/, '');
const LICENSE_DIRS = ['ofl', 'apache', 'ufl'];
const LICENSE_FILES = { ofl: 'OFL.txt', apache: 'LICENSE.txt', ufl: 'UFL.txt' };
const CONCURRENCY = 8;

const bundleDir = () => (app.isPackaged ? path.join(process.resourcesPath, 'fonts') : path.join(__dirname, 'fonts-bundle'));
const userDir = () => path.join(app.getPath('userData'), 'google-fonts');
const roots = () => ({ bundle: bundleDir(), user: userDir() });

// Must run before the app is ready.
function registerScheme() {
  protocol.registerSchemesAsPrivileged([{
    scheme: SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  }]);
}

const MIME = { '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.css': 'text/css; charset=utf-8' };

// pubfont://bundle/<rel path>  or  pubfont://user/<rel path>
function resolveUrl(url) {
  let u;
  try { u = new URL(url); } catch (_) { return null; }
  const root = roots()[u.hostname];
  if (!root) return null;
  let rel;
  try { rel = u.pathname.split('/').filter(Boolean).map(decodeURIComponent); } catch (_) { return null; }
  if (!rel.length || rel.some((s) => s === '..' || s === '.' || /[\\/:\0]/.test(s))) return null;
  const base = path.resolve(root);
  const file = path.resolve(base, ...rel);
  if (!file.startsWith(base + path.sep)) return null;
  if (!MIME[path.extname(file).toLowerCase()]) return null;
  return file;
}

function setupProtocol() {
  protocol.handle(SCHEME, async (req) => {
    const headers = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache' };
    if (new URL(req.url).hostname === 'css') {
      return new Response(fontCss(), { headers: { ...headers, 'Content-Type': MIME['.css'] } });
    }
    const file = resolveUrl(req.url);
    if (!file) return new Response('Not found', { status: 404, headers });
    try {
      const buf = await fs.promises.readFile(file);
      return new Response(buf, { headers: { ...headers, 'Content-Type': MIME[path.extname(file).toLowerCase()] } });
    } catch (_) {
      return new Response('Not found', { status: 404, headers });
    }
  });
}

function readManifest(dir) {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'fonts.json'), 'utf8'));
    return Array.isArray(m.families) ? m.families : [];
  } catch (_) { return []; }
}

const fileUrl = (root, relDir, file) => `${SCHEME}://${root}/` + [...relDir.split('/'), file].filter(Boolean).map(encodeURIComponent).join('/');

// Bundled families first; the download folder adds the ones not bundled.
function listFamilies() {
  const out = [];
  const seen = new Set();
  for (const [source, dir] of Object.entries(roots())) {
    for (const f of readManifest(dir)) {
      if (!f || !f.family || !Array.isArray(f.files) || !f.files.length) continue;
      const key = f.family.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        family: f.family, category: f.category || '', license: f.license || '', source,
        files: f.files.map((x) => ({ url: fileUrl(source, f.path || '', x.file), style: x.style === 'italic' ? 'italic' : 'normal', weight: String(x.weight || '400') })),
      });
    }
  }
  return out;
}

const cssStr = (s) => "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";

function faceCss(family, files, localName) {
  return files.map((x) => {
    const src = (localName ? `local(${cssStr(localName(x))}), ` : '') + `url("${x.url}") format("truetype")`;
    return `@font-face{font-family:${cssStr(family)};src:${src};font-style:${x.style};font-weight:${x.weight};font-display:block}`;
  }).join('\n');
}

function fontCss(families = listFamilies()) {
  return families.map((f) => faceCss(f.family, f.files)).join('\n');
}

ipcMain.handle('fonts-list', () => {
  const families = listFamilies();
  return { families, css: fontCss(families) };
});

// ---------- METADATA.pb (protobuf text format) ----------

// Returns nested objects; every key maps to an array of values.
function parseTextProto(text) {
  const tok = /\s+|#[^\n]*|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[{}:<>;,]|[^\s{}:<>;,#"']+/g;
  const tokens = [];
  for (const m of text.matchAll(tok)) if (!/^\s|^#/.test(m[0])) tokens.push(m[0]);
  const root = {};
  const stack = [root];
  const put = (k, v) => { const o = stack[stack.length - 1]; (o[k] || (o[k] = [])).push(v); };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === '}' || t === '>') { if (stack.length > 1) stack.pop(); continue; }
    if (/^[{}:<>;,]$/.test(t)) continue;
    let j = i + 1;
    if (tokens[j] === ':') j++;
    const v = tokens[j];
    if (v === '{' || v === '<') { const child = {}; put(t, child); stack.push(child); i = j; continue; }
    if (v === undefined) break;
    let val = v;
    if (/^["']/.test(v)) {
      // Adjacent string literals are concatenated.
      val = '';
      while (tokens[j] && /^["']/.test(tokens[j])) { val += tokens[j].slice(1, -1).replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c)); j++; }
      j--;
    } else if (/^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(v)) val = parseFloat(v);
    put(t, val);
    i = j;
  }
  return root;
}

const one = (o, k) => (o && o[k] ? o[k][0] : undefined);

function familyFromMetadata(text, relDir) {
  const md = parseTextProto(text);
  const name = one(md, 'name');
  const fontsArr = md.fonts || [];
  if (!name || !fontsArr.length) return null;
  const wght = (md.axes || []).find((a) => one(a, 'tag') === 'wght');
  const files = fontsArr.map((f) => {
    const file = one(f, 'filename');
    if (!file) return null;
    const variable = /\[.*\]/.test(file);
    const weight = variable && wght ? `${Math.round(one(wght, 'min_value'))} ${Math.round(one(wght, 'max_value'))}` : String(one(f, 'weight') || 400);
    return { file, style: one(f, 'style') === 'italic' ? 'italic' : 'normal', weight };
  }).filter(Boolean);
  if (!files.length) return null;
  const lic = relDir.split('/')[0];
  return { family: name, path: relDir, license: String(one(md, 'license') || lic.toUpperCase()), category: String(one(md, 'category') || ''), files };
}

// ---------- downloader ----------

let job = null;

async function fetchOk(url, signal) {
  const r = await net.fetch(url, { signal, headers: { 'User-Agent': 'Publitor', Accept: '*/*' } });
  if (!r.ok) throw new Error(`HTTP ${r.status} für ${url}`);
  return r;
}

async function fetchTree(signal) {
  const tree = await (await fetchOk(TREE_URL, signal)).json();
  if (!tree.truncated) return tree.tree;
  // Too big for one response: list each license folder on its own.
  const out = [];
  for (const t of tree.tree.filter((e) => e.type === 'tree' && LICENSE_DIRS.includes(e.path))) {
    const sub = await (await fetchOk(TREE_URL.replace(/trees\/[^?]+/, 'trees/' + t.sha), signal)).json();
    for (const e of sub.tree) out.push({ ...e, path: t.path + '/' + e.path });
  }
  return out;
}

// Families: dirs <license>/<name>/ that contain METADATA.pb.
function planFamilies(tree) {
  const dirs = new Map();
  for (const e of tree) {
    if (e.type !== 'blob') continue;
    const parts = e.path.split('/');
    if (parts.length !== 3 || !LICENSE_DIRS.includes(parts[0])) continue;
    const dir = parts[0] + '/' + parts[1];
    if (!dirs.has(dir)) dirs.set(dir, { dir, files: new Map(), meta: false });
    const d = dirs.get(dir);
    d.files.set(parts[2], e.size || 0);
    if (parts[2] === 'METADATA.pb') d.meta = true;
  }
  return [...dirs.values()].filter((d) => d.meta).map((d) => {
    let bytes = 0;
    for (const [n, s] of d.files) if (/\.(ttf|otf)$/i.test(n) || n === 'METADATA.pb' || /^(OFL|LICENSE|UFL)\.txt$/.test(n)) bytes += s;
    return { ...d, bytes };
  });
}

const rawUrl = (rel) => RAW_BASE + '/' + rel.split('/').map(encodeURIComponent).join('/');

async function download(rel, size, signal, onBytes) {
  const dest = path.join(userDir(), ...rel.split('/'));
  try {
    const st = fs.statSync(dest);
    if (st.isFile() && (size ? st.size === size : st.size > 0)) { onBytes(st.size, true); return dest; }
  } catch (_) { /* not there yet */ }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const r = await fetchOk(rawUrl(rel), signal);
  const buf = Buffer.from(await r.arrayBuffer());
  if (size && buf.length !== size) throw new Error(`Unvollständig: ${rel}`);
  const tmp = dest + '.part';
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, dest);
  onBytes(buf.length, false);
  return dest;
}

function writeUserManifest(families) {
  const dir = userDir();
  fs.mkdirSync(dir, { recursive: true });
  const list = [...families.values()].sort((a, b) => a.family.localeCompare(b.family));
  const data = { version: 1, source: 'github.com/google/fonts@' + new Date().toISOString().slice(0, 10), families: list };
  const tmp = path.join(dir, 'fonts.json.tmp');
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1));
  fs.renameSync(tmp, path.join(dir, 'fonts.json'));
}

async function runDownload(sender) {
  const ctrl = new AbortController();
  const p = { phase: 'list', familiesDone: 0, familiesTotal: 0, bytesDone: 0, bytesTotal: 0, failed: 0, current: '' };
  job = { ctrl, p };
  let lastSend = 0;
  const send = (force) => {
    const now = Date.now();
    if (!force && now - lastSend < 250) return;
    lastSend = now;
    if (!sender.isDestroyed()) sender.send('font-download-progress', { ...p });
  };
  send(true);
  // Families from earlier (maybe cancelled) runs stay in the manifest.
  const done = new Map(readManifest(userDir()).map((f) => [f.path, f]));
  let dirty = false;
  let lastWrite = Date.now();
  const flush = (force) => {
    if (!dirty || (!force && Date.now() - lastWrite < 3000)) return;
    try { writeUserManifest(done); dirty = false; lastWrite = Date.now(); } catch (_) { /* retried later */ }
  };
  try {
    const plan = planFamilies(await fetchTree(ctrl.signal));
    p.phase = 'download';
    p.familiesTotal = plan.length;
    p.bytesTotal = plan.reduce((s, d) => s + d.bytes, 0);
    send(true);
    const queue = plan.slice();
    const onBytes = (n) => { p.bytesDone += n; send(); };
    const worker = async () => {
      while (queue.length && !ctrl.signal.aborted) {
        const d = queue.shift();
        p.current = d.dir;
        let counted = 0;
        const count = (n, skipped) => { counted += n; onBytes(n, skipped); };
        try {
          const metaFile = await download(d.dir + '/METADATA.pb', d.files.get('METADATA.pb'), ctrl.signal, count);
          const fam = familyFromMetadata(fs.readFileSync(metaFile, 'utf8'), d.dir);
          if (!fam) throw new Error('METADATA.pb ohne Schriften');
          const lic = LICENSE_FILES[d.dir.split('/')[0]];
          const licName = d.files.has(lic) ? lic : [...d.files.keys()].find((n) => /^(OFL|LICENSE|UFL)\.txt$/.test(n));
          if (licName) await download(d.dir + '/' + licName, d.files.get(licName), ctrl.signal, count);
          fam.files = fam.files.filter((f) => d.files.has(f.file));
          if (!fam.files.length) throw new Error('Keine Schriftdateien');
          for (const f of fam.files) await download(d.dir + '/' + f.file, d.files.get(f.file), ctrl.signal, count);
          done.set(d.dir, fam);
          dirty = true;
          flush(false);
        } catch (e) {
          if (ctrl.signal.aborted) break;
          p.failed++;
          p.bytesDone += Math.max(0, d.bytes - counted); // keep the bar honest
        }
        p.familiesDone++;
        send();
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    flush(true);
    p.phase = ctrl.signal.aborted ? 'cancelled' : 'done';
  } catch (e) {
    flush(true);
    p.phase = ctrl.signal.aborted ? 'cancelled' : 'error';
    p.error = e.message;
  } finally {
    job = null;
  }
  p.current = '';
  send(true);
  return { ...p };
}

ipcMain.handle('fonts-download-all', (e) => {
  if (job) return { phase: 'busy' };
  return runDownload(e.sender);
});

ipcMain.handle('fonts-download-cancel', () => {
  if (job) job.ctrl.abort();
  return true;
});

module.exports = { registerScheme, setupProtocol, listFamilies, fontCss, parseTextProto, familyFromMetadata, resolveUrl, bundleDir, userDir };
