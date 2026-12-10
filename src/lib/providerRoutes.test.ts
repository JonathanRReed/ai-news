import { createHash } from "node:crypto";
import { describe, expect, test } from "bun:test";
import providerArticles from "../../public/data/provider-articles.json";
import routeAliases from "../../public/data/route-aliases.json";
import legacyArticles from "../data/legacy-article-records.json";
import historicalRoutes from "../data/historical-provider-routes.json";
import type { Article } from "../types/article.js";
import { articlePageSeoPlan } from "./articlePageSeo.js";
import { selfArticlePages } from "./articlePages.js";
import { PROVIDER_ROUTE_ID, providerRouteTable } from "./providerRoutes.js";

const provider = providerArticles as Article[];
const legacy = legacyArticles as Article[];
const pages = selfArticlePages(provider, legacy);
const plan = articlePageSeoPlan(pages);
const table = providerRouteTable({ providerArticles: provider, legacyArticles: legacy, routeAliases, historicalRoutes, seoPlan: plan });

describe("old provider routes", () => {
  test("historical records are the provider IDs they claim to be", () => {
    for (const route of historicalRoutes) {
      expect(route.id).toMatch(PROVIDER_ROUTE_ID);
      const hash = createHash("sha256").update(`${route.company}:${route.url}`).digest("hex").slice(0, 18);
      expect(route.id).toBe(`provider-${hash}`);
    }
  });

  test("live provider pages keep serving and are never redirected", () => {
    const pageIds = new Set(pages.map((article) => article.id));
    for (const id of table.live) {
      expect(pageIds.has(id)).toBeTrue();
      expect(table.redirects[id]).toBeUndefined();
    }
  });

  test("every redirect lands on a page that is its own canonical", () => {
    for (const [id, path] of Object.entries(table.redirects)) {
      expect(id).toMatch(PROVIDER_ROUTE_ID);
      const target = path.match(/^\/article\/([^/]+)\/$/)?.[1];
      expect(target).toBeDefined();
      expect(plan.get(target!)?.canonicalId).toBe(target!);
    }
  });

  test("Search Console 404 examples are redirected or reported gone", () => {
    expect(table.redirects["provider-3a52c932bb52523b4b"]).toBe("/article/daef8cd1-b408-4dcc-a0cb-ddb5fe5a5d1b/");
    for (const id of ["provider-cf7b13e4fc7e1f2b70", "provider-888d98188465a0e221"]) {
      expect(table.redirects[id]).toBeUndefined();
      expect(table.live).not.toContain(id);
    }
  });

  test("aliases that rendered a duplicate page now redirect to it", () => {
    const providerAliases = routeAliases.filter((alias) => PROVIDER_ROUTE_ID.test(alias.legacy_id));
    expect(providerAliases.length).toBeGreaterThan(0);
    for (const alias of providerAliases) {
      if (table.live.includes(alias.legacy_id)) continue;
      expect(table.redirects[alias.legacy_id]).toMatch(/^\/article\/[^/]+\/$/);
    }
  });
});
