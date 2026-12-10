# Article corrections

The source records and their AI News IDs stay in the export. The site uses the
[verified duplicate list](../../src/data/duplicate-article-routes.json) to exclude
extra records and build Cloudflare 301 rules. The existing provider route
function continues to handle older `provider-*` IDs. The public archive is
`/data/provider-feed.json`. The underlying export includes the stored routes.
The two listing pages emptied by this cleanup redirect to the last populated
page until they have stories again.

## Duplicate decisions

- **Grok Bot 1.0.** For the same article across sources, keep the first
  published AI News route. The x.ai record
  `ab3c8aaf-f6d7-5ab5-8a3c-cb49dad4ead0` first appeared in cache commit
  `49c2ac0`. The grok.com copy first appeared in `03662ee`.
  The [x.ai URL](https://x.ai/news/grok-bot-1-0) now returns a 308 to the
  [article on grok.com](https://grok.com/news/grok-bot-1-0), which gives
  November 11, 2026 as its publication date.
- **DeepSeek API News.** Each of the 20 pairs resolves to the trailing-slash
  publisher URL, which the page also declares as canonical. The
  trailing-slash records survive. This keeps the AI News canonical that the
  Search Console regression test already names for
  [DeepSeek-V4-Pro GA Release](https://api-docs.deepseek.com/news/news260813/).
  The test now checks the 301 and the surviving page's canonical and sitemap
  rules. The duplicate list records both AI News IDs and the publisher URL
  for each pair.

The December 10, 2026 cache audit compared canonical URL identities, same
publisher paths across hosts, and matching headlines across sources. Grok Bot
1.0 was the only cross-source match.

## Publisher page labels

The article parser skips known section indexes. If an article's Open Graph
title is a page label, the parser checks article JSON-LD and the page heading.

- Mistral's [news index](https://mistral.ai/news/) has the stored title
  "Latest news | Mistral". The archived AI News page uses the publisher's
  visible heading, "Latest updates from Mistral.", and shows the stored title
  in its receipt.
- The [AI21 blog](https://www.ai21.com/blog/) declares itself a
  `CollectionPage` and has no article headline of its own.
- Runway's [research papers](https://runway.com/research/publications) and
  [RNA Sessions](https://runway.com/research/rna-sessions) list publications
  and sessions. Their stored titles name those sections.

All four section records keep their existing article URLs and are excluded
from news listings. Verify the checked-in title correction against the
publisher with `bun scripts/intelligence/verify-title-corrections.mjs`.

## Anthropic Fable 5.1

The [launch page](https://www.anthropic.com/claude-fable-and-mythos-5-1) gives
September 2026. The targeted `dates:verify` probe returned HTTP 200 and no
publication day on December 10, 2026. The collector still requires a date on
the launch page before admitting it.
