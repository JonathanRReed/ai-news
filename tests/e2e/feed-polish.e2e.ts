import { expect, test, type Page } from "@playwright/test";
import catalog from "../../src/data/intelligence-catalog.json" with { type: "json" };

const SUPABASE = "https://arejerdupcduqhgdoyht.supabase.co/**";
const ARTICLE = "/article/23517512-d27f-5bed-8711-af9838e4868a/";

const hydrated = (page: Page, component = "ArticlesIslandWrapper") => expect.poll(async () => (
  page.locator(`astro-island[component-url*="${component}"]`).first().evaluate((element) => !element.hasAttribute("ssr"))
)).toBe(true);

const rows = (page: Page) => page.locator("#articles [data-article-id], #articles [data-build-group]");
// Text queries skip <noscript>, so these notes are found by element.
const noScriptNote = (page: Page) => page.locator("noscript > p.feed-notice");

// Without the live feed the page reads the published snapshot, which keeps these tests fixed.
test.beforeEach(async ({ page }) => {
  await page.route(SUPABASE, (route) => route.fulfill({ status: 503, contentType: "application/json", body: "{}" }));
});

test("rows keep a bounded preview with no expand control", async ({ page }) => {
  await page.goto("/");
  await hydrated(page);
  await expect(page.locator("#articles .feed-excerpt").first()).toHaveClass(/line-clamp-2/);
  await expect(page.getByRole("button", { name: /(expand|collapse) preview/i })).toHaveCount(0);
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("publisher links open that publisher's updates", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "OpenAI", exact: true }).first().click();
    await expect(page).toHaveURL(/\/entities\/openai\/$/);
    await expect(page.getByRole("heading", { name: "Latest updates", exact: true })).toBeVisible();
  });

  test("record type links filter the printed stories and keep the address", async ({ page, isMobile }) => {
    await page.goto("/");
    const feed = page.locator("#articles");
    const choose = async (name: string) => {
      if (isMobile) await feed.locator("summary", { hasText: "Filters" }).click();
      await feed.getByRole("link", { name, exact: true }).filter({ visible: true }).click();
    };
    await choose("Software releases");
    await expect(page).toHaveURL(/\?type=releases/);
    await expect(feed.getByText("Software releases among the 20 newest stories.")).toBeVisible();
    await expect(feed.locator('[data-kind="story"]').filter({ visible: true })).toHaveCount(0);

    await choose("News");
    await expect(page).toHaveURL(/\?type=news/);
    await expect(feed.getByText("News among the 20 newest stories.")).toBeVisible();
    await expect(feed.locator('[data-kind="release"], [data-build-group]').filter({ visible: true })).toHaveCount(0);
  });

  test("controls that need scripts are left out and the page says so", async ({ page }) => {
    await page.goto("/");
    await expect(noScriptNote(page)).toBeVisible();
    await expect(noScriptNote(page)).toContainText("Search, saved stories and topic filters need JavaScript.");
    await expect(page.getByRole("searchbox")).toBeHidden();
    await expect(page.getByRole("button", { name: /for later$/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Toggle light and dark theme" })).toBeHidden();
    await expect(page.locator("#articles").getByRole("link", { name: "Older stories" })).toHaveAttribute("href", "/stories/");
  });

  test("the mobile menu opens", async ({ page, isMobile }) => {
    test.skip(!isMobile, "The menu button shows below 1024 pixels");
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Mobile primary navigation" });
    await expect(nav).toBeHidden();
    await page.getByTestId("mobile-menu-fallback").click();
    await expect(nav.getByRole("link", { name: "Model releases" })).toBeVisible();
    await nav.getByRole("link", { name: "Model releases" }).click();
    await expect(page).toHaveURL(/\/models\/$/);
  });

  test("the source status page lists every source and reason", async ({ page }) => {
    await page.goto("/sources/");
    await expect(noScriptNote(page)).toBeVisible();
    await expect(noScriptNote(page)).toContainText("Live status needs JavaScript.");
    await expect(page.locator(".status-row")).toHaveCount(catalog.sources.filter((source) => source.active).length);
    await expect(page.getByText("The Roo Code repository is archived.")).toBeVisible();
  });
});

/** Holds every script back, the way a slow connection does, until the test releases them. */
async function holdScripts(page: Page) {
  let release = () => {};
  const released = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/_astro/*.js", async (route) => {
    await released;
    await route.continue();
  });
  return () => release();
}

test("words typed before the scripts arrive are searched", async ({ page }) => {
  const release = await holdScripts(page);
  await page.goto("/", { waitUntil: "commit" });
  const search = page.getByRole("searchbox", { name: "Search articles" });
  await search.fill("claude");
  release();
  await hydrated(page);
  await expect(search).toHaveValue("claude");
  await expect(page).toHaveURL(/\?q=claude$/);
});

test("Enter pressed before the scripts arrive still searches", async ({ page }) => {
  const release = await holdScripts(page);
  await page.goto("/", { waitUntil: "commit" });
  const search = page.getByRole("searchbox", { name: "Search articles" });
  await search.fill("claude");
  const navigated = page.waitForURL(/\?q=claude/, { waitUntil: "commit" });
  await search.press("Enter");
  await navigated;
  release();
  await hydrated(page);
  await expect(page.getByRole("searchbox", { name: "Search articles" })).toHaveValue("claude");
});

test("a menu opened before the scripts arrive stays open", async ({ page, isMobile }) => {
  test.skip(!isMobile, "The menu button shows below 1024 pixels");
  const release = await holdScripts(page);
  await page.goto("/", { waitUntil: "commit" });
  await page.getByTestId("mobile-menu-fallback").click();
  await expect(page.getByRole("navigation", { name: "Mobile primary navigation" })).toBeVisible();
  release();
  await expect(page.getByRole("dialog", { name: "Mobile navigation" })).toBeVisible();
});

test("a story saved on its own page shows in the feed's Saved view", async ({ page }) => {
  await page.goto(ARTICLE);
  await hydrated(page, "SaveArticleButton");
  const save = page.getByRole("button", { name: "Save “Education Report: How educators use Claude” for later" });
  await expect(save).toHaveText("Save");
  await save.click();
  const remove = page.getByRole("button", { name: "Remove “Education Report: How educators use Claude” from saved" });
  await expect(remove).toHaveText("Saved");
  await expect(remove).toHaveAttribute("aria-pressed", "true");

  await page.goto("/");
  await hydrated(page);
  await page.getByRole("group", { name: "Filter by read state" }).getByRole("button", { name: "Saved 1" }).click();
  await expect(page.locator('article[data-article-id="23517512-d27f-5bed-8711-af9838e4868a"]')).toBeVisible();
});

/** Opens a filtered feed, loads a second page, scrolls down and reports the row at the top. */
async function readIntoFeed(page: Page) {
  await page.goto("/?company=OpenAI");
  await hydrated(page);
  await page.getByRole("button", { name: "Load 20 more" }).click();
  await expect.poll(() => rows(page).count()).toBeGreaterThan(30);
  const target = rows(page).nth(28);
  await target.evaluate((element) => element.scrollIntoView({ block: "start", behavior: "instant" }));
  await page.mouse.wheel(0, -120);
  await page.waitForTimeout(200);
  return { target, top: (await target.boundingBox())!.y, count: await rows(page).count() };
}

async function expectSamePlace(page: Page, before: Awaited<ReturnType<typeof readIntoFeed>>) {
  await expect(page).toHaveURL(/\/\?company=OpenAI$/);
  await hydrated(page);
  await expect.poll(() => rows(page).count()).toBe(before.count);
  await expect.poll(async () => Math.abs(((await before.target.boundingBox())?.y ?? 9999) - before.top)).toBeLessThan(4);
}

test("Back to the feed returns to the same filter and row", async ({ page }) => {
  const before = await readIntoFeed(page);
  await before.target.locator(".feed-title a").click();
  await expect(page).toHaveURL(/\/article\//);
  const back = page.getByRole("link", { name: "Back to the feed" });
  await expect(back).toHaveAttribute("href", "/?company=OpenAI");
  await back.click();
  await expectSamePlace(page, before);
});

test("Back to the feed still restores after reading a second article", async ({ page }) => {
  const before = await readIntoFeed(page);
  await before.target.locator(".feed-title a").click();
  await page.getByRole("navigation", { name: "Published around the same time" }).getByRole("link").first().click();
  const back = page.getByRole("link", { name: "Back to the feed" });
  await expect(back).toHaveAttribute("href", "/?company=OpenAI");
  await back.click();
  await expectSamePlace(page, before);
});

test("an article opened directly leads back to the home feed", async ({ page, baseURL }) => {
  await page.goto(ARTICLE);
  await page.getByRole("link", { name: "Back to the feed" }).click();
  await expect(page).toHaveURL(new URL("/", baseURL).href);
});

test("search ignores the join between a name and its number", async ({ page }) => {
  await page.goto("/?q=gpt5");
  await hydrated(page);
  await expect(page.locator("#articles mark").first()).toHaveText(/gpt[-_. ‑]?5/i);
});

test("a misspelled publisher name finds that publisher and says so", async ({ page }) => {
  await page.goto("/");
  await hydrated(page);
  await page.getByRole("searchbox", { name: "Search articles" }).fill("anthorpic");
  await expect(page.getByText("No story text matches “anthorpic”. Showing stories from Anthropic.")).toBeVisible();
  const publishers = page.locator("#articles .feed-publisher");
  await expect(publishers.first()).toHaveText("Anthropic");
  expect(new Set(await publishers.allTextContents())).toEqual(new Set(["Anthropic"]));
});

test.describe("the snapshot on a poor connection", () => {
  const banner = (page: Page) => page.getByRole("status").filter({ hasText: "The newest story in this published snapshot is dated" });

  test("a fallback visit downloads the newest part, not the whole archive", async ({ page }) => {
    const requested: string[] = [];
    page.on("request", (request) => { if (request.url().includes("/data/")) requested.push(new URL(request.url()).pathname); });
    await page.goto("/");
    await hydrated(page);
    await expect(page.getByRole("button", { name: "Load 20 more" })).toBeEnabled();
    expect(requested).toContain("/data/archive/index.json");
    expect(requested).not.toContain("/data/provider-feed.json");
    expect(requested.filter((path) => /\/data\/archive\/\d+-[^/]+\.json/.test(path)).length).toBeLessThanOrEqual(2);
  });

  test("slow: the first stories stay readable and the rest arrives", async ({ page }) => {
    await page.route("**/data/archive/**", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      await route.continue();
    });
    await page.goto("/");
    await hydrated(page);
    await expect(rows(page).first()).toBeVisible();
    await expect(banner(page)).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "Load 20 more" }).click();
    await expect.poll(() => rows(page).count(), { timeout: 20_000 }).toBeGreaterThan(20);
  });

  test("failed: the rows stay, the error is stated and a retry works", async ({ page }) => {
    let down = true;
    await page.route("**/data/archive/**", (route) => (down ? route.fulfill({ status: 503, body: "down" }) : route.continue()));
    await page.goto("/");
    await hydrated(page);
    await expect(banner(page)).toBeVisible();
    const before = await rows(page).count();
    await page.getByRole("button", { name: "Load 20 more" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "More stories could not be loaded" })).toBeVisible();
    expect(await rows(page).count()).toBe(before);
    down = false;
    await page.getByRole("button", { name: "Load 20 more" }).click();
    await expect.poll(() => rows(page).count()).toBeGreaterThan(before);
  });

  test("never returns: the wait ends after eight seconds", async ({ page }) => {
    test.setTimeout(90_000);
    let hang = true;
    await page.route("**/data/archive/**", (route) => (hang ? undefined : route.continue()));
    await page.goto("/");
    await hydrated(page);
    await expect(rows(page).first()).toBeVisible();
    // The first load gives up on its own, so the banner appears with the seeded stories.
    await expect(banner(page)).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Load 20 more" }).click();
    await expect(page.getByRole("button", { name: "Loading…" })).toBeDisabled();
    await expect(page.getByRole("alert").filter({ hasText: "More stories could not be loaded" })).toBeVisible({ timeout: 30_000 });
    hang = false;
    await page.getByRole("button", { name: "Load 20 more" }).click();
    await expect.poll(() => rows(page).count()).toBeGreaterThan(20);
  });

  test("a search that cannot read the whole snapshot never claims there are no matches", async ({ page }) => {
    await page.route("**/data/archive/**", (route) => route.fulfill({ status: 503, body: "down" }));
    await page.goto("/?q=zzqx");
    await hydrated(page);
    await expect(page.getByText("Couldn't load the live feed")).toBeVisible();
    await expect(page.getByText("Nothing to show here")).toHaveCount(0);
  });
});

test.describe("source status", () => {
  const active = catalog.sources.filter((source) => source.active);
  const failing = active.find((source) => source.sourceKey === "openai-news")!;
  const now = new Date().toISOString();
  const readAt = "2026-12-25T18:30:00.000Z";
  const receipts = active.map((source) => ({
    source_key: source.sourceKey,
    name: source.name,
    active: true,
    last_checked_at: now,
    last_success_at: source === failing ? "2026-01-01T00:00:00Z" : now,
    last_item_at: "2026-12-08T10:00:00Z",
    consecutive_failures: source === failing ? 5 : 0,
    health: source === failing ? "failing" : "healthy",
  }));

  const HEALTH_FILE = "**/data/source-health.json";
  const serve = (page: Page) => page.route(HEALTH_FILE, (route) => route.fulfill({ json: { read_at: readAt, sources: receipts } }));

  test("states each receipt in words and numbers", async ({ page }) => {
    await serve(page);
    await page.goto("/sources/");
    const row = page.locator(`#${failing.sourceKey}`);
    await expect(row).toContainText("Failing");
    await expect(row.locator("dd").last()).toHaveText("5");
    // The time the status was read from the sources' records, not the time this page loaded.
    await expect(page.getByText("Read Dec 25, 18:30 UTC")).toBeVisible();
    const records = row.locator("dt").filter({ hasText: /^Records$/ }).locator("..").locator("dd");
    await expect(records).toHaveText(/^\d[\d,]*$/);
    await expect(row).toContainText("Dec 8, 2026");
    await expect(page.getByRole("link", { name: failing.name }).first()).toHaveAttribute("href", `#${failing.sourceKey}`);
    await expect(page.locator(".status-row", { hasText: "Checked recently" })).toHaveCount(active.length - 1);
    await expect(page.getByRole("link", { name: "See open source alerts" })).toHaveAttribute("href", /github\.com\/JonathanRReed\/ai-news\/issues\?q=/);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("an outage says so, keeps the list and can be retried", async ({ page }) => {
    await page.route(HEALTH_FILE, (route) => route.fulfill({ status: 404, body: "missing" }));
    await page.goto("/sources/");
    await expect(page.getByText("Live status is unavailable. The list of sources below is still current.")).toBeVisible();
    await expect(page.locator(".status-row")).toHaveCount(active.length);
    await expect(page.locator(".status-row").first()).toContainText("Not loaded");
    await serve(page);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.locator(`#${failing.sourceKey}`)).toContainText("Failing");
  });

  test("an open board stops calling expired checks recent", async ({ page }) => {
    await page.clock.install({ time: new Date(now) });
    await serve(page);
    await page.goto("/sources/");
    const recent = page.locator(".status-row", { hasText: "Checked recently" });
    await expect(recent).toHaveCount(active.length - 1);
    await page.clock.fastForward(13 * 60 * 60 * 1000);
    await expect(recent).toHaveCount(0);
    await expect(page.locator(".status-row", { hasText: "Delayed" })).toHaveCount(active.length - 1);
  });

  test("returning to the board checks elapsed time even if timers paused during sleep", async ({ page }) => {
    // The visitor's clock is a minute behind the server. This still counts as recent.
    await page.clock.setFixedTime(new Date(Date.parse(now) - 60_000));
    await serve(page);
    await page.goto("/sources/");
    await expect(page.locator(".status-row", { hasText: "Checked recently" })).toHaveCount(active.length - 1);
    await page.clock.setFixedTime(new Date(Date.parse(now) + 13 * 60 * 60 * 1000));
    await page.evaluate(() => window.dispatchEvent(new window.Event("focus")));
    await expect(page.locator(".status-row", { hasText: "Delayed" })).toHaveCount(active.length - 1);
  });

  test("an old file turns healthy sources into delayed ones", async ({ page }) => {
    const old = new Date(Date.now() - 13 * 60 * 60 * 1000).toISOString();
    await page.route(HEALTH_FILE, (route) => route.fulfill({
      json: { read_at: old, sources: receipts.map((receipt) => ({ ...receipt, last_checked_at: old, last_success_at: old, consecutive_failures: 0, health: "healthy" })) },
    }));
    await page.goto("/sources/");
    await expect(page.locator(".status-row", { hasText: "Delayed" })).toHaveCount(active.length);
    await expect(page.locator(".status-row", { hasText: "Checked recently" })).toHaveCount(0);
    await page.goto(ARTICLE);
    await expect(page.getByText("Delayed", { exact: true })).toBeVisible();
    await page.goto("/");
    await expect(page.getByText(`${active.length} delayed`)).toBeVisible();
  });

  test("a source without a usable status is never counted as fine", async ({ page }) => {
    const [missing, broken, ...rest] = receipts.map((receipt) => ({ ...receipt, last_success_at: now, consecutive_failures: 0, health: "healthy" }));
    await page.route(HEALTH_FILE, (route) => route.fulfill({ json: { read_at: readAt, sources: [{ ...broken, health: null }, ...rest] } }));
    await page.goto("/sources/");
    for (const source of [missing!, broken!]) await expect(page.locator(`[id="${source.source_key}"]`)).toContainText("No receipt yet");
    await expect(page.locator(".status-row", { hasText: "Checked recently" })).toHaveCount(active.length - 2);
    await page.goto("/");
    await expect(page.getByText("2 unavailable")).toBeVisible();
    await expect(page.getByText("all checked in the last 12 hours")).toHaveCount(0);
  });

  test("reload asks past the browser copy", async ({ page }) => {
    await serve(page);
    await page.addInitScript(() => {
      const original = window.fetch;
      const modes: string[] = [];
      Object.assign(window, { healthModes: modes });
      window.fetch = (input, init) => {
        if (String(input).includes("source-health")) modes.push(init?.cache ?? "unset");
        return original(input, init);
      };
    });
    await page.goto("/sources/");
    await page.getByRole("button", { name: "Reload status" }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { healthModes: string[] }).healthModes)).toEqual(["default", "no-cache"]);
  });

  test("the published file has only public fields, and no page asks the database for it", async ({ page, request }) => {
    const response = await request.get("/data/source-health.json");
    expect(response.headers()["cache-control"]).toBe("public, max-age=300, must-revalidate");
    const file = await response.json();
    expect(file.sources.length).toBeGreaterThan(0);
    for (const source of file.sources) expect(Object.keys(source).sort()).toEqual(Object.keys(receipts[0]!).sort());
    const asked: string[] = [];
    page.on("request", (sent) => { if (sent.url().includes("source_health")) asked.push(sent.url()); });
    for (const path of ["/", "/sources/", "/entities/openai/", ARTICLE]) {
      const read = page.waitForResponse("**/data/source-health.json");
      await page.goto(path);
      await read;
    }
    await expect(page.getByText("Last checked", { exact: true })).toBeVisible();
    expect(asked).toEqual([]);
  });

  test("is linked from the home figure and the footer", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: /active sources$/ })).toHaveAttribute("href", "/sources/");
    await page.locator("footer").getByRole("link", { name: "Source status" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Source status.");
  });
});
