import { expect, test } from "@playwright/test";

test("Undo cannot remove a story another tab has already put back", async ({ page, context }) => {
  await context.route("https://arejerdupcduqhgdoyht.supabase.co/**", (route) => route.fulfill({ status: 503, json: {} }));
  await page.goto("/");
  const save = "#articles article[data-article-id] button.feed-save";
  await page.locator(save).first().click();
  await page.getByRole("button", { name: "Saved 1", exact: true }).click();
  await page.locator(save).first().click();
  const undo = page.getByRole("button", { name: "Undo" });
  await expect(undo).toBeVisible();
  const other = await context.newPage();
  await other.goto("/");
  await other.locator(save).first().click();
  await expect(page.locator(save).first()).toHaveAttribute("aria-pressed", "true");
  if (await undo.isVisible()) await undo.click();
  await expect(page.locator(save).first()).toHaveAttribute("aria-pressed", "true");
  await other.reload();
  await expect(other.locator(save).first()).toHaveAttribute("aria-pressed", "true");
});
