export const publisherSectionIndexes = new Set([
  "https://mistral.ai/news/",
  "https://runway.com/research/publications",
  "https://runway.com/research/rna-sessions",
  "https://www.ai21.com/blog/",
]);

export function isPublisherSectionIndex(url) {
  return publisherSectionIndexes.has(url);
}
