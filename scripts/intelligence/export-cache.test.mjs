import { describe, expect, test } from 'bun:test';
import {
  assertExportAliases,
  collectArticles,
  collectLegacyArticles,
  collectRouteAliases,
  collectSourceHealth,
  exportLegacyArticles,
} from './export-cache.mjs';
import deepMindSourceUrls from '../../src/data/deepmind-source-urls.json';
import titleCorrections from '../../src/data/title-corrections.json';
import { sources } from '../../config/intelligence-sources.mjs';

const rows = [
  {
    id: '11111111-1111-5111-8111-111111111111',
    legacy_id: 'legacy-a',
    entity_name: 'Example Lab',
    title: 'Newest',
    canonical_url: 'https://example.com/newest',
    published_at: '2026-08-30T12:00:00.000Z',
    excerpt: 'Newest summary',
    content: null,
    source_url: 'https://example.com/feed.xml',
    source_key: 'example-news',
    item_type: 'api_change',
  },
  {
    id: '22222222-2222-5222-8222-222222222222',
    legacy_id: null,
    entity_name: 'Example Lab',
    title: 'Middle',
    canonical_url: 'https://example.com/middle',
    published_at: '2026-08-30T11:00:00.000Z',
    excerpt: null,
    content: null,
    source_url: 'https://example.com/feed.xml',
    source_key: 'example-news',
  },
  {
    id: '33333333-3333-5333-8333-333333333333',
    legacy_id: 'legacy-c',
    entity_name: 'Example Lab',
    title: 'Oldest',
    canonical_url: 'https://example.com/oldest',
    published_at: '2026-08-30T10:00:00.000Z',
    excerpt: null,
    content: null,
    source_url: 'https://example.com/feed.xml',
    source_key: 'example-news',
  },
];

const manifestSources = [{
  sourceKey: 'example-news',
  officialUrl: 'https://example.com/news',
  endpointUrl: 'https://example.com/feed.xml',
  allowedHosts: [],
}];

describe('exportLegacyArticles', () => {
  test('uses keyset pagination and emits every row once', async () => {
    const queries = [];
    const client = {
      async selectRows(_view, query) {
        queries.push(query);
        if (!query.or) return rows.slice(0, 2);
        return rows.slice(2);
      },
    };

    const pages = [];
    for await (const page of exportLegacyArticles({ client, pageSize: 2, manifestSources })) {
      pages.push(page);
    }

    expect(pages.flat().map(({ id }) => id)).toEqual([
      'legacy-a',
      rows[1].id,
      'legacy-c',
    ]);
    expect(pages.flat().every(({ source_key: sourceKey }) => sourceKey === 'example-news')).toBeTrue();
    expect(queries[0].select.split(',')).toContain('item_type');
    expect(pages[0][0].item_type).toBe('api_change');
    expect(queries[1].or).toContain('published_at.lt.2026-08-30T11:00:00.000Z');
    expect(queries[1].or).toContain(`id.lt.${rows[1].id}`);
  });

  test('refuses to publish a canonical URL outside its source policy', async () => {
    const client = {
      async selectRows() {
        return [{ ...rows[0], canonical_url: 'https://attacker.example/payload' }];
      },
    };
    await expect(collectLegacyArticles({ client, pageSize: 10, manifestSources }))
      .rejects.toThrow('source URL is outside declared HTTPS hosts');
  });

  test('exports only exact verified DeepMind replacements for retired hosts', async () => {
    const verified = deepMindSourceUrls.find(({ from }) => from.includes('appspot.com'));
    const manifestSources = [sources.find(({ sourceKey }) => sourceKey === 'deepmind-blog')];
    const row = {
      ...rows[0],
      legacy_id: verified.id,
      source_key: 'deepmind-blog',
      canonical_url: verified.from,
    };
    const client = { async selectRows() { return [row]; } };
    const articles = await collectLegacyArticles({ client, manifestSources });
    expect(articles[0].url).toBe(verified.to);
    const unknown = { ...row, canonical_url: `${verified.from}unverified` };
    await expect(collectLegacyArticles({
      client: { async selectRows() { return [unknown]; } },
      manifestSources,
    })).rejects.toThrow('source URL is outside declared HTTPS hosts');
  });

  test('exports route aliases with keyset pagination', async () => {
    const client = {
      async selectRows(_view, query) {
        if (!query.legacy_id) {
          return [
            { legacy_id: 'a', destination_path: '/article/a' },
            { legacy_id: 'b', destination_path: '/article/b' },
          ];
        }
        return [{ legacy_id: 'c', destination_path: '/article/c' }];
      },
    };

    const aliases = await collectRouteAliases({ client, pageSize: 2 });
    expect(aliases.map(({ legacy_id }) => legacy_id)).toEqual(['a', 'b', 'c']);
  });
});

test('exports a verified publication correction without changing the stored identity', async () => {
  const row = { ...rows[0], id: 'e4fb6b08-0233-54a1-8c6e-6cfb429c0299', legacy_id: null, entity_name: 'Cohere', source_key: 'cohere-sitemap', source_url: 'https://cohere.com/sitemap.xml', canonical_url: 'https://cohere.com/blog/ai-in-oil-and-gas', published_at: '2026-09-30T00:00:00Z' };
  const result = await collectLegacyArticles({ client: { async selectRows() { return [row]; } }, manifestSources: sources });
  expect(result[0].published_at).toBe('2025-01-29T15:38:00.000Z');
  expect(result[0].id).toBe(row.id);
  expect(row.published_at).toBe('2026-09-30T00:00:00Z');
});

test('exports the verified title with its stored value and preserves later titles', async () => {
  const { sourceKey, url, recorded, title } = titleCorrections[0];
  const row = { ...rows[0], source_key: sourceKey, canonical_url: url, title: recorded };
  const client = { async selectRows() { return [row]; } };
  expect((await collectLegacyArticles({ client }))[0]).toMatchObject({ title, stored_title: recorded });
  row.title = 'A different title';
  expect((await collectLegacyArticles({ client }))[0]).not.toHaveProperty('stored_title');
});

describe('collectArticles', () => {
  // Answers like the database view: chosen fields only, by page or by id.
  function viewClient(stored) {
    const reads = [];
    const pick = (row, select) => Object.fromEntries(select.split(',').map((field) => [field, row[field] ?? null]));
    return {
      reads,
      async selectRows(_view, { select, limit, or, id }) {
        reads.push(id ? id.slice(4, -1).split(',') : select.includes('content') ? 'full page' : 'light page');
        if (id) return stored.filter((row) => id.includes(row.id)).map((row) => pick(row, select));
        const start = or ? stored.findIndex((row) => or.includes(`id.lt.${row.id}`)) + 1 : 0;
        return stored.slice(start, start + limit).map((row) => pick(row, select));
      },
    };
  }
  const before = rows.map((row, index) => ({ ...row, content: `Text ${index}` }));
  const full = (stored) => collectLegacyArticles({ client: viewClient(stored), manifestSources });
  const light = async (stored, previousArticles, pageSize = 2, run = { event: 'schedule', now: '2026-12-26T06:29:00Z' }) => {
    const client = viewClient(stored);
    const articles = await collectArticles({ client, previousArticles, pageSize, manifestSources, ...run });
    return { articles: JSON.stringify(articles), reads: client.reads };
  };

  test('reads no text when nothing changed', async () => {
    const result = await light(before, await full(before));
    expect(result.articles).toBe(JSON.stringify(await full(before)));
    expect(result.reads).toEqual(['light page', 'light page']);
  });

  const changedId = before[1].id;
  test.each([
    ['title', 'Edited title'],
    ['excerpt', 'Edited summary'],
    ['canonical_url', 'https://example.com/moved'],
    ['published_at', '2026-08-30T10:30:00.000Z'],
    ['entity_name', 'Renamed Lab'],
    ['source_url', 'https://example.com/other.xml'],
    ['source_type', 'web'],
    ['item_type', 'research'],
  ])('gives the full export again when %s changes', async (field, value) => {
    const after = before.map((row) => (row.id === changedId ? { ...row, [field]: value, content: 'Edited text' } : row));
    const result = await light(after, await full(before));
    expect(result.articles).toBe(JSON.stringify(await full(after)));
    expect(result.reads.at(-1)).toEqual([changedId]);
  });

  test('follows new and removed stories, and a correction that changes the exported form', async () => {
    const previous = await full(before.slice(1));
    previous[1].title = 'What an older correction file made of it';
    const after = [before[0], before[2]];
    const result = await light(after, previous);
    expect(result.articles).toBe(JSON.stringify(await full(after)));
    expect(result.reads.at(-1)).toEqual([before[0].id, before[2].id]);
  });

  test.each([
    [250, ['light page', 100, 100, 50]],
    [1_001, ['light page', 'light page', ...Array(5).fill('full page')]],
  ])('reads every text of %d new stories', async (count, reads) => {
    const many = Array.from({ length: count }, (_, index) => ({
      ...before[0], id: `row-${String(index).padStart(4, '0')}`, legacy_id: null, canonical_url: `https://example.com/${index}`, content: index ? `Text ${index}` : null,
    }));
    const result = await light(many, [], 1_000);
    expect(result.articles).toBe(JSON.stringify(await full(many)));
    expect(result.reads.map((read) => (Array.isArray(read) ? read.length : read))).toEqual(reads);
  });

  test.each([
    ['schedule', '06:29', 'Text 1'],
    ['schedule', '18:22', 'Text 1'],
    ['schedule', '00:37', 'Edited text'],
    ['schedule', '05:59', 'Edited text'],
    ['workflow_dispatch', '14:42', 'Edited text'],
    [undefined, '14:42', 'Edited text'],
  ])('when only the text was edited, a run by %s at %s exports: %s', async (event, time, text) => {
    const after = before.map((row) => (row.id === changedId ? { ...row, content: 'Edited text' } : row));
    const { articles } = await light(after, await full(before), 2, { event, now: `2026-12-26T${time}:00Z` });
    expect(JSON.parse(articles).find(({ id }) => id === changedId).content).toBe(text);
  });

  test.each([
    ['a different revision', (row) => ({ ...row, title: 'Edited title', content: 'Edited text' })],
    ['a missing text field', (row) => ({ ...row, content: undefined })],
    ['a repeated story', (_row, other) => other],
  ])('stops when the text read returns %s', async (_label, change) => {
    const client = viewClient(before);
    const { selectRows } = client;
    client.selectRows = async (view, query) => {
      const result = await selectRows(view, query);
      if (query.id) result[0] = change(result[0], result[1]);
      return result;
    };
    await expect(collectArticles({ client, previousArticles: [], manifestSources, event: 'schedule', now: '2026-12-26T06:29:00Z' }))
      .rejects.toThrow('a story changed');
  });

  test('stops when a story disappears between the two reads', async () => {
    const client = viewClient(before);
    const { selectRows } = client;
    client.selectRows = async (view, query) => (query.id ? [] : selectRows(view, query));
    await expect(collectArticles({ client, previousArticles: [], manifestSources, event: 'schedule', now: '2026-12-26T06:29:00Z' })).rejects.toThrow('a story changed');
  });
});

test('source health comes with its read time, for inactive sources too, and never empty', async () => {
  const queries = [];
  const row = { source_key: 'example-news', active: false, health: 'inactive' };
  const read = (rows) => collectSourceHealth({
    client: { async selectRows(table, query) { queries.push([table, query]); return rows; } },
    now: () => new Date('2026-12-25T18:30:00Z'),
  });
  expect(await read([row])).toEqual({ read_at: '2026-12-25T18:30:00.000Z', sources: [row] });
  // Every field here is public, and the pages need all of them. No filter: inactive sources have a status too.
  expect(queries).toEqual([['intelligence_source_health_v1', {
    select: 'source_key,name,active,last_checked_at,last_success_at,last_item_at,consecutive_failures,health',
    order: 'source_key.asc',
    limit: 1000,
  }]]);
  await expect(read([])).rejects.toThrow('refusing to replace source health');
});

test('a lost alias is named in the export failure even when all articles remain', () => {
  const articles = [{ id: 'current' }];
  const previousAliases = [{ legacy_id: 'old-address', destination_path: '/article/current' }];
  expect(() => assertExportAliases(articles, [], previousAliases)).toThrow('old-address');
});
