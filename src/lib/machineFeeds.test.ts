import { expect, test } from "bun:test";
import stringWidth from "string-width";
import { buildCalendar, buildTextEdition } from "./machineFeeds.js";
import { dailyDigests } from "./dailyDigest.js";
import type { Article } from "../types/article.js";

const major: Article = {
  id: "major", company: "OpenAI", title: "Introducing GPT-6 | OpenAI",
  url: "https://openai.com/index/gpt-6/", published_at: "2026-12-08T23:45:00-02:00",
};
const latest: Article = {
  id: "other", company: "OpenAI", title: "Publisher notes | OpenAI",
  url: `https://openai.com/index/${"abcdefghij".repeat(13)}`,
  published_at: "2026-12-09T18:00:00Z",
};

test("calendar uses an all-day UTC date, stable UID, escaped text and UTF-8 folds", () => {
  const title = `Launch, beta; \\Notes\r\n${"界🙂".repeat(35)}`;
  const stamp = new Date("2026-12-10T01:02:03Z");
  const calendar = buildCalendar("Major updates", [{ ...major, title }], stamp);
  expect(calendar).not.toMatch(/(?<!\r)\n|\r(?!\n)/);
  expect(calendar.endsWith("END:VCALENDAR\r\n")).toBe(true);
  for (const line of calendar.split("\r\n")) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);

  const lines = calendar.replace(/\r\n[ \t]/g, "").split("\r\n");
  expect(lines).toContain("VERSION:2.0");
  expect(lines).toContain("DTSTART;VALUE=DATE:20261209");
  expect(lines).toContain("DTSTAMP:20261210T010203Z");
  expect(lines).toContain("UID:major@ai-news.helloworldfirm.com");
  expect(lines).toContain(`SUMMARY:Launch\\, beta\\; \\\\Notes\\n${"界🙂".repeat(35)}`);
  expect(lines).toContain("URL:https://ai-news.helloworldfirm.com/article/major/");
  expect(lines).toContain("DESCRIPTION:Publisher: OpenAI\\nSource: https://openai.com/index/gpt-6/");
  expect(buildCalendar("Major updates", [major], new Date()).replace(/\r\n /g, ""))
    .toContain("UID:major@ai-news.helloworldfirm.com");
});

test("text edition groups major updates first and folds long links losslessly at 72 columns", () => {
  const [digest] = dailyDigests([
    latest,
    { ...major, title: `Introducing GPT-6 ${"界".repeat(40)} | OpenAI` },
    { ...latest, id: "date-only", title: "An update", published_at: "2026-12-09T00:00:00Z" },
  ], []);
  const edition = buildTextEdition(digest);
  expect(edition).toStartWith("AI News | 2026-12-09 UTC\n");
  expect(edition).toContain("01:45 UTC | OpenAI | Introducing GPT-6");
  expect(edition).not.toContain(" | OpenAI\n");
  expect(edition).not.toContain("00:00");
  expect(edition.indexOf("Introducing GPT-6")).toBeLessThan(edition.indexOf("Publisher notes"));
  expect(edition.indexOf("Publisher notes")).toBeLessThan(edition.indexOf("An update"));
  expect(edition).toContain("https://ai-news.helloworldfirm.com/article/major/");
  expect(edition.replace(/\n {2}(?=\w)/g, "")).toContain(latest.url);
  for (const line of edition.split("\n")) expect(stringWidth(line)).toBeLessThanOrEqual(72);
});

test("a preserved re-dated edition links to the corrected record", () => {
  const [digest] = dailyDigests([major], [{ sourceKey: "openai-news", url: major.url, recorded: "2026-12-10" }]);
  const [redated] = dailyDigests([{ ...major, source_key: "openai-news" }], [
    { sourceKey: "openai-news", url: major.url, recorded: "2026-12-10" },
  ]);
  expect(digest.day).toBe("2026-12-09");
  expect(buildTextEdition(redated)).toContain("Re-dated records");
  expect(buildTextEdition(redated)).toContain("2026-12-09 | 01:45 UTC | OpenAI | Introducing GPT-6");
  expect(buildTextEdition(undefined)).toContain("No records in the published cache.");
});
