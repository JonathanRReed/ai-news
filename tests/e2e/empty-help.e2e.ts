import { expect, test } from "@playwright/test";

test("asking for help with an empty list cannot lock the page without a dialog", async ({ page }) => {
  await page.route("https://arejerdupcduqhgdoyht.supabase.co/**", (route) => route.fulfill({ status: 503, json: {} }));
  await page.goto("/");
  const saved = page.getByRole("button", { name: "Saved", exact: true });
  await saved.click();
  await expect(page.getByText("Nothing to show here")).toBeVisible();
  await saved.blur();
  await page.keyboard.press("?");
  await page.keyboard.press("/");
  await expect(page.getByRole("searchbox")).toBeFocused();
  await expect(page.locator("html")).not.toHaveCSS("overflow", "hidden");
});

test("help releases scrolling if the last saved story disappears in another tab", async ({ page }) => {
  await page.route("https://arejerdupcduqhgdoyht.supabase.co/**", (route) => route.fulfill({ status: 503, json: {} }));
  await page.goto("/");
  await page.locator("#articles article[data-article-id] button.feed-save").first().click();
  const saved = page.getByRole("button", { name: "Saved 1", exact: true });
  await saved.click();
  await saved.blur();
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.evaluate(() => {
    localStorage.removeItem("ai-news-saved");
    window.dispatchEvent(new window.StorageEvent("storage", { key: "ai-news-saved" }));
  });
  await expect(page.getByText("Nothing to show here")).toBeVisible();
  await expect(page.locator("html")).not.toHaveCSS("overflow", "hidden");
  await page.keyboard.press("/");
  await expect(page.getByRole("searchbox")).toBeFocused();
});
