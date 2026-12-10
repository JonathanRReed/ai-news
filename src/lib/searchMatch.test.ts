import { describe, expect, test } from "bun:test";
import { publisherCorrection, termPattern, termSource, withinOneEdit } from "./searchMatch.js";
import { fetchIntelligencePage, matchesArticleFilters } from "./intelligenceClient.js";

const article = (title: string) => ({
  id: title, company: "Example Lab", title, url: "https://example.com/a", published_at: "2026-01-01T00:00:00Z",
});
const finds = (q: string, title: string) => matchesArticleFilters(article(title), { company: "All", q });

describe("joined words and numbers", () => {
  test.each([
    ["gpt5", "Introducing GPT-5"],
    ["gpt 5", "Introducing GPT-5"],
    ["claude opus 5.5", "Claude Opus-5.5 is now available"],
    ["grok 4.7", "Introducing Grok4.7"],
    ["gpt-5", "GPT 5 is here"],
    ["GPT-5", "gpt5 system card"],
    ["gpt5", "Introducing GPT‑5"],
    ["llama3", "Llama 3 weights"],
    ["claude code", "Claude Code v2.1.0"],
    ["claudecode", "claudecode"],
    ["o3", "OpenAI o3"],
  ])("%s finds %s", (query, title) => {
    expect(finds(query, title)).toBe(true);
  });

  test.each([
    ["o3", "Grew to 3 million users"],
    ["gpt 5", "Expanding AI access for California’s public servants with ChatGPT and 50%"],
    ["claude opus 5.5", "Introducing Claude Opus 5 with 50% more coverage"],
    ["grok 4.7", "Grok 4.6 gives 7 tips"],
    ["gpt5", "A new GPT. 5 things to know"],
    ["gpt5", "GPT-4 turns 5"],
    ["rag", "For agents"],
    ["e-mail", "The mailroom"],
  ])("%s does not find %s", (query, title) => {
    expect(finds(query, title)).toBe(false);
  });

  test("a plain word keeps the plain substring match", () => {
    expect(termPattern("claude")).toBeNull();
    expect(termSource("c++")).toBe("c\\+\\+");
  });

  test("the live query uses the same pattern as the browser", async () => {
    let requested = "";
    await fetchIntelligencePage({ company: "All", q: "gpt 5 grok 4.7 pricing" }, null, {
      supabaseUrl: "https://project.supabase.co",
      anonKey: "public-key",
      staticArticles: [],
      fetchImpl: async (url) => { requested = String(url); return Response.json([]); },
    });
    const filter = new URL(requested).searchParams.get("and")!;
    expect(filter).toContain(`title.imatch."${termPattern("gpt5")}"`);
    expect(filter).toContain(`title.imatch."${termPattern("grok4.7")}"`);
    expect(filter).toContain("title.ilike.*pricing*");
    expect(new URL(requested).searchParams.get("order")).toBe("published_at.desc,id.desc");
  });
});

describe("publisher names with one typo", () => {
  test("counts insertions, deletions, substitutions and swaps", () => {
    for (const typo of ["anthropc", "anthropicc", "anthrapic", "anthorpic"]) {
      expect(withinOneEdit(typo, "anthropic")).toBe(true);
    }
    expect(withinOneEdit("anthrpc", "anthropic")).toBe(false);
  });

  test("reads a near miss as the publisher and keeps the other words", () => {
    expect(publisherCorrection("anthropc")).toEqual({ publisher: "Anthropic", q: "" });
    expect(publisherCorrection("opne ai")).toEqual({ publisher: "OpenAI", q: "" });
    expect(publisherCorrection("huggingface")).toEqual({ publisher: "Hugging Face", q: "" });
    expect(publisherCorrection("zai")).toEqual({ publisher: "Z.AI", q: "" });
    expect(publisherCorrection("mistrl pricing")).toEqual({ publisher: "Mistral AI", q: "pricing" });
  });

  test("short or distant words are left alone", () => {
    expect(publisherCorrection("zad")).toBeNull();
    expect(publisherCorrection("zzqx nosuchrecord")).toBeNull();
    expect(publisherCorrection("pricing")).toBeNull();
    expect(publisherCorrection("")).toBeNull();
  });
});
