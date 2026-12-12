#!/usr/bin/env node
// Build the GitHub Pages site from the source tree. Zero dependencies, no bundler: it only copies files.
//   web/                    -> <out>/
//   scenes/<id>/bundle/     -> <out>/scenes/<id>/bundle/   for each Pages scene (02A's binaries: see .github/workflows/pages.yml)
//   scenes/shared/          -> <out>/scenes/shared/
// Then it cuts the channel lists in index.html and channels.js down to the Pages scenes (01C and 03H are too heavy for
// Pages), in PAGES_SCENES order, and makes the first one the default.
// usage: node deploy/pages.mjs [outDir=_site]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PAGES_SCENES = ['04f-maison-coral', '05s-shopos-office', '06l-sloosh-office', '02a-night-laundry'];
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(ROOT, process.argv[2] || '_site');

fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, 'web'), OUT, { recursive: true });
for (const id of PAGES_SCENES) {
  const src = path.join(ROOT, 'scenes', id, 'bundle');
  if (!fs.existsSync(path.join(src, 'bundle.json'))) throw new Error(`no bundle for ${id} at ${src}`);
  fs.cpSync(src, path.join(OUT, 'scenes', id, 'bundle'), { recursive: true });
}
fs.cpSync(path.join(ROOT, 'scenes', 'shared'), path.join(OUT, 'scenes', 'shared'), { recursive: true });

// Channel entries are one line each: `{ id: '<scene>', ... },` in one contiguous block per file.
function cutChannels(file, edit = (s) => s) {
  const p = path.join(OUT, file);
  const lines = fs.readFileSync(p, 'utf8').split('\n');
  const idOf = (l) => l.match(/^\s*\{ id: '([^']+)',/)?.[1];
  const at = lines.map((l, i) => (idOf(l) ? i : -1)).filter((i) => i >= 0);
  if (!at.length || at[at.length - 1] - at[0] !== at.length - 1) throw new Error(`${file}: channel block not found or not contiguous`);
  const byId = new Map(at.map((i) => [idOf(lines[i]), lines[i]]));
  const keep = PAGES_SCENES.map((id) => byId.get(id) ?? (() => { throw new Error(`${file}: no channel ${id}`); })());
  lines.splice(at[0], at.length, ...keep);
  fs.writeFileSync(p, edit(lines.join('\n')));
}

cutChannels('channels.js');
cutChannels('index.html', (s) => {
  const from = /q\.get\('scene'\) \|\| '[^']+'/;
  if (!from.test(s)) throw new Error('index.html: default scene line not found');
  return s.replace(from, `q.get('scene') || '${PAGES_SCENES[0]}'`);
});
console.log(`pages: ${OUT} (${PAGES_SCENES.join(', ')})`);
