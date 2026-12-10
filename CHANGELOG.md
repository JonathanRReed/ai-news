# Changelog

## 1.3.0 (2026-12-10)

- Model pages. `/models/<maker>-<name>/` exists for 174 named model versions. Each one leads with the maker's launch record, then lists every other headline that names the model exactly. 258 article pages link to their model page. Pages that hold only the launch record are `noindex, follow` and stay out of the sitemap.
- Daily pages lead with that day's Major updates and add "On this day", the same date in earlier years. They print on one or two pages. `/digest/<year>/` counts records and Major updates by month and by publisher for 2015 through 2026. Years with fewer than 50 records stay out of the sitemap.
- `/sources/` lists every source with its last successful run, its newest record, and its failure streak. Inactive and watchlisted sources show the recorded reason.
- `/changes/` and `/feed/changes.xml` track 12 official pricing, model-list, and deprecation pages at OpenAI, Anthropic, Google, Mistral, xAI, and DeepSeek. A change counts only when it shows on two refreshes in a row, and each entry quotes at most 8 added and 8 removed lines from the page. These are AI News observations, not publisher announcements.
- Machine feeds. `/mcp` is a read-only MCP server with five tools over the published records. It leaves out pre-release builds unless asked. Calendars at `/feed/major.ics` and `/feed/entity/<slug>.ics`, and plain-text editions at `/today.txt` and `/digest/daily/<date>.txt`.
- 21 duplicate records are hidden from lists, feeds, counts, and the sitemap: 20 DeepSeek posts stored with and without a trailing slash, and Grok Bot 1.0, which xAI published at x.ai and again at grok.com. Each duplicate URL returns a 301 to the record that stays.
- Mistral's news index shows its page heading instead of "Latest news | Mistral". Three AI21 and Runway records whose stored title was a section name left the news lists, and their pages still open. Ingestion now takes an article heading when the metadata title is a page label.
- Search matches "gpt5" to "GPT-5". A publisher name with one typo is used only when nothing else matches, and the page says so.
- The feed works before its scripts load: publisher chips and record-type filters are links, search is a form, and the menu opens. Article pages have a save button, and "Back to the feed" returns to your filters and place.
- The snapshot used when the live feed is down is split into 17 parts of 40 to 70 KB gzipped, in place of one 927 KB file. A long search says how many parts it has read.
- 20 more publishers show their own mark, from their brand kit, site icon, or GitHub avatar. Publishers whose terms require permission keep a monogram. `src/data/publisher-logos.json` records the source or the reason for each.

## 1.2.0 (2026-12-09)

- 26 first-party sources added, among them Google AI and Gemini, Google Research, Apple Machine Learning Research, Ai2, Cursor, GitHub Copilot, ElevenLabs, Black Forest Labs, Thinking Machines Lab, Ollama, and vLLM. Eleven more, including llama.cpp, Midjourney, and Windsurf, are on the watchlist with the reason for each. `docs/operations/source-admission.md` has a checklist for adding a source.
- xAI collection works again. Its news moved from x.ai to spacexsi.com and grok.com, and the old sitemap had failed every run since about Nov 30. Stored x.ai records keep their pages, and moved articles are not stored twice.
- Record types follow disclosed rules. On the cached records, model releases rise from 25 to 175, and announcements, API changes, deprecations, and benchmarks are labeled for the first time. Records the rules cannot place stay "other".
- Ingestion only adds. Refreshes no longer overwrite a stored title, excerpt, or type. A publisher post that reuses a URL or ID no longer fails its whole source, and a sitemap page that times out is retried on the next refresh.
- Source requests time out after 10 seconds with one retry, and each source has 45 seconds. When a source fails four refreshes in a row, the refresh workflow opens a GitHub issue and closes it when the source recovers.
- Headlines drop the publisher name that publishers append ("... | Mistral", "... - MiniMax Research"). The article page still shows the publisher's original title.
- On a phone, the search box sits about 200px higher on the home page. Topic labels are gone from article, digest, and model pages, since the topic rules are too broad to label one record.
- Fixed in the browser feed: a failed "Load more" no longer replaces the feed with an error, the eleventh page no longer drops the newest stories, a failed archive download can be retried, an error no longer follows you to another publisher, and the ten-page limit always offers a way to all stories. Same-day package tags from the Vercel AI SDK, LangChain, and LangGraph fold into one row per project.
- Astro 7.4.14, Vite 8.4.2, @astrojs/react 7, Tailwind CSS 4.3.5, Node 26, and Bun 1.4.5. 21 overrides were removed because the packages now resolve to patched versions on their own. TypeScript 7, ESLint 10, and Supabase CLI 3 wait on their dependents.

## 1.1.0 (2026-11-18)

- The homepage leads with the feed. Rows are a ruled ledger under UTC day headers, one project's pre-release builds per day fold into a single expandable row, and a record-type filter (`?type=news` or `?type=releases`) separates news from software releases.
- Major updates recognises Claude tier names, no longer promotes customer stories that only use a model, and says when the named model belongs to another maker.
- 221 records that carried a sitemap edit date now show the publication date from the publisher's own page (`bun run dates:verify`). Daily pages emptied by a correction stay published.
- Fixed in the browser feed: Google DeepMind collapsing to one record, the search field refusing spaces, and the snapshot fallback stopping at 20 stories.
- Publishers without a logo show a lettered monogram. Read rows keep AA contrast.
- Build time roughly halved by caching the admitted article list.
- Dependencies updated to clear 16 audit advisories (astro, undici through wrangler, fast-uri, minimatch). The deprecated `eslint-plugin-react-compiler` was removed because it pinned an unpatched zod 3; its rules live in `eslint-plugin-react-hooks`.

## 2026-04-19

- Merged PR #1, [docs: refresh ai-news README](https://github.com/JonathanRReed/ai-news/pull/1), commit [e6641b5](https://github.com/JonathanRReed/ai-news/commit/e6641b5f8d02f41accc6826753a7cbfeea3ec780).
