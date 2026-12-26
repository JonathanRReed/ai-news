import { readFileSync } from "node:fs";
import { appendFile, rm, writeFile } from "node:fs/promises";
import { URL } from "node:url";
import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import sitemap from "@astrojs/sitemap";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { articleSourceIdentity } from "./src/lib/articleSourceIdentity.mjs";
import { announcementCopies } from "./src/lib/announcements.ts";
import { admittedArticles, sourceArticles } from "./src/lib/articleAdmission.ts";
import { articleInSitemap, articlePageSeoPlan } from "./src/lib/articlePageSeo.ts";
import { selfArticlePages } from "./src/lib/articlePages.ts";
import { isModelPageIndexable, latestModelRecord, modelIndex, modelPagePath } from "./src/lib/modelPages.ts";
import { editionArticles, editionClock, editionEnd, publishedSourceItems } from "./src/lib/edition.ts";
import { digestWeeks, weekKeyOf } from "./src/lib/digest.ts";
import { dailyDigests, latestDailyDigest } from "./src/lib/dailyDigest.ts";
import { duplicateArticleRedirectRules, permanentRedirectRules } from "./src/lib/duplicateArticleRoutes.ts";
import { ENTITY_PAGE_SIZE, STORY_PAGE_SIZE } from "./src/lib/feeds.ts";
import { entityForArticle } from "./src/lib/intelligenceCatalog.ts";
import { yearReviews } from "./src/lib/yearReview.ts";

process.env.AI_NEWS_BUILD_TIME = new Date().toISOString();
const SITE = "https://ai-news.helloworldfirm.com";
// The full export only feeds the build. Pages refuses a deploy with a file over 25 MiB, and this one keeps growing.
const FULL_EXPORT = "/data/provider-articles.json";

// Build lastmod lookups from the same cache the pages consume, so the sitemap carries
// real recrawl signals for article and weekly-digest URLs.
const providerArticles = JSON.parse(
  readFileSync(new URL("./public/data/provider-articles.json", import.meta.url), "utf8")
);
const admitted = admittedArticles(providerArticles);
const canonicalArticles = editionArticles(admitted);
const storyPages = Math.max(1, Math.ceil(canonicalArticles.length / STORY_PAGE_SIZE));
const ibmUpdates = canonicalArticles.filter((article) => entityForArticle(article)?.slug === "ibm-research").length;
const deepSeekUpdates = canonicalArticles.filter((article) => entityForArticle(article)?.slug === "deepseek").length;
// Keep the published page URLs when deduplication leaves a page empty. A later
// build can serve the normal archive page again once it has stories.
const archiveRedirects = {
  ...(storyPages < 103 && { "/stories/103/": storyPages === 1 ? "/stories/" : `/stories/${storyPages}/` }),
  ...(ibmUpdates <= 2 * ENTITY_PAGE_SIZE && {
    "/entities/ibm-research/page/3/": ibmUpdates <= ENTITY_PAGE_SIZE ? "/entities/ibm-research/" : "/entities/ibm-research/page/2/",
  }),
  ...(deepSeekUpdates <= ENTITY_PAGE_SIZE && { "/entities/deepseek/page/2/": "/entities/deepseek/" }),
};
const legacyArticles = JSON.parse(
  readFileSync(new URL("./src/data/legacy-article-records.json", import.meta.url), "utf8")
);
// Article pages that are thin (noindex) or name another record as canonical stay out of the sitemap.
const articlePages = selfArticlePages(providerArticles, legacyArticles);
const copies = announcementCopies(sourceArticles(providerArticles), providerArticles);
const articleSeoPlan = articlePageSeoPlan(articlePages, copies);
// Model pages that hold only the launch record are noindex and stay out of the sitemap.
const MODEL_PREFIX = `${SITE}/models/`;
const modelLastmod = new Map(modelIndex(articlePages).pages.filter(isModelPageIndexable).map((page) => [
  `${SITE}${modelPagePath(page)}`,
  new Date(latestModelRecord(page).published_at).toISOString(),
]));
const ARTICLE_PREFIX = `${SITE}/article/`;
function articleUrlInSitemap(page) {
  const id = page.slice(ARTICLE_PREFIX.length).replace(/\/$/, "");
  return articleLastmod.has(page) && articleInSitemap(articleSeoPlan.get(id), id);
}
// The newest week and day are also served at /digest/ and /digest/daily/, and name those as canonical.
const weeks = digestWeeks(Infinity);
const latestWeek = weeks[0]?.week;
const latestDay = latestDailyDigest(dailyDigests())?.day;
// A dated URL may already have been shared. Send readers to the current
// edition until a build can serve that date. Never cache a permanent move.
const pending = new Map();
const end = editionEnd(editionClock());
for (const { published_at } of admitted) {
  if (!(Date.parse(published_at) >= end)) continue;
  const day = new Date(published_at).toISOString().slice(0, 10);
  pending.set(`/digest/daily/${day}/`, "/digest/daily/");
  pending.set(`/digest/daily/${day}.txt`, "/today.txt");
  const week = weekKeyOf(day);
  if (!weeks.some(digest => digest.week === week)) pending.set(`/digest/${week}/`, "/digest/");
}
// Years with only a handful of records are noindex and stay out of the sitemap.
const thinYearUrls = new Set(yearReviews().filter((review) => !review.indexable).map((review) => `${SITE}/digest/${review.year}/`));
const deferredDigestUrls = new Set([
  ...Array.from(pending.keys(), path => SITE + path),
  latestWeek && `${SITE}/digest/${latestWeek}/`,
  latestDay && `${SITE}/digest/daily/${latestDay}/`,
].filter(Boolean));
const articleLastmod = new Map();
const weekLastmod = new Map();
const currentSourceIds = new Set(canonicalArticles.map((article) => articleSourceIdentity(article.url)));
for (const a of canonicalArticles) {
  const d = new Date(a.published_at);
  if (Number.isNaN(d.getTime())) continue;
  const iso = d.toISOString();
  articleLastmod.set(`${SITE}/article/${a.id}/`, iso);
  const dayFromMonday = (d.getUTCDay() + 6) % 7;
  const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dayFromMonday))
    .toISOString()
    .slice(0, 10);
  const weekUrl = `${SITE}/digest/${monday}/`;
  const prev = weekLastmod.get(weekUrl);
  if (!prev || iso > prev) weekLastmod.set(weekUrl, iso);
}
for (const article of legacyArticles) {
  if (currentSourceIds.has(articleSourceIdentity(article.url))) continue;
  const date = new Date(article.published_at);
  if (date.getTime() < end) {
    articleLastmod.set(`${SITE}/article/${article.id}/`, date.toISOString());
  }
}

export default defineConfig({
  integrations: [
    react(),
    {
      name: "publish-edition-data",
      hooks: {
        "astro:build:done": async ({ dir }) => {
          await rm(new URL(`.${FULL_EXPORT}`, dir));
          const path = new URL("./data/source-health.json", dir);
          const health = JSON.parse(readFileSync(path, "utf8"));
          health.sources = publishedSourceItems(health.sources, canonicalArticles);
          await writeFile(path, JSON.stringify(health, null, 2) + "\n");
        },
      },
    },
    {
      name: "cloudflare-redirects",
      hooks: {
        "astro:build:done": ({ dir }) => appendFile(new URL("_redirects", dir), (
          `${FULL_EXPORT} /data/provider-feed.json 301\n`
          + duplicateArticleRedirectRules()
          + Array.from(pending, ([from, to]) => (
            `${from} ${to} 302\n` + (from.endsWith("/") ? `${from.slice(0, -1)} ${to} 302\n` : "")
          )).join("")
          + Object.entries(archiveRedirects).map(([from, to]) => permanentRedirectRules(from, to)).join("")
        )),
      },
    },
    sitemap({
      filter: (page) => !deferredDigestUrls.has(page) && !thinYearUrls.has(page) && (!page.startsWith(ARTICLE_PREFIX) || articleUrlInSitemap(page))
        && (!page.startsWith(MODEL_PREFIX) || page === MODEL_PREFIX || modelLastmod.has(page)),
      serialize(item) {
        const lastmod = articleLastmod.get(item.url) ?? weekLastmod.get(item.url) ?? modelLastmod.get(item.url);
        if (lastmod) item.lastmod = lastmod;
        return item;
      }
    })
  ],
  redirects: Object.fromEntries(Object.entries(archiveRedirects).map(([from, destination]) => [
    from, { status: 301, destination },
  ])),
  output: "static",
  site: "https://ai-news.helloworldfirm.com",
  build: {
    inlineStylesheets: "auto",
    assets: "_astro"
  },
  vite: {
    define: { __ANNOUNCEMENT_COPIES__: JSON.stringify(copies) },
    plugins: [
      tailwindcss(),
      babel({ plugins: ["babel-plugin-react-compiler"] })
    ],
    build: {
      cssCodeSplit: true,
      minify: "esbuild",
      cssMinify: true
    },
    ssr: {
      noExternal: ["@tanstack/react-query"]
    }
  }
});
