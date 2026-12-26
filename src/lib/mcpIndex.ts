import providerArticles from "../../public/data/provider-articles.json";
import routeAliases from "../../public/data/route-aliases.json";
import legacyArticles from "../data/legacy-article-records.json";
import { articleStaticPaths } from "./articlePages.js";
import { MCP_RECORD_BUCKETS, MCP_RECORD_LIMIT, mcpRecordBucket, normalizeMcpText } from "./mcpTools.js";
import { articleExcerpt, truncateArticleExcerpt } from "./articleExcerpt.js";
import { sourceKeyForArticle } from "./articleAdmission.js";
import { allArticles } from "./feeds.js";
import { activeEntities, entityForArticle, entitySources } from "./intelligenceCatalog.js";
import { classifyMajorUpdate } from "./majorUpdates.js";
import { recordKind, withReleaseTag } from "./releaseKind.js";
import type { Article } from "../types/article.js";

export interface IndexedRecord {
  id: string;
  title: string;
  publisher: string;
  publisherSlug: string;
  publishedAt: string;
  sourceUrl: string;
  recordType: string;
  type: "news" | "releases" | "builds";
  excerpt: string;
  majorReason?: string;
}

// Pre-release and per-package tags are "builds": the feed folds them, and MCP leaves them out
// of latest_records unless asked.
const MCP_TYPE = { story: "news", release: "releases", build: "builds" } as const;

function indexRecord(article: Article): IndexedRecord | null {
  const time = Date.parse(article.published_at);
  if (!Number.isFinite(time)) return null;
  const major = classifyMajorUpdate(article);
  return {
    id: article.id,
    title: truncateArticleExcerpt(article.title),
    publisher: article.company,
    publisherSlug: entityForArticle(article)?.slug ?? "",
    publishedAt: new Date(time).toISOString(),
    sourceUrl: article.url,
    recordType: article.item_type ?? "other",
    type: MCP_TYPE[recordKind(withReleaseTag(article))],
    excerpt: articleExcerpt(article),
    ...(major ? { majorReason: major.reason } : {}),
  };
}

export function buildMcpIndex(articles?: Article[]) {
  const newestBySource = new Map<string, string>();
  const records = (articles ?? allArticles()).flatMap((article) => {
    const record = indexRecord(article);
    if (!record) return [];
    const { publishedAt } = record;
    const sourceKey = sourceKeyForArticle(article) ?? article.source_key;
    if (sourceKey && publishedAt > (newestBySource.get(sourceKey) ?? "")) {
      newestBySource.set(sourceKey, publishedAt);
    }
    return [record];
  });

  const publishers = activeEntities.map((entity) => {
    const sources = entitySources(entity.slug).filter(({ active }) => active);
    const dates = sources.flatMap(({ sourceKey }) => newestBySource.get(sourceKey) ?? []);
    return {
      slug: entity.slug,
      publisher: entity.name,
      homepageUrl: entity.homepageUrl,
      sourceHealth: {
        status: "unknown" as const,
        activeSources: sources.length,
        cachedActiveSources: dates.length,
        latestPublicationAt: dates.sort().at(-1) ?? null,
      },
    };
  });

  const aliases: Record<string, string> = Object.create(null);
  const routeRecords: IndexedRecord[] = [];
  if (!articles) {
    const indexed = new Set(records.map(({ id }) => id));
    for (const { params, props: { article } } of articleStaticPaths(
      providerArticles as Article[], legacyArticles as Article[], routeAliases,
    )) {
      if (!indexed.has(article.id)) {
        const record = indexRecord(article);
        if (!record) continue;
        routeRecords.push(record);
        indexed.add(article.id);
      }
      if (params.id !== article.id) aliases[params.id] = article.id;
    }
  }

  return {
    records: records.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || b.id.localeCompare(a.id)),
    publishers: publishers.sort((a, b) => a.slug.localeCompare(b.slug)),
    aliases,
    routeRecords,
  };
}

export type McpIndex = ReturnType<typeof buildMcpIndex>;

/** The newest 25 of each type, globally and for every publisher name or slug. */
export function recentMcpIndex({ records, publishers }: Pick<McpIndex, "records" | "publishers">) {
  const groupCounts = new Map<string, number>();
  let majorCount = 0;
  const recent = records.filter((record) => {
    let keep = false;
    for (const publisher of new Set(["", normalizeMcpText(record.publisher), record.publisherSlug])) {
      const group = `${record.type}:${publisher}`;
      const count = groupCounts.get(group) ?? 0;
      if (count >= MCP_RECORD_LIMIT) continue;
      groupCounts.set(group, count + 1);
      keep = true;
    }
    // Any since cutoff only discards older rows, so the same 25 cover every cutoff.
    if (record.majorReason && majorCount < MCP_RECORD_LIMIT) {
      majorCount++;
      keep = true;
    }
    return keep;
  });
  return { records: recent, publishers };
}

/** Keep each alias and the record it resolves to in the same file. */
export function mcpLookupIndexes({ records, routeRecords, aliases }: McpIndex) {
  const buckets = Array.from({ length: MCP_RECORD_BUCKETS }, () => ({
    records: new Map<string, IndexedRecord>(),
    aliases: new Map<string, string>(),
  }));
  const byId = new Map([...records, ...routeRecords].map((record) => [record.id, record]));
  for (const record of byId.values()) buckets[mcpRecordBucket(record.id)].records.set(record.id, record);
  for (const [alias, id] of Object.entries(aliases)) {
    const record = byId.get(id);
    if (!record) continue;
    const bucket = buckets[mcpRecordBucket(alias)];
    bucket.aliases.set(alias, id);
    bucket.records.set(id, record);
  }
  return buckets.map((bucket) => ({
    records: [...bucket.records.values()],
    aliases: Object.fromEntries(bucket.aliases),
  }));
}
