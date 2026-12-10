# Official page watch

AI News checks official model catalogs, prices, and deprecation schedules every six hours. The [changes ledger](https://ai-news.helloworldfirm.com/changes/) and [RSS feed](https://ai-news.helloworldfirm.com/feed/changes.xml) label each confirmed edit as an AI News observation.

## Admission checklist

1. Use a first-party HTTPS page and a publisher entity from the source catalog. Name what readers would gain by tracking it.
2. Check `robots.txt` with `ai-news-page-watch/1.0` and verify that the page responds to that same user agent without a login. Check the policy again on a new origin before verifying a redirect target.
3. Use the canonical URL. Keep a page only if a bounded request returns the relevant content in HTML or a static document embedded in it. Skip pages that block the watcher or require JavaScript to load the document.
4. Add a unique key, canonical URL, publisher entity, page name, selector, and reason to the watch list. Inspect the normalized baseline for meaningful dates, model names, prices, and stray navigation before committing it. When retiring a watch, keep its snapshot and log entries. [Watch list](../../config/page-watch.mjs)

## Initial watch list

The watcher verified and seeded these pages on 2026-12-09. Every admitted URL returned HTTP 200 and had an allowed robots policy.

| Publisher | Watched pages | Extraction |
| --- | --- | --- |
| OpenAI | [API deprecations](https://developers.openai.com/api/docs/deprecations), [API pricing](https://developers.openai.com/api/docs/pricing) | Docs article. Pricing includes tiers present in the initial HTML. Rows revealed only by client controls fall outside the watch. |
| Anthropic | [Models overview](https://platform.claude.com/docs/en/models/overview), [API pricing](https://platform.claude.com/docs/en/about-claude/pricing), [Model deprecations](https://platform.claude.com/docs/en/about-claude/model-deprecations) | Docs article without the page controls. |
| Google DeepMind | [Gemini API models](https://aistudio.google.com/docs/models), [Gemini API pricing](https://aistudio.google.com/docs/pricing), [Gemini API deprecations](https://aistudio.google.com/docs/deprecations) | Static Markdown in the HTML's `noscript` fallback. The watcher removes template markup and assembles pricing table rows. |
| Mistral AI | [Model catalog](https://docs.mistral.ai/models) | Catalog body without the docs sidebar. It covers the models Mistral offers, including models from other labs. |
| xAI | [Grok API models](https://docs.grok.com/developers/models), [Grok API pricing](https://docs.grok.com/developers/pricing) | Docs body without the page controls. |
| DeepSeek | [Models and pricing](https://api-docs.deepseek.com/quick_start/pricing/) | Docs article. |

The former Gemini docs paths on `ai.google.dev` redirect to AI Studio. The watch uses the direct AI Studio URLs. Mistral's old overview path, the old xAI docs host, and DeepSeek's pricing URL without the trailing slash also redirected and are excluded in favor of the direct URLs. OpenAI's `/api/pricing/` path redirects to a business pricing page. The watch uses the API documentation.

## Refresh behavior

Run `bun scripts/intelligence/watch-pages.mjs` from the repository root. The first successful read of each page writes a baseline to `data/page-watch/<key>.txt`. The watcher checks robots once per host per run, gives each request 10 seconds, and reads at most 2 MiB of page HTML. Each normalized snapshot is at most 128 KiB.

The watcher strips navigation, scripts, update timestamps, and tracking parameters. It collapses whitespace and keeps each table row on one line. Dates in the documentation stay in the snapshot.

The watcher saves the first different snapshot in `data/page-watch/pending/`. A second consecutive check must return the same SHA-256. A different candidate replaces the pending file. A reversion, failed fetch, or extraction failure clears it without changing the confirmed snapshot or log. Each confirmation appends an entry to `src/data/page-changes.json` with the UTC detection time and both hashes. The diff shows up to eight added and eight removed lines, with up to 300 characters per line.

The refresh workflow runs the watcher after publishing the ingestion cache. It shares the refresh concurrency group and commits only the page watch directory and change log. Watch failures appear in that step's logs.
