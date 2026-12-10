import { describe, expect, test } from "bun:test";
import { reviewYears, YEAR_INDEX_MIN_RECORDS, yearReviews } from "./yearReview.js";
import type { Article } from "../types/article.js";

const record = (id: string, company: string, published_at: string, title = `${company} note ${id}`): Article => (
  { id, company, title, url: `https://example.test/${id}`, published_at }
);
const now = new Date("2026-12-09T00:00:00Z");

describe("year review", () => {
  const articles = [
    record("a", "Zed", "2026-01-31T23:00:00Z"),
    record("b", "Anthropic", "2026-01-02T00:00:00Z", "Introducing Claude Opus 5.5"),
    record("c", "Amazon AI", "2026-02-10T00:00:00Z", "Introducing Claude Opus 5.5 on AWS"),
    record("d", "Anthropic", "2026-02-10T12:00:00Z"),
    record("e", "Zed", "2025-06-01T00:00:00Z"),
    record("f", "Zed", "2027-01-01T00:00:00Z"),
    record("g", "Zed", "not-a-date"),
  ];
  const [current, previous] = yearReviews(articles, now);

  test("covers past and current years with records, newest first", () => {
    expect(reviewYears(articles, now)).toEqual(["2026", "2025"]);
    expect(previous.count).toBe(1);
  });

  test("totals months newest first with their days in calendar order", () => {
    expect(current.count).toBe(4);
    expect(current.through).toBe("2026-02-10");
    expect(current.months.map((month) => [month.label, month.count])).toEqual([["February", 2], ["January", 2]]);
    expect(current.months[1].days).toEqual([{ day: "2026-01-02", count: 1 }, { day: "2026-01-31", count: 1 }]);
  });

  test("counts publishers alphabetically with their newest record", () => {
    expect(current.publishers.map((p) => [p.name, p.records, p.major, p.latest.id])).toEqual([
      ["Amazon AI", 1, 1, "c"],
      ["Anthropic", 2, 1, "d"],
      ["Zed", 1, 0, "a"],
    ]);
  });

  test("keeps every Major update by month but only the maker's own model releases", () => {
    expect(current.majorCount).toBe(2);
    expect(current.months.map((month) => month.major.map((entry) => entry.article.id))).toEqual([["c"], ["b"]]);
    expect(current.launches.map((group) => [group.maker, group.articles.map((article) => article.id)])).toEqual([["Anthropic", ["b"]]]);
    expect(current.launchCount).toBe(1);
  });

  test("marks a year with few records as not indexable", () => {
    expect(current.indexable).toBe(false);
    const full = Array.from({ length: YEAR_INDEX_MIN_RECORDS }, (_, i) => record(`n${i}`, "Zed", "2025-04-01T00:00:00Z"));
    expect(yearReviews(full, now)[0].indexable).toBe(true);
  });
});
