import { expect, test } from "bun:test";
import providerArticles from "../../public/data/provider-articles.json";
import routeAliases from "../../public/data/route-aliases.json";
import legacyArticles from "../data/legacy-article-records.json";
import { duplicateArticleTargets } from "./duplicateArticleRoutes.js";
import { buildMcpIndex, mcpLookupIndexes, recentMcpIndex } from "./mcpIndex.js";
import { createMcpTools, mcpRecordBucket, mcpToolSchemas } from "./mcpTools.js";
import type { Article } from "../types/article.js";

const news: Article = {
  id: "news", company: "OpenAI", title: "Introducing GPT-6 | OpenAI",
  url: "https://openai.com/index/gpt-6/", published_at: "2026-12-08T23:45:00-02:00",
  source_key: "openai-news", item_type: "model_release",
  summary: "The publisher announced a multimodal model.",
  content: "Extra stored text that the MCP search should not index.",
};
const release: Article = {
  ...news, id: "release", company: "Codex CLI", title: "v1.7.2",
  url: "https://github.com/openai/codex/releases/tag/v1.7.2", published_at: "2026-12-09T18:00:00Z",
  source_key: "codex-cli-releases", item_type: "harness_release",
};
const older: Article = { ...news, id: "older", published_at: "2026-12-08T23:59:59Z" };
const build: Article = {
  ...release, id: "build", title: "rust-v1.8.0-alpha.4",
  url: "https://github.com/openai/codex/releases/tag/rust-v1.8.0-alpha.4", published_at: "2026-12-09T20:00:00Z",
};
const tools = createMcpTools(buildMcpIndex([release, news, older, build]));

test("latest records are ordered, bounded and filter by publisher and the site's release type", () => {
  expect(tools.latest_records({ limit: 1 }).records.map(({ id }) => id)).toEqual(["release"]);
  expect(tools.latest_records({ publisher: "cOdEx CLI", type: "releases" }).records.map(({ id }) => id)).toEqual(["release"]);
  expect(tools.latest_records({ publisher: "openai", type: "news" }).records.map(({ id }) => id)).toEqual(["news", "older"]);
  expect(tools.latest_records({ publisher: "missing" }).records).toEqual([]);
});

test("a release candidate with the final version as its title stays out of latest releases", () => {
  const candidate = { ...release, id: "candidate", url: release.url + "-rc1" };
  const index = createMcpTools(buildMcpIndex([release, candidate]));
  expect(index.latest_records({}).records.map(({ id }) => id)).toEqual(["release"]);
  expect(index.latest_records({ type: "builds" }).records.map(({ id }) => id)).toEqual(["candidate"]);
});

test("latest records leave out pre-release builds unless asked", () => {
  expect(tools.latest_records({ publisher: "codex cli" }).records.map(({ id }) => id)).toEqual(["release"]);
  expect(tools.latest_records({ type: "releases" }).records.map(({ id }) => id)).toEqual(["release"]);
  expect(tools.latest_records({ type: "builds" }).records.map(({ id }) => id)).toEqual(["build"]);
});

test("search uses title and stored excerpt with inclusive UTC days", () => {
  expect(tools.search_records({ query: "gpt-6", from: "2026-12-09", to: "2026-12-09" }).records.map(({ id }) => id)).toEqual(["news"]);
  expect(tools.search_records({ query: "MULTIMODAL", publisher: "openai", to: "2026-12-08" }).records.map(({ id }) => id)).toEqual(["older"]);
  expect(tools.search_records({ query: "Extra stored text" }).records).toEqual([]);
  expect(mcpToolSchemas.search_records.safeParse({ query: " ", from: "2026-02-31" }).success).toBe(false);
  expect(mcpToolSchemas.search_records.safeParse({ query: "test", from: "2026-12-09", to: "2026-12-08" }).success).toBe(false);
});

test("major updates use the published rules and an inclusive since cutoff", () => {
  expect(tools.major_updates({ since: "2026-12-09" }).records).toEqual([
    { ...tools.get_record({ id: "news" }).record!, reason: "Named model version announced or released" },
  ]);
  expect(tools.major_updates({ since: "2026-12-09T03:00:00+01:00" }).records).toEqual([]);
});

test("get_record returns both URLs and the exact publisher attribution in UTC", () => {
  expect(tools.get_record({ id: "news" }).record).toEqual({
    id: "news", title: news.title, publisher: "OpenAI", recordType: "model_release",
    publishedAt: "2026-12-09T01:45:00.000Z", sourceUrl: news.url,
    permalink: "https://ai-news.helloworldfirm.com/article/news/", excerpt: news.summary!,
  });
  expect(tools.get_record({ id: "missing" })).toEqual({ record: null });
  expect(mcpToolSchemas.get_record.safeParse({ id: ".." }).success).toBe(false);
});

test("publishers report cached source coverage and unknown live health", () => {
  const listing = tools.list_publishers({});
  const openai = listing.publishers.find(({ slug }) => slug === "openai");
  expect(openai).toMatchObject({
    publisher: "OpenAI",
    sourceHealth: { status: "unknown", cachedActiveSources: 1, latestPublicationAt: "2026-12-09T01:45:00.000Z" },
  });
  expect(openai!.sourceHealth.activeSources).toBeGreaterThanOrEqual(1);
  expect(tools.list_publishers({ limit: 1, offset: 1 })).toEqual({
    publishers: [listing.publishers[1]], nextOffset: 2,
  });
});

test("record lists and publisher text have a fixed size limit", () => {
  const input = `Publisher text ${"界".repeat(5_000)}`;
  const oversized = createMcpTools(buildMcpIndex(Array.from({ length: 80 }, (_, i) => ({
    ...news, id: `article-${i}`, title: input, summary: input,
  }))));
  const result = oversized.latest_records({ limit: 25 });
  expect(result.records).toHaveLength(25);
  expect(result.records.every(({ title, excerpt }) => title.length <= 500 && excerpt.length <= 500)).toBe(true);
  expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThan(85_000);
  for (const limit of [0, 26, 1.5]) {
    expect(mcpToolSchemas.latest_records.safeParse({ limit }).success).toBe(false);
  }
});

test("get_record resolves permanent duplicate, alias, legacy and route-only IDs", () => {
  const index = buildMcpIndex();
  const published = createMcpTools(index);
  const buckets = mcpLookupIndexes(index).map(createMcpTools);
  for (const [id, canonicalId] of duplicateArticleTargets) {
    expect(published.get_record({ id })).toEqual({
      record: { ...published.get_record({ id: canonicalId }).record!, canonicalId },
    });
    expect(published.get_record({ id }).record?.id).toBe(canonicalId);
    expect(buckets[mcpRecordBucket(id)].get_record({ id })).toEqual(published.get_record({ id }));
  }

  const alias = routeAliases.find(({ legacy_id }) => legacy_id === "5666ddb7-5d5a-54cd-b454-6c01a40cf9bc")!;
  const destination = alias.destination_path.split("/")[2];
  const target = published.get_record({ id: destination }).record!;
  expect(buckets[mcpRecordBucket(alias.legacy_id)].get_record({ id: alias.legacy_id }).record).toMatchObject({
    id: target.id, canonicalId: target.id, permalink: target.permalink,
  });

  const legacy = legacyArticles.find(({ id }) => !providerArticles.some((row) => row.id === id))!;
  expect(buckets[mcpRecordBucket(legacy.id)].get_record({ id: legacy.id }).record).toMatchObject({ id: legacy.id });

  const routeOnly = providerArticles.find(({ url }) => url.includes("/releases/tag/release-publish"))!;
  expect(buckets[mcpRecordBucket(routeOnly.id)].get_record({ id: routeOnly.id }).record).toMatchObject({ id: routeOnly.id });
  expect(published.latest_records({ type: "builds" }).records.some(({ id }) => id === routeOnly.id)).toBe(false);
});

test("the recent index preserves tool results for every publisher and release type", () => {
  const full = buildMcpIndex();
  const recent = recentMcpIndex(full);
  expect(JSON.stringify(recent).length).toBeLessThan(JSON.stringify(full).length / 3);
  const original = createMcpTools(full);
  const compact = createMcpTools(recent);
  const publishers = new Set([undefined, "missing", ...full.records.flatMap((row) => [row.publisher.toUpperCase(), row.publisherSlug])]);
  for (const publisher of publishers) {
    for (const type of [undefined, "news", "releases", "builds"] as const) {
      const args = { publisher, type, limit: 25 };
      expect(compact.latest_records(args)).toEqual(original.latest_records(args));
    }
  }
  for (const since of [undefined, "2026-12-08", "2026-12-09T03:00:00+01:00"]) {
    expect(compact.major_updates({ since, limit: 25 })).toEqual(original.major_updates({ since, limit: 25 }));
  }
  expect(compact.list_publishers({ offset: 7 })).toEqual(original.list_publishers({ offset: 7 }));
});
