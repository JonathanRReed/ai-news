import type { Article } from "../types/article.js";
import { admittedArticles, admittedRouteArticles } from "./articleAdmission.js";
import { articleSourceIdentity } from "./articleSourceIdentity.mjs";
import { duplicateArticleTargets } from "./duplicateArticleRoutes.js";

const pagesCache = new WeakMap<Article[], WeakMap<Article[], Article[]>>();

/**
 * Every article page that renders its own record: the admitted cache, route-only records the
 * feed hides (operational release builds), and archived legacy records whose source is no
 * longer in the cache. Alias and duplicate-route pages render one of these records instead.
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
  const routeOnly = admittedRouteArticles(providerArticles).filter((article) => (
    !ids.has(article.id) && !duplicateArticleTargets.has(article.id) && !currentSources.has(articleSourceIdentity(article.url))
  ));
  for (const article of routeOnly) ids.add(article.id);
  const archived = admittedArticles(legacyArticles).filter((article) => (
    !ids.has(article.id) && !currentSources.has(articleSourceIdentity(article.url))
  ));
  const pages = [...current, ...routeOnly, ...archived];
  byLegacy.set(legacyArticles, pages);
  return pages;
}
