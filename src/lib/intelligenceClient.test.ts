import { describe, expect, setSystemTime, test } from 'bun:test';
import {
  boundedSearchTerms,
  fetchIntelligencePage,
  MAX_SEARCH_QUERY_LENGTH,
  MAX_SEARCH_TERM_LENGTH,
  MAX_SEARCH_TERMS,
  normalizeSearchInput,
  normalizeSearchQuery,
} from './intelligenceClient.js';
import { admittedArticles } from './articleAdmission.js';
import { toArticle } from './articleCompatibility.js';
import type { FeedItem } from '../types/intelligence.js';

function feedItem(index: number): FeedItem {
  return {
    id: `${String(index).padStart(8, '0')}-1111-5111-8111-111111111111`,
    legacy_id: index === 0 ? 'legacy-newest' : null,
    canonical_url: `https://example.com/${index}`,
    title: `Item ${index}`,
    excerpt: `Summary ${index}`,
    content: null,
    item_type: 'announcement',
    published_at: new Date(Date.UTC(2026, 7, 30, 12, 0, -index)).toISOString(),
    source_key: 'example-news',
    source_name: 'Example News',
    source_url: 'https://example.com/feed.xml',
    source_type: 'rss_official',
    entity_id: 'aaaaaaaa-1111-5111-8111-111111111111',
    entity_slug: 'example-lab',
    entity_name: 'Example Lab',
    entity_type: 'lab',
    event_id: null,
    event_slug: null,
    event_title: null,
    event_significance: null,
    significance_reason: null,
  };
}

const staticArticles = [
  {
    id: 'cached-a',
    company: 'Example Lab',
    title: 'Cached A',
    url: 'https://example.com/cached-a',
    published_at: '2026-08-29T00:00:00.000Z',
    source_type: 'rss_official',
  },
];

describe('fetchIntelligencePage', () => {
  test('builds an encoded keyset query and returns a tuple cursor', async () => {
    let requestedUrl = '';
    const rows = Array.from({ length: 21 }, (_, index) => feedItem(index));
    const result = await fetchIntelligencePage(
      { company: 'Example Lab', q: 'model release' },
      null,
      {
        supabaseUrl: 'https://project.supabase.co',
        anonKey: 'public-key',
        staticArticles,
        fetchImpl: async (url) => {
          requestedUrl = String(url);
          return Response.json(rows);
        },
      },
    );

    expect(result.state).toBe('live');
    expect(result.data).toHaveLength(20);
    expect(result.nextCursor).toEqual({
      publishedAt: rows[19].published_at,
      id: rows[19].id,
    });
    const url = new URL(requestedUrl);
    expect(url.pathname).toBe('/rest/v1/intelligence_feed_v1');
    expect(url.searchParams.get('entity_name')).toBe('eq.Example Lab');
    expect(url.searchParams.get('and')).toContain('title.ilike.*model*');
    expect(url.searchParams.get('limit')).toBe('21');
    expect(url.searchParams.get('select')?.split(',')).not.toContain('content');
  });

  test('adds a strict tuple filter for the next live page', async () => {
    let requestedUrl = '';
    const cursor = {
      publishedAt: '2026-08-30T11:00:00.000Z',
      id: 'bbbbbbbb-1111-5111-8111-111111111111',
    };
    await fetchIntelligencePage({}, cursor, {
      supabaseUrl: 'https://project.supabase.co',
      anonKey: 'public-key',
      staticArticles,
      fetchImpl: async (url) => {
        requestedUrl = String(url);
        return Response.json([]);
      },
    });

    const filter = new URL(requestedUrl).searchParams.get('or');
    expect(filter).toContain(`published_at.lt.${cursor.publishedAt}`);
    expect(filter).toContain(`id.lt.${cursor.id}`);
  });

  test('falls back to the verified cache and reports degraded state on live failure', async () => {
    const result = await fetchIntelligencePage({}, null, {
      supabaseUrl: 'https://project.supabase.co',
      anonKey: 'public-key',
      staticArticles,
      fetchImpl: async () => new Response('unavailable', { status: 503 }),
    });

    expect(result.state).toBe('degraded');
    expect(result.data[0]).toMatchObject({ legacy_id: 'cached-a', entity_name: 'Example Lab' });
    expect(result.cacheFreshness).toBe('2026-08-29T00:00:00.000Z');
  });

  test('merges a newer verified cache row ahead of an older live first page', async () => {
    const newerStatic = [{
      id: 'cached-newer',
      company: 'Example Lab',
      title: 'Newest verified update',
      url: 'https://example.com/newest-verified',
      published_at: '2026-09-01T12:00:00.000Z',
      source_type: 'rss_official',
    }];
    const olderLive = feedItem(0);
    olderLive.published_at = '2026-08-31T12:00:00.000Z';

    const result = await fetchIntelligencePage({}, null, {
      supabaseUrl: 'https://project.supabase.co',
      anonKey: 'public-key',
      staticArticles: newerStatic,
      fetchImpl: async () => Response.json([olderLive]),
    });

    expect(result.state).toBe('live');
    expect(result.data.map(item => item.title)).toEqual([
      'Newest verified update',
      olderLive.title,
    ]);
    expect(result.cacheFreshness).toBe('2026-09-01T12:00:00.000Z');
  });

  test('prefers live content when cache and live rows share a canonical URL', async () => {
    const live = feedItem(0);
    const cached = {
      id: 'cached-copy',
      company: 'Example Lab',
      title: 'Stale cached title',
      url: live.canonical_url,
      published_at: live.published_at,
      source_type: 'rss_official',
      item_type: 'research',
    };
    const result = await fetchIntelligencePage({}, null, {
      supabaseUrl: 'https://project.supabase.co',
      anonKey: 'public-key',
      staticArticles: [cached],
      fetchImpl: async () => Response.json([live]),
    });

    expect(result.data).toHaveLength(1);
    expect(result.data[0]?.title).toBe(live.title);
    expect(result.data[0]?.item_type).toBe('announcement');
  });

  test('uses the last displayed merged row as the next-page cursor', async () => {
    const liveRows = [feedItem(0), feedItem(1), feedItem(2)];
    const newerStatic = [{
      id: 'cached-newer',
      company: 'Example Lab',
      title: 'Newest verified update',
      url: 'https://example.com/newest-verified',
      published_at: '2026-09-01T12:00:00.000Z',
      source_type: 'rss_official',
    }];
    const result = await fetchIntelligencePage({}, null, {
      supabaseUrl: 'https://project.supabase.co',
      anonKey: 'public-key',
      staticArticles: newerStatic,
      pageSize: 2,
      fetchImpl: async () => Response.json(liveRows),
    });

    expect(result.data.map(item => item.title)).toEqual([
      'Newest verified update',
      liveRows[0].title,
    ]);
    expect(result.nextCursor).toEqual({
      publishedAt: liveRows[0].published_at,
      id: liveRows[0].id,
    });
  });

  test('preserves admitted source identity through the degraded-cache conversion path', async () => {
    const admittedCache = [{
      id: 'cached-openai',
      company: 'OpenAI',
      title: 'Cached OpenAI update',
      url: 'https://openai.com/index/cached-update/',
      published_at: '2026-08-29T00:00:00.000Z',
      source_type: 'rss_official',
      source_url: 'https://openai.com/news/rss.xml',
    }];
    const result = await fetchIntelligencePage({}, null, {
      supabaseUrl: 'https://project.supabase.co',
      anonKey: 'public-key',
      staticArticles: admittedCache,
      fetchImpl: async () => new Response('unavailable', { status: 503 }),
    });
    const published = admittedArticles(result.data.map(toArticle));

    expect(result.state).toBe('degraded');
    expect(result.data[0]?.source_key).toBe('openai-news');
    expect(published.map(({ id }) => id)).toEqual(['cached-openai']);
  });

  test('reports unconfigured state while retaining static browsing', async () => {
    const result = await fetchIntelligencePage({}, null, {
      supabaseUrl: '',
      anonKey: '',
      staticArticles,
      fetchImpl: async () => { throw new Error('must not call network'); },
    });

    expect(result.state).toBe('unconfigured');
    expect(result.data).toHaveLength(1);
  });

  test('rejects structurally incomplete live rows and falls back safely', async () => {
    const result = await fetchIntelligencePage({}, null, {
      supabaseUrl: 'https://project.supabase.co',
      anonKey: 'public-key',
      staticArticles,
      fetchImpl: async () => Response.json([{
        id: 'live-1',
        legacy_id: null,
        canonical_url: 'https://example.com/live',
        title: 'Incomplete live item',
        published_at: '2026-08-30T00:00:00Z',
        entity_name: 'Example',
        entity_slug: 'example',
        source_key: 'example',
      }]),
    });

    expect(result.state).toBe('degraded');
    expect(result.data[0]?.id).toBe('cached-a');
  });

  test.each(['../about'])('rejects unsafe live route id %s and falls back safely', async (legacyId) => {
    const result = await fetchIntelligencePage({}, null, {
      supabaseUrl: 'https://project.supabase.co',
      anonKey: 'public-key',
      staticArticles,
      fetchImpl: async () => Response.json([{
        ...feedItem(0),
        legacy_id: legacyId,
      }]),
    });

    expect(result.state).toBe('degraded');
    expect(result.data[0]?.id).toBe('cached-a');
  });

  test('does not send unknown company names to PostgREST', async () => {
    let fetchCalls = 0;
    const result = await fetchIntelligencePage({ company: 'Unknown Company' }, null, {
      supabaseUrl: 'https://project.supabase.co',
      anonKey: 'public-key',
      staticArticles,
      fetchImpl: async () => {
        fetchCalls += 1;
        return Response.json([]);
      },
    });

    expect(fetchCalls).toBe(0);
    expect(result.state).toBe('static');
    expect(result.data).toEqual([]);
  });
});

describe('search bounds', () => {
  test('normalizes PostgREST grammar and enforces query, term, and count caps', () => {
    const raw = `Alpha,(beta).* ${'x'.repeat(100)} one two three four five six seven eight nine ten`;
    const normalized = normalizeSearchQuery(raw);
    const terms = boundedSearchTerms(raw);

    expect(normalized.length).toBeLessThanOrEqual(MAX_SEARCH_QUERY_LENGTH);
    expect(normalized).not.toMatch(/[,%().*]/);
    expect(terms).toHaveLength(MAX_SEARCH_TERMS);
    expect(terms.every((term) => term.length <= MAX_SEARCH_TERM_LENGTH)).toBe(true);
  });

  test('builds a bounded live query from hostile oversized input', async () => {
    let requestedUrl = '';
    const query = `${'A'.repeat(5000)},.*,one two three four five six seven eight nine ten`;
    await fetchIntelligencePage({ q: query }, null, {
      supabaseUrl: 'https://project.supabase.co',
      anonKey: 'public-key',
      staticArticles,
      fetchImpl: async (url) => {
        requestedUrl = String(url);
        return Response.json([]);
      },
    });

    const filter = new URL(requestedUrl).searchParams.get('and') ?? '';
    expect(filter.length).toBeLessThan(1000);
    const termCount = (filter.match(/title\.ilike/g) ?? []).length;
    expect(termCount).toBeGreaterThan(0);
    expect(termCount).toBeLessThanOrEqual(MAX_SEARCH_TERMS);
  });
});

test('operational GitHub builds are excluded before static pagination and in live query filters', async () => {
  const hidden = { ...feedItem(0), canonical_url: 'https://github.com/NousResearch/hermes-agent/releases/tag/v1%2Bcanary.1' };
  const regular = [feedItem(1), feedItem(2), feedItem(3)];
  const cached = await fetchIntelligencePage({}, null, {
    supabaseUrl: '', anonKey: '', staticArticles: [hidden, ...regular].map(toArticle), pageSize: 2,
  });
  expect(cached.data.map(item => item.id)).toEqual(regular.slice(0, 2).map(item => item.id));
  let query = new URLSearchParams();
  await fetchIntelligencePage({}, null, {
    supabaseUrl: 'https://example.supabase.co', anonKey: 'public-test-key', staticArticles: [], pageSize: 2,
    fetchImpl: async (input) => { query = new URL(String(input)).searchParams; return new Response(JSON.stringify(regular)); },
  });
  const [hiddenRecords, ...releaseFilters] = query.getAll('canonical_url');
  expect(hiddenRecords).toStartWith('not.in.(');
  expect(hiddenRecords).toContain('"https://grok.com/news/grok-bot-1-0"');
  expect(hiddenRecords).toContain('"https://api-docs.deepseek.com/news/news260813"');
  expect(hiddenRecords).not.toContain('"https://api-docs.deepseek.com/news/news260813/"');
  expect(releaseFilters).toEqual([
    'not.ilike.https://github.com/*/releases/tag/release-publish*',
    'not.ilike.https://github.com/*/releases/tag/abandoned-rc*',
    'not.ilike.https://github.com/*/releases/tag/*canary*',
    'not.ilike.https://github.com/*/releases/tag/*nightly*',
  ]);
});

test('the search field keeps one trailing space so multi-word queries can be typed', () => {
  expect(normalizeSearchInput('gemini ')).toBe('gemini ');
  expect(normalizeSearchInput('gemini   ')).toBe('gemini ');
  expect(normalizeSearchInput('gemini 4')).toBe('gemini 4');
  expect(normalizeSearchInput('  gemini')).toBe('gemini');
  expect(normalizeSearchInput('   ')).toBe('');
  // What is searched and shared never carries the trailing space.
  expect(normalizeSearchQuery(normalizeSearchInput('gemini '))).toBe('gemini');
});

test('cursor paging through the static archive matches a full sort and filter, including tied times', async () => {
  // Shuffled input, shared timestamps, and a search term matched by every third record.
  const items = Array.from({ length: 95 }, (_, index) => ({
    ...feedItem(index),
    id: `${String((index * 37) % 95).padStart(8, '0')}-1111-5111-8111-111111111111`,
    title: index % 3 === 0 ? `Gemini item ${index}` : `Item ${index}`,
    published_at: new Date(Date.UTC(2026, 7, 30, 12, 0, -Math.floor(index / 4))).toISOString(),
  }));
  const articles = items.map(toArticle).sort(() => 0.5 - Math.random());
  for (const q of ['', 'gemini']) {
    const expected = [...articles]
      .filter((article) => !q || article.title.toLowerCase().includes(q))
      .sort((left, right) => Date.parse(right.published_at) - Date.parse(left.published_at) || right.id.localeCompare(left.id))
      .map((article) => article.id);
    const seen: string[] = [];
    let cursor = null;
    for (let page = 0; page < 20; page++) {
      const result = await fetchIntelligencePage({ q }, cursor, { supabaseUrl: '', anonKey: '', staticArticles: articles, pageSize: 7 });
      seen.push(...result.data.map((item) => item.id));
      cursor = result.nextCursor;
      if (!cursor) break;
    }
    expect(seen).toEqual(expected);
  }
});

test('live searches use the server UTC day even with a skewed browser clock', async () => {
  const row = { ...feedItem(1), published_at: '2026-08-30T23:59:00Z' };
  for (const date of ['2026-08-29', '2026-08-31']) {
    let bound = '';
    let preference = '';
    try {
      setSystemTime(new Date(date));
      const result = await fetchIntelligencePage({ q: 'Item' }, null, {
        supabaseUrl: 'https://example.org', anonKey: 'test', staticArticles: [],
        fetchImpl: async (url, init) => {
          bound = new URL(String(url)).searchParams.get('published_at') ?? '';
          preference = new Headers(init?.headers).get('Prefer') ?? '';
          return Response.json([row]);
        },
      });
      expect(result.data).toEqual([row]);
      expect(bound).toBe('lt.tomorrow');
      expect(preference).toContain('timezone=UTC');
    } finally {
      setSystemTime();
    }
  }
});
