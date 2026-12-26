import type { Article } from "../types/article.js";
import { articleExcerpt } from "./articleExcerpt.js";
import { cleanText } from "./articleSeo.js";
import { isReleaseRecord } from "./releaseKind.js";

export interface AnnouncementCopy {
  id: string;
  canonicalId: string;
  url: string;
}

// The browser sees excerpts and partial pages. Give it only the decisions
// made from the complete export, never the export or a guess from an excerpt.
declare const __ANNOUNCEMENT_COPIES__: AnnouncementCopy[];
export const publishedCopies = typeof __ANNOUNCEMENT_COPIES__ === "undefined" ? undefined : __ANNOUNCEMENT_COPIES__;

export function articleSummaryWords(article: Pick<Article, "summary" | "content" | "source_key">): number {
  return articleExcerpt(article).split(/\s+/).filter(Boolean).length;
}

export function canonicalPreference(left: Article, right: Article): number {
  return articleSummaryWords(right) - articleSummaryWords(left)
    || (Date.parse(left.published_at) || 0) - (Date.parse(right.published_at) || 0)
    || left.id.localeCompare(right.id);
}

// Preserve the URLs already named by article pages and used as feed IDs.
// This preference applies only while the stored records still match.
const publishedKeepers = new Set([
  "7b874cf4-79c9-543b-81ca-839f0ec919ba",
  "81fd8a70-6d12-54c0-af3c-3380b6678470",
  "6a9e281c-21f9-57c9-8ec6-8d44718291dc",
  "0a8aedb6-46bc-5c62-84be-e20dacf7921b",
  "664b79a8-4894-5c93-a51e-4be75b5d4fdd",
]);

// Match stored text before display corrections, entity decoding or clipping.
// Use the verified UTC publication day and only candidates left after URL merges.
export function announcementCopies(candidates: Article[], stored: Article[] = candidates): AnnouncementCopy[] {
  const originals = new Map(stored.map(article => [article.id, article]));
  const groups = new Map<string, Article[]>();
  for (const article of candidates) {
    const original = originals.get(article.id);
    if (!original || isReleaseRecord(article)) continue;
    const time = Date.parse(article.published_at);
    const title = cleanText(original.title);
    const summary = cleanText(original.summary ?? "");
    const content = cleanText(original.content ?? "");
    if (!Number.isFinite(time) || [...title].length < 10 || [...summary].length < 100 || [...content].length < 100) continue;
    const key = JSON.stringify([article.company, new Date(time).toISOString().slice(0, 10), title, summary, content]);
    const group = groups.get(key) ?? [];
    group.push(article);
    groups.set(key, group);
  }
  const copies: AnnouncementCopy[] = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const keeper = group.find(article => publishedKeepers.has(article.id)) ?? group.sort(canonicalPreference)[0];
    for (const { id, url } of group) {
      if (id !== keeper.id) copies.push({ id, canonicalId: keeper.id, url });
    }
  }
  return copies;
}
