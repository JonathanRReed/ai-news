import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  await page.route("https://arejerdupcduqhgdoyht.supabase.co/**", async (route) => {
    await route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' });
  });
  page.on("console", (message) => {
    const expectedDegradedFetch = message.text().includes("503 (Service Unavailable)");
    if (message.type() === "error" && !expectedDegradedFetch) errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  await expect.poll(async () => page.locator('astro-island[component-url*="ArticlesIslandWrapper"]').evaluate((element) => !element.hasAttribute("ssr"))).toBe(true);
  expect(errors).toEqual([]);
});

test("keeps the verified cache usable when the live feed is degraded", async ({ page }) => {
  const status = page.getByRole("status").filter({ hasText: "Current updates are temporarily unavailable" });
  await expect(status).toContainText("The newest story in this published snapshot is dated");
  await expect(page.locator("article a[href^='http']").first()).toBeVisible();
});

test("applies a saved theme before the page renders and keeps the toggle choice", async ({ page }) => {
  const themeFiles: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("site-theme")) themeFiles.push(request.url());
  });
  await page.addInitScript(() => {
    if (localStorage.getItem("theme") === null) localStorage.setItem("theme", "light");
    // Note the theme at the moment the body appears, before anything can be drawn.
    new window.MutationObserver((_changes, observer) => {
      if (!document.body) return;
      sessionStorage.setItem("theme-at-body", document.documentElement.dataset.theme ?? "none");
      observer.disconnect();
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto("/");
  expect(await page.evaluate(() => sessionStorage.getItem("theme-at-body"))).toBe("light");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(themeFiles, "the theme script is part of the page").toEqual([]);
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#f4f2ee");

  await page.getByRole("button", { name: "Toggle light and dark theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("renders the primary-source feed and searchable filters", async ({ page }) => {
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("See what changed in AI today.");
  await expect(page.getByRole("searchbox", { name: "Search articles" })).toBeVisible();
  await page.getByRole("searchbox", { name: "Search articles" }).fill("OpenAI");
  await expect(page).toHaveURL(/\?q=OpenAI$/);
  await expect(page.getByRole("button", { name: "Clear search" })).toBeVisible();
});

test("separates labs, harnesses, major updates, and daily digests", async ({ page }) => {
  await page.goto("/labs/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("AI labs and providers.");
  await expect(page.getByText("Z.AI", { exact: true })).toBeVisible();

  await page.goto("/harnesses/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Agent tools and coding assistants.");
  await expect(page.getByText("Hermes Agent", { exact: true })).toBeVisible();
  await expect(page.getByText("OpenClaw", { exact: true })).toBeVisible();

  await page.goto("/major-updates/");
  await expect(page.getByText("What counts as major", { exact: true })).toBeVisible();
  await expect(page.getByText("A named model version needs launch evidence in its headline or opening excerpt.").first()).toBeVisible();

  await page.goto("/digest/daily/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/\w+, \w+ \d+, \d{4}/);
  await expect(page.getByText("Every update collected from official sources on this UTC date, ordered by publication time.")).toBeVisible();
});

test("keeps entity watchlists local and exposes stable machine feeds", async ({ page, request }) => {
  await page.goto("/entities/z-ai/");
  const watch = page.getByRole("button", { name: "Watch Z.AI" });
  await expect(watch).toBeVisible();
  await expect(watch).toBeEnabled();
  await watch.click();
  await expect(page.getByRole("button", { name: "Watching Z.AI" })).toBeVisible();

  await page.goto("/watchlist/");
  await expect(page.getByRole("button", { name: "Watching Z.AI" })).toBeVisible();

  const rss = await request.get("/feed/entity/z-ai.xml");
  expect(rss.status()).toBe(200);
  expect(rss.headers()["content-type"]).toContain("application/rss+xml");
  expect(await rss.text()).toContain("<title>AI News Hub - Z.AI</title>");

  const json = await request.get("/feed/entity/z-ai.json");
  expect(json.status()).toBe(200);
  expect((await json.json()).version).toBe("https://jsonfeed.org/version/1.1");

  const fallback = await request.get("/data/provider-feed.json");
  expect(fallback.status()).toBe(200);
  // The full export would pass the 25 MiB limit for one Pages file, so its old address leads to the public feed.
  const fullExport = await request.get("/data/provider-articles.json", { maxRedirects: 0 });
  expect(fullExport.status()).toBe(301);
  expect(fullExport.headers().location).toBe("/data/provider-feed.json");
  const fallbackArticles = await fallback.json() as Array<{ summary?: string; content?: string }>;
  expect(fallbackArticles.every((article) => !("content" in article))).toBe(true);
  expect(Math.max(...fallbackArticles.map((article) => article.summary?.length ?? 0))).toBeLessThanOrEqual(500);
});

test("keeps legacy article routes and feed-builder share links stable", async ({ page }) => {
  const legacyResponse = await page.goto("/article/0ba607a0-f1ac-434a-a626-f37675170a53/");
  expect(legacyResponse?.status()).toBe(200);

  await page.goto("/feeds/");
  const feedBuilder = page.locator('astro-island[component-url*="FeedBuilderIsland"]');
  await expect.poll(async () => feedBuilder.evaluate((element) => !element.hasAttribute("ssr"))).toBe(true);
  const entitySelect = page.getByLabel("Entity feed");
  const entityPanel = entitySelect.locator("xpath=ancestor::section[1]");
  const shareLink = entityPanel.getByRole("link", { name: "Share this entity view" });

  await entitySelect.selectOption("hermes-agent");
  await expect(shareLink).toHaveAttribute("href", "/entities/hermes-agent/");

  await entitySelect.selectOption("z-ai");
  await expect(shareLink).toHaveAttribute("href", "/?company=Z.AI");
});

test("keeps oversized publisher posts to a concise source preview", async ({ page }) => {
  await page.goto("/article/efe208e3-4851-5d75-9d87-6ceabaf36672/");

  const preview = page.locator("main article p").filter({ hasText: "Hermes Agent v0.21.0" });
  await expect(preview).toBeVisible();
  const previewText = (await preview.textContent())?.trim() ?? "";

  expect(previewText.length).toBeLessThanOrEqual(500);
  expect(previewText.endsWith("...")).toBe(true);
  await expect(page.getByRole("link", { name: /Read the original on github\.com/i })).toBeVisible();
});

test("publishes crawlable story indexes and a real 404", async ({ page }) => {
  await page.goto("/stories/");
  await expect(page.locator('a[href^="/article/"]')).not.toHaveCount(0);

  const response = await page.goto("/codex-release-check-not-found");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
});

test("uses native modal dialogs for keyboard help", async ({ page, isMobile }) => {
  test.skip(isMobile, "The keyboard-help affordance is desktop-only");
  await page.getByRole("button", { name: "Keyboard shortcuts" }).click();
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(dialog).toBeVisible();
  await expect(page.locator('dialog[open][aria-label="Keyboard shortcuts"]')).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("uses a native mobile navigation dialog without horizontal overflow", async ({ page, isMobile }) => {
  test.skip(!isMobile, "The mobile navigation is only hydrated below 768 pixels");
  const menuButton = page.getByTestId("mobile-menu-button");
  await expect(menuButton).toHaveAttribute("aria-expanded", "false");
  await menuButton.click();
  const dialog = page.getByRole("dialog", { name: "Mobile navigation" });
  await expect(dialog).toBeVisible();
  await expect(menuButton).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  const dimensions = await page.evaluate(() => ({ width: window.innerWidth, scrollWidth: document.documentElement.scrollWidth }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.width);
});

test("retains both Education Report routes with one canonical and the publisher date", async ({ page }) => {
  const canonical = "https://ai-news.helloworldfirm.com/article/23517512-d27f-5bed-8711-af9838e4868a/";
  for (const id of ["23517512-d27f-5bed-8711-af9838e4868a", "f625fa71-efb5-5520-a965-d9f94c0a2f0e"]) {
    const response = await page.goto(`/article/${id}/`);
    expect(response?.status()).toBe(200);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", canonical);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Education Report: How educators use Claude");
    await expect(page.locator('time[datetime="2025-08-27T00:09:00.000Z"]').first()).toHaveText("August 27, 2025");
    // The publisher excerpt is under the 20-word index line, so both routes stay crawlable but unindexed.
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, follow");
  }
  const sitemap = await page.request.get("/sitemap-0.xml");
  expect(sitemap.status()).toBe(200);
  const xml = await sitemap.text();
  expect(xml).not.toContain("/article/23517512-d27f-5bed-8711-af9838e4868a/");
  expect(xml).not.toContain("/article/f625fa71-efb5-5520-a965-d9f94c0a2f0e/");
});

test("canonical and alias saved routes can be unsaved as one report", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ai-news-saved", JSON.stringify(["23517512-d27f-5bed-8711-af9838e4868a", "f625fa71-efb5-5520-a965-d9f94c0a2f0e"]));
  });
  await page.goto("/");
  await expect.poll(async () => page.locator('astro-island[component-url*="ArticlesIslandWrapper"]').evaluate((element) => !element.hasAttribute("ssr"))).toBe(true);
  await page.getByRole("group", { name: "Filter by read state" }).getByRole("button", { name: /^Saved/ }).click();
  const card = page.locator('article[data-article-id="23517512-d27f-5bed-8711-af9838e4868a"]');
  await expect(card).toBeVisible();
  await expect(page.locator("article[data-article-id]")).toHaveCount(1);
  await card.getByRole("button", { name: "Remove “Education Report: How educators use Claude” from saved" }).click();
  await expect(card).toHaveCount(0);
  await expect.poll(async () => page.evaluate(() => JSON.parse(localStorage.getItem("ai-news-saved") || "[]"))).toEqual([]);
});

test("preserves removed publisher records without dead outbound links", async ({ page }) => {
  const records = [
    {
      id: "e04aca47-64ae-4a1f-a7f5-b0eda5ca198d",
      url: "https://huggingface.co/blog/nvidia/model-evaluation-skill",
    },
    {
      id: "48123fe1-c0b4-46f3-97d5-51f0c1ad13c0",
      url: "https://huggingface.co/blog/build-small-hackathon/sponsors-vouchers",
    },
  ];
  for (const record of records) {
    const response = await page.goto(`/article/${record.id}/`);
    expect(response?.status()).toBe(200);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `https://ai-news.helloworldfirm.com/article/${record.id}/`);
    await expect(page.getByText("Source unavailable", { exact: true })).toBeVisible();
    await expect(page.getByText(record.url, { exact: true })).toBeVisible();
    await expect(page.locator(`a[href="${record.url}"]`)).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Read the original/ })).toHaveCount(0);
    await expect(page.locator('meta[name="description"]')).not.toHaveAttribute("content", /Read the original/);
    await expect(page.getByRole("heading", { name: "Publisher feed status" })).toBeVisible();

  }
});

test("saved cards retain missing-source records without linking to removed pages", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ai-news-saved", JSON.stringify([
      "e04aca47-64ae-4a1f-a7f5-b0eda5ca198d",
      "48123fe1-c0b4-46f3-97d5-51f0c1ad13c0",
    ]));
  });
  await page.goto("/");
  await expect.poll(async () => page.locator('astro-island[component-url*="ArticlesIslandWrapper"]').evaluate((element) => !element.hasAttribute("ssr"))).toBe(true);
  await page.getByRole("group", { name: "Filter by read state" }).getByRole("button", { name: /^Saved/ }).click();
  for (const id of ["e04aca47-64ae-4a1f-a7f5-b0eda5ca198d", "48123fe1-c0b4-46f3-97d5-51f0c1ad13c0"]) {
    const card = page.locator(`article[data-article-id="${id}"]`);
    await expect(card).toBeVisible();
    await expect(card.getByText("Source unavailable", { exact: true })).toBeVisible();
    await expect(card.getByRole("link", { name: "Original source", exact: true })).toHaveCount(0);
    await expect(card.locator(`a[href="/article/${id}/"]`)).toHaveCount(1);
  }
});

test('provider pages keep sources compact and expose older updates', async ({ page, request }) => {
  await page.goto('/entities/openai/');
  await expect(page.getByRole('heading', { name: 'Latest updates', exact: true })).toBeVisible();
  const sources = page.locator('details').filter({ hasText: 'Official sources and status' });
  await expect(sources).not.toHaveAttribute('open', '');
  await sources.locator('summary').click();
  await expect(sources.locator('article')).toHaveCount(1);
  await expect(sources.getByRole('link', { name: 'Open official source' })).toBeVisible();
  await page.getByRole('link', { name: 'Older updates', exact: true }).click();
  await expect(page).toHaveURL(/\/entities\/openai\/page\/2\/$/);
  await expect(page.getByRole('navigation', { name: 'Update pages' })).toContainText('Page 2');
  await page.getByRole('link', { name: 'Newer updates', exact: true }).click();
  await expect(page).toHaveURL(/\/entities\/openai\/$/);
  const oldBuild = await request.get('/article/8694b1d1-d6f8-5fbc-974e-cebec82535df/');
  expect(oldBuild.status()).toBe(200);
});

test.describe('watchlist archive behavior', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });
  test('keeps publisher dates stable and makes more than 40 watched stories reachable', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('ai-news-entity-watchlist-v1', '["openai"]'));
    await page.route('**/data/watchlist.json', route => route.fulfill({ json: {
      articles: Array.from({ length: 45 }, (_, index) => ({ id: `audit-story-${index}`, title: `Audit story ${index}`, company: 'OpenAI', published_at: '2026-10-07T00:00:00Z' })),
    } }));
    await page.goto('/watchlist/');
    await expect(page.getByRole('main')).toContainText('40 of 45 updates');
    await expect(page.getByRole('main')).toContainText('Oct 7, 2026');
    await expect(page.getByRole('main')).not.toContainText('Oct 6, 2026');
    await page.getByRole('button', { name: 'Load 40 more', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Audit story 44', exact: true })).toBeVisible();
    await expect(page.getByRole('main')).toContainText('45 of 45 updates');
  });
  test('malformed watchlist data shows recovery instead of crashing', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('ai-news-entity-watchlist-v1', '["openai"]'));
    await page.route('**/data/watchlist.json', route => route.fulfill({ json: { articles: [{ id: '../wrong', title: null, published_at: 'invalid' }] } }));
    await page.goto('/watchlist/');
    await expect(page.getByText('Could not load updates. Reload the page to try again.', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Watching OpenAI', exact: true })).toBeVisible();
  });
});

test('news stays readable when scroll observers are unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    window.IntersectionObserver = class { constructor() { throw new Error('Observer unavailable'); } } as unknown as typeof window.IntersectionObserver;
  });
  await page.goto('/major-updates/');
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toBeVisible();
  expect(await heading.evaluate(element => window.getComputedStyle(element).opacity)).toBe('1');
  const story = page.locator('main ol li').first();
  await expect(story).toBeVisible();
  expect(await story.evaluate(element => window.getComputedStyle(element).opacity)).toBe('1');
});

test("filters the feed by record type and keeps folded builds reachable", async ({ page, isMobile }) => {
  if (isMobile) await page.getByRole("button", { name: /^Filters/ }).click();
  const feed = page.locator("#articles");

  await page.getByRole("button", { name: "News", exact: true }).click();
  await expect(page.getByRole("button", { name: "News", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(feed.locator('[data-kind="release"], [data-kind="build"], [data-build-group]')).toHaveCount(0);

  await page.getByRole("button", { name: "Software releases", exact: true }).click();
  await expect(feed.locator('[data-kind="story"]')).toHaveCount(0);
  // The record type is part of the shareable address, like every other filter.
  await expect(page).toHaveURL(/[?&]type=releases/);

  await page.reload();
  if (isMobile) await page.getByRole("button", { name: /^Filters/ }).click();
  await expect(page.getByRole("button", { name: "Software releases", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("the snapshot fallback pages through the cache and treats no matches as an empty result", async ({ page }) => {
  const rows = page.locator("#articles [data-article-id], #articles [data-build-group]");
  const loadMore = page.getByRole("button", { name: "Load 20 more" });
  await expect(loadMore).toBeEnabled();
  const before = await rows.count();
  await loadMore.click();
  await expect.poll(() => rows.count()).toBeGreaterThan(before);

  // Typed key by key: a space between words must survive.
  const search = page.getByRole("searchbox", { name: "Search articles" });
  await search.pressSequentially("zzqx nosuchrecord");
  await expect(search).toHaveValue("zzqx nosuchrecord");
  await expect(page.getByText("Nothing to show here")).toBeVisible();
  await expect(page.getByText("Couldn't load the live feed")).toHaveCount(0);
});

test("a publisher filter in the browser keeps every record from that publisher", async ({ page }) => {
  // Google DeepMind records are deduplicated by source identity; a broken identity once
  // collapsed the whole publisher to one row in the browser feed.
  await page.goto("/?company=Google%20DeepMind");
  await expect.poll(async () => page.locator('astro-island[component-url*="ArticlesIslandWrapper"]').evaluate((element) => !element.hasAttribute("ssr"))).toBe(true);
  await expect.poll(() => page.locator('#articles [data-article-id]').count()).toBeGreaterThan(5);
  await expect(page.getByRole("button", { name: "Google DeepMind", exact: true })).toBeInViewport();
});

test("a failed archive load keeps the rows on screen and can be retried", async ({ page }) => {
  let archiveDown = true;
  await page.route("**/data/archive/**", (route) => (
    archiveDown ? route.fulfill({ status: 503, body: "down" }) : route.continue()
  ));
  await page.goto("/");
  const rows = page.locator("#articles [data-article-id], #articles [data-build-group]");
  const loadMore = page.getByRole("button", { name: "Load 20 more" });
  await expect(loadMore).toBeEnabled();
  const before = await rows.count();
  await loadMore.click();
  await expect(page.getByText("More stories could not be loaded. Try again in a moment.")).toBeVisible();
  expect(await rows.count()).toBe(before);
  await expect(page.getByText("Couldn't load the live feed")).toHaveCount(0);

  archiveDown = false;
  await loadMore.click();
  await expect.poll(() => rows.count()).toBeGreaterThan(before);
});

test("links to All stories when the News filter reaches the ten-page limit", async ({ page }) => {
  await page.route("**/data/archive/index.json", (route) => route.fulfill({
    json: { newest: "2026-12-09T18:00:00.000Z", parts: [{ part: 1, version: "test", oldest: "2026-12-09T17:00:00.000Z", companies: ["LangChain"] }] },
  }));
  await page.route("**/data/archive/1-test.json", (route) => route.fulfill({
    json: Array.from({ length: 201 }, (_, index) => ({
      id: `langchain-release-${index}`,
      title: `langchain==1.2.${index}`,
      company: "LangChain",
      url: `https://github.com/langchain-ai/langchain/releases/tag/langchain%3D%3D1.2.${index}`,
      published_at: new Date(Date.UTC(2026, 11, 9, 18, 0, -index)).toISOString(),
      source_url: "https://github.com/langchain-ai/langchain/releases.atom",
      source_key: "langchain-releases",
      item_type: "harness_release",
    })),
  }));
  await page.goto("/?company=LangChain&type=news");

  const feed = page.locator("#articles");
  const loadMore = feed.getByRole("button", { name: "Load more to keep looking" });
  for (let pageNumber = 1; pageNumber < 10; pageNumber++) {
    await loadMore.click();
  }
  await expect(loadMore).toHaveCount(0);
  await expect(feed.getByText("No news stories in the stories loaded so far.")).toBeVisible();
  await expect(feed.getByRole("link", { name: "All stories", exact: true })).toHaveAttribute("href", "/stories/");
});

test("clears an archive load error when the publisher changes", async ({ page }) => {
  let archiveDown = true;
  await page.route("**/data/archive/**", (route) => (
    archiveDown ? route.fulfill({ status: 503, body: "down" }) : route.continue()
  ));
  await page.goto("/");
  const loadMore = page.getByRole("button", { name: "Load 20 more" });
  await loadMore.click();
  const error = page.getByRole("alert").filter({ hasText: "More stories could not be loaded" });
  await expect(error).toBeVisible();

  archiveDown = false;
  await page.getByRole("button", { name: "OpenAI", exact: true }).click();
  await expect(page).toHaveURL(/[?&]company=OpenAI/);
  await expect(error).toHaveCount(0);
  const rows = page.locator("#articles [data-article-id]");
  await expect(rows).toHaveCount(20);
  await loadMore.click();
  await expect(rows).toHaveCount(40);
  await expect(error).toHaveCount(0);
});

test("unsaving a story in the Saved view can be undone", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ai-news-saved", JSON.stringify(["23517512-d27f-5bed-8711-af9838e4868a"]));
  });
  await page.goto("/");
  await expect.poll(async () => page.locator('astro-island[component-url*="ArticlesIslandWrapper"]').evaluate((element) => !element.hasAttribute("ssr"))).toBe(true);
  await page.getByRole("group", { name: "Filter by read state" }).getByRole("button", { name: /^Saved/ }).click();
  const card = page.locator('article[data-article-id="23517512-d27f-5bed-8711-af9838e4868a"]');
  await card.getByRole("button", { name: /^Remove/ }).click();
  await expect(card).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(card).toBeVisible();
});

test("the new stories notice can be dismissed without a keyboard", async ({ page }) => {
  await page.route("https://arejerdupcduqhgdoyht.supabase.co/**", (route) => (
    route.request().method() === "HEAD"
      ? route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-expose-headers": "content-range", "content-range": "0-0/3" } })
      : route.fulfill({ status: 503, body: "down" })
  ));
  await page.goto("/");
  const notice = page.getByRole("button", { name: "Load 3 new stories" });
  await expect(notice).toBeVisible();
  await page.getByRole("button", { name: "Dismiss new stories notice" }).click();
  await expect(notice).toHaveCount(0);
});

test("titles drop the publisher site name and the article keeps the original", async ({ page }) => {
  await page.goto("/article/310f71d5-50d1-5b19-801a-c5000f4031b3/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("MiniMax M4: The Intelligence Frontier Under Compute Constraints");
  await expect(page.getByText("MiniMax M4: The Intelligence Frontier Under Compute Constraints - MiniMax Research", { exact: true })).toBeVisible();
});

test("search starts on the first phone screen", async ({ page, isMobile }) => {
  test.skip(!isMobile, "The compact masthead applies below 768 pixels");
  await expect(page.getByRole("searchbox", { name: "Search articles" })).toBeInViewport({ ratio: 1 });
});

test("a saved and read announcement stays marked under both addresses and can be removed", async ({ page, request }) => {
  const kept = "7b874cf4-79c9-543b-81ca-839f0ec919ba";
  const hidden = "29b8e3c8-1e3e-533c-a3d3-947efcc56c1a";
  await page.evaluate(id => {
    localStorage.setItem("ai-news-saved", JSON.stringify([id]));
    localStorage.setItem("ai-news-seen", JSON.stringify([id]));
  }, hidden);
  for (const id of [hidden, kept]) {
    const path = `/article/${id}/`;
    expect((await request.get(path, { maxRedirects: 0 })).status()).toBe(200);
    await page.goto(path);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `https://ai-news.helloworldfirm.com/article/${kept}/`);
    await expect(page.getByRole("button", { name: /Remove .*Starling.* from saved/ })).toBeEnabled();
  }
  await page.goto("/");
  await expect.poll(() => page.locator('astro-island[component-url*="ArticlesIslandWrapper"]').evaluate(el => !el.hasAttribute("ssr"))).toBe(true);
  await page.getByRole("group", { name: "Filter by read state" }).getByRole("button", { name: /^Saved/ }).click();
  const card = page.locator(`article[data-article-id="${kept}"]`);
  await expect(card).toHaveAttribute("data-seen", "true");
  await expect(page.locator("article[data-article-id]")).toHaveCount(1);
  await card.getByRole("button", { name: /Remove .*Starling.* from saved/ }).click();
  await expect(card).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("ai-news-saved"))).toBe("[]");
});
