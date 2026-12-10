# AI News

A free index of announcements from AI labs, model providers, research organizations, and agent projects. Records retain the publisher's title, date, URL, and source attribution.

[Live site](https://ai-news.helloworldfirm.com)

Browse updates chronologically, filter by topic or organization, or follow RSS and JSON feeds. Major Updates explains why an item was selected. Daily archives use UTC and list the same date from earlier years; weekly digests and a page for each year are also available. Watchlists stay in your browser, with no account or server profile.

Organization and project pages include source health and feeds. If Supabase is unavailable, the site uses its last verified static cache.

See the [source admission policy](docs/operations/source-admission.md) and [product rules](PRODUCT.md).

## Develop

```sh
git clone https://github.com/JonathanRReed/ai-news.git
cd ai-news
bun install
cp .env.example .env
bun run dev
```

Use only the public Supabase URL and anonymous key in `PUBLIC_*` variables. Keep the service-role key in server or workflow configuration. Never commit credentials.

The site uses Astro 7 static output, React 19 islands, Tailwind CSS 4, and Bun 1.4.5. Cloudflare Pages hosts the site. Supabase Postgres stores ingested records with row-level security, browser-safe read views, and service-role ingestion functions.

## Checks and operations

```sh
bun run lint
bun run check
bun test
bun run build
bun run test:e2e
bun run verify:routes
```

Source and database operations:

```sh
bun run sources:validate
bun run sources:seed
bun run ingest
bun run cache:export
bun run test:db
```

Database tests need a running local Supabase stack. Follow the backup-first [production migration runbook](docs/operations/supabase-migration-runbook.md) for production changes.

## Data

`config/intelligence-sources.mjs` defines the source catalog. It generates `src/data/intelligence-catalog.json` and `supabase/seed.sql`.

The database stores entities, sources, immutable content items, events, relationships, route aliases, and private ingestion receipts. Refreshes add records; a failed source cannot delete history. Aliases preserve existing `/article/:id/` URLs.

## Feeds

All feeds are public and need no key.

| Path | Contents |
| --- | --- |
| `/feed.xml`, `/articles.json` | Latest 50 RSS items and latest 300 JSON records from the public cache |
| `/feed/major.xml` | Major Updates |
| `/feed/major.ics` | Major Updates as all-day calendar events on their UTC publication dates |
| `/feed/labs.xml`, `/feed/harnesses.xml` | Section feeds |
| `/feed/entity/{slug}.xml`, `/feed/entity/{slug}.json`, `/feed/entity/{slug}.ics` | Per-entity records |
| `/feed/topic/{slug}.xml` | Topic records |
| `/today.txt`, `/digest/daily/{date}.txt` | Latest published UTC day and dated plain-text editions |
| `/mcp` | Read-only MCP tools over Streamable HTTP |

Each text edition puts Major Updates first and orders each group newest first. To reconstruct a URL that wraps, join the indented continuation lines without spaces.

### Connect an MCP client

Claude Code:

```sh
claude mcp add --transport http ai-news https://ai-news.helloworldfirm.com/mcp
```

In Claude's Connectors settings, add `https://ai-news.helloworldfirm.com/mcp` as a custom connector. In other clients, choose Streamable HTTP and use the same URL. For Copilot in VS Code, add this to `.mcp.json` at the workspace root:

```json
{
  "mcpServers": {
    "ai-news": {
      "type": "http",
      "url": "https://ai-news.helloworldfirm.com/mcp",
      "tools": ["*"]
    }
  }
}
```

| Tool | Arguments |
| --- | --- |
| `latest_records` | Optional `limit`, `publisher`, `type` (`news`, `releases` or `builds`). Without `type`, pre-release and per-package builds are left out. |
| `search_records` | Required `query`. Optional `publisher`, `from`, `to`, `limit`. Dates are inclusive UTC days in `YYYY-MM-DD` format. |
| `major_updates` | Optional `limit` and inclusive `since` as a UTC date or ISO timestamp with a timezone |
| `get_record` | Required `id` from a permanent article URL |
| `list_publishers` | Optional `limit` and zero-based `offset`. Use `nextOffset` to continue. |

Record lists default to 10 and return up to 25. Publisher lists default to 100 and return up to 100 per call. Publisher filters accept exact names or slugs, ignoring case. Search matches a substring within a publisher's title or excerpt.

MCP queries the same first-party cache as the static feeds. Each record includes its permanent AI News URL, original source URL, UTC publication time, publisher, record type, and stored excerpt. Publisher results count active sources represented in the cache and show their latest publication date. Live source health is marked unknown.
