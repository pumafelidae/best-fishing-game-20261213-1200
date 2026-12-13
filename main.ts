// Lantern Tide — Night Fishing at Glasswater Bay (Node 22, standard library only).
// The game is this directory's game/ folder: plain static files a desktop
// browser loads offline (game/index.html, its stylesheet and one ES module,
// no library, no network request). This program hands it in: it copies game/
// and screenshots/ from beside this file into the output directory and writes
// dossier.json, the summary the judge reads, with the vendored make.fun
// library. It never deletes the output directory itself — the grader owns it.
//
// Serve it locally with `node serve.ts`, then open http://localhost:8080.
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { closeSync, lstatSync, openSync, readdirSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DOSSIER_MAX_BYTES, DOSSIER_MAX_IMAGES, DossierError } from './vendor/makefun-game.ts';
import type { DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// The scorer's own caps: only text_max_bytes shapes the bytes; the others
// refuse an entry the scorer would refuse (more than 4 screenshots or one
// over 256 KiB; more than 993 files in game/ or 48 MiB of game files in
// all, or a path under game/ over 1000 bytes).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};
try {
  const dossier = buildDossier(out, caps);
  writeFileSync(join(out, 'dossier.json'), dossier);
  console.log(`Lantern Tide dossier written (${dossier.length} bytes):`, join(out, 'dossier.json'));
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(refusalReport(out, 'game', caps, err));
  process.exitCode = 1;
}

// ---- dossier refusals: the same diagnostic block every make.fun game kit ships ----

function dossierRefusals(dir: string, root: 'game' | 'app', caps: DossierCaps): string[] {
  const found: string[] = [];
  const n = (v: number): string => v.toLocaleString('en-US');
  const cap = (k: 'max_files' | 'max_bytes' | 'path_max_bytes'): number | undefined =>
    (caps as unknown as Record<string, number | undefined>)[`${root}_${k}`];
  const isDirectory = (path: string): boolean => {
    try { return lstatSync(path).isDirectory(); } catch { return false; }
  };
  const listing = (path: string, shown: string) => {
    try { return readdirSync(path, { withFileTypes: true }); }
    catch { found.push(`dossier: ${shown} cannot be read`); return []; }
  };
  const shots = listing(join(dir, 'screenshots'), 'screenshots/');
  const shotFiles = shots.filter(e => e.isFile());
  if (shotFiles.length > DOSSIER_MAX_IMAGES) {
    found.push(`dossier cap: screenshots/ holds ${n(shotFiles.length)} files, over the cap of ${n(DOSSIER_MAX_IMAGES)}`);
  }
  for (const e of shotFiles) {
    const path = join(dir, 'screenshots', e.name);
    let size = 0;
    try { size = lstatSync(path).size; } catch { found.push(`dossier: screenshots/${e.name} cannot be read`); continue; }
    if (size > caps.screenshots.max_bytes) {
      found.push(`dossier cap: screenshots/${e.name} is ${n(size)} bytes, over the cap of ${n(caps.screenshots.max_bytes)}`);
    }
    const head = Buffer.alloc(8);
    try {
      const fd = openSync(path, 'r');
      readSync(fd, head, 0, 8, 0);
      closeSync(fd);
    } catch { /* already reported above */ }
    const isPng = head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const isJpeg = head[0] === 0xff && head[1] === 0xd8;
    if (!isPng && !isJpeg) found.push(`dossier: screenshots/${e.name} is neither PNG nor JPEG`);
  }
  let files = 0, bytes = 0;
  const walk = (path: string, shown: string): void => {
    for (const e of listing(path, shown)) {
      const child = join(path, e.name), childShown = `${shown}${e.name}`;
      if (e.isDirectory()) walk(child, `${childShown}/`);
      else if (e.isFile()) {
        files++;
        try { bytes += lstatSync(child).size; } catch { found.push(`dossier: ${childShown} cannot be read`); }
        const pathBytes = Buffer.byteLength(childShown, 'utf8');
        const pathCap = cap('path_max_bytes');
        if (pathCap != null && pathBytes > pathCap) {
          found.push(`dossier cap: ${childShown} has a ${n(pathBytes)}-byte path, over the cap of ${n(pathCap)}`);
        }
      }
    }
  };
  if (isDirectory(join(dir, root))) walk(join(dir, root), `${root}/`);
  const fileCap = cap('max_files'), byteCap = cap('max_bytes');
  if (fileCap != null && files > fileCap) {
    found.push(`dossier cap: ${root}/ holds ${n(files)} files, over the cap of ${n(fileCap)}`);
  }
  if (byteCap != null && bytes > byteCap) {
    found.push(`dossier cap: ${root}/ is ${n(bytes)} bytes, over the cap of ${n(byteCap)}`);
  }
  void DOSSIER_MAX_BYTES;
  return found;
}

function refusalReport(dir: string, root: 'game' | 'app', caps: DossierCaps, err: DossierError): string {
  const lines = [`dossier refused: ${err.message}`];
  for (const r of dossierRefusals(dir, root, caps)) lines.push(`  ${r}`);
  return lines.join('\n');
}
