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
