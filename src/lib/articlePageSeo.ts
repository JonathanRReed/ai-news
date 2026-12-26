import { announcementCopies, articleSummaryWords, canonicalPreference, publishedCopies, type AnnouncementCopy } from "./announcements.js";
import type { Article } from "../types/article.js";
import { articleExcerpt } from "./articleExcerpt.js";
import { displayHeadline } from "./displayHeadline.js";
import { articleMetaDescription, articlePublicationDateLabel, cleanText, truncateAtWord } from "./articleSeo.js";
import { itemTypeLabel } from "./itemTypes.js";
import { unavailableArticleSource } from "./articleSourceAvailability.mjs";
import { withReleaseTag } from "./releaseKind.js";
import { isInternalReleaseBuild } from "./articleAdmission.js";

/**
 * Article pages whose publisher excerpt has fewer words than this are kept out of search
 * indexes (`noindex, follow`) and out of the sitemap. The excerpt is the only original text
 * an article page carries, and it is capped at 500 characters, so a page under this line is
 * a headline, a date and a link. Operational release builds, which the feed hides, are never
 * indexed. Digest, model, entity and hub pages are not affected.
 */
export const ARTICLE_INDEX_MIN_WORDS = 20;

export const ARTICLE_TITLE_MAX = 60;
export const ARTICLE_DESCRIPTION_MIN = 120;
export const ARTICLE_DESCRIPTION_MAX = 155;

/** Two records are one story when the publisher, the headline and (within this window) the date agree. */
const DUPLICATE_STORY_WINDOW_MS = 2 * 24 * 60 * 60 * 1000;

export const INDEXABLE_ROBOTS = "index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1";
export const THIN_ROBOTS = "noindex, follow";

export interface ArticlePageSeo {
  title: string;
  description: string;
  /** The article whose URL is this page's canonical. Differs from the page only for duplicate stories. */
  canonicalId: string;
  /** Whether the page asks to be indexed. A duplicate follows its canonical. */
  indexable: boolean;
  robots: string;
  summaryWords: number;
}

export { articleSummaryWords };

function comparisonKey(value: string): string {
  return value.toLocaleLowerCase("en-US").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function sourceDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function publishedTime(article: Article): number {
  const time = Date.parse(article.published_at);
  return Number.isNaN(time) ? 0 : time;
}

function dateLabel(article: Article, month: "long" | "short"): string {
  return publishedTime(article) ? articlePublicationDateLabel(article.published_at, month) : "";
}

/** The headline cut at a word so the suffix still fits in the title budget. */
function fitTitle(headline: string, suffix: string): string {
  const budget = ARTICLE_TITLE_MAX - suffix.length;
  if (budget < 24) return truncateAtWord(headline, ARTICLE_TITLE_MAX);
  return `${truncateAtWord(headline, budget)}${suffix}`;
}

/** Keep the opening and the closing words of a long headline, where series parts and versions sit. */
function middleTruncate(headline: string, maxLength: number): string {
  if (headline.length <= maxLength) return headline;
  const words = headline.split(" ");
  let tail = "";
  for (let index = words.length - 1; index > 0; index--) {
    const next = tail ? `${words[index]} ${tail}` : words[index];
    if (next.length > Math.floor(maxLength / 3)) break;
    tail = next;
  }
  if (!tail) return truncateAtWord(headline, maxLength);
  const head = truncateAtWord(headline, maxLength - tail.length - 1).replace(/\.\.\.$/, "");
  return `${head.trim()}... ${tail}`.length <= maxLength ? `${head.trim()}... ${tail}` : truncateAtWord(headline, maxLength);
}

function titleCandidates(article: Article): string[] {
  const headline = cleanText(article.title);
  const date = dateLabel(article, "short");
  const type = itemTypeLabel(article.item_type);
  const domain = sourceDomain(article.url);
  const candidates = [
    fitTitle(headline, ` | ${article.company}`),
    date ? fitTitle(headline, ` | ${article.company}, ${date}`) : "",
    date ? fitTitle(headline, ` | ${date}`) : "",
    type && date ? fitTitle(headline, ` | ${type}, ${date}`) : "",
    domain && date ? fitTitle(headline, ` | ${domain}, ${date}`) : "",
    middleTruncate(headline, ARTICLE_TITLE_MAX - article.company.length - 3) + ` | ${article.company}`,
    middleTruncate(headline, ARTICLE_TITLE_MAX),
  ];
  return [...new Set(candidates.filter(Boolean))];
}

/** Factual sentences used to bring a short description up to length. Nothing here is a claim about the content. */
function contextSentences(article: Article, sourceUnavailable: boolean): string[] {
  const date = dateLabel(article, "long");
  const type = (itemTypeLabel(article.item_type) ?? "update").toLocaleLowerCase("en-US");
  const domain = sourceDomain(article.url);
  return [
    date ? `${article.company} published this ${type} on ${date}.` : `${article.company} published this ${type}.`,
    sourceUnavailable ? "The publisher's page is no longer available." : `The original is on ${domain || "the publisher's site"}.`,
    "AI News keeps the dated source record.",
    domain ? `Source: ${domain}.` : "",
    date ? `Published ${dateLabel(article, "short")}.` : "",
  ].filter(Boolean);
}

const ENDS_SENTENCE = /(?:[.!?…:;)"'”’]|\p{Extended_Pictographic})$/u;

function joinSentence(text: string, sentence: string): string {
  if (!text) return sentence;
  return ENDS_SENTENCE.test(text) ? `${text} ${sentence}` : `${text}. ${sentence}`;
}

/** Characters as a reader or crawler counts them: an emoji is one, not two UTF-16 units. */
export function characterCount(value: string): number {
  return [...value].length;
}

/** Add whole context sentences until the description reaches the minimum, never past the maximum. */
function withContext(base: string, context: string[]): string {
  let description = truncateAtWord(cleanText(base).replace(/\s*Read the original at \S+\.$/, ""), ARTICLE_DESCRIPTION_MAX);
  for (const sentence of context) {
    if (characterCount(description) >= ARTICLE_DESCRIPTION_MIN) break;
    const joined = joinSentence(description, sentence);
    if (joined.length <= ARTICLE_DESCRIPTION_MAX) description = joined;
  }
  if (description && !ENDS_SENTENCE.test(description) && description.length < ARTICLE_DESCRIPTION_MAX) description += ".";
  return description;
}

function descriptionCandidates(article: Article): string[] {
  const excerpt = articleExcerpt(article);
  const domain = sourceDomain(article.url);
  const unavailable = Boolean(unavailableArticleSource(article.url));
  const context = contextSentences(article, unavailable);
  const base = articleMetaDescription(article, excerpt, domain, unavailable);
  const headline = truncateAtWord(cleanText(article.title).replace(/[.!?]+$/, ""), 70);
  const date = dateLabel(article, "short");
  const candidates = [
    withContext(base, context),
    // Same story text, led by the publisher and date, so repeated publisher excerpts stay apart.
    withContext(`${article.company}, ${date}: ${base}`, context),
    withContext(`${headline}. ${context[0]} ${excerpt}`, context.slice(1)),
    withContext(`${headline}. ${context[0]} ${context[1]}`, context.slice(2)),
  ];
  return [...new Set(candidates.filter(Boolean))];
}

/**
 * Give every page the first candidate that no other page also uses. Pages whose first choice
 * collides move together to their next candidate, so the first page of a group is not
 * privileged over the rest.
 */
function assignUnique(ids: string[], candidatesById: Map<string, string[]>): Map<string, string> {
  const level = new Map(ids.map((id) => [id, 0]));
  const chosen = new Map<string, string>();
  for (let round = 0; round < 8; round++) {
    const byValue = new Map<string, string[]>();
    for (const id of ids) {
      const candidates = candidatesById.get(id)!;
      const value = candidates[Math.min(level.get(id)!, candidates.length - 1)];
      chosen.set(id, value);
      const key = comparisonKey(value);
      byValue.set(key, [...(byValue.get(key) ?? []), id]);
    }
    let moved = false;
    for (const group of byValue.values()) {
      if (group.length < 2) continue;
      for (const id of group) {
        const next = level.get(id)! + 1;
        if (next < candidatesById.get(id)!.length) {
          level.set(id, next);
          moved = true;
        }
      }
    }
    if (!moved) break;
  }
  return chosen;
}

/**
 * Headlines that still collide after every candidate differ somewhere the cut hides. Lead each
 * with the words no other headline in its group has, so the difference survives the 60 characters.
 */
function separateRemainingTitles(ids: string[], titles: Map<string, string>, articles: Map<string, Article>) {
  const groups = new Map<string, string[]>();
  for (const id of ids) {
    const key = comparisonKey(titles.get(id)!);
    groups.set(key, [...(groups.get(key) ?? []), id]);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const words = new Map(group.map((id) => [id, cleanText(articles.get(id)!.title).split(" ")]));
    for (const id of group) {
      const others = new Set(group.filter((other) => other !== id).flatMap((other) => words.get(other)!.map(comparisonKey)));
      const distinct = words.get(id)!.filter((word) => !others.has(comparisonKey(word))).join(" ");
      if (distinct) titles.set(id, truncateAtWord(`${distinct}: ${cleanText(articles.get(id)!.title)}`, ARTICLE_TITLE_MAX));
    }
  }
}

/** Exact matches keep the listing decision even inside a wider SEO headline cluster. */
function duplicateCanonicals(articles: Article[], copies: AnnouncementCopy[]): Map<string, string> {
  const ids = new Set(articles.map(article => article.id));
  const canonicalById = new Map<string, string>();
  const keepers = new Set<string>();
  for (const { id, canonicalId } of copies) {
    if (!ids.has(id) || !ids.has(canonicalId)) continue;
    canonicalById.set(id, canonicalId);
    keepers.add(canonicalId);
  }
  const groups = new Map<string, Article[]>();
  for (const article of articles) {
    if (canonicalById.has(article.id) || keepers.has(article.id)) continue;
    const key = `${article.company}\u0000${comparisonKey(cleanText(article.title))}`;
    groups.set(key, [...(groups.get(key) ?? []), article]);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const ordered = [...group].sort((left, right) => publishedTime(left) - publishedTime(right));
    // Walk in date order; records within the window of the cluster's first record are one story.
    let cluster: Article[] = [];
    const flush = () => {
      if (cluster.length < 2) return;
      const keeper = [...cluster].sort(canonicalPreference)[0];
      for (const article of cluster) if (article.id !== keeper.id) canonicalById.set(article.id, keeper.id);
    };
    for (const article of ordered) {
      if (cluster.length && publishedTime(article) - publishedTime(cluster[0]) > DUPLICATE_STORY_WINDOW_MS) {
        flush();
        cluster = [];
      }
      cluster.push(article);
    }
    flush();
  }
  return canonicalById;
}

const planCache = new WeakMap<Article[], Map<string, ArticlePageSeo>>();

/**
 * Titles, descriptions, canonicals and robots for every page that renders its own article.
 * `articles` is the full set of self-canonical article pages, so uniqueness is site-wide.
 */
export function articlePageSeoPlan(articles: Article[], copies = publishedCopies): Map<string, ArticlePageSeo> {
  const cached = planCache.get(articles);
  if (cached) return cached;
  const unique = [...new Map(articles.map((article) => [article.id, article])).values()].map(withReleaseTag);
  const canonicals = duplicateCanonicals(unique, copies ?? announcementCopies(unique));
  // A duplicate story names its keeper as canonical, so only self-canonical pages compete for
  // unique text. A duplicate takes its own first choice.
  const shown = unique.map((article) => ({ ...article, title: displayHeadline(article) }));
  const titleChoices = new Map(shown.map((article) => [article.id, titleCandidates(article)]));
  const descriptionChoices = new Map(shown.map((article) => [article.id, descriptionCandidates(article)]));
  const selfIds = unique.filter((article) => !canonicals.has(article.id)).map((article) => article.id);
  const titles = assignUnique(selfIds, titleChoices);
  separateRemainingTitles(selfIds, titles, new Map(shown.map((article) => [article.id, article])));
  const descriptions = assignUnique(selfIds, descriptionChoices);
  for (const id of canonicals.keys()) {
    titles.set(id, titleChoices.get(id)![0]);
    descriptions.set(id, descriptionChoices.get(id)![0]);
  }
  const words = new Map(unique.map((article) => [article.id, articleSummaryWords(article)]));
  const plan = new Map<string, ArticlePageSeo>();
  for (const article of unique) {
    const canonicalId = canonicals.get(article.id) ?? article.id;
    const indexable = (words.get(canonicalId) ?? 0) >= ARTICLE_INDEX_MIN_WORDS && !isInternalReleaseBuild(article);
    plan.set(article.id, {
      title: titles.get(article.id)!,
      description: descriptions.get(article.id)!,
      canonicalId,
      indexable,
      robots: indexable ? INDEXABLE_ROBOTS : THIN_ROBOTS,
      summaryWords: words.get(article.id)!,
    });
  }
  planCache.set(articles, plan);
  return plan;
}

/** Whether an article URL belongs in the sitemap: its own canonical and indexable. */
export function articleInSitemap(entry: ArticlePageSeo | undefined, id: string): boolean {
  return Boolean(entry && entry.indexable && entry.canonicalId === id);
}
