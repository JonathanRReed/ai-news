import { expect, test } from "bun:test";
import { buildChangesRss, changeId, newestChanges, type PageChange } from "./pageChanges.js";

const older: PageChange = {
  key: "example-pricing",
  entity: "openai",
  publisher: "Example & Co.",
  observer: "AI News",
  name: "API pricing",
  url: "https://example.com/pricing",
  detected_at: "2026-12-09T12:00:00.000Z",
  previous_hash: "older",
  new_hash: "newer",
  added: ["example-1 | $1.50", "<publisher text>"],
  removed: ["example-1 | $1.00"],
  truncated: true,
};

test("publishes newest observations first with a permanent row link and AI News attribution", () => {
  const newer: PageChange = { ...older, detected_at: "2026-12-09T18:00:00.000Z" };
  const rss = buildChangesRss([older, newer]);
  expect(newestChanges([older, newer])).toEqual([newer, older]);
  expect(rss.indexOf(changeId(newer))).toBeLessThan(rss.indexOf(changeId(older)));
  expect(rss).toContain(`<guid>https://ai-news.helloworldfirm.com/changes/#${changeId(older)}</guid>`);
  expect(rss).toContain("<dc:creator>AI News</dc:creator>");
  expect(rss).toContain("Observed change to an official page by AI News.");
  expect(rss).toContain("Example &amp; Co.");
  expect(rss).toContain("Added: &lt;publisher text&gt;");
  expect(rss).toContain("Removed: example-1 | $1.00");
  expect(rss).toContain("See snapshot history for the full diff.");
});

test("publishes an empty RSS channel for a freshly seeded watch", () => {
  const rss = buildChangesRss([]);
  expect(rss).toContain('rel="self" type="application/rss+xml"');
  expect(rss).not.toContain("<item>");
  expect(rss).not.toContain("<lastBuildDate>");
});
