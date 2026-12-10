import type { APIRoute } from "astro";
import providerArticles from "../../../public/data/provider-articles.json";
import routeAliases from "../../../public/data/route-aliases.json";
import legacyArticles from "../../data/legacy-article-records.json";
import historicalRoutes from "../../data/historical-provider-routes.json";
import { articlePageSeoPlan } from "../../lib/articlePageSeo.js";
import { selfArticlePages } from "../../lib/articlePages.js";
import { providerRouteTable } from "../../lib/providerRoutes.js";
import type { Article } from "../../types/article.js";

// Read by functions/article/[[path]].ts, which answers every /article/provider-* request.
// Built from the same data as the pages, so the table always matches the deployed routes.
export const GET: APIRoute = () => {
  const provider = providerArticles as Article[];
  const legacy = legacyArticles as Article[];
  const table = providerRouteTable({
    providerArticles: provider,
    legacyArticles: legacy,
    routeAliases,
    historicalRoutes,
    seoPlan: articlePageSeoPlan(selfArticlePages(provider, legacy)),
  });
  return new Response(JSON.stringify(table), {
    headers: {
      "Cache-Control": "public, max-age=300, stale-while-revalidate=86400",
      "Content-Type": "application/json; charset=utf-8",
    },
  });
};
