import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { watchedPages } from '../../config/page-watch.mjs';
import { extractWatchedPage } from './extract-watched-page.mjs';
import { robotsAllows, watchedPageReader } from './fetch-watched-page.mjs';
import { watchPages } from './watch-pages.mjs';

const before = await readFile(new URL('./fixtures/watch-price-before.html', import.meta.url), 'utf8');
const after = await readFile(new URL('./fixtures/watch-price-after.html', import.meta.url), 'utf8');
const page = {
  key: 'example-pricing', entity: 'openai', name: 'Test pricing', url: 'https://example.com/pricing',
  selector: 'article#prices',
};
const normalized = extractWatchedPage(before, page);
const hash = (text) => createHash('sha256').update(text).digest('hex');
const response = (body, status = 200, contentType = 'text/html') => new Response(body, {
  status, headers: { 'content-type': contentType },
});

describe('watch extraction', () => {
  test('keeps the price on its model row and preserves an editorial date', () => {
    expect(normalized).toContain('example-1 | $1.00 | $4.00');
    expect(normalized).toContain('Current through January 1, 2027.');
    expect(normalized).toContain('See https://example.com/details?plan=api.');
    expect(extractWatchedPage(after, page)).toBe(normalized.replace('$1.00', '$1.50'));
  });

  test.each([
    ['whitespace and inline styling', before.replace('Prices per one million tokens.', '\n Prices per \n<strong>one</strong>  million tokens.\n')],
    ['reordered navigation', before.replace('<a>Models</a><a>Documentation</a>', '<a>Documentation</a><a>Models</a>')],
    ['rotating UI and script timestamps', before.replaceAll('2026-12-09T00:00:00Z', '2026-12-10T12:00:00Z').replace('Dec 9, 2026 00:00 UTC', 'Dec 10, 2026 12:00 UTC')],
    ['tracking and cache parameters', before.replace('utm_source=nav&amp;cb=123', 'utm_source=feed&amp;cb=456')],
  ])('ignores %s', (_description, fixture) => {
    expect(extractWatchedPage(fixture, page)).toBe(normalized);
  });

  test('supports Gemini fallback Markdown and the pricing table template', () => {
    const gemini = watchedPages.find(({ key }) => key === 'gemini-pricing');
    const markdown = `&gt; ## AI Agent Context
&gt; Unrelated documentation links

# API pricing

{% tab title=&quot;Standard&quot; %}
{% table %}
  * Model
  * Input

  ---

  * example-1
  * $1.00
{% /table %}
{% /tab %}`;
    const original = `<app-root></app-root><noscript><pre>${markdown}</pre></noscript>`;
    expect(extractWatchedPage(original, gemini)).toBe('API pricing\nStandard\nModel | Input\nexample-1 | $1.00\n');
    expect(extractWatchedPage(original.replace('$1.00', '$1.50'), gemini))
      .toContain('example-1 | $1.50');
  });
});

describe('watch fetch', () => {
  test('checks robots groups, wildcards, anchors, and allow ties', () => {
    const rules = `User-agent: *
Disallow: /pricing

User-agent: ai-news-page-watch
Disallow: /pricing*private
Disallow: /pricing/legacy$
Disallow: /pricing/%7Edrafts
Disallow: /pricing/public
Allow: /pricing/public`;
    const allows = (path) => robotsAllows(rules, new URL(path, page.url));
    expect(allows('/pricing')).toBe(true);
    expect(allows('/pricing?view=private')).toBe(false);
    expect(allows('/pricing/legacy')).toBe(false);
    expect(allows('/pricing/legacy/')).toBe(true);
    expect(allows('/pricing/~drafts')).toBe(false);
    expect(allows('/pricing/public')).toBe(true);
  });

  test('never requests a page disallowed by robots and shares the policy read', async () => {
    const requested = [];
    const reader = watchedPageReader(async (url, { headers }) => {
      requested.push(url);
      expect(headers['user-agent']).toBe('ai-news-page-watch/1.0');
      return response('User-agent: *\nDisallow: /pricing', 200, 'text/plain');
    });
    const results = await Promise.allSettled([reader(page), reader(page)]);
    expect(results.map(({ reason }) => reason?.message)).toEqual([
      'robots.txt disallows this page', 'robots.txt disallows this page',
    ]);
    expect(requested).toEqual(['https://example.com/robots.txt']);
  });

  test('rejects robots errors, redirects, oversized responses, and a body with no matching content', async () => {
    const cases = [
      [response(null, 503), response(before), /robots.txt returned HTTP 503/],
      [response('', 200, 'text/plain'), new Response(null, { status: 302, headers: { location: '/other' } }), /redirect limit/],
      [response('', 200, 'text/plain'), new Response(before, { headers: { 'content-type': 'text/html', 'content-length': '3000000' } }), /size limit/],
      [response('', 200, 'text/plain'), response('<main>Temporary outage</main>'), /nonempty content section/],
    ];
    for (const [robots, html, error] of cases) {
      const reader = watchedPageReader(async (url) => url.endsWith('/robots.txt') ? robots : html);
      await expect(reader(page)).rejects.toThrow(error);
    }
  });
});

describe('watch state', () => {
  let root;
  let log;
  let snapshot;
  let pending;
  const time = new Date('2026-12-09T12:00:00Z');
  const run = (body, status = 200) => watchPages({
    root, pages: [page], now: time,
    fetchImpl: async (url) => url.endsWith('/robots.txt')
      ? response('User-agent: *\nAllow: /', 200, 'text/plain') : response(body, status),
  });

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'watch-pages-'));
    log = join(root, 'src/data/page-changes.json');
    snapshot = join(root, 'data/page-watch/example-pricing.txt');
    pending = join(root, 'data/page-watch/pending/example-pricing.txt');
    await mkdir(join(root, 'src/data'), { recursive: true });
    await writeFile(log, '[]\n');
  });
  afterEach(async () => { await rm(root, { recursive: true, force: true }); });

  test('seeds a baseline, confirms a repeated price change, and preserves earlier observations', async () => {
    expect((await run(before))[0].status).toBe('baseline');
    expect(await readFile(log, 'utf8')).toBe('[]\n');
    expect((await run(after))[0].status).toBe('pending');
    expect(await readFile(snapshot, 'utf8')).toBe(normalized);
    expect(await readFile(log, 'utf8')).toBe('[]\n');
    expect((await run(after))[0].status).toBe('confirmed');
    const changed = extractWatchedPage(after, page);
    expect(await readFile(snapshot, 'utf8')).toBe(changed);
    const changes = JSON.parse(await readFile(log, 'utf8'));
    expect(changes).toEqual([{
      key: page.key, entity: 'openai', publisher: 'OpenAI', observer: 'AI News', name: page.name, url: page.url,
      detected_at: time.toISOString(), previous_hash: hash(normalized), new_hash: hash(changed),
      added: ['example-1 | $1.50 | $4.00'], removed: ['example-1 | $1.00 | $4.00'], truncated: false,
    }]);
    expect((await run(after))[0].status).toBe('unchanged');
    expect((await run(before))[0].status).toBe('pending');
    expect((await run(before))[0].status).toBe('confirmed');
    expect(JSON.parse(await readFile(log, 'utf8'))[0]).toEqual(changes[0]);
  });

  test('a failed fetch clears the pending candidate and preserves the baseline and log', async () => {
    expect((await run(null, 503))[0].status).toBe('failed');
    await expect(readFile(snapshot, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    expect((await run(before))[0].status).toBe('baseline');
    expect((await run(after))[0].status).toBe('pending');
    expect((await run(null, 503))[0]).toMatchObject({ status: 'failed', error: 'page returned HTTP 503' });
    expect(await readFile(snapshot, 'utf8')).toBe(normalized);
    await expect(readFile(pending, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    expect((await run(after))[0].status).toBe('pending');
    expect((await run(before))[0].status).toBe('unchanged');
    expect(await readFile(log, 'utf8')).toBe('[]\n');
  });

  test('bounds the excerpt and completes an interrupted promotion without a duplicate record', async () => {
    const larger = after.replace('</table>', '</table>' + Array.from({ length: 12 }, (_, i) => `<p>${i} ${'字'.repeat(310)}</p>`).join(''));
    await run(before);
    await run(larger);
    await run(larger);
    const saved = await readFile(log, 'utf8');
    const [record] = JSON.parse(saved);
    expect(record.added).toHaveLength(8);
    expect(record.added[1]).toBe('0 ' + '字'.repeat(298));
    expect(record.truncated).toBe(true);
    await writeFile(pending, await readFile(snapshot, 'utf8'));
    await writeFile(snapshot, normalized);
    expect((await run(larger))[0].status).toBe('unchanged');
    expect(await readFile(snapshot, 'utf8')).toBe(extractWatchedPage(larger, page));
    expect(await readFile(log, 'utf8')).toBe(saved);
  });
});
