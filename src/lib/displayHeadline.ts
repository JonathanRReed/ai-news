import type { Article } from "../types/article.js";

// Some publishers append their own name to every page title ("... | Cohere",
// "... - MiniMax Research"). Pages print the publisher beside the title already, so the
// suffix is dropped for display. Stored records keep the publisher's title.
const SECTIONS = ["", " blog", " news", " research", " developer document"];
const DASH_OR_PIPE = /(?:\s+[-–—]\s+|\s*[|｜]\s*)$/;
// A colon usually joins two halves of a headline, so it only separates a bare brand name.
const COLON = /:\s+$/;

export function displayHeadline({ title, company }: Pick<Article, "title" | "company">): string {
  const trimmed = title.trimEnd();
  const lower = trimmed.toLowerCase();
  const name = company.trim().toLowerCase();
  // "Mistral AI" signs as "Mistral" and "AI21 Labs" as "AI21".
  for (const brand of [name, name.replace(/ (?:ai|labs)$/, "")]) {
    for (const section of SECTIONS) {
      const suffix = brand + section;
      if (!brand || !lower.endsWith(suffix)) continue;
      const before = trimmed.slice(0, -suffix.length);
      const separator = before.match(DASH_OR_PIPE) ?? (section ? null : before.match(COLON));
      const kept = separator ? before.slice(0, -separator[0].length).trimEnd() : "";
      if (kept) return kept;
    }
  }
  return title;
}
