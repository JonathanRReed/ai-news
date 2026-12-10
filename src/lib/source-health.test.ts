import providerArticles from "../../public/data/provider-articles.json";
import { duplicateArticleTargets } from "./duplicateArticleRoutes.js";
import { allArticles, publishedSourceCounts } from "./feeds.js";
import { isInternalReleaseBuild } from "./articleAdmission.js";
import { isPublisherSectionIndex } from "./publisherSectionIndexes.mjs";
import { expect, test } from "bun:test";
import { displayedSourceHealth, newestItemDate, receiptStatus } from "./source-health.js";

const now = Date.parse("2026-09-02T16:00:00Z");

test("source status expires after two scheduled checks even when the database reports healthy", () => {
  expect(displayedSourceHealth("healthy", "2026-09-02T10:00:00Z", now)).toBe("healthy");
  expect(displayedSourceHealth("healthy", "2026-09-02T04:00:00Z", now)).toBe("healthy");
  expect(displayedSourceHealth("healthy", "2026-09-02T03:59:59Z", now)).toBe("stale");
  expect(displayedSourceHealth("healthy", "2026-09-01T16:00:00Z", now)).toBe("stale");
});

test("source status never upgrades failures or treats missing and future receipts as healthy", () => {
  for (const health of ["failing", "pending", "inactive", "stale"] as const) {
    expect(displayedSourceHealth(health, "2026-09-02T15:00:00Z", now)).toBe(health);
  }
  for (const timestamp of [null, "invalid", "2026-09-03T16:00:00Z"]) {
    expect(displayedSourceHealth("healthy", timestamp, now)).toBe("pending");
  }
});

test("a source card shows one failed check before the database calls the source failing", () => {
  expect(receiptStatus("healthy", 0)).toBe("healthy");
  expect(receiptStatus("healthy", 1)).toBe("check_failed");
  expect(receiptStatus("stale", 2)).toBe("check_failed");
  expect(receiptStatus("pending", 1)).toBe("check_failed");
  expect(receiptStatus("failing", 3)).toBe("failing");
  expect(receiptStatus("inactive", 4)).toBe("inactive");
});

test("the newest item date is a plain UTC calendar date", () => {
  expect(newestItemDate("2025-09-22T20:00:00Z")).toBe("Sep 22, 2025");
  expect(newestItemDate("2026-11-30T23:30:00-05:00")).toBe("Dec 1, 2026");
  expect(newestItemDate(null)).toBe("not recorded");
  expect(newestItemDate("invalid")).toBe("not recorded");
});

test("source counts come from the same admitted records as publisher pages", () => {
  const counts = publishedSourceCounts();
  const published = allArticles();
  const excluded = providerArticles.filter(({ id, url }) => duplicateArticleTargets.has(id)
    || isPublisherSectionIndex(url) || isInternalReleaseBuild({ url }));
  const sourceKeys = new Set(excluded.flatMap((row) => "source_key" in row ? [row.source_key] : []));
  expect(sourceKeys.size).toBeGreaterThan(2);
  for (const key of sourceKeys) {
    const raw = providerArticles.filter((row) => "source_key" in row && row.source_key === key).length;
    const count = published.filter(({ source_key }) => source_key === key).length;
    expect(counts.get(key) ?? 0).toBe(count);
    expect(count).toBeLessThan(raw);
  }
});
