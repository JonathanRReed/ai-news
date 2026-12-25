import { describe, expect, test } from 'bun:test';
import {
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
