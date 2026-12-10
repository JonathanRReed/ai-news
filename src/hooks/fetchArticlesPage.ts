/* global AbortSignal */
import { SUPABASE_URL, SUPABASE_REST_HEADERS, supabaseConfigured } from '../lib/supabaseClient.js';
import { toArticle } from '../lib/articleCompatibility.js';
import { admittedArticles, articleSourceRouteIds, applyPublicArticleFilters } from '../lib/articleAdmission.js';
import { fetchIntelligencePage, isKnownCompanyName } from '../lib/intelligenceClient.js';
import type { IntelligenceFilters } from '../lib/intelligenceClient.js';
import type { Article, PageData } from '../types/article.js';
import type { FeedCursor } from '../types/intelligence.js';

export const PAGE_SIZE = 20;
const SUPPLEMENTAL_ARTICLES_PATH = '/data/provider-feed.json';
const SUPABASE_TIMEOUT_MS = 2_500;
const REST_VIEW = 'intelligence_feed_v1';
let supplementalArticlesPromise: Promise<Article[] | null> | null = null;

export type ArticleFilters = IntelligenceFilters;

function isArticle(value: unknown): value is Article {
  if (!value || typeof value !== 'object') return false;
  const article = value as Record<string, unknown>;
  return (
    typeof article.id === 'string'
    && typeof article.company === 'string'
    && typeof article.title === 'string'
    && typeof article.url === 'string'
    && typeof article.published_at === 'string'
  );
}
// The archive is several megabytes. Parsing it and admitting its rows are separate tasks so
// a keystroke or tap that arrives mid-load waits for one step, not the whole load.
function yieldToMain(): Promise<void> {
  return new Promise((resolve) => { globalThis.setTimeout(resolve, 0); });
}

/** null when the download failed. A failure is not remembered, so trying again fetches again. */
async function fetchSupplementalArticles(): Promise<Article[] | null> {
  supplementalArticlesPromise ??= (async () => {
    try {
      const response = await fetch(SUPPLEMENTAL_ARTICLES_PATH, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) return null;
      const data: unknown = await response.json();
      if (!Array.isArray(data)) return null;
      await yieldToMain();
      const rows = data.filter(isArticle);
      await yieldToMain();
      return admittedArticles(rows, { includeInternalBuilds: true });
    } catch {
      return null;
    }
  })();
  const articles = await supplementalArticlesPromise;
  if (!articles) supplementalArticlesPromise = null;
  return articles;
}

export async function fetchSavedArticles(ids: string[]): Promise<Article[]> {
  const wanted = new Set(ids.filter(Boolean));
  if (wanted.size === 0) return [];
  const articles = await fetchSupplementalArticles();
  if (!articles) throw new Error('The saved story archive is unavailable');
  return articles.filter((article) => articleSourceRouteIds(article).some((id) => wanted.has(id)));
}

export async function countNewerThan(filters: ArticleFilters, sinceMs: number): Promise<number> {
  if (!supabaseConfigured || !sinceMs) return 0;
  if (!isKnownCompanyName(filters.company)) return 0;
  const params = new URLSearchParams({
    select: 'id',
    published_at: `gt.${new Date(sinceMs).toISOString()}`,
  });
  applyPublicArticleFilters(params);
  if (filters.company && filters.company !== 'All') {
    params.set('entity_name', `eq.${filters.company}`);
  }
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/${REST_VIEW}?${params}`, {
      method: 'HEAD',
      headers: { ...SUPABASE_REST_HEADERS, Prefer: 'count=exact', 'Range-Unit': 'items', Range: '0-0' },
      signal: AbortSignal.timeout(SUPABASE_TIMEOUT_MS),
    });
    const total = (response.headers.get('content-range') || '').split('/')[1];
    const count = total ? Number.parseInt(total, 10) : 0;
    return response.ok && Number.isFinite(count) ? count : 0;
  } catch {
    return 0;
  }
}

export async function fetchArticlesPage(
  filters: ArticleFilters,
  pageParam: FeedCursor | null = null,
  seededArticles: Article[] = [],
): Promise<PageData> {
  const firstPageSeed = pageParam === null ? seededArticles : [];
  let page = await fetchIntelligencePage(filters, pageParam, {
    supabaseUrl: SUPABASE_URL,
    anonKey: SUPABASE_REST_HEADERS.apikey,
    staticArticles: firstPageSeed,
    pageSize: PAGE_SIZE,
    timeoutMs: SUPABASE_TIMEOUT_MS,
  });
  // The verified export is intentionally a fallback, not a prerequisite for every
  // healthy request. This keeps the common live path from downloading a multi-MB
  // cache after SSR already supplied the first page.
  // Without the live feed, the SSR seed alone has no cursor into the rest of the cache, so
  // a reader would be stuck on the first 20 stories. Load the export whenever the fallback
  // page is empty or cannot continue.
  if (page.state !== 'live' && (page.data.length === 0 || !page.nextCursor)) {
    const staticArticles = await fetchSupplementalArticles();
    if (staticArticles?.length) {
      page = await fetchIntelligencePage(filters, pageParam, {
        supabaseUrl: SUPABASE_URL,
        anonKey: SUPABASE_REST_HEADERS.apikey,
        staticArticles,
        pageSize: PAGE_SIZE,
        timeoutMs: SUPABASE_TIMEOUT_MS,
      });
    } else if (page.data.length === 0) {
      // No matches in a loaded cache is an empty result. No cache at all is an outage.
      throw new Error('The live feed and verified cache are unavailable');
    } else {
      // The seeded rows are not the end of the list. Keep a cursor so Load more can retry.
      const last = page.data[page.data.length - 1];
      page = { ...page, nextCursor: { publishedAt: last.published_at, id: last.id } };
    }
  }
  return {
    data: admittedArticles(page.data.map(toArticle)),
    next: page.nextCursor ?? undefined,
    state: page.state,
    cacheFreshness: page.cacheFreshness,
  };
}
