#!/usr/bin/env node
// Downloads the curated Google Fonts families (tools/google-fonts-families.json)
// from github.com/google/fonts into the layout of docs/fonts-contract.md and
// writes fonts.json. Node >= 18 (global fetch), no npm dependencies.
//
//   node tools/fetch-google-fonts.mjs [--out app/fonts-bundle] [--list file.json]
//                                     [--concurrency 8] [--base <raw url>] [--strict]
//
// Idempotent: files already present with the same size are not downloaded again.

import { mkdir, readFile, stat, writeFile, rename, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RAW_BASE, parseMetadata, licenseFileNames, toManifestEntry, buildManifest, synthesizeOflText, writeManifest, rawUrl,
} from './google-fonts-lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name, def) => {
  const k = args.indexOf(`--${name}`);
  if (k >= 0 && args[k + 1]) return args[k + 1];
  const eq = args.find((a) => a.startsWith(`--${name}=`));
  return eq ? eq.slice(name.length + 3) : def;
};
const OUT = resolve(opt('out', join(here, '..', 'app', 'fonts-bundle')));
const LIST = resolve(opt('list', join(here, 'google-fonts-families.json')));
const CONCURRENCY = Math.max(1, Number(opt('concurrency', 8)) || 8);
const BASE = opt('base', RAW_BASE);
const RETRIES = 4;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Run async fn over items with a fixed number of workers. */
async function pool(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const idx = next++;
      results[idx] = await fn(items[idx], idx);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function withRetry(what, fn) {
  let err;
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    try { return await fn(); } catch (e) {
      err = e;
      if (e.status === 404) break; // not worth retrying
      await sleep(500 * 2 ** attempt);
    }
  }
  throw new Error(`${what}: ${err?.message || err}`);
}

async function httpGet(url, { method = 'GET' } = {}) {
  const res = await fetch(url, {
    method,
    headers: { 'accept-encoding': 'identity', 'user-agent': 'publitor-font-fetch' },
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) {
    const e = new Error(`HTTP ${res.status} for ${url}`);
    e.status = res.status;
    throw e;
  }
  return res;
}

const fileSize = async (p) => { try { return (await stat(p)).size; } catch { return -1; } };

/** Download url to dest unless dest already exists with the remote size. */
async function download(url, dest) {
  return withRetry(url, async () => {
    const local = await fileSize(dest);
    if (local >= 0) {
      const head = await httpGet(url, { method: 'HEAD' });
      const remote = Number(head.headers.get('content-length'));
      if (remote && remote === local) return { bytes: local, skipped: true };
    }
    const res = await httpGet(url);
    const buf = Buffer.from(await res.arrayBuffer());
    const expect = Number(res.headers.get('content-length'));
    if (expect && expect !== buf.length) throw new Error(`truncated (${buf.length}/${expect})`);
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(`${dest}.part`, buf);
    await rename(`${dest}.part`, dest);
    return { bytes: buf.length, skipped: false };
  });
}

async function fetchFamily(path) {
  const dir = join(OUT, ...path.split('/'));
  await mkdir(dir, { recursive: true });
  const metaText = await withRetry(`${path}/METADATA.pb`, async () => (await httpGet(rawUrl(path, 'METADATA.pb', BASE))).text());
  await writeFile(join(dir, 'METADATA.pb'), metaText, 'utf8');
  const meta = parseMetadata(metaText);
  if (!meta.family || !meta.fonts.length) throw new Error(`${path}: METADATA.pb has no fonts`);
  if (!meta.subsets.includes('latin')) throw new Error(`${path}: no latin subset`);

  let licenseOk = false;
  for (const name of licenseFileNames(meta.license)) {
    try { await download(rawUrl(path, name, BASE), join(dir, name)); licenseOk = true; break; }
    catch (e) { if (!/HTTP 404/.test(e.message)) throw e; }
  }
  if (!licenseOk && String(meta.license).toUpperCase() === 'OFL') {
    // A few upstream dirs ship no OFL.txt; rebuild it from METADATA's copyright line.
    const ref = await withRetry('ofl/opensans/OFL.txt', async () => (await httpGet(rawUrl('ofl/opensans', 'OFL.txt', BASE))).text());
    await writeFile(join(dir, 'OFL.txt'), synthesizeOflText(meta, ref), 'utf8');
    console.warn(`note: ${path} has no license file upstream; wrote OFL.txt from its METADATA copyright`);
    licenseOk = true;
  }
  if (!licenseOk) throw new Error(`${path}: no license file found`);

  const files = [...new Set(meta.fonts.map((f) => f.filename))];
  let bytes = 0, skipped = 0;
  const present = [];
  for (const file of files) {
    // Files of one family are fetched sequentially; families run in parallel.
    const r = await download(rawUrl(path, file, BASE), join(dir, file));
    bytes += r.bytes; if (r.skipped) skipped++;
    present.push(file);
  }
  return { entry: toManifestEntry(path, meta, present), bytes, files: files.length, skipped };
}

const NOTICE = `Publitor – mitgelieferte Schriften / bundled fonts
====================================================

Die Schriften in diesem Ordner stammen aus dem Google-Fonts-Projekt
(https://github.com/google/fonts) und werden unverändert weitergegeben.

Sie stehen NICHT unter der Lizenz von Publitor, sondern unter ihren eigenen
freien Lizenzen:

  ofl/<familie>/     SIL Open Font License 1.1     (Lizenztext: OFL.txt)
  apache/<familie>/  Apache License 2.0            (Lizenztext: LICENSE.txt)
  ufl/<familie>/     Ubuntu Font Licence 1.0       (Lizenztext: UFL.txt)

Der jeweilige Lizenztext liegt im Ordner jeder Schriftfamilie neben den
.ttf-Dateien, ebenso die Original-Metadaten (METADATA.pb) mit Urheber- und
Copyright-Angaben. Die Schriften dürfen frei verwendet, in Dokumente
eingebettet und weitergegeben werden; Einzelheiten regeln die Lizenztexte.

---

The fonts in this folder come from the Google Fonts project
(https://github.com/google/fonts) and are redistributed unmodified. They are
not covered by Publitor's license but by their own licenses (SIL Open Font
License 1.1, Apache License 2.0 or Ubuntu Font Licence 1.0); the license
text of each family is stored next to its font files. fonts.json is the
machine-readable index used by Publitor.
`;

async function main() {
  const list = JSON.parse(await readFile(LIST, 'utf8'));
  const paths = [...new Set(list.families || list)];
  console.log(`Fetching ${paths.length} families into ${OUT} (concurrency ${CONCURRENCY})`);
  await mkdir(OUT, { recursive: true });

  let done = 0;
  const results = await pool(paths, CONCURRENCY, async (path) => {
    try {
      const r = await fetchFamily(path);
      console.log(`[${++done}/${paths.length}] ${r.entry.family}: ${r.files} file(s), ${(r.bytes / 1048576).toFixed(1)} MB${r.skipped ? ` (${r.skipped} unchanged)` : ''}`);
      return { path, ...r };
    } catch (e) {
      console.error(`[${++done}/${paths.length}] FAILED ${path}: ${e.message}`);
      return { path, error: e.message };
    }
  });

  const ok = results.filter((r) => !r.error);
  const failed = results.filter((r) => r.error);
  const manifest = buildManifest(ok.map((r) => r.entry));
  await writeManifest(OUT, manifest);
  await writeFile(join(OUT, 'README.txt'), NOTICE, 'utf8');

  // Warn about leftovers from families that were removed from the list.
  const wanted = new Set(paths);
  for (const lic of await readdir(OUT, { withFileTypes: true })) {
    if (!lic.isDirectory()) continue;
    for (const fam of await readdir(join(OUT, lic.name), { withFileTypes: true })) {
      if (fam.isDirectory() && !wanted.has(`${lic.name}/${fam.name}`)) {
        console.warn(`note: ${lic.name}/${fam.name} is not in the list any more (not in fonts.json; delete it to shrink the bundle)`);
      }
    }
  }

  const total = ok.reduce((s, r) => s + r.bytes, 0);
  console.log(`\n${ok.length} families, ${ok.reduce((s, r) => s + r.files, 0)} font files, ${(total / 1048576).toFixed(1)} MB`);
  if (failed.length) {
    console.error(`${failed.length} failed:\n  ${failed.map((f) => `${f.path}: ${f.error}`).join('\n  ')}`);
    // A family vanishing upstream should not break the installer build; use --strict to fail on any error.
    if (args.includes('--strict') || !ok.length) process.exitCode = 1;
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
