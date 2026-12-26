import { expect, test } from "@playwright/test";

test("the Saved count includes a report only once even when both addresses were saved", async ({ page }) => {
  await page.route("https://arejerdupcduqhgdoyht.supabase.co/**", (route) => route.fulfill({ status: 503, json: {} }));
  await page.addInitScript(() => {
    localStorage.setItem("ai-news-saved", JSON.stringify([
      "23517512-d27f-5bed-8711-af9838e4868a", "f625fa71-efb5-5520-a965-d9f94c0a2f0e",
    ]));
  });
  await page.goto("/");
  const saved = page.getByRole("button", { name: /^Saved/ });
  await saved.click();
  await expect(page.locator("#articles article[data-article-id]")).toHaveCount(1);
  await expect(saved).toHaveText("Saved 1");
});

test("saving both announcement URLs counts once and removing the story clears both", async ({ page }) => {
  await page.route("https://arejerdupcduqhgdoyht.supabase.co/**", route => route.fulfill({ status: 503, json: {} }));
  await page.addInitScript(() => {
    localStorage.setItem("ai-news-saved", JSON.stringify([
      "29b8e3c8-1e3e-533c-a3d3-947efcc56c1a", "7b874cf4-79c9-543b-81ca-839f0ec919ba",
    ]));
  });
  await page.goto("/");
  const saved = page.getByRole("button", { name: /^Saved/ });
  await expect(saved).toHaveText("Saved 1");
  await saved.click();
  await page.getByRole("button", { name: /Remove .*Starling.* from saved/ }).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("ai-news-saved"))).toBe("[]");
});
