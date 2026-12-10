import React from "react";
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import SourceStatusBoard from "./SourceStatusBoard.js";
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

test("the sources board renders published counts before fetching health", () => {
  const source = {
    sourceKey: "deepseek-news", name: "DeepSeek", entitySlug: "deepseek",
    officialUrl: "https://www.deepseek.com/", domain: "deepseek.com", publishedCount: 7,
  };
  const html = renderToStaticMarkup(<SourceStatusBoard sources={[source]} />);
  expect(html).toContain("<dt>Records</dt><dd>7</dd>");
});
