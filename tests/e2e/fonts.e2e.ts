import { expect, test, type Page } from "@playwright/test";

// Every page load asks for the first file of a style. The "More" files hold rare characters.
function fontRequests(page: Page) {
  const files: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith(".woff2")) files.push(new URL(request.url()).pathname.split("/").at(-1)!);
  });
  return files;
}

async function show(page: Page, text: string) {
  await page.evaluate(async (value) => {
    document.querySelector("h1")!.textContent = value;
    document.body.getBoundingClientRect();
    await document.fonts.ready;
  }, text);
}

test.beforeEach(async ({ page }) => {
  await page.route("https://arejerdupcduqhgdoyht.supabase.co/**", (route) => route.abort());
});

test("everyday text, accents, arrows, currency signs and Chinese need no second file", async ({ page }) => {
  const files = fontRequests(page);
  await page.goto("/sources/");
  await show(page, "Café Zürich “10 €” £5 → ¥3 本次发布 e\u0301");
  await page.waitForLoadState("networkidle");
  expect(files).toContain("AINewsSans-Book.1.woff2");
  expect(files.filter((file) => file.includes("SansMore"))).toEqual([]);
  expect(files.filter((file) => file.includes("Nebula"))).toEqual([]);
});

test("a rare character loads the second file of its own style only", async ({ page }) => {
  const files = fontRequests(page);
  await page.goto("/sources/");
  await show(page, "Łódź and α-Δ");
  await expect.poll(() => files.filter((file) => file.includes("SansMore")).length).toBe(1);
});
