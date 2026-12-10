import type { APIRoute } from "astro";
import { allArticles, FEED_ITEM_LIMIT } from "../../../lib/feeds.js";
import { entityForArticle, intelligenceEntities } from "../../../lib/intelligenceCatalog.js";
import { buildCalendar, CALENDAR_HEADERS } from "../../../lib/machineFeeds.js";
import type { Article } from "../../../types/article.js";

export function getStaticPaths() {
  const byPublisher = new Map<string, Article[]>();
  for (const article of allArticles()) {
    const slug = entityForArticle(article)?.slug;
    if (!slug || !Number.isFinite(Date.parse(article.published_at))) continue;
    const articles = byPublisher.get(slug) ?? [];
    if (articles.length === FEED_ITEM_LIMIT) continue;
    articles.push(article);
    byPublisher.set(slug, articles);
  }

  return intelligenceEntities.flatMap(({ name, slug }) => {
    const articles = byPublisher.get(slug);
    return articles ? [{ params: { slug }, props: { name, articles } }] : [];
  });
}

export const GET: APIRoute = ({ props }) => new Response(
  buildCalendar(`AI News: ${props.name}`, props.articles, new Date()),
  { headers: CALENDAR_HEADERS },
);
