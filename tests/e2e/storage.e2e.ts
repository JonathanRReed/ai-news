import { expect, test } from "@playwright/test";

const ids = ["23517512-d27f-5bed-8711-af9838e4868a", "f625fa71-efb5-5520-a965-d9f94c0a2f0e"];
const article = `/article/${ids[0]}/`;
const notice = /only until you leave/;

function fullStorage() {
  const write = window.Storage.prototype.setItem;
  window.Storage.prototype.setItem = function (key, value) {
    if (key === "ai-news-saved" || key === "ai-news-seen") throw new window.DOMException("Full", "QuotaExceededError");
    write.call(this, key, value);
  };
  return () => { window.Storage.prototype.setItem = write; };
}

test.beforeEach(async ({ context }) => {
  await context.route("https://arejerdupcduqhgdoyht.supabase.co/**", (route) => route.fulfill({ status: 503, json: {} }));
});

test("blocked storage still allows a save for this visit", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() { throw new window.DOMException("Blocked", "SecurityError"); },
    });
  });
  await page.goto(article);
  const button = page.locator("button.feed-save");
  await button.click();
  await expect(button).toHaveText("Saved");
  await expect(page.getByRole("status").filter({ hasText: notice })).toBeVisible();
  await button.click();
  await expect(button).toHaveText("Save");
  await expect(page.getByText(notice)).toHaveCount(0);
});

test("a failed removal of both addresses lasts for the visit and warns even with no saves left", async ({ page }) => {
  await page.addInitScript((values) => localStorage.setItem("ai-news-saved", JSON.stringify(values)), ids);
  await page.goto(article);
  const button = page.locator("button.feed-save");
  await expect(button).toHaveText("Saved");
  await page.evaluate(fullStorage);
  await button.click();
  await expect(button).toHaveText("Save");
  await expect(page.getByRole("status").filter({ hasText: notice })).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("ai-news-saved")!))).toEqual(ids);
});

test("only failed saves warn and the next write keeps both tabs' changes", async ({ page, context }) => {
  await page.goto("/");
  const rows = page.locator("#articles article[data-article-id]");
  const buttons = rows.locator("button.feed-save");
  await expect(buttons.nth(2)).toBeEnabled();
  const restore = await page.evaluateHandle(fullStorage);
  await page.keyboard.press("j");
  await page.keyboard.press("m");
  await expect(rows.first()).toHaveAttribute("data-seen", "true");
  await expect(page.getByText(notice)).toHaveCount(0);
  await buttons.first().click();
  await expect(buttons.first()).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("status").filter({ hasText: notice })).toBeVisible();

  const other = await context.newPage();
  await other.goto("/");
  await other.locator("#articles article[data-article-id] button.feed-save").nth(1).click();
  await expect(buttons.nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(buttons.first()).toHaveAttribute("aria-pressed", "true");
  await restore.evaluate((enable) => enable());
  await buttons.nth(2).click();
  await expect(page.getByText(notice)).toHaveCount(0);
  await page.reload();
  for (let i = 0; i < 3; i++) await expect(buttons.nth(i)).toHaveAttribute("aria-pressed", "true");
  await buttons.first().dblclick();
  await expect(buttons.first()).toHaveAttribute("aria-pressed", "true");
});

test("a second Save before the other tab's storage event keeps both stories", async ({ page, context }) => {
  await page.addInitScript(() => window.addEventListener("storage", (e) => e.stopImmediatePropagation()));
  await page.goto("/");
  const buttons = page.locator("#articles article[data-article-id] button.feed-save");
  await expect(buttons.first()).toHaveAttribute("aria-pressed", "false");
  const other = await context.newPage();
  await other.goto("/");
  const saves = other.locator("#articles article[data-article-id] button.feed-save");
  await saves.nth(1).click();
  await saves.first().click();
  await expect(saves.first()).toHaveAttribute("aria-pressed", "true");
  await expect(buttons.first()).toHaveAttribute("aria-pressed", "false");
  await buttons.first().click();
  await expect(buttons.first()).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(buttons.first()).toHaveAttribute("aria-pressed", "true");
  await expect(buttons.nth(1)).toHaveAttribute("aria-pressed", "true");
});

test("a save never overwrites an unreadable list", async ({ page }) => {
  const damaged = '["existing"';
  await page.addInitScript((value) => localStorage.setItem("ai-news-saved", value), damaged);
  await page.goto(article);
  const button = page.locator("button.feed-save");
  await button.click();
  await expect(button).toHaveText("Saved");
  expect(await page.evaluate(() => localStorage.getItem("ai-news-saved"))).toBe(damaged);
  await expect(page.getByText(notice)).toBeVisible();
});

test("a save is stored during the click, so quick clicks and leaving at once are safe", async ({ page }) => {
  await page.goto(article);
  const button = page.locator("button.feed-save");
  await expect(button).toBeEnabled();
  // Reads the list in the same task as the click, before anything can wait.
  const click = () => button.evaluate((element: HTMLButtonElement) => {
    element.click();
    return localStorage.getItem("ai-news-saved");
  });
  expect(await click()).toBe(JSON.stringify([ids[0]]));
  await page.reload();
  await expect(button).toHaveText("Saved");
  await button.dblclick();
  await expect(button).toHaveText("Saved");
  expect(await click()).toBe("[]");
  await expect(button).toHaveText("Save");
  await expect(page.getByText(notice)).toHaveCount(0);
});
