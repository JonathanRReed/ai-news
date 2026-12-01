import React from "react";
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import SourceHealthReceipt, { SourceStatus } from "./SourceHealthReceipt.js";

test("one source has one complete card with an available original link before hydration", () => {
  const html = renderToStaticMarkup(<SourceHealthReceipt sourceKeys={["openai-news"]} fallbacks={[{
    sourceKey: "openai-news", name: "OpenAI News", active: true, verifiedAt: "2026-08-30",
    officialUrl: "https://openai.com/news/", description: "Newsroom · RSS feed",
  }]} />);
  expect(html.match(/<article /g)).toHaveLength(1);
  expect(html.match(/OpenAI News/g)).toHaveLength(1);
  expect(html).toContain('href="https://openai.com/news/"');
  expect(html).toContain("Newsroom · RSS feed");
  expect(html).toContain('class="source-card-grid"');
  expect(html).not.toContain("md:grid-cols-2");
  expect(html).not.toContain("bg-white/15");
});

test("a feed that fetched fine shows how old its newest item is beside the status", () => {
  const html = renderToStaticMarkup(<SourceStatus health={{
    health: "healthy", consecutive_failures: 0, last_item_at: "2025-09-22T20:00:00Z",
  }} />);
  expect(html).toContain("Newest item Sep 22, 2025");
  expect(html).toContain("Checked recently");
  expect(html).toContain("border-ok/45");
});

test("one failed check is shown even while the failure streak is below the failing threshold", () => {
  const html = renderToStaticMarkup(<SourceStatus health={{
    health: "healthy", consecutive_failures: 1, last_item_at: null,
  }} />);
  expect(html).toContain("Last check failed");
  expect(html).not.toContain("Checked recently");
  expect(html).toContain("border-warn/45");
  expect(html).toContain("Newest item not recorded");
});

test("three failed checks keep the existing unavailable label", () => {
  const html = renderToStaticMarkup(<SourceStatus health={{
    health: "failing", consecutive_failures: 3, last_item_at: "2026-11-16T00:00:00Z",
  }} />);
  expect(html).toContain("Unavailable");
  expect(html).toContain("border-brand/70");
});
