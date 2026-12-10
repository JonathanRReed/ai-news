import { expect, test } from "@playwright/test";
import { articlePath } from "../../src/lib/articleRoutes.js";
import { readFileSync } from "node:fs";
import { decodePublisherPunctuation } from "../../src/lib/publisherText.js";
import type { Article } from "../../src/types/article.js";
import { isModelRelease, modelReleases } from "../../src/lib/modelReleases.js";
import { latestModelReleasesPerLab } from "../../src/lib/modelReleaseProducers.js";

test("selects eligible releases consistently in the timeline and lab cards", async ({ page, request }) => {
  const feed = await request.get("/data/provider-feed.json");
  expect(feed.ok()).toBe(true);
  const articles = await feed.json() as Article[];
  const cached = JSON.parse(readFileSync(new URL("../../public/data/provider-articles.json", import.meta.url), "utf8")) as Article[];
  const byId = new Map(cached.map((article) => [article.id, article]));
  // Admission and canonical titles/URLs come from the served news feed; use the
  // original publisher excerpt rather than the feed's display-length excerpt.
  const all = articles.map((entry) => {
    const original = byId.get(entry.id)!;
    expect(original).toBeDefined();
    return { ...entry, summary: decodePublisherPunctuation(original.summary || ""),
      content: decodePublisherPunctuation(original.content || "") };
  }).sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at) || b.id.localeCompare(a.id));
  const catalog = JSON.parse(readFileSync(new URL("../../src/data/intelligence-catalog.json", import.meta.url), "utf8")) as {
    entities: Array<{ name: string; slug: string; status: string; entityType: string }>;
    sources: Array<{ active: boolean; entitySlug: string }>;
  };
  const active = new Set(catalog.sources.filter((source) => source.active).map((source) => source.entitySlug));
  const labs = catalog.entities.filter((entity) => entity.status === "active" && entity.entityType !== "harness" && active.has(entity.slug));
  const releases = modelReleases(all);
  const expectedTimeline = releases.slice(0, 60);
  const expectedCards = latestModelReleasesPerLab(releases, labs.map((company) => company.name))
    .map(({ article }) => article);
  expect(releases.length).toBeGreaterThan(0);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/models/");
  await expect(page).toHaveTitle("AI Model Release Timeline | AI News Hub");
  await expect(page.getByText("Model announcements and AI product launches from official feeds, including model previews and substantive product previews.", { exact: false })).toBeVisible();

  const timeline = page.locator("main ol");
  const cards = page.locator("main article");
  const articleLinks = (locator: typeof timeline) => locator.locator('a[href^="/article/"]')
    .evaluateAll((links) => links.map((link) => link.getAttribute("href")));
  expect(await articleLinks(timeline)).toEqual(expectedTimeline.map((article) => articlePath(article.id)));
  const cardLinks = await articleLinks(cards);
  expect(cardLinks).toEqual(expectedCards.map((article) => articlePath(article.id)));
  expect(new Set(cardLinks).size).toBe(cardLinks.length);
  expect([...expectedTimeline, ...expectedCards].every(isModelRelease)).toBe(true);
  expect(await timeline.locator("li").count()).toBe(expectedTimeline.length);
  const dates = await timeline.locator("time").evaluateAll((times) => times.map((time) => Date.parse(time.getAttribute("datetime") || "")));
  expect(dates).toEqual([...dates].sort((a, b) => b - a));

  expect(errors).toEqual([]);
});

test("gives a launched model a permanent page that its records link to", async ({ page }) => {
  await page.goto("/models/");
  await page.locator("#model-pages").getByRole("link", { name: "Grok 4.7", exact: true }).click();
  await expect(page).toHaveURL(/\/models\/xai-grok-4-7\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Grok 4.7");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://ai-news.helloworldfirm.com/models/xai-grok-4-7/");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /^index, follow/);
  await expect(page.getByRole("heading", { name: "How records are matched" })).toBeVisible();

  const launch = page.getByRole("region", { name: "Launch record" });
  await expect(launch.getByRole("heading", { level: 3 })).toHaveText("Introducing Grok 4.7");
  const others = page.getByRole("region", { name: "Other records that name it" });
  await expect(others.locator('a[href^="http"]').first()).toBeVisible();
  const dates = await others.locator("time").evaluateAll((times) => times.map((time) => Date.parse(time.getAttribute("datetime") || "")));
  expect(dates).toEqual([...dates].sort((a, b) => a - b));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await others.getByRole("link", { name: "Grok 4.7 is now available on Amazon Bedrock", exact: true }).click();
  await expect(page).toHaveURL(/\/article\//);
  await page.getByRole("link", { name: /^More on Grok 4\.7/ }).click();
  await expect(page).toHaveURL(/\/models\/xai-grok-4-7\/$/);
});

test("keeps a model page with only its launch out of search and the sitemap", async ({ page, request }) => {
  const sitemap = await (await request.get("/sitemap-0.xml")).text();
  expect(sitemap).toContain("<loc>https://ai-news.helloworldfirm.com/models/xai-grok-4-7/</loc>");
  const index = await (await request.get("/models/")).text();
  const slugs = [...new Set([...index.matchAll(/href="\/models\/([a-z0-9-]+)\/"/g)].map((match) => match[1]))];
  const thin = slugs.find((slug) => !sitemap.includes(`/models/${slug}/</loc>`));
  expect(thin).toBeDefined();
  await page.goto(`/models/${thin}/`);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, follow");
  await expect(page.getByText(/^No other tracked headline names .+ yet\.$/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
