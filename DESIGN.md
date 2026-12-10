---
name: AI News
description: A first-party AI release index with an industrial editorial interface and visible source receipts.
colors:
  page-black: "#050505"
  editorial-surface: "#0b0b0b"
  raised-surface: "#111111"
  primary-paper: "#f4f2ed"
  supporting-copy: "#aaa8a4"
  muted-copy: "#777570"
  signal-red: "#e4312b"
  signal-red-hover: "#ff4a42"
  rule-white: "rgba(255, 255, 255, 0.14)"
typography:
  display:
    fontFamily: "NebulaSans-Book, Arial Narrow, Arial, sans-serif"
    fontSize: "clamp(2.8rem, 7.5vw, 6.5rem)"
    fontWeight: 800
    lineHeight: 0.92
    letterSpacing: "-0.04em"
  body:
    fontFamily: "NebulaSans-Book, Arial Narrow, Arial, sans-serif"
    fontSize: "clamp(1rem, 1.4vw, 1.15rem)"
    fontWeight: 400
    lineHeight: 1.55
  label:
    fontFamily: "IBM Plex Mono, JetBrains Mono, ui-monospace, monospace"
    fontSize: "0.68rem"
    fontWeight: 700
    lineHeight: 1.35
    letterSpacing: "0.09em"
rounded:
  none: "0"
spacing:
  xs: "0.25rem"
  sm: "0.5rem"
  md: "0.75rem"
  lg: "1rem"
  xl: "1.5rem"
  2xl: "2rem"
  3xl: "3rem"
components:
  signal-button:
    backgroundColor: "{colors.signal-red}"
    textColor: "{colors.primary-paper}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    height: "44px"
  receipt:
    backgroundColor: "{colors.editorial-surface}"
    textColor: "{colors.primary-paper}"
    rounded: "{rounded.none}"
    padding: "{spacing.xl}"
  article-card:
    backgroundColor: "{colors.page-black}"
    textColor: "{colors.primary-paper}"
    rounded: "{rounded.none}"
    padding: "{spacing.xl}"
---

# Design System: AI News

## Creative North Star

**The Industrial News Desk**

AI News should feel like a live editorial wire room built around primary evidence. The experience is urgent without becoming sensational, dense without becoming cluttered, and visibly accountable for every source. Black fields, paper-white type, signal red, hard rules, editorial scale, and monospaced receipts form the recognizable visual world.

This is an established identity. Refinement preserves the black-and-red desk, the sharp geometry, the existing logo, the chronological reading flow, and the direct factual language.

## Operating Modes

- The home feed and category indexes operate. Filters, saved state, chronology, and source condition must be immediately legible.
- Article and methodology pages read. The title, publisher, permanent route, original source, and source receipt lead the hierarchy.
- The opening persuades only by proving product scope. It must not use testimonials, popularity claims, or paid-product patterns.

## Color

- Page black and editorial surface carry the product.
- Paper white is the primary text color. Supporting copy remains comfortably readable.
- Signal red marks the current route, primary action, focus, selected filters, and important source-state boundaries.
- Healthy, stale, and failing states always include words and numbers. Color never carries status alone.
- Red remains scarce enough to communicate action and urgency. It is not a general decoration.

## Typography

- Display type is wide, compressed by tight line-height, and reserved for route-level statements.
- Body type is calm and readable, with a maximum useful measure near 72 characters.
- Mono type identifies dates, source keys, labels, counts, filters, and health receipts.
- Uppercase is limited to short labels and operational controls. Article titles use normal title casing from the publisher.
- Long titles wrap. They are never allowed to clip or force horizontal overflow.

## Layout

- The global container uses a consistent page gutter and broad desktop measure.
- Structure comes from one-pixel rules, shared grid lines, and tonal surfaces, not rounded card stacks.
- The home opening is a compact masthead: one headline, one sentence, one line of scope figures. The feed starts inside the first desktop viewport.
- The home page is Major updates followed by the feed, in that order in the document at every size. Wide screens move Major updates into a side column that stays in view while the feed scrolls; it must fit a 720px-tall window whole, so it lists at most four launches. Source status is one live fact in the masthead, and feed links live in the Major updates note and the footer.
- Below 768px the masthead type is smaller, Major updates lists two launches, and its note leaves out the feed links, which stay in the footer. The search field starts inside a 390 by 844 first screen.
- The home Major updates list shows launches from a model's own maker. Notices from other providers about the same model stay on the Major updates page, where each row states its reason in plain text.
- The feed stays chronological and is grouped under UTC day headers that link to the permanent daily page. No row is enlarged as a lead.
- Source receipts sit beside the claim they qualify or immediately after it.
- Article previews remain bounded. Permanent article routes show a clearly labeled preview and send readers to the original source for the complete text.

## Components

### Navigation

- Desktop navigation is a ruled horizontal strip with a red current-route cell.
- Mobile navigation uses one visible menu control with a 44px minimum target, clear current-page state, and a direct close action.

### Feed Rows

- The feed is a ruled ledger, not a card stack. A row has a mono time gutter, the publisher mark, a meta line (publisher, rule-based Major update tag, record type), the title, an optional bounded excerpt, the original-source domain, and a save control.
- No record carries derived topic or model labels, on feed rows, article pages, digests, or the model timeline. The rules that find them are broad and read as false on individual records. Topics are a feed filter only. The one exception is a link to a model page, shown on article pages ("More on <model>") and on the model releases page only when the headline contains that model's exact name.
- Titles drop the site name a publisher appends to its own titles, such as "| Cohere" (`src/lib/displayHeadline.ts`). Only the record's own publisher name is removed. Stored records, RSS and JSON feeds keep the full title, and the article page lists it in the source receipt when it differs.
- A record whose publisher gives a date without a time shows no clock time. Midnight is never printed as if it were a publication time.
- Publishers without a supplied mark show a lettered monogram, never a shared generic icon.
- The title opens the permanent AI News record. The original-source link shows the publisher domain, stays visually distinct, and opens the publisher artifact.
- Software releases print the project name beside the publisher's tag and set the tag in mono, because a bare version number names nothing. Link and control names include the project too.
- Pre-release builds and per-package release tags from one project on one UTC day fold into a single row that states the count, says which of the two they are, names the newest tags, and opens to list every member. Folding is deterministic (`src/lib/releaseKind.ts`, `src/lib/feedRows.ts`), never hides a record, and never applies to news.
- Static lists (daily pages, Major updates, publisher pages, model pages) use the same rows through `StoryRows.astro`.
- Read state steps the title back by weight and tone only. Row-wide opacity is not used, because it drops meta text below AA.

### Date Views

- A daily page leads with that day's Major updates, then lists the whole day. Front headlines share one size, so order says only which came out later.
- "On this day" lists the same UTC date from earlier years, newest year first, at most five rows per year, with a link to that day's page.
- A year page prints counts and links only. Publishers and makers are alphabetical. Month bars are plain CSS with the number printed beside them. A year with fewer than 50 records is `noindex, follow` and stays out of the sitemap.
- A printed daily page is black on white with full source addresses and no navigation, controls, archive or earlier years.

### Model Pages

- `/models/<maker>-<name>/` exists only when the maker's own headline launches a versioned model name. The URL comes from the maker and the name, never from a record.
- Matching is exact and the page says how it works (`src/lib/modelNames.ts`). A longer name is a different model, and article text is not searched.
- The launch record leads, other records follow oldest first, and names that differ only by version number are listed together.
- A page that holds only its launch record is `noindex, follow` and stays out of the sitemap.
- Published model URLs are listed in `src/data/published-model-slugs.json`, and a test fails if one stops building.

### Source Health

- Health receipts show last check, last success, latest item, item count when available, and consecutive failures.
- Loading, missing, stale, failing, and healthy states must all fit the same structure without layout shifts.
- Registry verification and live fetch health are separate facts and must not be conflated.
- `/sources/` is the one board for every source: active sources with live receipts in a fixed alphabetical order, then sources that are not collected and watchlisted publishers, each with its recorded reason. The home source figure and the footer link to it. It has no primary navigation entry.

### Filters and Search

- Filters use rectangular controls, sharp borders, visible pressed state, and keyboard focus.
- Long provider sets may scroll within their own labeled region. The page itself must not overflow horizontally.
- Search, provider, topic, record type, read state, and density remain independent controls with a visible result scope.
- Record type separates news from software releases. It filters the loaded records and travels in the address (`?type=news` or `?type=releases`) like every other filter. It is not remembered between visits.
- Search, providers, and read state are always visible. Topics sit behind one control at every size; on small screens that control also holds record type and density. It reports how many of its filters are active and opens itself when a topic is active.

- The search field names what it searches: all stories, one publisher's stories, or saved stories. Unread and record type narrow only the stories already loaded, so the count says how many of the loaded stories are shown.
- The feed holds ten pages. At that limit it says so and links to All stories.
- Before scripts run, publisher chips are links to publisher pages, record type is a set of `?type=` links that filter the printed rows, search is a plain GET form, and the mobile menu is a native disclosure. Without scripts, controls that need them are not shown and the page says which.
- Search treats a name and its number as one whether they are joined, hyphenated or spaced ("gpt5", "GPT-5"). Only when no story text matches is a publisher name read with one typo, and the feed says it did. Results stay chronological.

### Failure and Recovery

- A failed request leaves the rows already on screen and offers a retry beside the failure.
- The published snapshot loads in parts, newest first, each with its own time limit. A search that could not read every part never reports that there are no matches.
- "Back to the feed" returns to the filters and row the reader left.
- Unsaving a story in the Saved view offers Undo.

## Motion and Interaction

- Motion is limited to state tracking: navigation feedback, disclosure, save state, and bounded list updates.
- No autoplay, ticker, marquee, parallax, or scroll hijacking.
- Reduced motion removes nonessential transitions.
- Keyboard shortcuts are optional accelerators. Every action also has a visible control or normal link.

## Accessibility

- Meet WCAG 2.2 AA contrast for text and controls.
- Keep visible focus on every link, button, filter, and disclosure.
- Preserve semantic headings, landmarks, time elements, source labels, and status announcements.
- Touch targets are at least 44px where controls are not embedded in dense editorial text. Small text controls extend their tap area on touch screens without changing the layout.
- Desktop, tablet, and mobile layouts have no clipped text or page-level horizontal overflow.

## Content Rules

- State what the publisher released or claimed. Do not generate replacement summaries in the free core.
- Call a source healthy only when the live receipt supports it.
- Call the feed chronological, not trending or popular.
- Use "Major update" only when the disclosed deterministic rules apply.
- Distinguish an official excerpt, deterministic metadata, and independent supporting coverage.
- Do not use em dashes, emojis, social proof, recommendations, or engagement language.

## Performance Budget

- No paid AI dependency and no new chart or motion dependency.
- The checked-in cache renders immediately. Live data hydrates without erasing valid static content.
- Long source text is bounded before it reaches a card or article preview.
- Images include stable dimensions, meaningful alt text, and lazy loading outside the first view.

## Visual Acceptance

Verify at 390 by 844, 768 by 1024, 1280 by 800, and 1440 by 900. At every size:

- the product purpose is obvious,
- navigation remains reachable,
- the newest records remain chronological,
- source health is visible and truthfully labeled,
- long titles and excerpts do not clip,
- there is no page-level horizontal overflow,
- the result still looks unmistakably like AI News.
