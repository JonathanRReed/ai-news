import type { Article } from "../types/article.js";
import { admittedArticles, admittedRouteArticles } from "./articleAdmission.js";
import { articleSourceIdentity } from "./articleSourceIdentity.mjs";
import { articlePath } from "./articleRoutes.js";
import { selfArticlePages } from "./articlePages.js";
import { duplicateArticleTargets } from "./duplicateArticleRoutes.js";
import type { ArticlePageSeo } from "./articlePageSeo.js";

/** Route IDs from the original provider cache: `provider-` and 18 hex characters of sha256(company:url). */
export const PROVIDER_ROUTE_ID = /^provider-[0-9a-f]{18}$/;

export interface RouteAlias {
  legacy_id: string;
  destination_path: string;
}

/** A provider record seen in the repository history but absent from the cache, aliases and legacy records. */
export interface HistoricalProviderRoute {
  id: string;
  company: string;
  url: string;
  title?: string | null;
  published_at?: string | null;
}

export interface ProviderRouteTable {
  /** Old provider route ID to the path of the current page for the same source. */
  redirects: Record<string, string>;
  /** Provider route IDs that are still their own page and must keep serving it. */
  live: string[];
}

function titleKey(company: string, title: string): string {
  return `${company}\u0000${title.toLocaleLowerCase("en-US").replace(/[^\p{L}\p{N}]+/gu, " ").trim()}`;
}

/**
 * Decide what every known provider route does. A route that is still a page stays; a route
 * whose source (or, failing that, whose exact headline from the same publisher) is a current
 * page redirects there; everything else is gone.
 */
export function providerRouteTable({
  providerArticles,
  legacyArticles,
  routeAliases,
  historicalRoutes,
  seoPlan,
}: {
  providerArticles: Article[];
  legacyArticles: Article[];
  routeAliases: RouteAlias[];
  historicalRoutes: HistoricalProviderRoute[];
  seoPlan: Map<string, ArticlePageSeo>;
}): ProviderRouteTable {
  const pages = selfArticlePages(providerArticles, legacyArticles);
  const pageIds = new Set(pages.map((article) => article.id));
  const current = admittedArticles(providerArticles);
  const currentBySource = new Map(current.map((article) => [articleSourceIdentity(article.url), article.id]));
  const routeArticles = admittedRouteArticles(providerArticles);
  for (const article of routeArticles) {
    const target = duplicateArticleTargets.get(article.id);
    if (target) currentBySource.set(articleSourceIdentity(article.url), target);
  }
  const currentByTitle = new Map<string, string[]>();
  for (const article of current) {
    const key = titleKey(article.company, article.title);
    currentByTitle.set(key, [...(currentByTitle.get(key) ?? []), article.id]);
  }
  // Duplicate-route records render the record that won deduplication for the same source.
  const routeTarget = new Map(routeArticles.map((article) => [
    article.id,
    currentBySource.get(articleSourceIdentity(article.url)) ?? article.id,
  ]));

  // A redirect lands on the page that is canonical for the story, never on a page that points elsewhere.
  const destination = (id: string | undefined): string | null => {
    const target = id && (pageIds.has(id) ? id : routeTarget.get(id));
    if (!target || !pageIds.has(target)) return null;
    return articlePath(seoPlan.get(target)?.canonicalId ?? target);
  };

  const live = pages.map((article) => article.id).filter((id) => PROVIDER_ROUTE_ID.test(id));
  const liveIds = new Set(live);
  const redirects: Record<string, string> = {};
  const add = (id: string, path: string | null) => {
    if (PROVIDER_ROUTE_ID.test(id) && path && !liveIds.has(id) && !(id in redirects)) redirects[id] = path;
  };

  for (const alias of routeAliases) {
    add(alias.legacy_id, destination(alias.destination_path.match(/^\/article\/([^/]+)\/?$/)?.[1]));
  }
  for (const article of admittedArticles(legacyArticles)) {
    add(article.id, destination(currentBySource.get(articleSourceIdentity(article.url))));
  }
  for (const route of historicalRoutes) {
    const bySource = currentBySource.get(articleSourceIdentity(route.url));
    const byTitle = route.title ? currentByTitle.get(titleKey(route.company, route.title)) : undefined;
    add(route.id, destination(bySource ?? (byTitle?.length === 1 ? byTitle[0] : undefined)));
  }
  const sorted = Object.fromEntries(Object.entries(redirects).sort(([left], [right]) => left.localeCompare(right)));
  return { redirects: sorted, live: live.sort() };
}
