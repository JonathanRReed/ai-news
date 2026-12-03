import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { ARTICLES_JSON_LIMIT, FEED_ITEM_LIMIT, allArticles, buildJsonFeed, buildRss } from "./feeds.js";

test("every JSON Feed 1.1 item carries content_text from its excerpt", () => {
  const feed = JSON.parse(buildJsonFeed({
    title: "AI News Hub - Example",
    description: "Primary-source updates from Example.",
    feedPath: "/feed/entity/example.json",
    buildDate: "Mon, 30 Nov 2026 12:00:00 GMT",
    items: [
      {
        id: "example-1",
        company: "Example",
        title: "Example model release",
        url: "https://example.com/news/model",
        published_at: "2026-11-30T10:00:00Z",
        summary: "A first-party description of what changed.",
      },
      {
        id: "example-2",
        company: "Example",
        title: "Untitled update",
        url: "https://example.com/news/update",
        published_at: "2026-11-29T10:00:00Z",
      },
    ],
  }));

  expect(feed.version).toBe("https://jsonfeed.org/version/1.1");
  expect(feed.items).toHaveLength(2);
  expect(feed.items[0].content_text).toBe("A first-party description of what changed.");
  expect(feed.items[0].summary).toBe(feed.items[0].content_text);
  // A record with no publisher excerpt still needs real text: an empty string
  // satisfies the type but not the spec's intent.
  expect(feed.items[1].content_text).toBe("Untitled update");
  for (const item of feed.items) expect(item.content_text.length).toBeGreaterThan(0);
});

test("the main feed is a window of the newest stories, and llms.txt says how many", () => {
  const articles = allArticles();
  expect(articles.length).toBeGreaterThan(FEED_ITEM_LIMIT);
  const rss = buildRss({ title: "t", description: "d", feedPath: "/feed.xml", items: articles, buildDate: new Date(0).toUTCString() });
  expect(rss.match(/<item>/g)).toHaveLength(FEED_ITEM_LIMIT);

  const guide = readFileSync(new URL("../../public/llms.txt", import.meta.url), "utf8");
  expect(guide).toContain(`[RSS, latest ${FEED_ITEM_LIMIT} stories](/feed.xml)`);
  expect(guide).toContain(`[JSON, latest ${ARTICLES_JSON_LIMIT} stories](/articles.json)`);
});
