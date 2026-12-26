import { expect, test } from "@playwright/test";
import duplicates from "../../src/data/duplicate-article-routes.json" with { type: "json" };

test("verified duplicate URLs return 301s to self-canonical articles", async ({ request }) => {
  await Promise.all(duplicates.map(async ({ id, canonicalId }) => {
    const duplicate = `/article/${id}`;
    const canonical = `/article/${canonicalId}/`;
    for (const path of [duplicate, `${duplicate}/`]) {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status(), path).toBe(301);
      expect(new URL(response.headers().location, response.url()).pathname).toBe(canonical);
    }
    const response = await request.get(canonical, { maxRedirects: 0 });
    expect(response.status()).toBe(200);
    expect(await response.text()).toContain(`rel="canonical" href="https://ai-news.helloworldfirm.com${canonical}"`);
  }));
});

test("a corrected article receipt shows both publisher headings", async ({ page }) => {
  await page.goto("/article/8da4c8b2-b6e1-5819-9aca-5de256f408c9/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Latest updates from Mistral.");
  await expect(page.getByText("Stored title", { exact: true })).toBeVisible();
  await expect(page.getByText("Latest news | Mistral", { exact: true })).toBeVisible();
});

test("published archive URLs resolve after their listings shrink", async ({ request }) => {
  for (const path of ["/stories/103/", "/entities/deepseek/page/2/", "/entities/ibm-research/page/3/"]) {
    const response = await request.get(path);
    expect(response.status()).toBe(200);
  }
});
