import { announcementCopies, publishedCopies } from "./announcements.js";
import { correctedPublicationDate } from "./publicationCorrections.mjs";
import { correctedTitleFields } from "./titleCorrections.mjs";
import { duplicateArticleIdsByTarget, duplicateArticleTargets } from "./duplicateArticleRoutes.js";
import { isPublisherSectionIndex, publisherSectionIndexes } from "./publisherSectionIndexes.mjs";
import { getEntity, intelligenceSources } from "./intelligenceCatalog.js";
import type { IntelligenceSource } from "./intelligenceCatalog.js";
import type { Article } from "../types/article.js";
import { isSafeArticleRouteId } from "./articleRoutes.js";
import { articleSourceIdentity } from "./articleSourceIdentity.mjs";
import { decodePublisherPunctuation } from "./publisherText.js";
import { classifyRecordType } from "./recordClassification.js";
import deepMindSourceUrls from "../data/deepmind-source-urls.json";
import duplicateSourceUrls from "../data/duplicate-source-urls.json";
import verifiedDuplicates from "../data/duplicate-article-routes.json";

const verifiedSourceById = new Map(
  [
    ...deepMindSourceUrls.map(({ id, from, to }) => ({ id, from, to, sourceKey: "deepmind-blog" })),
    ...duplicateSourceUrls,
  ].map((mapping) => [mapping.id, {
    from: mapping.from,
    to: mapping.to,
    sourceKey: mapping.sourceKey,
    publishedAt: "published_at" in mapping && typeof mapping.published_at === "string"
      ? mapping.published_at
      : undefined,
  }]),
);
const duplicateSourceIds = new Set(duplicateSourceUrls.map(({ id }) => id));
const hiddenPublisherUrls = [
  ...verifiedDuplicates.map(({ url }) => url),
  ...(publishedCopies ?? []).map(({ url }) => url),
  ...publisherSectionIndexes,
];
const copyTargets = new Map(duplicateArticleTargets);
const copyIds = new Map(duplicateArticleIdsByTarget);
for (const { id, canonicalId } of publishedCopies ?? []) {
  copyTargets.set(id, canonicalId);
  copyIds.set(canonicalId, [...(copyIds.get(canonicalId) ?? []), id]);
}
const verifiedRouteSources = new Map([...verifiedSourceById].map(([id, mapping]) => [
  id, `${mapping.sourceKey}:${articleSourceIdentity(mapping.to)}`,
]));

/** Count known aliases once, even before the reader opens Saved and loads the archive. */
export function savedStoryCount(saved: Set<string>): number {
  return new Set([...saved].map((id) => {
    const target = copyTargets.get(id) ?? id;
    return verifiedRouteSources.get(target) ?? target;
  })).size;
}

function currentPublisherUrl(article: Article): Article {
  article = { ...article, published_at: correctedPublicationDate(article.source_key, article.url, article.published_at) };
  const verified = verifiedSourceById.get(article.id);
  return verified && article.source_key === verified.sourceKey && verified.from === article.url
    ? {
      ...article,
      url: verified.to,
      ...(verified.publishedAt ? { published_at: verified.publishedAt } : {}),
    }
    : article;
}

const sourceByKey = new Map(
  intelligenceSources.map((source) => [source.sourceKey, source]),
);

// Admission parses the same publisher and endpoint URLs for every row, on every build page
// and on the client archive load. Parsed results are remembered by their input string.
// Callers only read the returned URL; it must never be mutated.
const exactHttpsUrlCache = new Map<string, URL | null>();
const EXACT_URL_CACHE_LIMIT = 50_000;

function exactHttpsUrl(value: string | undefined): URL | null {
  if (!value) return null;
  const cached = exactHttpsUrlCache.get(value);
  if (cached !== undefined) return cached;
  if (exactHttpsUrlCache.size >= EXACT_URL_CACHE_LIMIT) exactHttpsUrlCache.clear();
  const parsed = parseExactHttpsUrl(value);
  exactHttpsUrlCache.set(value, parsed);
  return parsed;
}

function parseExactHttpsUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:"
      || url.username
      || url.password
      || (url.port !== "" && url.port !== "443")
    ) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

const sourceEndpointCache = new Map<IntelligenceSource, string | undefined>();
function sourceEndpoint(source: IntelligenceSource): string | undefined {
  if (!sourceEndpointCache.has(source)) sourceEndpointCache.set(source, exactHttpsUrl(source.endpointUrl)?.toString());
  return sourceEndpointCache.get(source);
}

const sourceHostsCache = new Map<IntelligenceSource, Set<string>>();
function sourceHosts(source: IntelligenceSource): Set<string> {
  let hosts = sourceHostsCache.get(source);
  if (hosts) return hosts;
  hosts = new Set(source.allowedHosts.map((host) => host.toLowerCase()));
  for (const sourceUrl of [source.officialUrl, source.endpointUrl]) {
    const parsed = exactHttpsUrl(sourceUrl);
    if (parsed) hosts.add(parsed.hostname.toLowerCase());
  }
  sourceHostsCache.set(source, hosts);
  return hosts;
}

function sourceForArticle(article: Article): IntelligenceSource | undefined {
  const endpoint = exactHttpsUrl(article.source_url)?.toString();
  if (!endpoint) return undefined;

  const source = article.source_key
    ? sourceByKey.get(article.source_key)
    : intelligenceSources.find((candidate) => sourceEndpoint(candidate) === endpoint);
  if (!source || sourceEndpoint(source) !== endpoint) return undefined;

  const entity = getEntity(source.entitySlug);
  return entity?.name === article.company ? source : undefined;
}

function admittedCanonicalUrl(source: IntelligenceSource, value: string): boolean {
  const url = exactHttpsUrl(value);
  return url !== null && sourceHosts(source).has(url.hostname.toLowerCase());
}

export function isArticleAdmitted(article: Article): boolean {
  if (!isSafeArticleRouteId(article.id)) return false;
  const current = currentPublisherUrl(article);
  const source = sourceForArticle(current);
  return source !== undefined && admittedCanonicalUrl(source, current.url);
}

export function sourceKeyForArticle(article: Article): string | null {
  return sourceForArticle(article)?.sourceKey ?? null;
}

export function admittedRouteArticles(articles: Article[]): Article[] {
  return articles.flatMap((article) => {
    if (!isSafeArticleRouteId(article.id)) return [];
    const current = currentPublisherUrl(article);
    const source = sourceForArticle(current);
    if (!source || !admittedCanonicalUrl(source, current.url)) return [];
    const corrected = correctedTitleFields(source.sourceKey, article.url, article.title);
    const decoded = {
      ...current,
      ...corrected,
      title: decodePublisherPunctuation(corrected.title),
      ...(current.summary ? { summary: decodePublisherPunctuation(current.summary) } : {}),
      ...(current.content ? { content: decodePublisherPunctuation(current.content) } : {}),
    };
    const itemType = classifyRecordType(decoded, source);
    return [itemType === "other" ? decoded : { ...decoded, item_type: itemType }];
  });
}

function sourcePreference(article: Article): number {
  const original = verifiedSourceById.get(article.id)?.from ?? article.url;
  if (articleSourceIdentity(original) === articleSourceIdentity(article.url)) return 3;
  const url = exactHttpsUrl(original);
  if (article.source_key !== "deepmind-blog" || url?.hostname !== "deepmind.google") return 0;
  return url.pathname.startsWith("/blog/") ? 2 : 1;
}

function dedupKey(article: Article): string | null {
  if (article.source_key !== "deepmind-blog" && !duplicateSourceIds.has(article.id)) return null;
  return `${article.source_key}:${articleSourceIdentity(article.url)}`;
}

export function isInternalReleaseBuild(article: Pick<Article, "url">): boolean {
  const url = exactHttpsUrl(article.url);
  if (url?.hostname !== "github.com") return false;
  try {
    const tag = decodeURIComponent(url.pathname).split("/releases/tag/")[1];
    return Boolean(tag && (/^release-publish/i.test(tag) || /^abandoned-rc/i.test(tag) || /canary|nightly/i.test(tag)));

  } catch {
    return false;
  }
}

// Static pages ask for the same admitted list once per page (thousands of times per build).
// The answer depends only on the input rows, so it is remembered per input array and handed
// out as a copy. A changed length means the caller reused the array for other rows.
const admittedCache = new WeakMap<Article[], { length: number; public?: Article[]; withBuilds?: Article[] }>();

export function admittedArticles(articles: Article[], options: { includeInternalBuilds?: boolean } = {}): Article[] {
  const slot = options.includeInternalBuilds ? "withBuilds" : "public";
  let cached = admittedCache.get(articles);
  if (!cached || cached.length !== articles.length) {
    cached = { length: articles.length };
    admittedCache.set(articles, cached);
  }
  const result = cached[slot] ?? (cached[slot] = computeAdmittedArticles(articles, options));
  return result.slice();
}

function computeAdmittedArticles(articles: Article[], options: { includeInternalBuilds?: boolean }): Article[] {
  const candidates = sourceArticles(articles, options);
  const copies = publishedCopies ?? announcementCopies(candidates, articles);
  const hidden = new Set(copies.map(({ id }) => id));
  return candidates.filter(article => !hidden.has(article.id));
}

export function sourceArticles(articles: Article[], options: { includeInternalBuilds?: boolean } = {}): Article[] {
  const routes = admittedRouteArticles(articles).filter((article) => (
    !duplicateArticleTargets.has(article.id)
    && !isPublisherSectionIndex(article.url)
    && (options.includeInternalBuilds || !isInternalReleaseBuild(article))
  ));
  const preferred = new Map<string, Article>();
  for (const article of routes) {
    const source = dedupKey(article);
    if (!source) continue;
    const previous = preferred.get(source);
    if (
      !previous
      || sourcePreference(article) > sourcePreference(previous)
      || (sourcePreference(article) === sourcePreference(previous) && article.id < previous.id)
    ) {
      preferred.set(source, article);
    }
  }
  return routes.filter((article) => {
    const source = dedupKey(article);
    return !source || preferred.get(source)?.id === article.id;
  });
}

/** Index route state once across the loaded rows, using the existing deduplication policy. */
export function articleSourceRouteIndex(loadedArticles: Article[]): Map<string, string[]> {
  const loadedById = new Map<string, Article>();
  for (const row of loadedArticles) {
    if (!loadedById.has(row.id)) loadedById.set(row.id, row);
  }
  const sourceById = new Map<string, string | null>();
  const idsBySource = new Map<string, Set<string>>();
  for (const row of loadedById.values()) {
    const source = isArticleAdmitted(row) ? dedupKey(currentPublisherUrl(row)) : null;
    sourceById.set(row.id, source);
    if (!source) continue;
    const ids = idsBySource.get(source) ?? new Set<string>();
    ids.add(row.id);
    idsBySource.set(source, ids);
  }
  for (const [id, source] of verifiedRouteSources) {
    const ids = idsBySource.get(source);
    if (ids && (!loadedById.has(id) || sourceById.get(id) === source)) ids.add(id);
  }
  return new Map([...loadedById.keys()].map((id) => {
    const target = copyTargets.get(id) ?? id;
    const duplicates = copyIds.get(target);
    if (duplicates && isArticleAdmitted(loadedById.get(id)!)) return [id, [target, ...duplicates]];
    const source = sourceById.get(id);
    return [id, source ? [...idsBySource.get(source)!] : [id]];
  }));
}

/** Known published route IDs that represent this same admitted source record. */
export function articleSourceRouteIds(article: Article, loadedArticles: Article[] = []): string[] {
  if (!isArticleAdmitted(article) || !(
    copyTargets.has(article.id) || copyIds.has(article.id) || dedupKey(currentPublisherUrl(article))
  )) return [article.id];
  return articleSourceRouteIndex([article, ...loadedArticles]).get(article.id) ?? [article.id];
}

/** Exclude route-only records before the server pages or counts the public feed. */
export function applyPublicArticleFilters(params: URLSearchParams): void {
  // Both callers request timezone=UTC. Let PostgreSQL resolve midnight on
  // each request so a fast or slow browser clock cannot shift a live page.
  params.append("published_at", "lt.tomorrow");
  // The database has a unique constraint on canonical_url.
  params.append('canonical_url', `not.in.(${hiddenPublisherUrls.map((url) => JSON.stringify(url)).join(',')})`);
  for (const tag of ['release-publish*', 'abandoned-rc*', '*canary*', '*nightly*']) {
    params.append('canonical_url', `not.ilike.https://github.com/*/releases/tag/${tag}`);
  }
}
