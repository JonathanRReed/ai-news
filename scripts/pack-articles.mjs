import { mkdirSync, readFileSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { packedEntry, packedId, packPath } from '../src/lib/packedArticle.js';
import { checkBuiltLinks } from './check-built-links.mjs';

// Fixed order keeps previously packed prefixes in use as the archive grows.
// Reserve every bucket and exclusion, so changing link ranks or filling an
// empty bucket cannot move the cutoff. Recompute from the plain build each time.
export function archivePrefixes(plainFiles, counts, ruleBudget) {
  const prefixes = [];
  let covered = 0;
  for (const digit of '0123456789abcdef') {
    if (!counts[digit]) continue;
    prefixes.push(digit);
    covered += counts[digit];
    const exclusions = ruleBudget - prefixes.length;
    const published = plainFiles - covered + Math.min(covered, prefixes.length * 64 + exclusions);
    if (published <= 15_000) break;
  }
  return prefixes;
}

export function checkFileCount(count) {
  // Called after packing. Above the target all populated prefixes are already in use.
  if (count >= 16_000) throw new Error(`${count} files after packing every available UUID prefix. Pack older daily digests or other growing route families before Cloudflare Pages reaches 20,000 files.`);
}

function writePack(root, path, ids) {
  const index = {};
  const chunks = [];
  let offset = 0;
  const page = (id) => join(root, 'article', id, 'index.html');
  for (const id of ids) {
    const html = readFileSync(page(id));
    const hash = createHash('sha256').update(html).digest('hex');
    const compressed = gzipSync(html);
    index[id] = [offset, compressed.length, hash];
    offset += compressed.length;
    chunks.push(compressed);
  }
  const bytes = Buffer.concat([Buffer.from(JSON.stringify(index) + '\n'), ...chunks]);
  if (bytes.length > 4 * 1024 * 1024) throw new Error(`Article pack ${path} exceeds 4 MiB. Increase the bucket count.`);
  writeFileSync(join(root, path), bytes);
  const saved = readFileSync(join(root, path));
  for (const id of ids) {
    const entry = packedEntry(saved, id);
    if (!entry || !gunzipSync(entry.gzip).equals(readFileSync(page(id)))) throw new Error(`Article mismatch: ${id}`);
    unlinkSync(page(id));
    rmdirSync(join(root, 'article', id));
  }
}

export async function packArticles(root) {
  // Check every link while the original HTML is still present. Keep homepage
  // links and the first story list static, then prefer the most linked records.
  const required = new Set();
  const recent = new Set();
  const links = new Map();
  const { pages, failures } = await checkBuiltLinks(root, (file, path) => {
    const id = packedId('/' + path);
    if (!id) return;
    if (file === 'index.html') required.add(id);
    if (file === 'stories/index.html') recent.add(id);
    links.set(id, (links.get(id) ?? 0) + 1);
  });
  if (failures.length) throw new Error(`Broken internal links: ${JSON.stringify(failures)}`);
  console.log(`Checked internal links across ${pages} built pages.`);

  const routesPath = join(root, '_routes.json');
  const routes = JSON.parse(readFileSync(routesPath, 'utf8'));
  const plainFiles = readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).length;
  const ids = readdirSync(join(root, 'article')).filter((id) => packedId('/article/' + id)).sort();
  const counts = {};
  for (const id of ids) counts[id[0]] = (counts[id[0]] ?? 0) + 1;
  const ruleBudget = 100 - routes.include.length - routes.exclude.length;
  const prefixes = archivePrefixes(plainFiles, counts, ruleBudget);
  routes.include.push(...prefixes.map((digit) => `/article/${digit}*`));
  const selected = (id) => prefixes.includes(id[0]);

  for (const rule of readFileSync(join(root, '_redirects'), 'utf8').split('\n')) {
    const id = packedId(rule.split(' ')[0]);
    if (id) required.add(id);
  }
  const available = ruleBudget - prefixes.length;
  const keep = new Set([...required].filter(selected));
  if (keep.size > available) throw new Error('Static article routes exceed the Pages rule budget');
  const ranked = [...links].sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
  for (const id of [...recent, ...ranked.map(([id]) => id)]) {
    if (keep.size >= available) break;
    if (selected(id)) keep.add(id);
  }
  routes.exclude.push(...[...keep].sort().map((id) => `/article/${id}*`));

  const packed = ids.filter((id) => selected(id) && !keep.has(id));
  const packs = Map.groupBy(packed, packPath);
  const files = plainFiles - packed.length + packs.size;
  checkFileCount(files);
  mkdirSync(join(root, 'article-packs'));
  for (const [path, group] of packs) writePack(root, path, group);
  writeFileSync(routesPath, JSON.stringify(routes, null, 2) + '\n');
  console.log(`Verified ${packed.length} article pages in ${packs.size} packs. Publishing ${files} files.`);
}

if (import.meta.main) await packArticles('dist');
