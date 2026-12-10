import verifiedDuplicates from "../data/duplicate-article-routes.json";
import { articlePath } from "./articleRoutes.js";

export const duplicateArticleTargets = new Map(verifiedDuplicates.map(({ id, canonicalId }) => [id, canonicalId]));
export const duplicateArticleIdsByTarget = new Map<string, string[]>();
for (const [id, target] of duplicateArticleTargets) {
  const ids = duplicateArticleIdsByTarget.get(target) ?? [];
  ids.push(id);
  duplicateArticleIdsByTarget.set(target, ids);
}

export function permanentRedirectRules(from: string, to: string): string {
  return `${from} ${to} 301\n${from.slice(0, -1)} ${to} 301\n`;
}

export function duplicateArticleRedirectRules(): string {
  return [...duplicateArticleTargets].map(([id, target]) => (
    permanentRedirectRules(articlePath(id), articlePath(target))
  )).join("");
}
