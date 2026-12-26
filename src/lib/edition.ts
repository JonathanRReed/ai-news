import type { Article } from "../types/article.js";

// Astro loads its config and its page modules separately. Use one clock across
// a build, even if midnight passes while generating pages. Live queries use now.
export function editionClock(): Date {
  return new Date(process.env.AI_NEWS_BUILD_TIME ?? Date.now());
}

/** Exclusive upper bound. A publisher may give a time later today. */
export function editionEnd(now: Date): number {
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
}

export function editionArticles(articles: Article[], now = editionClock()): Article[] {
  const end = editionEnd(now);
  return articles.filter(article => Date.parse(article.published_at) < end);
}

// The collector can see tomorrow's item before the public edition does.
// Only the public copy of that timestamp changes. Keep all check results.
export function publishedSourceItems<T extends { source_key: string; last_item_at: string | null }>(
  sources: T[], articles: Article[], now = editionClock(),
) {
  const end = editionEnd(now);
  return sources.map(source => {
    if (!source.last_item_at || Date.parse(source.last_item_at) < end) return source;
    let latest: string | null = null;
    for (const { source_key, published_at } of articles) {
      if (source_key === source.source_key && Date.parse(published_at) < end
        && (!latest || Date.parse(published_at) > Date.parse(latest))) latest = published_at;
    }
    return { ...source, last_item_at: latest };
  });
}
