import { expect, test } from "bun:test";
import { admittedArticles } from "../lib/articleAdmission.js";
import { archiveParts } from "../lib/archiveParts.js";
import type { Article } from "../types/article.js";
import providerArticles from "../../public/data/provider-articles.json";

type Archive = typeof import("../lib/archive.js");

let instance = 0;
/** A fresh copy of the loader, so nothing downloaded by one test is cached for the next. */
const freshArchive = () => import(`../lib/archive.js?saved=${instance++}`) as Promise<Archive>;

async function withFetch(handler: (url: string) => Response, run: () => Promise<void>) {
  const original = globalThis.fetch;
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => handler(String(input)), { preconnect: original.preconnect });
  try {
    await run();
  } finally {
    globalThis.fetch = original;
  }
}

function snapshot(articles: Article[], size = 400) {
  const { manifest, parts } = archiveParts(articles as never[], size);
  return (url: string) => {
    if (url.startsWith("/data/archive/index.json")) return Response.json(manifest);
    const part = url.match(/^\/data\/archive\/(\d+)-[^/]+\.json/);
    return part ? Response.json(parts.get(Number(part[1]))) : new Response("down", { status: 503 });
  };
}

const education = admittedArticles((providerArticles as Article[]).filter((article) => [
  "23517512-d27f-5bed-8711-af9838e4868a",
  "f625fa71-efb5-5520-a965-d9f94c0a2f0e",
].includes(article.id)));

test("saved archive lookup resolves a retained source alias to its exported report", async () => {
  const { fetchSavedArticles } = await freshArchive();
  await withFetch(snapshot(education), async () => {
    expect((await fetchSavedArticles(["f625fa71-efb5-5520-a965-d9f94c0a2f0e"])).map((article) => article.id))
      .toEqual(["23517512-d27f-5bed-8711-af9838e4868a"]);
    expect(await fetchSavedArticles(["unrelated-route"])).toEqual([]);
  });
});

test("a failed archive download is not remembered, so trying again can succeed", async () => {
  const { fetchSavedArticles } = await freshArchive();
  let calls = 0;
  const working = snapshot(education);
  await withFetch((url) => (++calls === 1 ? new Response("down", { status: 503 }) : working(url)), async () => {
    expect(await fetchSavedArticles(["any"]).catch((error: Error) => error.message)).toContain("archive is unavailable");
    expect(await fetchSavedArticles(["any"])).toEqual([]);
    expect(calls).toBeGreaterThan(2);
  });
});

test("a search that matches no story text is read as a publisher typo, on every page", async () => {
  const { fetchArticlesPage } = await import("./fetchArticlesPage.js");
  const anthropic = admittedArticles(providerArticles as Article[]).filter((article) => article.company === "Anthropic").slice(0, 30);
  await withFetch(snapshot(anthropic), async () => {
    const first = await fetchArticlesPage({ company: "All", topics: [], q: "anthorpic" });
    expect(first.correction).toEqual({ publisher: "Anthropic", q: "" });
    expect(first.data).toHaveLength(20);
    const times = first.data.map((article) => Date.parse(article.published_at));
    expect(times).toEqual([...times].sort((a, b) => b - a));
    const second = await fetchArticlesPage({ company: "All", topics: [], q: "anthorpic" }, first.next!);
    expect(second.correction).toEqual(first.correction);
    expect(second.data).toHaveLength(10);

    // Real matches are never padded with a publisher guess.
    const real = await fetchArticlesPage({ company: "All", topics: [], q: "claude" });
    expect(real.correction).toBeUndefined();
  });
});
