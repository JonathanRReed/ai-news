import { describe, expect, test } from "bun:test";
import { admittedArticles, admittedRouteArticles, isArticleAdmitted, articleSourceRouteIds, articleSourceRouteIndex } from "./articleAdmission.js";
import type { Article } from "../types/article.js";
import providerArticles from "../../public/data/provider-articles.json";
import deepMindSourceUrls from "../data/deepmind-source-urls.json";
import duplicateSourceUrls from "../data/duplicate-source-urls.json";
import duplicateArticleRoutes from "../data/duplicate-article-routes.json";
import titleCorrections from "../data/title-corrections.json";
import { publisherSectionIndexes } from "./publisherSectionIndexes.mjs";

const admitted: Article = {
  id: "admitted",
  company: "OpenAI",
  title: "Admitted update",
  url: "https://openai.com/index/admitted-update/",
  published_at: "2026-08-30T00:00:00.000Z",
  source_type: "rss_official",
  source_url: "https://openai.com/news/rss.xml",
  source_key: "openai-news",
};

test("verified duplicate routes stay hidden even when a loaded page omits the keeper", () => {
  const cached = new Map<string, Article>(providerArticles.map((article) => [article.id, article]));
  for (const { id, canonicalId } of duplicateArticleRoutes) {
    const hidden = cached.get(id)!;
    const keeper = cached.get(canonicalId)!;
    expect(admittedRouteArticles([hidden])[0]?.id).toBe(id);
    expect(admittedArticles([hidden], { includeInternalBuilds: true })).toEqual([]);
    expect(admittedArticles([hidden, keeper]).map(({ id }) => id)).toEqual([canonicalId]);
    expect(articleSourceRouteIds(keeper)).toContain(id);
  }
});

test("publisher section records keep their route and show the verified correction when available", () => {
  const records = providerArticles.filter(({ url }) => publisherSectionIndexes.has(url));
  expect(records).toHaveLength(publisherSectionIndexes.size);
  expect(admittedArticles(records)).toEqual([]);
  expect(admittedRouteArticles(records)).toHaveLength(records.length);
  for (const { url, title, recorded } of titleCorrections) {
    const exported = records.find((record) => record.url === url)!;
    expect(exported).toMatchObject({ title, stored_title: recorded });
    expect(admittedRouteArticles([{ ...exported, title: recorded, stored_title: undefined }])[0])
      .toMatchObject({ title, stored_title: recorded });
  }
});

describe("article cache admission", () => {
  test("requires source identity, endpoint, company, and canonical host to agree", () => {
    expect(isArticleAdmitted(admitted)).toBeTrue();
    expect(isArticleAdmitted({ ...admitted, url: "https://attacker.example/story" })).toBeFalse();
    expect(isArticleAdmitted({ ...admitted, source_url: "https://attacker.example/feed" })).toBeFalse();
    expect(isArticleAdmitted({ ...admitted, company: "Anthropic" })).toBeFalse();
    expect(isArticleAdmitted({ ...admitted, source_key: "missing-source" })).toBeFalse();
    expect(isArticleAdmitted({ ...admitted, id: "../about" })).toBeFalse();
  });

  test("filters poisoned cache rows before rendering or feed generation", () => {
    expect(admittedArticles([
      admitted,
      { ...admitted, id: "poisoned", url: "https://attacker.example/story" },
    ])).toEqual([admitted]);
  });

  test("infers a missing record type without rewriting the cached record", () => {
    const { item_type: _stored, ...published } = providerArticles.find(({ title }) => title === "Introducing GPT-4.1 in the API")!;
    expect(admittedArticles([published])[0].item_type).toBe("model_release");
    expect(published).not.toHaveProperty("item_type");
    expect(admittedArticles([{ ...published, item_type: "other" }])[0].item_type).toBe("model_release");
    expect(admittedArticles([{ ...published, item_type: "announcement" }])[0].item_type).toBe("announcement");
  });

  test("decodes punctuation from admitted publisher records", () => {
    const article = admittedArticles([{
      ...admitted,
      title: "A new model &mdash; from OpenAI",
      summary: "It&rsquo;s available&nbsp;today for testing.",
    }])[0];
    expect(article.title).toBe("A new model — from OpenAI");
    expect(article.summary).toBe("It’s available today for testing.");
  });

  test("uses verified publisher URLs and rejects unknown staging hosts", () => {
    const records = new Map((providerArticles as Article[]).map((article) => [article.id, article]));
    for (const mapping of deepMindSourceUrls) {
      const record = records.get(mapping.id);
      expect([mapping.from, mapping.to]).toContain(record?.url ?? "");
      expect(record && isArticleAdmitted(record)).toBeTrue();
      expect(admittedArticles([record!])[0]?.url).toBe(mapping.to);
    }
    const record = records.get(deepMindSourceUrls[0].id)!;
    expect(isArticleAdmitted({ ...record, url: "https://unknown.appspot.com/blog/story" })).toBeFalse();
  });

  test("keeps old DeepMind routes while listing each verified source once", () => {
    const legacyIds = new Set(deepMindSourceUrls.map((entry) => entry.id));
    const rows = (providerArticles as Article[]).filter((article) => legacyIds.has(article.id));
    const routes = admittedRouteArticles(rows);
    const canonical = admittedArticles(rows);
    expect(routes).toHaveLength(deepMindSourceUrls.length);
    expect(canonical).toHaveLength(new Set(deepMindSourceUrls.map((entry) => entry.to)).size);
    expect(new Set(canonical.map((article) => article.url)).size).toBe(canonical.length);
    const pair = rows.filter((article) => [
      "38e1ee58-f110-4626-9ea9-ccd723019442",
      "24cc54f5-2a0c-473f-8ed8-34d8597951f2",
    ].includes(article.id));
    expect(admittedArticles(pair).map((article) => article.id))
      .toEqual(["38e1ee58-f110-4626-9ea9-ccd723019442"]);
  });

  test("admits new DeepMind feed records independently of the legacy URL map", () => {
    const legacyIds = new Set(deepMindSourceUrls.map((entry) => entry.id));
    const legacy = (providerArticles as Article[]).find((article) => legacyIds.has(article.id))!;
    const fresh = {
      ...legacy,
      id: "new-deepmind-feed-record",
      url: "https://deepmind.google/blog/new-feed-record/",
    };
    expect(admittedRouteArticles([fresh]).map((article) => article.id)).toEqual([fresh.id]);
    expect(admittedArticles([fresh]).map((article) => article.id)).toEqual([fresh.id]);
    expect(isArticleAdmitted({ ...fresh, url: "https://attacker.example/story" })).toBeFalse();
  });

  test("keeps renamed publisher routes while listing the verified source once", () => {
    const records = new Map((providerArticles as Article[]).map((article) => [article.id, article]));
    for (const mapping of duplicateSourceUrls) {
      const record = records.get(mapping.id)!;
      expect(record.url).toBe(mapping.from);
      expect(admittedRouteArticles([record])[0].url).toBe(mapping.to);
    }
    const pair = [
      records.get("74f18a33-9ad5-47ba-aa9c-561802c31834")!,
      records.get("9e43f13e-fdd5-4e9c-a226-69dbf542615e")!,
    ];
    expect(admittedRouteArticles(pair)).toHaveLength(2);
    expect(admittedArticles(pair).map((article) => article.id))
      .toEqual(["74f18a33-9ad5-47ba-aa9c-561802c31834"]);

    for (const [canonicalId, aliasId] of [
      ["3d741c8f-4d82-4a85-967f-7562c68ad796", "5e656241-ff8f-43b7-a8a4-c6f520a311b1"],
      ["f10cc9d5-ea3f-4fa3-baf2-1b722bf9aace", "1bfec398-1782-4a06-92eb-454f48568f9b"],
    ]) {
      const routes = [records.get(canonicalId)!, records.get(aliasId)!];
      expect(admittedRouteArticles(routes)).toHaveLength(2);
      expect(admittedArticles(routes).map((article) => article.id)).toEqual([canonicalId]);
    }
  });

  test("keeps both Education Report routes while presenting one verified report", () => {
    const rows = (providerArticles as Article[]).filter((article) => [
      "23517512-d27f-5bed-8711-af9838e4868a",
      "f625fa71-efb5-5520-a965-d9f94c0a2f0e",
    ].includes(article.id));
    expect(rows).toHaveLength(2);
    expect(admittedRouteArticles(rows).map((article) => article.id)).toEqual(rows.map((article) => article.id));
    const canonical = admittedArticles(rows);
    expect(canonical).toHaveLength(1);
    expect(canonical[0].id).toBe("23517512-d27f-5bed-8711-af9838e4868a");
    expect(canonical[0].url).toBe("https://www.anthropic.com/research/anthropic-education-report-how-educators-use-claude");
    expect(admittedRouteArticles(rows).every((article) => article.published_at === "2025-08-27T00:09:00.000Z")).toBeTrue();
    // Only the verified original URL and source identity may receive a correction.
    const news = rows.find((article) => article.id === "f625fa71-efb5-5520-a965-d9f94c0a2f0e")!;
    expect(admittedRouteArticles([{ ...news, url: "https://www.anthropic.com/news/a-different-report" }])[0].url)
      .toBe("https://www.anthropic.com/news/a-different-report");
    expect(admittedArticles([{ ...news, source_key: "missing-source" }])).toHaveLength(0);
  });

  test("the loaded-route index keeps first identity and excludes altered aliases", () => {
    const rows = (providerArticles as Article[]).filter((article) => [
      "23517512-d27f-5bed-8711-af9838e4868a",
      "f625fa71-efb5-5520-a965-d9f94c0a2f0e",
    ].includes(article.id));
    const canonical = admittedArticles(rows)[0];
    const alias = rows.find((article) => article.id === "f625fa71-efb5-5520-a965-d9f94c0a2f0e")!;
    const changed = { ...alias, url: "https://www.anthropic.com/news/a-different-report" };
    const changedIndex = articleSourceRouteIndex([canonical, changed]);
    expect(changedIndex.get(canonical.id)).toEqual([canonical.id]);
    expect(changedIndex.get(alias.id)).toEqual([alias.id]);
    const invalidIndex = articleSourceRouteIndex([canonical, { ...alias, source_key: "missing-source" }]);
    expect(invalidIndex.get(canonical.id)).toEqual([canonical.id]);
    const firstIndex = articleSourceRouteIndex([canonical, { ...canonical, url: changed.url }, alias]);
    expect(firstIndex.get(canonical.id)).toContain(alias.id);
    const changedFirst = articleSourceRouteIndex([{ ...canonical, url: changed.url }, canonical, alias]);
    expect(changedFirst.get(canonical.id)).toEqual([canonical.id]);
    expect(changedFirst.get(alias.id)).toEqual([alias.id]);
  });
});

test('omits intermediate release-publish builds from news without breaking saved routes', () => {
  const build: Article = {
    ...admitted, id: 'internal-build', company: 'OpenClaw',
    title: 'release-publish/abcdef-123',
    url: 'https://github.com/openclaw/openclaw/releases/tag/release-publish%2Fabcdef-123',
    source_url: 'https://github.com/openclaw/openclaw/releases.atom', source_key: 'openclaw-releases',
  };
  expect(admittedArticles([build])).toEqual([]);
  expect(admittedRouteArticles([build])).toHaveLength(1);
  expect(admittedArticles([build], { includeInternalBuilds: true })).toHaveLength(1);
  const release = { ...build, id: 'public-beta', title: 'v2026.10.10-beta.1', url: 'https://github.com/openclaw/openclaw/releases/tag/v2026.10.10-beta.1' };
  expect(admittedArticles([release])).toHaveLength(1);
});

test('corrects the verified Cohere publication date without changing its permanent route', () => {
  const row = providerArticles.find(article => article.url === 'https://cohere.com/blog/ai-in-oil-and-gas')!;
  expect(row).toBeDefined();
  const result = admittedRouteArticles([row as Article])[0];
  expect(result.id).toBe(row.id);
  expect(result.url).toBe(row.url);
  expect(result.published_at).toBe('2025-01-29T15:38:00.000Z');
});

test('uses the verified date of the Z.AI post', () => {
  const row = providerArticles.find(({ url }) => url === 'https://autoclaw.z.ai/en/blog/model/GLM-5.4/')!;
  expect(admittedRouteArticles([row])[0]).toMatchObject({
    id: row.id,
    published_at: '2026-12-03T03:14:02.000Z',
  });
});

test('repeated admission of the same rows returns equal, independent copies', async () => {
  const { default: rows } = await import('../../public/data/provider-articles.json');
  const first = admittedArticles(rows as Article[]);
  const second = admittedArticles(rows as Article[]);
  expect(second).toEqual(first);
  expect(second).not.toBe(first);
  // A caller sorting or trimming its copy must not change what the next caller receives.
  second.length = 0;
  expect(admittedArticles(rows as Article[])).toEqual(first);
});

test("a clean DeepMind URL and a tracked copy of the same announcement share one listing", () => {
  const tracked = (providerArticles as Article[]).find(({ id }) => id === "55efb680-22e7-43c3-a674-501b75b76e15")!;
  const clean = { ...tracked, id: "clean", url: tracked.url.split("?")[0] };
  expect(admittedRouteArticles([tracked, clean])).toHaveLength(2);
  expect(admittedArticles([tracked, clean])).toHaveLength(1);
});
