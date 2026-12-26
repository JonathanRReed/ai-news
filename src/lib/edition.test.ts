import { expect, test } from "bun:test";
import { publishedSourceItems } from "./edition.js";
import { dailyDigests, latestDailyDigest } from "./dailyDigest.js";
import { digestWeeks } from "./digest.js";
import { yearReviews } from "./yearReview.js";
import { applyPublicArticleFilters } from "./articleAdmission.js";

const story = (id: string, published_at: string) => ({
  id, title: id, company: "Lab", url: "https://example.org/" + id, published_at,
});
const before = new Date("2023-12-31T23:59Z");
const after = new Date("2024-01-01T00:01Z");
const previous = story("old", "2023-12-29T12:00Z");
const later = story("new", "2024-01-01T18:00Z");
const rows = [previous, later];

test("the last populated UTC date wins until midnight, even on a quiet day", () => {
  expect(dailyDigests(rows, [], before).map(d => d.day)).toEqual(["2023-12-29"]);
  expect(dailyDigests(rows, [], after)[0].stories).toEqual([later]);
  expect(dailyDigests([story("offset", "2023-12-31T21:00-04:00")], [], before)).toEqual([]);
  expect(dailyDigests([later], [], before)).toEqual([]);
  const sameDay = [story("date", "2024-01-01"), story("offset", "2024-01-02T01:00+02:00")];
  expect(dailyDigests(sameDay, [], before)).toEqual([]);
  expect(dailyDigests(sameDay, [], after)[0].count).toBe(2);
});

test("a future record cannot start a week or year or fill an earlier week's quota", () => {
  expect(digestWeeks(1, 1, rows, before)[0].week).toBe("2023-12-25");
  expect(digestWeeks(1, 1, rows, after)[0].week).toBe("2024-01-01");
  expect(digestWeeks(1, 1, [later], before)).toEqual([]);
  const friday = new Date("2023-12-29T23:59Z");
  const weekend = [...rows, story("weekend", "2023-12-31T08:00Z")];
  expect(digestWeeks(1, 2, weekend, friday)).toEqual([]);
  expect(yearReviews(weekend, friday)[0].through).toBe("2023-12-29");
  expect(yearReviews(rows, after)[0].through).toBe("2024-01-01");
  expect(yearReviews([later], before)).toEqual([]);
});

test("live pages and counts use the next UTC midnight and preserve the lower bound", () => {
  const params = new URLSearchParams({ published_at: "gt.2023-12-29" });
  applyPublicArticleFilters(params);
  expect(params.getAll("published_at")).toEqual(["gt.2023-12-29", "lt.tomorrow"]);
});

test("a correction-only page never replaces the latest edition", () => {
  const old = { ...previous, source_key: "lab" };
  const moved = (recorded: string) => ({ sourceKey: "lab", url: old.url, recorded });
  const days = dailyDigests([old], [moved("2023-12-30"), moved("2024-01-01")], before);
  expect(days.map(({ day }) => day)).toEqual(["2023-12-30", "2023-12-29"]);
  expect(latestDailyDigest(days)?.day).toBe("2023-12-29");
});

test("a source with a future item shows its newest published item without changing its receipt", () => {
  const source = { source_key: "lab", last_item_at: later.published_at };
  const articles = [{ ...previous, source_key: "lab" }, { ...later, source_key: "lab" }];
  expect(publishedSourceItems([source], articles, before)[0].last_item_at).toBe(previous.published_at);
  expect(publishedSourceItems([source], [], before)[0].last_item_at).toBeNull();
  expect(publishedSourceItems([source], articles, after)[0].last_item_at).toBe(later.published_at);
  expect(source.last_item_at).toBe(later.published_at);
});
