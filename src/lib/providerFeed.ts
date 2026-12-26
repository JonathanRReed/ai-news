// The snapshot rows the browser falls back to. The single public feed file and the chunked
// archive are both built from this list.

import { editionArticles } from "./edition.js";
import providerArticles from "../../public/data/provider-articles.json";
import { admittedArticles } from "./articleAdmission.js";
import { articleExcerpt } from "./articleExcerpt.js";
import type { Article } from "../types/article.js";

export function providerFeedRows() {
  return editionArticles(admittedArticles(providerArticles as Article[], { includeInternalBuilds: true })).map((article) => ({
    id: article.id,
    company: article.company,
    title: article.title,
    url: article.url,
    published_at: article.published_at,
    source_type: article.source_type,
    summary: articleExcerpt(article),
    source_url: article.source_url,
    source_key: article.source_key,
  }));
}

export function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    headers: {
      "Cache-Control": "public, max-age=300, stale-while-revalidate=86400",
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}
