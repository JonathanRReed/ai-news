/* global AbortSignal */
import { deriveTopics } from './articleTags.js';
import { sourceKeyForArticle, isInternalReleaseBuild, applyPublicArticleFilters } from './articleAdmission.js';
import { intelligenceEntities } from './intelligenceCatalog.js';
import { isSafeArticleRouteId } from './articleRoutes.js';
import { searchTokens, termPattern } from './searchMatch.js';
import type { Article } from '../types/article.js';
import type { FeedCursor, FeedItem, FeedPage } from '../types/intelligence.js';

const PAGE_SIZE = 20;
const REQUEST_TIMEOUT_MS = 2_500;
export const MAX_SEARCH_QUERY_LENGTH = 160;
export const MAX_SEARCH_TERMS = 8;
export const MAX_SEARCH_TERM_LENGTH = 48;
const LIVE_SELECT = [
  'id',
  'legacy_id',
  'canonical_url',
  'title',
  'excerpt',
  'item_type',
  'published_at',
  'source_key',
  'source_name',
  'source_url',
  'source_type',
  'entity_id',
  'entity_slug',
  'entity_name',
  'entity_type',
  'event_id',
  'event_slug',
  'event_title',
  'event_significance',
  'significance_reason',
].join(',');

export interface IntelligenceFilters {
  company?: string;
  topics?: string[];
  q?: string;
}

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface IntelligenceDependencies {
  supabaseUrl: string;
  anonKey: string;
  staticArticles: Article[];
  fetchImpl?: FetchLike;
  pageSize?: number;
  timeoutMs?: number;
}

/** For the text field while typing: keep a trailing space or decimal point until the next keystroke. */
export function normalizeSearchInput(value = ''): string {
  const normalized = normalizeSearchQuery(value);
  if (normalized.length < MAX_SEARCH_QUERY_LENGTH && /\d\.$/.test(value)) return `${normalized}.`;
  return normalized && /\s$/.test(String(value)) && normalized.length < MAX_SEARCH_QUERY_LENGTH ? `${normalized} ` : normalized;
}

export function normalizeSearchQuery(value = ''): string {
  const boundedInput = String(value).slice(0, MAX_SEARCH_QUERY_LENGTH * 4);
  const withoutControlCharacters = [...boundedInput].map((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint <= 31 || codePoint === 127 ? ' ' : character;
  }).join('');
  return withoutControlCharacters
    .replace(/[,%()*]|(?<!\d)\.|\.(?!\d)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_SEARCH_QUERY_LENGTH)
    .trim();
}

export function boundedSearchTerms(value = ''): string[] {
  return searchTokens(normalizeSearchQuery(value).toLocaleLowerCase('en-US'))
    .map((term) => term.slice(0, MAX_SEARCH_TERM_LENGTH))
    .slice(0, MAX_SEARCH_TERMS);
}

export function isKnownCompanyName(
  value: string | undefined,
  staticArticles: Article[] = [],
): boolean {
  if (!value || value === 'All') return true;
  const known = new Set([
    ...intelligenceEntities.map(({ name }) => name),
    ...staticArticles.map(({ company }) => company),
  ]);
  return known.has(value);
}

function isFeedItem(value: unknown): value is FeedItem {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return (
    isSafeArticleRouteId(item.id)
    && (item.legacy_id === null || isSafeArticleRouteId(item.legacy_id))
    && typeof item.canonical_url === 'string'
    && typeof item.title === 'string'
    && (typeof item.excerpt === 'string' || item.excerpt === null)
    && (item.content === undefined || typeof item.content === 'string' || item.content === null)
    && typeof item.item_type === 'string'
    && typeof item.published_at === 'string'
    && typeof item.entity_name === 'string'
    && typeof item.entity_slug === 'string'
    && typeof item.entity_type === 'string'
    && typeof item.source_key === 'string'
    && typeof item.source_name === 'string'
    && typeof item.source_url === 'string'
    && typeof item.source_type === 'string'
  );
}

function staticFeedItem(article: Article): FeedItem {
  return {
    id: article.id,
    legacy_id: article.id,
    canonical_url: article.url,
    title: article.title,
    excerpt: article.summary ?? null,
    content: article.content ?? null,
    item_type: article.item_type ?? 'other',
    published_at: article.published_at,
    source_key: article.source_key
      ?? sourceKeyForArticle(article)
      ?? `cache-${article.company.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    source_name: article.company,
    source_url: article.source_url ?? article.url,
    source_type: article.source_type ?? 'rss_official',
    entity_id: '',
    entity_slug: article.company.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    entity_name: article.company,
    entity_type: 'provider',
    event_id: null,
    event_slug: null,
    event_title: null,
    event_significance: null,
    significance_reason: null,
  };
}

function mergeKey(item: FeedItem): string {
  return item.canonical_url || item.id;
}

function mergeFirstPage(
  live: FeedPage,
  dependencies: IntelligenceDependencies,
  filters: IntelligenceFilters,
): FeedPage {
  const pageSize = dependencies.pageSize ?? PAGE_SIZE;
  const matches = articleFilterPredicate(filters);
  const staticRows = dependencies.staticArticles
    .filter((article) => matches(article) && !isInternalReleaseBuild(article))
    .map(staticFeedItem);
  const liveKeys = new Set<string>();
  const liveIds = new Set<string>();
  for (const item of live.data) {
    liveKeys.add(mergeKey(item));
    liveIds.add(item.id);
    if (item.legacy_id) liveIds.add(item.legacy_id);
  }
  const seen = new Set<string>();
  const merged = [...live.data];
  for (const item of live.data) {
    const key = mergeKey(item);
    seen.add(key);
    seen.add(item.id);
    if (item.legacy_id) seen.add(item.legacy_id);
  }
  for (const item of staticRows) {
    const key = mergeKey(item);
    const duplicateLive = liveKeys.has(key) || liveIds.has(item.id) || Boolean(item.legacy_id && liveIds.has(item.legacy_id));
    if (duplicateLive || seen.has(key) || seen.has(item.id) || (item.legacy_id && seen.has(item.legacy_id))) continue;
    merged.push(item);
    seen.add(key);
    seen.add(item.id);
    if (item.legacy_id) seen.add(item.legacy_id);
  }
  merged.sort((left, right) => (
    Date.parse(right.published_at) - Date.parse(left.published_at) || right.id.localeCompare(left.id)
  ));
  const data = merged.slice(0, pageSize);
  const lastVisible = data.at(-1);
  const hasMore = merged.length > pageSize || live.nextCursor !== null;
  return {
    ...live,
    data,
    nextCursor: hasMore && lastVisible
      ? { publishedAt: lastVisible.published_at, id: lastVisible.id }
      : null,
    cacheFreshness: cacheFreshness(dependencies.staticArticles.map(staticFeedItem)),
  };
}

// Search text and topics are derived once per article object, not once per keystroke.
const articleSearchText = new WeakMap<Article, string>();
const articleTopicCache = new WeakMap<Article, string[]>();

function searchTextFor(article: Article): string {
  let text = articleSearchText.get(article);
  if (text === undefined) {
    text = `${article.title} ${article.summary ?? ''} ${article.content ?? ''}`.toLowerCase();
    articleSearchText.set(article, text);
  }
  return text;
}

function topicsFor(article: Article): string[] {
  let topics = articleTopicCache.get(article);
  if (!topics) {
    topics = deriveTopics(article);
    articleTopicCache.set(article, topics);
  }
  return topics;
}

function articleFilterPredicate({ company, q, topics }: IntelligenceFilters) {
  const matchers = boundedSearchTerms(q).map((term) => {
    const pattern = termPattern(term);
    if (!pattern) return (text: string) => text.includes(term);
    const expression = new RegExp(pattern);
    return (text: string) => expression.test(text);
  });
  return (article: Article) => {
    if (company && company !== 'All' && article.company !== company) return false;
    if (matchers.length) {
      const text = searchTextFor(article);
      if (matchers.some((matches) => !matches(text))) return false;
    }
    if (!topics?.length) return true;
    const articleTopics = topicsFor(article);
    return topics.some((topic) => articleTopics.includes(topic));
  };
}

export function matchesArticleFilters(article: Article, filters: IntelligenceFilters): boolean {
  return articleFilterPredicate(filters)(article);
}

function matchesLiveTopics(item: FeedItem, filters: IntelligenceFilters) {
  if (!filters.topics?.length) return true;
  const topics = deriveTopics({
    title: item.title,
    summary: item.excerpt ?? undefined,
    content: item.content ?? undefined,
  });
  return filters.topics.some((topic) => topics.includes(topic));
}

function cursorFilter(cursor: FeedCursor) {
  return `(${[
    `published_at.lt.${cursor.publishedAt}`,
    `and(published_at.eq.${cursor.publishedAt},id.lt.${cursor.id})`,
  ].join(',')})`;
}

function qFilter(value = '') {
  const terms = boundedSearchTerms(value);
  if (!terms.length) return null;
  return `(${terms.map((term) => {
    const pattern = termPattern(term);
    // The quotes keep PostgREST from reading the dots and spaces in the pattern as syntax.
    const match = pattern ? `imatch."${pattern}"` : `ilike.*${term}*`;
    return `or(title.${match},excerpt.${match},content.${match})`;
  }).join(',')})`;
}

function cacheFreshness(items: FeedItem[]) {
  return items.reduce<string | null>((latest, item) => (
    !latest || Date.parse(item.published_at) > Date.parse(latest) ? item.published_at : latest
  ), null);
}

interface StaticRow {
  article: Article;
  time: number;
}

interface StaticIndex {
  length: number;
  rows: StaticRow[];
  freshest: string | null;
}

// The snapshot is sorted and screened for internal builds once per archive array. Each page
// request is then a scan from the cursor, so typing a search does not re-sort the archive.
const staticIndexCache = new WeakMap<Article[], StaticIndex>();

function staticIndex(articles: Article[]): StaticIndex {
  const cached = staticIndexCache.get(articles);
  if (cached && cached.length === articles.length) return cached;
  const rows = articles
    .filter((article) => !isInternalReleaseBuild(article))
    .map((article) => ({ article, time: Date.parse(article.published_at) }))
    .sort((left, right) => (
      right.time - left.time || right.article.id.localeCompare(left.article.id)
    ));
  let freshest = rows[0];
  for (const row of rows) {
    if (!freshest.article.published_at || row.time > freshest.time) freshest = row;
  }
  const index = { length: articles.length, rows, freshest: freshest?.article.published_at ?? null };
  staticIndexCache.set(articles, index);
  return index;
}

function isAfterCursor(row: StaticRow, cursorTime: number, cursorId: string) {
  return row.time < cursorTime || (row.time === cursorTime && row.article.id.localeCompare(cursorId) < 0);
}

function firstRowAfterCursor(rows: StaticRow[], cursor: FeedCursor | null): number {
  if (!cursor) return 0;
  const cursorTime = Date.parse(cursor.publishedAt);
  // Rows are in feed order, so "after the cursor" is false then true: binary search the edge.
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (isAfterCursor(rows[middle], cursorTime, cursor.id)) high = middle;
    else low = middle + 1;
  }
  return low;
}

/** One page of the published snapshot, from whatever part of it has been loaded. */
export function staticPage(
  filters: IntelligenceFilters,
  cursor: FeedCursor | null,
  dependencies: IntelligenceDependencies,
  state: FeedPage['state'],
): FeedPage {
  const pageSize = dependencies.pageSize ?? PAGE_SIZE;
  const matches = articleFilterPredicate(filters);
  const { rows, freshest } = staticIndex(dependencies.staticArticles);
  const eligible: Article[] = [];
  for (let index = firstRowAfterCursor(rows, cursor); index < rows.length && eligible.length <= pageSize; index++) {
    const { article } = rows[index];
    if (matches(article)) eligible.push(article);
  }
  const data = eligible.slice(0, pageSize).map(staticFeedItem);
  const last = data.at(-1);
  return {
    data,
    nextCursor: eligible.length > pageSize && last
      ? { publishedAt: last.published_at, id: last.id }
      : null,
    state,
    cacheFreshness: freshest,
  };
}

async function livePage(
  filters: IntelligenceFilters,
  cursor: FeedCursor | null,
  dependencies: IntelligenceDependencies,
): Promise<FeedPage> {
  const pageSize = dependencies.pageSize ?? PAGE_SIZE;
  const scanLimit = filters.topics?.length ? Math.min(pageSize * 5 + 1, 1000) : pageSize + 1;
  const params = new URLSearchParams({
    select: LIVE_SELECT,
    order: 'published_at.desc,id.desc',
    limit: String(scanLimit),
  });
  applyPublicArticleFilters(params);
  if (filters.company && filters.company !== 'All') params.set('entity_name', `eq.${filters.company}`);
  if (cursor) params.set('or', cursorFilter(cursor));
  const searchFilter = qFilter(filters.q);
  if (searchFilter) params.set('and', searchFilter);
  const url = `${dependencies.supabaseUrl}/rest/v1/intelligence_feed_v1?${params}`;
  const fetchImpl = dependencies.fetchImpl ?? globalThis.fetch;
  const response = await fetchImpl(url, {
    headers: {
      Prefer: 'timezone=UTC',
      apikey: dependencies.anonKey,
      Authorization: `Bearer ${dependencies.anonKey}`,
    },
    signal: AbortSignal.timeout(dependencies.timeoutMs ?? REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`live feed responded ${response.status}`);
  const payload: unknown = await response.json();
  if (!Array.isArray(payload) || !payload.every(isFeedItem)) {
    throw new Error('live feed returned an invalid payload');
  }
  const matching = payload.filter((item) => !isInternalReleaseBuild({ url: item.canonical_url }) && matchesLiveTopics(item, filters));
  const data = matching.slice(0, pageSize);
  let cursorRow: FeedItem | undefined;
  if (matching.length > pageSize) cursorRow = matching[pageSize - 1];
  else if (payload.length === scanLimit) cursorRow = payload.at(-1);
  return {
    data,
    nextCursor: cursorRow ? { publishedAt: cursorRow.published_at, id: cursorRow.id } : null,
    state: 'live',
    cacheFreshness: null,
  };
}

export async function fetchIntelligencePage(
  filters: IntelligenceFilters,
  cursor: FeedCursor | null,
  dependencies: IntelligenceDependencies,
): Promise<FeedPage> {
  if (!isKnownCompanyName(filters.company, dependencies.staticArticles)) {
    return staticPage(filters, cursor, dependencies, 'static');
  }
  if (!dependencies.supabaseUrl || !dependencies.anonKey) {
    return staticPage(filters, cursor, dependencies, 'unconfigured');
  }
  try {
    const live = await livePage(filters, cursor, dependencies);
    return cursor ? live : mergeFirstPage(live, dependencies, filters);
  } catch {
    return staticPage(filters, cursor, dependencies, 'degraded');
  }
}
