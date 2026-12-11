import { expect, test } from "@playwright/test";

test("links the official page changes ledger and its RSS from feeds and the footer", async ({ page, request }) => {
  await page.goto("/feeds/");
  const ledgerLink = page.getByRole("link", { name: "Official page changes" });
  await expect(page.locator("footer").getByRole("link", { name: "Official page changes" })).toHaveAttribute("href", "/changes/");
  await expect(page.locator("header").getByRole("link", { name: "Official page changes" })).toHaveCount(0);
  await ledgerLink.first().click();
  await expect(page).toHaveURL(/\/changes\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Official page changes");
  await expect(page.getByRole("heading", { name: "Watched pages" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Watched pages" }).getByRole("link", { name: "Gemini API pricing", exact: true })).toHaveAttribute("href", "https://aistudio.google.com/docs/pricing");
  await expect(page.getByRole("link", { name: "Changes RSS" })).toHaveAttribute("href", "/feed/changes.xml");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(await page.evaluate(() => window.innerWidth));

  const feed = await request.get("/feed/changes.xml");
  expect(feed.status()).toBe(200);
  expect(feed.headers()["content-type"]).toContain("application/rss+xml");
  expect(await feed.text()).toContain("<link>https://ai-news.helloworldfirm.com/changes/</link>");
});
