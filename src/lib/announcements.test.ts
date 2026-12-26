import { expect, test } from "bun:test";
import { admittedArticles } from "./articleAdmission.js";
import { articlePageSeoPlan } from "./articlePageSeo.js";
import { selfArticlePages } from "./articlePages.js";
import type { Article } from "../types/article.js";
import providerArticles from "../../public/data/provider-articles.json";

const text = "The publisher describes the work in detail. ".repeat(3);
const note: Article = {
  id: "b", company: "OpenAI", title: "A new announcement", summary: text, content: text,
  published_at: "2026-09-01T23:30Z", url: "https://openai.com/index/b",
  source_key: "openai-news", source_url: "https://openai.com/news/rss.xml",
};
const copy = { ...note, id: "a", url: "https://openai.com/index/a" };

test("three copies share the earliest route and break ties by ID in either order", () => {
  const late = { ...note, id: "c", url: "https://openai.com/index/c", published_at: "2026-09-02T01:45+02:00",
    title: " A new\n announcement", summary: text.trim(), content: text.replace(" ", "\t ") };
  const rows = [late, note, copy];
  for (const input of [rows, rows.toReversed()]) {
    expect(admittedArticles(input).map(row => row.id)).toEqual(["a"]);
    const seo = articlePageSeoPlan(selfArticlePages(input, []));
    for (const row of rows) expect(seo.get(row.id)?.canonicalId).toBe("a");
  }
});

test("a different UTC date or a single changed character keeps both listings", () => {
  for (const change of [
    { published_at: "2026-09-01T22:30-02:00" }, { title: note.title + "." },
    { summary: text + "!" }, { content: text.toLowerCase() },
  ]) expect(admittedArticles([note, { ...copy, ...change }])).toHaveLength(2);
  const other = { ...copy, company: "Anthropic", source_key: "anthropic-sitemap" };
  const source = providerArticles.find(row => ("source_key" in row) && row.source_key === other.source_key)!;
  expect(admittedArticles([note, { ...other, source_url: source.source_url, url: source.url }])).toHaveLength(2);
  expect(admittedArticles([{ ...note, title: "It&rsquo;s here" }, { ...copy, title: "It’s here" }])).toHaveLength(2);
});

test("short or missing fields and software tags cannot establish a match", () => {
  for (const change of [{ title: "" }, { title: "News" }, { summary: "" }, { content: "" }, { summary: "x".repeat(99) }, { content: "Short." }]) {
    expect(admittedArticles([{ ...note, ...change }, { ...copy, ...change }])).toHaveLength(2);
  }
  const source = providerArticles.find(row => ("source_key" in row) && row.source_key === "ollama-releases")!;
  const release = (id: string) => ({ ...source, id: id.replace("/", "-"), title: "Release notes", content: text, summary: text,
    url: "https://github.com/ollama/ollama/releases/tag/" + id });
  const releases = ["v1.0.0", "v1.0.0-rc1", "sdk/v1.0.0"].map(release);
  expect(admittedArticles(releases)).toHaveLength(3);
  // Release metadata still uses the existing headline and pre-release tag rules.
  const tagged = releases.map((row, i) => ({ ...row, title: i === 2 ? "sdk/v1.0.0" : "v1.0.0" }));
  const seo = articlePageSeoPlan(tagged);
  for (const { id } of releases) expect(seo.get(id)?.canonicalId).toBe(id);
});

test("a longer same-headline story cannot take the exact pair's canonical", () => {
  const different = { ...note, id: "different", url: "https://openai.com/index/different", summary: text.repeat(2) };
  const input = [different, note, copy];
  expect(admittedArticles(input).map(row => row.id)).toEqual(["different", "a"]);
  const seo = articlePageSeoPlan(selfArticlePages(input, []));
  expect(seo.get("b")?.canonicalId).toBe("a");
  expect(seo.get("a")?.canonicalId).toBe("a");
  expect(seo.get("different")?.canonicalId).toBe("different");
});

test("an earlier third copy cannot replace a published announcement URL", () => {
  const kept = providerArticles.find(row => row.id === "7b874cf4-79c9-543b-81ca-839f0ec919ba")!;
  const other = providerArticles.find(row => row.id === "29b8e3c8-1e3e-533c-a3d3-947efcc56c1a")!;
  const third = { ...kept, id: "earlier", url: "https://research.ibm.com/blog/earlier", published_at: "2026-11-11" };
  const input = [third, kept, other];
  expect(admittedArticles(input).map(row => row.id)).toEqual([kept.id]);
  const seo = articlePageSeoPlan(selfArticlePages(input, []));
  for (const row of input) expect(seo.get(row.id)?.canonicalId).toBe(kept.id);
});
