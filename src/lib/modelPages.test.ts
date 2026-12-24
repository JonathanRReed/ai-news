import { describe, expect, test } from "bun:test";
import providerArticles from "../../public/data/provider-articles.json";
import publishedSlugs from "../data/published-model-slugs.json";
import { admittedArticles } from "./articleAdmission.js";
import { entityForArticle } from "./intelligenceCatalog.js";
import { isModelPageIndexable, modelIndex, modelPagesNamedIn, modelSlug, modelVersions } from "./modelPages.js";
import { siteModelIndex } from "./siteModels.js";
import type { Article } from "../types/article.js";

const cache = admittedArticles(providerArticles as Article[]);
const record = (company: string, title: string) => {
  const found = cache.find((article) => article.company === company && article.title === title);
  if (!found) throw new Error(`The cache no longer has "${title}" from ${company}`);
  return found;
};
const grokLaunch = record("xAI", "Introducing Grok 4.7");
const grokOnBedrock = record("Amazon AI", "Grok 4.7 is now available on Amazon Bedrock");

describe("model pages", () => {
  test("a maker launch opens a page and later headlines join it, oldest first", () => {
    const [page, ...rest] = modelIndex([grokOnBedrock, grokLaunch]).pages;
    expect(rest).toEqual([]);
    expect(page.slug).toBe("xai-grok-4-7");
    expect(page.launch).toBe(grokLaunch);
    expect(page.records).toEqual([grokOnBedrock]);
    expect(isModelPageIndexable(page)).toBe(true);
  });

  test("another publisher's launch notice opens no page", () => {
    expect(modelIndex([grokOnBedrock]).pages).toEqual([]);
    expect(modelIndex([record("Amazon AI", "Introducing Kimi K3 on Amazon Bedrock")]).pages).toEqual([]);
  });

  test("a page with only its launch is not indexed", () => {
    expect(isModelPageIndexable(modelIndex([grokLaunch]).pages[0])).toBe(false);
  });

  test("pre-release builds stay out of model pages", () => {
    const prerelease: Article = {
      ...grokOnBedrock,
      id: "ollama-rc",
      company: "Ollama",
      title: "v0.40.23-rc3: mlx: add Grok 4.7 support (#20439)",
      url: "https://github.com/ollama/ollama/releases/tag/v0.40.23-rc3",
      source_url: "https://github.com/ollama/ollama/releases.atom",
      source_key: "ollama-releases",
    };
    expect(modelIndex([grokLaunch, prerelease]).pages[0].records).toEqual([]);
  });

  test("slugs do not move when records arrive", () => {
    const before = modelIndex([grokLaunch]).pages.map((page) => page.slug);
    const after = modelIndex([...cache]).pages.map((page) => page.slug);
    expect(after).toEqual(expect.arrayContaining(before));
  });

  test("slugs keep different names apart", () => {
    expect(modelSlug("liquid-ai", "lfm 2 2.6b")).toBe("liquid-ai-lfm-2-2p6b");
    expect(modelSlug("liquid-ai", "lfm 2.2 6b")).toBe("liquid-ai-lfm-2-2-6b");
    expect(modelSlug("cohere", "command a+")).toBe("cohere-command-a-plus");
    expect(modelSlug("minimax", "minimax m4")).toBe("minimax-m4");
    expect(modelSlug("openai", "dall·e 3")).toBe("openai-dall-e-3");
  });
});

describe("model pages for the checked-in cache", () => {
  const index = siteModelIndex();

  test("every slug is unique and safe in a URL", () => {
    const slugs = index.pages.map((page) => page.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(slugs.filter((slug) => !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))).toEqual([]);
  });

  // Published routes are permanent. If a rule or data change drops one of these, keep the
  // page building instead of editing the list.
  test("every published model URL still builds", () => {
    const slugs = new Set(index.pages.map((page) => page.slug));
    expect((publishedSlugs as string[]).filter((slug) => !slugs.has(slug))).toEqual([]);
  });

  test("every launch record comes from the model's maker", () => {
    expect(index.pages.filter((page) => entityForArticle(page.launch)?.slug !== page.maker.slug)).toEqual([]);
  });

  test("records name the model exactly, across publishers and spellings", () => {
    const titles = (slug: string) => index.pages.find((page) => page.slug === slug)!.records.map((article) => article.title);
    expect(titles("z-ai-glm-5-4")).toContain("GLM 5.4 is now available on Mistral Cloud | Mistral");
    expect(titles("z-ai-glm-5-3")).toContain("Introducing GLM 5.3 on Amazon Bedrock");
    expect(titles("z-ai-glm-5-3")).toContain("When One GPU Isn’t Enough: Serving GLM-5.3 Across Two NVIDIA DGX Stations with vLLM");
    expect(titles("z-ai-glm-5-3").filter((title) => /flash/i.test(title))).toEqual([]);
    expect(titles("openai-gpt-6").filter((title) => /GPT.6(?:\.\d| (?:Astra|Sol|Luna|Cyber))/.test(title))).toEqual([]);
    expect(titles("openai-gpt-4o")).toContain("Retiring GPT-4o, GPT-4.1, GPT-4.1 mini, and OpenAI o4-mini in ChatGPT");
  });

  test("an article links to each model its headline names", () => {
    expect(modelPagesNamedIn(index, grokOnBedrock).map((page) => page.slug)).toEqual(["xai-grok-4-7"]);
  });

  test("versions share a name apart from the number, oldest launch first", () => {
    const opus = index.pages.find((page) => page.slug === "anthropic-claude-opus-5-5")!;
    const versions = modelVersions(index, opus).map((page) => page.name);
    expect(versions).toContain("Claude Opus 4.5");
    expect(versions.indexOf("Claude Opus 4.5")).toBeLessThan(versions.indexOf("Claude Opus 5.5"));
    expect(versions.filter((name) => !name.startsWith("Claude Opus "))).toEqual([]);
  });
});

test("a maker’s Preview headline launches its model", () => {
  const page = siteModelIndex().pages.find(({ slug }) => slug === "google-deepmind-gemini-2-5-pro");
  expect(page?.launch.title).toContain("Gemini 2.5 Pro Preview: even better coding performance");
});
