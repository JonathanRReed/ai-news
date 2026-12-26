import { describe, expect, test } from "bun:test";
import providerArticles from "../../public/data/provider-articles.json";
import legacyArticles from "../data/legacy-article-records.json";
import type { Article } from "../types/article.js";
import {
  ARTICLE_DESCRIPTION_MAX,
  ARTICLE_DESCRIPTION_MIN,
  ARTICLE_INDEX_MIN_WORDS,
  ARTICLE_TITLE_MAX,
  THIN_ROBOTS,
  articleInSitemap,
  articlePageSeoPlan,
  characterCount,
} from "./articlePageSeo.js";
import { selfArticlePages } from "./articlePages.js";
import { isInternalReleaseBuild } from "./articleAdmission.js";
import { duplicateArticleRedirectRules } from "./duplicateArticleRoutes.js";

const key = (value: string) => value.toLocaleLowerCase("en-US").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function record(overrides: Partial<Article>): Article {
  return {
    id: "a",
    company: "Example Lab",
    title: "Example headline",
    url: "https://example.com/post",
    published_at: "2026-05-07T12:00:00.000Z",
    ...overrides,
  };
}

describe("article page SEO across the published cache", () => {
  const pages = selfArticlePages(providerArticles as Article[], legacyArticles as Article[]);
  const plan = articlePageSeoPlan(pages);
  const self = pages.filter((article) => plan.get(article.id)!.canonicalId === article.id).map((article) => plan.get(article.id)!);

  test("every page has a title within 60 characters and a description of 120 to 155", () => {
    for (const article of pages) {
      const seo = plan.get(article.id)!;
      expect(seo.title.length).toBeLessThanOrEqual(ARTICLE_TITLE_MAX);
      expect(characterCount(seo.description)).toBeGreaterThanOrEqual(ARTICLE_DESCRIPTION_MIN);
      expect(seo.description.length).toBeLessThanOrEqual(ARTICLE_DESCRIPTION_MAX);
    }
  });

  test("self-canonical pages never share a title or a description", () => {
    expect(new Set(self.map((seo) => key(seo.title))).size).toBe(self.length);
    expect(new Set(self.map((seo) => key(seo.description))).size).toBe(self.length);
  });

  test("the Search Console duplicate pair resolves to one canonical story", () => {
    // Both publisher URLs return the slash page. Its existing AI News canonical keeps
    // that role, and the old canonical tag is now backed by a permanent redirect.
    const keeper = plan.get("757f0cbf-7c60-5405-9bd5-629a9f41a570")!;
    expect(plan.has("7adb4618-10ac-5941-9ee8-c540481ccd69")).toBeFalse();
    expect(duplicateArticleRedirectRules()).toContain(
      "/article/7adb4618-10ac-5941-9ee8-c540481ccd69/ /article/757f0cbf-7c60-5405-9bd5-629a9f41a570/ 301\n",
    );
    expect(keeper.canonicalId).toBe("757f0cbf-7c60-5405-9bd5-629a9f41a570");
    expect(keeper.robots).toBe(THIN_ROBOTS);
    expect(articleInSitemap(keeper, keeper.canonicalId)).toBeFalse();
  });

  test("thin pages and operational builds are noindex, follow and stay out of the sitemap", () => {
    for (const article of pages) {
      const seo = plan.get(article.id)!;
      const keeper = plan.get(seo.canonicalId)!;
      expect(seo.indexable).toBe(keeper.summaryWords >= ARTICLE_INDEX_MIN_WORDS && !isInternalReleaseBuild(article));
      if (!seo.indexable) {
        expect(seo.robots).toBe(THIN_ROBOTS);
        expect(articleInSitemap(seo, article.id)).toBeFalse();
      }
    }
  });
});

describe("article page SEO rules", () => {
  test("headlines from one publisher on the same day become one canonical story", () => {
    const plan = articlePageSeoPlan([
      record({ id: "short", url: "https://example.com/news/a", summary: "Short." }),
      record({ id: "long", url: "https://example.com/research/a", summary: "A longer publisher summary with more words in it." }),
      record({ id: "later", url: "https://example.com/news/b", published_at: "2026-09-07T12:00:00.000Z" }),
    ]);
    expect(plan.get("short")!.canonicalId).toBe("long");
    expect(plan.get("long")!.canonicalId).toBe("long");
    expect(plan.get("later")!.canonicalId).toBe("later");
  });

  test("a GitHub release candidate and final release can share a publisher title", () => {
    const url = "https://github.com/ollama/ollama/releases/tag/v0.40.25";
    const final = record({ id: "final", title: "v0.40.25", url });
    const candidate = { ...final, id: "candidate", url: url + "-rc0" };
    const plan = articlePageSeoPlan([candidate, final]);
    expect(plan.get(final.id)!.canonicalId).toBe(final.id);
    expect(plan.get(candidate.id)!.canonicalId).toBe(candidate.id);
    expect(plan.get(candidate.id)!.title).toContain("v0.40.25-rc0");
    expect(plan.get(candidate.id)!.description).not.toBe(plan.get(final.id)!.description);
  });

  test("repeated headlines on different days keep distinct titles", () => {
    const plan = articlePageSeoPlan([
      record({ id: "one", title: "Weekly update", published_at: "2026-05-07T00:00:00.000Z" }),
      record({ id: "two", title: "Weekly update", url: "https://example.com/two", published_at: "2026-05-14T00:00:00.000Z" }),
    ]);
    expect(plan.get("one")!.title).not.toBe(plan.get("two")!.title);
    expect(plan.get("one")!.title).toContain("May 7, 2026");
  });

  test("a page at the word threshold is indexed and one below it is not", () => {
    const words = (count: number) => Array.from({ length: count }, (_, index) => `word${index}`).join(" ");
    const plan = articlePageSeoPlan([
      record({ id: "enough", title: "Enough", summary: words(ARTICLE_INDEX_MIN_WORDS) }),
      record({ id: "thin", title: "Thin", url: "https://example.com/thin", summary: words(ARTICLE_INDEX_MIN_WORDS - 1) }),
    ]);
    expect(plan.get("enough")!.indexable).toBeTrue();
    expect(plan.get("thin")!.indexable).toBeFalse();
    expect(plan.get("thin")!.robots).toBe("noindex, follow");
  });
});
