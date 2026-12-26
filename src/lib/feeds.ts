import { editionArticles } from "./edition.js";
import providerArticles from "../../public/data/provider-articles.json";
import { admittedArticles } from "./articleAdmission.js";
import { articleExcerpt } from "./articleExcerpt.js";
import type { Article } from "../types/article.js";

export const SITE_URL = "https://ai-news.helloworldfirm.com";

// Feeds are rolling windows, not archives. Pages that link to them state these numbers.
export const FEED_ITEM_LIMIT = 50;
export const ARTICLES_JSON_LIMIT = 300;
export const STORY_PAGE_SIZE = 60;
export const ENTITY_PAGE_SIZE = 40;

export function companySlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export function escapeXml(value: string): string {
  return (value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// Nearby links on every article page use the original ordering for ties.
let snapshot: Article[] | undefined;
export function publishedArticles(): Article[] {
  snapshot ??= editionArticles(admittedArticles(providerArticles as Article[]));
  return snapshot.slice();
}

export function allArticles(): Article[] {
  return publishedArticles()
    .sort((a, b) => (
      new Date(b.published_at).getTime() - new Date(a.published_at).getTime()
      || b.id.localeCompare(a.id)
    ));
}

export function publishedSourceCounts() {
  const counts = new Map<string, number>();
  for (const { source_key } of allArticles()) {
    if (source_key) counts.set(source_key, (counts.get(source_key) ?? 0) + 1);
  }
  return counts;
}

interface RssOptions {
  title: string;
  description: string;
  feedPath: string;
  items: Article[];
  buildDate: string;
  limit?: number;
}

export function buildRss({ title, description, feedPath, items, buildDate, limit = FEED_ITEM_LIMIT }: RssOptions): string {
  const entries = items
    .slice(0, limit)
    .map((article) => {
      const pub = new Date(article.published_at);
      const pubDate = Number.isNaN(pub.getTime()) ? buildDate : pub.toUTCString();
      return `    <item>
      <title>${escapeXml(article.title)}</title>
      <link>${escapeXml(article.url)}</link>
      <guid isPermaLink="false">${escapeXml(article.id)}</guid>
      <dc:creator>${escapeXml(article.company)}</dc:creator>
      <pubDate>${pubDate}</pubDate>
      <description>${escapeXml(articleExcerpt(article))}</description>
    </item>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(title)}</title>
    <link>${SITE_URL}</link>
    <description>${escapeXml(description)}</description>
    <language>en-us</language>
    <lastBuildDate>${buildDate}</lastBuildDate>
    <atom:link href="${SITE_URL}${feedPath}" rel="self" type="application/rss+xml"/>
${entries}
  </channel>
</rss>
`;
}

export function buildJsonFeed({ title, description, feedPath, items, buildDate, limit = FEED_ITEM_LIMIT }: RssOptions): string {
  return JSON.stringify({
    version: "https://jsonfeed.org/version/1.1",
    title,
    home_page_url: SITE_URL,
    feed_url: `${SITE_URL}${feedPath}`,
    description,
    date_modified: new Date(buildDate).toISOString(),
    items: items.slice(0, limit).map((article) => {
      const excerpt = articleExcerpt(article);
      return {
        id: article.id,
        url: article.url,
        external_url: article.url,
        title: article.title,
        // JSON Feed 1.1 requires content_text or content_html on every item.
        // Some records have no publisher excerpt, so the title stands in.
        content_text: excerpt || article.title,
        summary: excerpt,
        date_published: article.published_at,
        authors: [{ name: article.company }],
        tags: [article.company],
        _ai_news_permalink: `${SITE_URL}/article/${article.id}/`,
      };
    }),
  }, null, 2);
}

export const RSS_HEADERS = { "Content-Type": "application/rss+xml; charset=utf-8" };
export const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8" };
