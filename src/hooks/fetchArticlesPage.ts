/* global AbortSignal */
import { SUPABASE_URL, SUPABASE_REST_HEADERS, supabaseConfigured } from '../lib/supabaseClient.js';
import { toArticle } from '../lib/articleCompatibility.js';
import { admittedArticles, applyPublicArticleFilters } from '../lib/articleAdmission.js';
import { fetchIntelligencePage, isKnownCompanyName } from '../lib/intelligenceClient.js';
import type { IntelligenceFilters } from '../lib/intelligenceClient.js';
import { fetchArchivePage } from '../lib/archive.js';
import { publisherCorrection } from '../lib/searchMatch.js';
import type { PublisherCorrection } from '../lib/searchMatch.js';
import type { Article, PageData } from '../types/article.js';
import type { FeedCursor } from '../types/intelligence.js';

export { fetchSavedArticles } from '../lib/archive.js';

export const PAGE_SIZE = 20;
const SUPABASE_TIMEOUT_MS = 2_500;
const REST_VIEW = 'intelligence_feed_v1';

export type ArticleFilters = IntelligenceFilters;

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
      headers: { ...SUPABASE_REST_HEADERS, Prefer: 'count=exact, timezone=UTC', 'Range-Unit': 'items', Range: '0-0' },
      signal: AbortSignal.timeout(SUPABASE_TIMEOUT_MS),
    });
    const total = (response.headers.get('content-range') || '').split('/')[1];
    const count = total ? Number.parseInt(total, 10) : 0;
    return response.ok && Number.isFinite(count) ? count : 0;
  } catch {
    return 0;
  }
}

async function fetchFilteredPage(
  filters: ArticleFilters,
  pageParam: FeedCursor | null,
  seededArticles: Article[],
): Promise<PageData> {
  let page: Awaited<ReturnType<typeof fetchIntelligencePage>> & { partial?: boolean } = await fetchIntelligencePage(filters, pageParam, {
    supabaseUrl: SUPABASE_URL,
    anonKey: SUPABASE_REST_HEADERS.apikey,
    staticArticles: pageParam === null ? seededArticles : [],
    pageSize: PAGE_SIZE,
    timeoutMs: SUPABASE_TIMEOUT_MS,
  });
  // The snapshot is a fallback, never a prerequisite for a healthy request. Without the live
  // feed, the SSR seed alone has no cursor into the rest of it, so a reader would be stuck on
  // the first 20 stories. Load it whenever the fallback page is empty or cannot continue.
  if (page.state !== 'live' && (page.data.length === 0 || !page.nextCursor)) {
    const archived = await fetchArchivePage(filters, pageParam, PAGE_SIZE, page.state);
    if (archived) {
      page = archived;
    } else if (page.data.length === 0) {
      // No matches in a loaded snapshot is an empty result. No snapshot at all is an outage.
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
    ...(page.partial ? { partial: true } : {}),
  };
}

async function correctedPage(
  correction: PublisherCorrection,
  topics: string[] | undefined,
  pageParam: FeedCursor | null,
): Promise<PageData> {
  const page = await fetchFilteredPage({ company: correction.publisher, topics, q: correction.q }, pageParam, []);
  return { ...page, correction, next: page.next && { ...page.next, correction } };
}

export async function fetchArticlesPage(
  filters: ArticleFilters,
  pageParam: FeedCursor | null = null,
  seededArticles: Article[] = [],
): Promise<PageData> {
  // Later pages follow the reading the first page chose.
  if (pageParam?.correction) return correctedPage(pageParam.correction, filters.topics, pageParam);
  const page = await fetchFilteredPage(filters, pageParam, seededArticles);
  const foundNothing = pageParam === null && page.data.length === 0 && !page.next;
  if (!foundNothing || (filters.company && filters.company !== 'All')) return page;
  const correction = publisherCorrection(filters.q ?? '');
  if (!correction) return page;
  const corrected = await correctedPage(correction, filters.topics, null);
  return corrected.data.length ? corrected : page;
}
