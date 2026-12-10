# Changelog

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
