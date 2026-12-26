import { expect, test, type Page } from "@playwright/test";

const DAY = "/digest/daily/2026-09-22/";

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const numbers = async (page: Page, selector: string) => (await page.locator(selector).allTextContents()).map((text) => Number.parseInt(text, 10));
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

test("leads a daily page with its Major updates, then the whole day", async ({ page }) => {
  await page.goto(DAY);
  const front = page.locator(".daily-front");
  const day = page.locator(".daily-day");
  const major = Number(await page.locator(".daily-figures dd").nth(2).textContent());
  expect(major).toBeGreaterThan(0);
  await expect(front.getByRole("heading", { level: 3 })).toHaveCount(major);
  const dayLinks = await day.locator('a[href^="/article/"]').evaluateAll((links) => links.map((link) => link.getAttribute("href")));
  for (const link of await front.locator('a[href^="/article/"]').all()) {
    expect(dayLinks).toContain(await link.getAttribute("href"));
  }
  expect((await front.boundingBox())!.y).toBeLessThan((await day.boundingBox())!.y);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("lists the same date from earlier years, newest year first", async ({ page }) => {
  await page.goto(DAY);
  await page.getByRole("link", { name: /^On this day: \d+ records? from earlier years$/ }).click();
  const section = page.locator("#on-this-day");
  await expect(section.getByRole("heading", { level: 2, name: "On this day" })).toBeInViewport();
  const years = await numbers(page, "#on-this-day h3");
  expect(years.length).toBeGreaterThan(0);
  expect(years.every((year) => year < 2026)).toBe(true);
  expect(years).toEqual([...years].sort((a, b) => b - a));
  const dayPages = await section.locator(".earlier-year-head a").evaluateAll((links) => links.map((link) => link.getAttribute("href")));
  expect(dayPages).toEqual(years.map((year) => `/digest/daily/${year}-09-22/`));
});

test("prints a daily page as a two-page broadsheet with source addresses", async ({ page }) => {
  await page.goto(DAY);
  await page.evaluate(() => document.fonts.ready);
  const pdf = await page.pdf({ format: "Letter" });
  expect(pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)!.length).toBeLessThanOrEqual(2);

  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".eco-header")).toBeHidden();
  await expect(page.locator(".eco-footer")).toBeHidden();
  await expect(page.locator(".daily-archive")).toBeHidden();
  await expect(page.locator("#on-this-day")).toBeHidden();
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  const source = page.locator(".daily-day a.feed-source").first();
  const printed = await source.evaluate((link) => window.getComputedStyle(link, "::after").content);
  expect(printed).toBe(`"${await source.getAttribute("href")}"`);
});

test("reviews a year with totals that add up and links to permanent pages", async ({ page }) => {
  await page.goto("/digest/2026/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("2026 in review.");
  const records = Number(await page.locator(".year-figures dd").first().textContent());
  expect(sum(await numbers(page, ".month-count"))).toBe(records);
  expect(sum(await numbers(page, ".publisher-table tbody td:nth-child(2)"))).toBe(records);
  const publishers = await page.locator(".publisher-table tbody th").allTextContents();
  expect(publishers).toEqual([...publishers].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" })));

  const month = page.locator("details.month").first();
  await month.locator("summary").click();
  const dayLink = month.locator(".month-days a").first();
  await expect(dayLink).toBeVisible();
  expect((await page.request.get((await dayLink.getAttribute("href"))!)).status()).toBe(200);
  await page.locator("details.maker").first().locator("summary").click();
  await expect(page.locator("details.maker[open] a").first()).toHaveAttribute("href", /^\/article\//);

  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /^index, follow/);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("links the year review from the digest and the footer, and keeps a thin year out of search", async ({ page }) => {
  await page.goto("/digest/");
  await expect(page.locator("main").getByRole("link", { name: /^\d{4} in review$/ })).toBeVisible();
  await expect(page.locator("footer").getByRole("link", { name: /^\d{4} in review$/ })).toBeVisible();
  await page.goto("/digest/2015/");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, follow");
});

test("the latest text and HTML editions agree on a UTC day no later than today", async ({ page, request }) => {
  const edition = await (await request.get("/today.txt")).text();
  const day = edition.match(/^AI News \| (\d{4}-\d{2}-\d{2}) UTC/)![1];
  expect(day <= new Date().toISOString().slice(0, 10)).toBe(true);
  expect(await (await request.get(`/digest/daily/${day}.txt`)).text()).toBe(edition);
  await page.goto("/digest/daily/");
  await expect(page.locator(".daily-nameplate")).toContainText(`/digest/daily/${day}/`);
  await page.goto(`/digest/daily/${day}/`);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://ai-news.helloworldfirm.com/digest/daily/");
});
