import providerArticles from "../../public/data/provider-articles.json";
import legacyArticles from "../data/legacy-article-records.json";
import { selfArticlePages } from "./articlePages.js";
import { modelIndex, type ModelIndex } from "./modelPages.js";
import type { Article } from "../types/article.js";

/** The model index for the checked-in cache. Cached, so a build computes it once. */
export function siteModelIndex(): ModelIndex {
  return modelIndex(selfArticlePages(providerArticles as Article[], legacyArticles as Article[]));
}
