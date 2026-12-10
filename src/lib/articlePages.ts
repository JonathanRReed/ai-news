import type { Article } from "../types/article.js";
import { admittedArticles, admittedRouteArticles } from "./articleAdmission.js";
import { isSafeArticleRouteId } from "./articleRoutes.js";
import { isPublisherSectionIndex } from "./publisherSectionIndexes.mjs";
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

export function articleStaticPaths(
  providerArticles: Article[], legacyArticles: Article[],
  routeAliases: Array<{ legacy_id: string; destination_path: string }>,
) {
  const articles = admittedArticles(providerArticles);
  const routeArticles = admittedRouteArticles(providerArticles);
  const currentById = new Map(articles.map((article) => [article.id, article]));
  const articleBySource = new Map(articles.map((article) => [articleSourceIdentity(article.url), article]));
  for (const article of routeArticles) {
    const target = currentById.get(duplicateArticleTargets.get(article.id) ?? "");
    if (target) articleBySource.set(articleSourceIdentity(article.url), target);
  }
  const articleById = new Map(routeArticles.map((article) => [
    article.id,
    articleBySource.get(articleSourceIdentity(article.url)) ?? article,
  ]));
  const paths = new Map<string, { params: { id: string }; props: { article: Article; archived?: boolean } }>(
    articles.map((article) => [
      article.id,
      { params: { id: article.id }, props: { article } },
    ]),
  );
  for (const article of routeArticles) {
    if (paths.has(article.id)) continue;
    const canonical = articleBySource.get(articleSourceIdentity(article.url)) ?? article;
    paths.set(article.id, { params: { id: article.id }, props: { article: canonical, archived: isPublisherSectionIndex(article.url) } });
  }
  for (const alias of routeAliases) {
    if (!isSafeArticleRouteId(alias.legacy_id)) continue;
    const match = alias.destination_path.match(/^\/article\/([^/]+)\/?$/);
    const targetId = match && isSafeArticleRouteId(match[1]) ? match[1] : null;
    const article = targetId ? articleById.get(targetId) : null;
    if (article && !paths.has(alias.legacy_id)) {
      paths.set(alias.legacy_id, { params: { id: alias.legacy_id }, props: { article } });
    }
  }
  // These source records once had public routes but left the refreshed cache.
  // Keep the old URL working; use the current article when the source URL matches.
  for (const legacyArticle of admittedArticles(legacyArticles)) {
    if (paths.has(legacyArticle.id)) continue;
    const currentArticle = articleBySource.get(articleSourceIdentity(legacyArticle.url));
    paths.set(legacyArticle.id, {
      params: { id: legacyArticle.id },
      props: { article: currentArticle ?? legacyArticle, archived: !currentArticle },
    });
  }
  return [...paths.values()];
}
