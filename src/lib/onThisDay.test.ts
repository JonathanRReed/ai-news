import { describe, expect, test } from "bun:test";
import { calendarDayIndex, onThisDay } from "./onThisDay.js";

const record = (id: string, published_at: string) => ({ id, company: "A", title: id, url: `https://a.test/${id}`, published_at });

describe("on this day", () => {
  const index = calendarDayIndex([
    record("today", "2026-03-04T10:00:00Z"),
    record("older-early", "2024-03-04T01:00:00Z"),
    record("older-late", "2024-03-04T22:00:00Z"),
    record("last-year", "2025-03-04T00:00:00Z"),
    record("next-year", "2027-03-04T00:00:00Z"),
    record("other-day", "2025-03-05T00:00:00Z"),
    // 19:00 on March 3 in New York is March 4 in UTC.
    record("offset", "2023-03-03T19:00:00-05:00"),
    record("undated", "not-a-date"),
  ]);

  test("lists earlier years only, newest year and newest record first", () => {
    const years = onThisDay(index, "2026-03-04");
    expect(years.map((entry) => entry.day)).toEqual(["2025-03-04", "2024-03-04", "2023-03-04"]);
    expect(years[1].articles.map((article) => article.id)).toEqual(["older-late", "older-early"]);
  });

  test("bounds the rows per year and keeps the real total", () => {
    const [, second] = onThisDay(index, "2026-03-04", 1);
    expect(second.total).toBe(2);
    expect(second.articles.map((article) => article.id)).toEqual(["older-late"]);
  });

  test("is empty when no earlier year has the date", () => {
    expect(onThisDay(index, "2023-03-04")).toEqual([]);
    expect(onThisDay(index, "2026-01-01")).toEqual([]);
  });
});
