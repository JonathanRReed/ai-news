import { dayKeyOf, dayLabel } from "./dailyDigest.js";
import type { Article } from "../types/article.js";

/** Rows shown per earlier year. The rest stay on that date's own page. */
export const ON_THIS_DAY_PER_YEAR = 5;

export interface OnThisDayYear {
  year: string;
  day: string;
  label: string;
  total: number;
  articles: Article[];
}

/** Records keyed by UTC month and day ("12-09"), newest first. Build once per build. */
export function calendarDayIndex(articles: Article[]): Map<string, Article[]> {
  const index = new Map<string, Article[]>();
  for (const article of articles) {
    const day = dayKeyOf(article.published_at);
    if (!day) continue;
    const list = index.get(day.slice(5)) ?? [];
    list.push(article);
    index.set(day.slice(5), list);
  }
  for (const list of index.values()) {
    list.sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at) || b.id.localeCompare(a.id));
  }
  return index;
}

/** Records from the same UTC calendar date in years before `day`, newest year first. */
export function onThisDay(index: Map<string, Article[]>, day: string, perYear = ON_THIS_DAY_PER_YEAR): OnThisDayYear[] {
  const years = new Map<string, OnThisDayYear>();
  for (const article of index.get(day.slice(5)) ?? []) {
    const earlier = dayKeyOf(article.published_at);
    const year = earlier.slice(0, 4);
    if (year >= day.slice(0, 4)) continue;
    const entry = years.get(year) ?? { year, day: earlier, label: dayLabel(earlier), total: 0, articles: [] };
    entry.total += 1;
    if (entry.articles.length < perYear) entry.articles.push(article);
    years.set(year, entry);
  }
  return [...years.values()];
}
