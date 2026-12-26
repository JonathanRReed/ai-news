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
  await show(page, "Café Zürich “10 €” £5 → ¥3 本次发布");
  await page.waitForLoadState("networkidle");
  expect(files.some((file) => file.startsWith("AINewsSans-Book."))).toBe(true);
  expect(files.filter((file) => file.includes("SansMore"))).toEqual([]);
  expect(files.filter((file) => file.includes("Nebula"))).toEqual([]);
});

test("a rare character loads the second file of its own style only", async ({ page }) => {
  const files = fontRequests(page);
  await page.goto("/sources/");
  await show(page, "Łódź and α-Δ");
  await expect.poll(() => files.filter((file) => file.includes("SansMore")).length).toBe(1);
});

test("rare letters and number columns look exactly like the original font", async ({ page }) => {
  await page.goto("/sources/");
  const result = await page.evaluate(async () => {
    const styles = [["Book", "normal", "400"], ["BookItalic", "italic", "400"], ["Medium", "normal", "500"], ["Semibold", "normal", "600"], ["Bold", "normal", "700"], ["BoldItalic", "italic", "700"]];
    const letters = [
      ...Array.from({ length: 0x180 - 0x21 }, (_, index) => String.fromCodePoint(0x21 + index)),
      ..."ȘșțΑΔΩάαβγδελπστωАБЯабвгйяё“”…–€→↔↗−₂⁴",
    ].filter((letter) => /[\p{L}\p{N}\p{P}\p{S}]/u.test(letter));
    const canvas = document.createElement("canvas");
    canvas.width = 80;
    canvas.height = 80;
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    const draw = (font: string, letter: string) => {
      context.clearRect(0, 0, 80, 80);
      context.font = font;
      context.fillText(letter, 16, 56);
      return context.getImageData(0, 0, 80, 80).data.join();
    };
    // The Arial fallback is left out: it cannot load on a computer without Arial.
    const splitFaces = [...document.fonts].filter((face) => /^"?AI News Sans( More)?"?$/.test(face.family));
    await Promise.all(splitFaces.map((face) => face.load()));
    const different: string[] = [];
    const columns: number[][] = [];
    for (const [name, slant, weight] of styles) {
      const original = new window.FontFace("Original", `url(/fonts/nebula-sans/NebulaSans-${name}.woff2)`, { style: slant, weight });
      document.fonts.add(await original.load());
      const split = `${slant} ${weight} 40px "AI News Sans", "AI News Sans More"`;
      for (const letter of letters) {
        if (draw(split, letter) !== draw(`${slant} ${weight} 40px "Original"`, letter)) different.push(`${name} ${letter}`);
      }
      const columnWidth = (family: string, text: string) => {
        const span = document.createElement("span");
        span.style.cssText = `font: ${slant} ${weight} 40px "${family}"; font-variant-numeric: tabular-nums; position: absolute`;
        span.textContent = text;
        document.body.append(span);
        const measured = span.getBoundingClientRect().width;
        span.remove();
        return measured;
      };
      for (const digit of "0123456789") {
        const text = digit.repeat(4);
        columns.push([columnWidth("AI News Sans", text), columnWidth("Original", text)]);
      }
    }
    return { faces: splitFaces.length, count: letters.length, different, columns };
  });
  expect(result.faces).toBe(12);
  expect(result.count).toBeGreaterThan(300);
  expect(result.different).toEqual([]);
  for (const [split, original] of result.columns) expect(split).toBe(original);
});
