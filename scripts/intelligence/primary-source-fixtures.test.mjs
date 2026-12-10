import { describe, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { URL } from 'node:url';
import { sources } from '../../config/intelligence-sources.mjs';
import { fetchSource } from './fetch-source.mjs';
import { normalizeItem } from './normalize.mjs';
import { parseChangelogSections, parsePageMetadata } from './parse-sitemap.mjs';

const fixture = (name) => readFile(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const sourceFor = (key) => sources.find(({ sourceKey }) => sourceKey === key);

function siteFetch(pages) {
  return async (url) => {
    const body = pages[url.toString()];
    return new globalThis.Response(body ?? 'missing', {
      status: body === undefined ? 404 : 200,
      headers: { 'content-type': url.toString().endsWith('.xml') ? 'application/xml' : 'text/html' },
    });
  };
}

describe('Z.AI release notes changelog', () => {
  const source = sourceFor('z-ai-release-notes');
  const pageUrl = 'https://docs.z.ai/release-notes/new-released';

  test('emits one item per dated section with its anchor', async () => {
    const items = parseChangelogSections(source, await fixture('zai-new-released.html'), pageUrl);

    expect(items.map(({ url }) => new URL(url).hash)).toEqual([
      '#2026-08-26', '#2026-08-18', '#2026-06-16', '#2026-04-07',
      '#2026-02-12', '#2026-01-14', '#2025-12-22', '#2025-09-30',
    ]);
    expect(items[0]).toMatchObject({
      external_id: `${pageUrl}#2026-08-26`,
      title: 'GLM-5.3-Flash',
      published_at: '2026-08-26T00:00:00.000Z',
      source_url: 'https://docs.z.ai/sitemap.xml',
    });
    expect(items[7]).toMatchObject({
      url: `${pageUrl}#2025-09-30`,
      title: 'GLM-4.6',
      published_at: '2025-09-30T00:00:00.000Z',
    });
    expect(items[0].summary.length).toBeLessThanOrEqual(281);
    expect(items.every(({ summary }) => !summary.includes('Was this page helpful'))).toBe(true);
  });
});

describe('xAI news sitemap', () => {
  const source = sourceFor('xai-news-sitemap');

  test('dates articles from datePublished and strips the site suffix', async () => {
    const legacy = { ...source, endpointUrl: 'https://x.ai/sitemap.xml' };
    const result = await fetchSource(legacy, {
      fetchImpl: siteFetch({
        'https://x.ai/sitemap.xml': await fixture('xai-sitemap.xml'),
        'https://x.ai/news/grok-voice-3': await fixture('xai-grok-voice-3.html'),
        'https://x.ai/news/grok-4-7': await fixture('xai-grok-4-7.html'),
      }),
    });

    expect(result.items.map(({ url, title, published_at }) => ({ url, title, published_at }))).toEqual([
      { url: 'https://x.ai/news/grok-voice-3', title: 'Introducing Grok Voice 3.0', published_at: '2026-10-14T00:00:00.000Z' },
      { url: 'https://x.ai/news/grok-4-7', title: 'Introducing Grok 4.7', published_at: '2026-09-21T00:00:00.000Z' },
    ]);
  });

  test('follows the publisher split across the SpaceXSI and Grok sitemaps', async () => {
    const grok = sourceFor('xai-grok-news-sitemap');
    const voiceUrl = 'https://grok.com/news/grok-voice-3';
    const launchUrl = 'https://spacexsi.com/news/grok-4-7';
    const newUrl = 'https://grok.com/news/the-total-economic-impact-of-grok-build';
    const fetchImpl = siteFetch({
      'https://spacexsi.com/sitemap.xml': await fixture('xai-spacexsi-sitemap.xml'),
      'https://grok.com/sitemap.xml': await fixture('xai-grok-sitemap.xml'),
      [launchUrl]: await fixture('xai-moved-grok-4-7.html'),
      [voiceUrl]: await fixture('xai-moved-grok-voice-3.html'),
      [newUrl]: await fixture('xai-grok-economic-impact.html'),
    });

    expect(source.endpointUrl).toBe('https://spacexsi.com/sitemap.xml');
    expect(grok.endpointUrl).toBe('https://grok.com/sitemap.xml');
    const spacexResult = await fetchSource(source, { fetchImpl });
    const grokResult = await fetchSource(grok, { fetchImpl });

    expect(spacexResult.status).toBe('success');
    expect(spacexResult.items).toHaveLength(1);
    expect(spacexResult.items[0]).toMatchObject({
      url: launchUrl,
      title: 'Introducing Grok 4.7',
      published_at: '2026-09-21T00:00:00.000Z',
    });
    expect(grokResult.status).toBe('success');
    expect(grokResult.items.map(({ url }) => url)).toEqual([newUrl, voiceUrl]);
    expect(grokResult.items[1]).toMatchObject({
      title: 'Introducing Grok Voice 3.0',
      published_at: '2026-10-14T00:00:00.000Z',
    });
    expect(parsePageMetadata(grok, '<title>Undated post | Grok</title>',
      voiceUrl, { lastModified: '2026-10-14' })).toBeNull();
  });
});

describe('DeepSeek API news sitemap', () => {
  const source = sourceFor('deepseek-api-news');
  const base = 'https://api-docs.deepseek.com/news/';

  test('dates pages from the page label', async () => {
    const result = await fetchSource(source, {
      fetchImpl: siteFetch({
        'https://api-docs.deepseek.com/sitemap.xml': await fixture('deepseek-api-docs-sitemap.xml'),
        [`${base}news260910`]: await fixture('deepseek-news260910.html'),
        [`${base}news260821`]: await fixture('deepseek-news260821.html'),
        [`${base}news0725`]: await fixture('deepseek-news0725.html'),
      }),
    });

    const byUrl = Object.fromEntries(result.items.map((item) => [item.url, item]));
    expect(byUrl[`${base}news260910`]).toMatchObject({
      title: 'DeepSeek-V4.1-Flash: Smarter, Faster, More Efficient',
      published_at: '2026-09-10T00:00:00.000Z',
    });
    expect(byUrl[`${base}news260821`]).toMatchObject({
      title: 'DeepSeek-V4-Flash-Vision-Exp Release: Multimodal API Now Live',
      published_at: '2026-08-21T00:00:00.000Z',
    });
    expect(byUrl[`${base}news0725`].published_at).toBe('2024-07-25T00:00:00.000Z');
    expect(result.items).toHaveLength(3);
  });

  test('falls back to a six-digit slug only and never guesses a year', async () => {
    const unlabeled = (html) => html.replace(/ \d{4}\/\d{2}\/\d{2}<\/a>/, '</a>');
    const dated = parsePageMetadata(source, unlabeled(await fixture('deepseek-news260910.html')), `${base}news260910`);
    const ambiguous = parsePageMetadata(source, unlabeled(await fixture('deepseek-news0725.html')), `${base}news0725`);

    expect(dated.published_at).toBe('2026-09-10T00:00:00.000Z');
    expect(ambiguous).toBeNull();
  });
});

describe('Qwen Research feed', () => {
  const source = sourceFor('qwen-research');

  // Every post lives at /blog?id=<slug>. The query string is the only thing
  // that tells two posts apart, so it has to survive into the stored URL and id.
  test('keeps one record per post when the post is named by a query string', async () => {
    const result = await fetchSource(source, {
      fetchImpl: siteFetch({ 'https://qwen.ai/research/rss': await fixture('qwen-research-rss.xml') }),
      now: '2026-12-03T00:00:00.000Z',
    });
    expect(result.status).toBe('success');

    const items = result.items.map((item) => normalizeItem(item, { ...source, entityName: 'Alibaba Qwen' }));
    expect(items.map(({ canonical_url }) => canonical_url)).toEqual([
      'https://qwen.ai/blog?id=qwen4-max',
      'https://qwen.ai/blog?id=qwen-image-2.1',
      'https://qwen.ai/blog?id=qwen3asr',
    ]);
    expect(new Set(items.map(({ id }) => id)).size).toBe(3);
    expect(items[0]).toMatchObject({
      title: 'Qwen4-Max: Your New Teammate Has Arrived',
      published_at: '2026-11-16T02:00:00.000Z',
      source_url: 'https://qwen.ai/research/rss',
    });
    expect(items[2].title).toBe('Qwen3-ASR & Qwen3-ForcedAligner is Now Open Sourced');
  });
});
