import { expect, test } from "@playwright/test";

test("typing a model version preserves the decimal point in the field and shared link", async ({ page }) => {
  await page.route("https://arejerdupcduqhgdoyht.supabase.co/**", (route) => route.fulfill({ status: 503, json: {} }));
  await page.goto("/");
  await expect(page.locator("[data-feed-ready]")).toHaveAttribute("data-feed-ready", "true");
  const search = page.getByRole("searchbox", { name: "Search articles" });
  await search.pressSequentially("GPT-5.2");
  await expect(search).toHaveValue("GPT-5.2");
  await expect(page).toHaveURL(/q=GPT-5\.2$/);
  await expect(page.locator("#articles mark").first()).toHaveText(/gpt[-_. ‑]?5\.2/i);
});
