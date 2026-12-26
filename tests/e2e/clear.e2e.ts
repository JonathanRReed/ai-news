import { expect, test } from "@playwright/test";

test("clearing search with the keyboard leaves focus in the search field", async ({ page }) => {
  await page.route("https://arejerdupcduqhgdoyht.supabase.co/**", (route) => route.fulfill({ status: 503, json: {} }));
  await page.goto("/");
  await expect(page.locator("[data-feed-ready]")).toHaveAttribute("data-feed-ready", "true");
  const search = page.getByRole("searchbox");
  await search.fill("claude");
  await page.getByRole("button", { name: "Clear search" }).press("Enter");
  await expect(search).toBeFocused();
  await page.keyboard.type("gemini");
  await expect(search).toHaveValue("gemini");
});
