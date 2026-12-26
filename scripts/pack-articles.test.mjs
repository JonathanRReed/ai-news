import { expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { archivePrefixes, packArticles, checkFileCount } from './pack-articles.mjs';
import { packedEntry, packPath } from '../src/lib/packedArticle.js';

test('the same build keeps one prefix and skips digits with no stories', () => {
  expect(archivePrefixes(0, {}, 98)).toEqual([]);
  expect(archivePrefixes(12_022, { 0: 480, 1: 490 }, 98)).toEqual(['0']);
  expect(archivePrefixes(12_022, { 0: 0, a: 510 }, 98)).toEqual(['a']);
  expect(archivePrefixes(16_000, { 0: 500, 2: 1500 }, 98)).toEqual(['0', '2']);
});

test('the cutoff changes by one digit as a build grows or shrinks', () => {
  // One digit saves 500 files less 64 packs and 97 exclusions.
  const choose = (files) => archivePrefixes(files, { 0: 500, 1: 500, 2: 500 }, 98);
  expect(choose(15_338)).toEqual(['0']);
  expect(choose(15_339)).toEqual(['0']);
  expect(choose(15_340)).toEqual(['0', '1']);
  expect(choose(15_339)).toEqual(['0']);
});

test('all 16 digits can pack before the hard stop', () => {
  const digits = [...'0123456789abcdef'];
  const counts = Object.fromEntries(digits.map((digit) => [digit, 1_000]));
  expect(archivePrefixes(30_893, counts, 98)).toEqual(digits);
  expect(archivePrefixes(30_894, counts, 98)).toEqual(digits);
});

test('a build stops with 4,000 files still to spare', () => {
  expect(() => checkFileCount(15_999)).not.toThrow();
  expect(() => checkFileCount(16_000)).toThrow('20,000');
});

test('static links, redirects and MCP survive packing and the rule count stays in budget', async () => {
  const root = mkdtempSync(join(tmpdir(), 'news-pack-'));
  const write = (path, text) => writeFileSync(join(root, path), text);
  try {
    const ids = Array.from({ length: 101 }, (_, n) => '0a8aedb6-46bc-5c62-84be-' + String(n).padStart(12, '0'));
    const links = ids.map((id) => `<a href="/article/${id}/">link</a>`);
    for (const id of ids) {
      mkdirSync(join(root, 'article', id), { recursive: true });
      write(`article/${id}/index.html`, `<title>${id} π</title>`);
    }
    const outside = 'f' + ids[0].slice(1);
    mkdirSync(join(root, 'article', outside));
    write(`article/${outside}/index.html`, 'plain');
    mkdirSync(join(root, 'stories'));
    write('index.html', links[100] + `<a href="/article/${outside}/">other prefix</a>`);
    write('stories/index.html', links[99]);
    write('other.html', links.join('') + links[97]);
    write('_redirects', `/article/${ids[98]}/ /article/${ids[0]}/ 301\n`);
    write('_routes.json', JSON.stringify({ version: 1, include: ['/article/provider-*', '/mcp'], exclude: [] }));
    await packArticles(root);
    const routes = JSON.parse(readFileSync(join(root, '_routes.json'), 'utf8'));
    expect(routes.include).toEqual(['/article/provider-*', '/mcp', '/article/0*']);
    expect(routes.exclude.length).toBe(97);
    expect(routes.exclude).not.toContain(`/article/${outside}*`);
    expect(readFileSync(join(root, 'article', outside, 'index.html'), 'utf8')).toBe('plain');
    for (const id of ids.slice(97)) {
      expect(routes.exclude).toContain(`/article/${id}*`);
      expect(existsSync(join(root, 'article', id, 'index.html'))).toBe(true);
    }
    for (const id of ids.slice(93, 97)) {
      expect(existsSync(join(root, 'article', id))).toBe(false);
      const pack = readFileSync(join(root, packPath(id)));
      const { gzip, etag } = packedEntry(pack, id);
      const html = `<title>${id} π</title>`;
      expect(gunzipSync(gzip).toString()).toBe(html);
      expect(etag).toBe(`"${createHash('sha256').update(html).digest('hex')}"`);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});
