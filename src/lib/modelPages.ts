import { editionArticles } from "./edition.js";
import type { Article } from "../types/article.js";
import { isInternalReleaseBuild } from "./articleAdmission.js";
import { articlePageSeoPlan } from "./articlePageSeo.js";
import { displayHeadline } from "./displayHeadline.js";
import { entityForArticle, getEntity, type IntelligenceEntity } from "./intelligenceCatalog.js";
import { launchHeadline, modelNames, normalizeHeadline, type ModelName } from "./modelNames.js";
import { isModelRelease } from "./modelReleases.js";
import { recordKind } from "./releaseKind.js";

export interface ModelPage {
  slug: string;
  name: string;
  line: string;
  maker: IntelligenceEntity;
  /** The maker's earliest launch record for this exact name. */
  launch: Article;
  /** Every other record whose headline names the model, oldest first. */
  records: Article[];
}

export interface ModelIndex {
  /** Newest launch first. */
  pages: ModelPage[];
  byKey: Map<string, ModelPage>;
}

/**
 * Built from the maker and the name only, so no new or removed record can change it. Dots in
 * the version become hyphens; a dot inside a later word ("2.6B") becomes "p", which keeps
 * "LFM2-2.6B" and "LFM2.2-6B" apart.
 */
export function modelSlug(maker: string, key: string): string {
  let versionSeen = false;
  const name = key.split(" ").map((word) => {
    const isVersion = !versionSeen && /\d/.test(word);
    versionSeen ||= isVersion;
    return word.replace(/\./g, isVersion ? "-" : "p").replace(/\+/g, "-plus").replace(/·/g, "-");
  }).join("-");
  return name.startsWith(`${maker}-`) ? name : `${maker}-${name}`;
}

export function modelPagePath(page: Pick<ModelPage, "slug">): string {
  return `/models/${page.slug}/`;
}

/** The launch alone is already an article page, so only pages that add to it are indexed. */
export function isModelPageIndexable(page: ModelPage): boolean {
  return page.records.length > 0;
}

const headlineOf = (article: Article) => normalizeHeadline(displayHeadline(article));

function launchedNames(article: Article): ModelName[] {
  const maker = entityForArticle(article)?.slug;
  const { names, declared } = launchHeadline(headlineOf(article), article.company);
  const own = names.filter((name) => name.maker === maker);
  // A headline that only opens with the name must also pass the release rule /models/ uses.
  return own.length && (declared || article.item_type === "model_release" || isModelRelease(article)) ? own : [];
}

const time = (article: Article) => Date.parse(article.published_at) || 0;
const oldestFirst = (a: Article, b: Article) => time(a) - time(b) || a.id.localeCompare(b.id);

export function latestModelRecord({ launch, records }: ModelPage): Article {
  return [launch, ...records].sort(oldestFirst).at(-1)!;
}

const cache = new WeakMap<Article[], ModelIndex>();

/** `articles` is every record with its own article page (see selfArticlePages). */
export function modelIndex(articles: Article[]): ModelIndex {
  const cached = cache.get(articles);
  if (cached) return cached;
  const seo = articlePageSeoPlan(articles);
  // One story published at two URLs is listed once, under the record its article page names.
  // Pre-release and per-package builds stay in the news feed, out of model pages.
  const records = editionArticles(articles)
    .filter((article) => seo.get(article.id)?.canonicalId === article.id
      && !isInternalReleaseBuild(article)
      && recordKind(article) !== "build")
    .sort(oldestFirst);

  const byKey = new Map<string, ModelPage>();
  for (const article of records) {
    for (const { maker, key, name, line } of launchedNames(article)) {
      if (byKey.has(key)) continue;
      byKey.set(key, { slug: modelSlug(maker, key), name, line, maker: getEntity(maker)!, launch: article, records: [] });
    }
  }
  for (const article of records) {
    for (const key of new Set(modelNames(headlineOf(article)).map((name) => name.key))) {
      const page = byKey.get(key);
      if (page && page.launch !== article) page.records.push(article);
    }
  }

  const index = { pages: [...byKey.values()].sort((a, b) => oldestFirst(b.launch, a.launch)), byKey };
  cache.set(articles, index);
  return index;
}

/** Model pages for the names in one record's headline. */
export function modelPagesNamedIn(index: ModelIndex, article: Article): ModelPage[] {
  const pages = modelNames(headlineOf(article)).flatMap((name) => index.byKey.get(name.key) ?? []);
  return [...new Set(pages)];
}

/** Pages whose names differ from this one only by version, oldest launch first. */
export function modelVersions(index: ModelIndex, page: ModelPage): ModelPage[] {
  return index.pages.filter((other) => other.line === page.line && other.maker.slug === page.maker.slug).reverse();
}
