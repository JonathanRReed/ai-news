import { dayKeyOf } from "./dailyDigest.js";
import { allArticles } from "./feeds.js";
import { majorUpdates, namesAnotherMakersModel } from "./majorUpdates.js";
import { canRepresentLab } from "./modelReleaseProducers.js";
import { modelReleases } from "./modelReleases.js";
import type { Article } from "../types/article.js";

/** A year with fewer records than this is `noindex, follow` and stays out of the sitemap. */
export const YEAR_INDEX_MIN_RECORDS = 50;

export interface MajorEntry {
  article: Article;
  reason: string;
}

export interface MonthReview {
  /** "2026-03" */
  month: string;
  label: string;
  count: number;
  days: Array<{ day: string; count: number }>;
  major: MajorEntry[];
}

export interface PublisherReview {
  name: string;
  records: number;
  major: number;
  latest: Article;
}

export interface YearReview {
  year: string;
  count: number;
  /** The newest UTC day with a record in this year. */
  through: string;
  majorCount: number;
  launchCount: number;
  /** Newest month first. Months without records are left out. */
  months: MonthReview[];
  /** Alphabetical. */
  publishers: PublisherReview[];
  /** Model releases by the publisher that announced them, alphabetical. */
  launches: Array<{ maker: string; articles: Article[] }>;
  indexable: boolean;
}

const byName = (a: string, b: string) => a.localeCompare(b, "en", { sensitivity: "base" });

export function monthLabel(month: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
}

/** Past and current UTC years that have records, newest first. */
export function reviewYears(articles: Article[], now = new Date()): string[] {
  const current = String(now.getUTCFullYear());
  const years = new Set(articles.map((article) => dayKeyOf(article.published_at).slice(0, 4)));
  return [...years].filter((year) => year && year <= current).sort().reverse();
}

let latestYear: string | undefined;

/** The newest year with a page, computed once because every page's footer links to it. */
export function latestReviewYear(): string | undefined {
  latestYear ??= reviewYears(allArticles())[0];
  return latestYear;
}

export function yearReviews(articles: Article[] = allArticles(), now = new Date()): YearReview[] {
  const ordered = articles
    .filter((article) => dayKeyOf(article.published_at))
    .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at) || b.id.localeCompare(a.id));
  const major = majorUpdates(ordered);
  // The same rule as the Model releases page, minus notices about another publisher's model.
  const launches = modelReleases(ordered)
    .filter((article) => canRepresentLab(article) && !namesAnotherMakersModel(article.title, article.company));
  const yearOf = (article: Article) => dayKeyOf(article.published_at).slice(0, 4);

  return reviewYears(ordered, now).map((year) => {
    const records = ordered.filter((article) => yearOf(article) === year);
    const yearMajor = major.filter((entry) => yearOf(entry.article) === year);
    const yearLaunches = launches.filter((article) => yearOf(article) === year);

    const months = new Map<string, MonthReview>();
    const days = new Map<string, number>();
    const publishers = new Map<string, PublisherReview>();
    for (const article of records) {
      const day = dayKeyOf(article.published_at);
      const key = day.slice(0, 7);
      const month = months.get(key) ?? { month: key, label: monthLabel(key), count: 0, days: [], major: [] };
      month.count += 1;
      months.set(key, month);
      days.set(day, (days.get(day) ?? 0) + 1);
      const publisher = publishers.get(article.company) ?? { name: article.company, records: 0, major: 0, latest: article };
      publisher.records += 1;
      publishers.set(article.company, publisher);
    }
    // Days arrive newest first; a month lists them in calendar order.
    for (const [day, count] of [...days].reverse()) months.get(day.slice(0, 7))!.days.push({ day, count });
    for (const entry of yearMajor) {
      months.get(dayKeyOf(entry.article.published_at).slice(0, 7))!.major.push(entry);
      publishers.get(entry.article.company)!.major += 1;
    }

    const makers = new Map<string, Article[]>();
    for (const article of yearLaunches) {
      const list = makers.get(article.company) ?? [];
      list.push(article);
      makers.set(article.company, list);
    }

    return {
      year,
      count: records.length,
      through: dayKeyOf(records[0].published_at),
      majorCount: yearMajor.length,
      launchCount: yearLaunches.length,
      months: [...months.values()],
      publishers: [...publishers.values()].sort((a, b) => byName(a.name, b.name)),
      launches: [...makers].map(([maker, list]) => ({ maker, articles: list })).sort((a, b) => byName(a.maker, b.maker)),
      indexable: records.length >= YEAR_INDEX_MIN_RECORDS,
    };
  });
}
