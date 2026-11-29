// Removes development-only test sectors (status "dev") from the production build.
import { readFileSync, rmSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const dist = join(import.meta.dirname, '..', 'dist');
const regPath = join(dist, 'data', 'sectors.json');
const reg = JSON.parse(readFileSync(regPath, 'utf8'));
const dev = reg.sectors.filter((s) => s.status === 'dev').map((s) => s.slug);
for (const slug of dev) {
  const dir = join(dist, 'data', slug);
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
}
reg.sectors = reg.sectors.filter((s) => s.status !== 'dev');
writeFileSync(regPath, JSON.stringify(reg, null, 1));
console.log(dev.length ? `postbuild: removed test sector(s) ${dev.join(', ')} from dist/` : 'postbuild: nothing to remove');

// Offline copy for the installed app: list the files the service worker stores on install
// (app code, styles, icons, hero photos and the live sectors' core data; share prices are stored as viewed).
const list = (dir) => (existsSync(join(dist, dir)) ? readdirSync(join(dist, dir)).map((f) => `${dir}/${f}`) : []);
const live = reg.sectors.filter((s) => s.status === 'live').map((s) => s.slug);
const precache = [
  'index.html',
  'manifest.webmanifest',
  ...list('assets'),
  ...list('brand').filter((f) => /icon|logo/.test(f)),
  ...list('images/sectors').filter((f) => f.endsWith('-800.webp') || f.endsWith('-1376.webp')),
  'data/sectors.json',
  ...live.flatMap((slug) => ['sector', 'companies', 'metrics', 'facts'].map((f) => `data/${slug}/${f}.json`)),
];
writeFileSync(join(dist, 'precache.json'), JSON.stringify(precache));
console.log(`postbuild: offline list has ${precache.length} files`);
