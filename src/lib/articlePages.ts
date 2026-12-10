import type { Article } from "../types/article.js";
import { admittedArticles } from "./articleAdmission.js";
import { articleSourceIdentity } from "./articleSourceIdentity.mjs";

const pagesCache = new WeakMap<Article[], WeakMap<Article[], Article[]>>();

/**
 * Every article page that renders its own record: the admitted cache plus archived legacy
 * records whose source is no longer in the cache. Alias and duplicate-route pages render one
 * of these records and are not part of the set.
 */
export function selfArticlePages(providerArticles: Article[], legacyArticles: Article[]): Article[] {
  let byLegacy = pagesCache.get(providerArticles);
  if (!byLegacy) {
    byLegacy = new WeakMap();
    pagesCache.set(providerArticles, byLegacy);
  }
  const cached = byLegacy.get(legacyArticles);
  if (cached) return cached;
  const current = admittedArticles(providerArticles);
  const currentSources = new Set(current.map((article) => articleSourceIdentity(article.url)));
  const ids = new Set(current.map((article) => article.id));
  const archived = admittedArticles(legacyArticles).filter((article) => (
    !ids.has(article.id) && !currentSources.has(articleSourceIdentity(article.url))
  ));
  const pages = [...current, ...archived];
  byLegacy.set(legacyArticles, pages);
  return pages;
}
