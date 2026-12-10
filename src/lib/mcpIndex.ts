import { articleExcerpt, truncateArticleExcerpt } from "./articleExcerpt.js";
import { sourceKeyForArticle } from "./articleAdmission.js";
import { allArticles } from "./feeds.js";
import { activeEntities, entityForArticle, entitySources } from "./intelligenceCatalog.js";
import { classifyMajorUpdate } from "./majorUpdates.js";
import { isReleaseRecord } from "./releaseKind.js";
import type { Article } from "../types/article.js";

export interface IndexedRecord {
  id: string;
  title: string;
  publisher: string;
  publisherSlug: string;
  publishedAt: string;
  sourceUrl: string;
  recordType: string;
  type: "news" | "releases";
  excerpt: string;
  majorReason?: string;
}

export function buildMcpIndex(articles: Article[] = allArticles()) {
  const newestBySource = new Map<string, string>();
  const records = articles.flatMap((article): IndexedRecord[] => {
    const time = Date.parse(article.published_at);
    if (!Number.isFinite(time)) return [];
    const publishedAt = new Date(time).toISOString();
    const sourceKey = sourceKeyForArticle(article) ?? article.source_key;
    if (sourceKey && publishedAt > (newestBySource.get(sourceKey) ?? "")) {
      newestBySource.set(sourceKey, publishedAt);
    }
    const major = classifyMajorUpdate(article);
    return [{
      id: article.id,
      title: truncateArticleExcerpt(article.title),
      publisher: article.company,
      publisherSlug: entityForArticle(article)?.slug ?? "",
      publishedAt,
      sourceUrl: article.url,
      recordType: article.item_type ?? "other",
      type: isReleaseRecord(article) ? "releases" : "news",
      excerpt: articleExcerpt(article),
      ...(major ? { majorReason: major.reason } : {}),
    }];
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

  return {
    records: records.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || b.id.localeCompare(a.id)),
    publishers: publishers.sort((a, b) => a.slug.localeCompare(b.slug)),
  };
}

export type McpIndex = ReturnType<typeof buildMcpIndex>;
