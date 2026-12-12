import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { articleMetaDescription } from "./articleSeo.ts";

const missingSources = [
  "https://github.com/NousResearch/hermes-agent/releases/tag/rc.ab-b-v0",
  "https://huggingface.co/blog/nvidia/model-evaluation-skill",
  "https://huggingface.co/blog/build-small-hackathon/sponsors-vouchers",
];

test("unavailable sources do not invite readers to a removed original", () => {
  const description = articleMetaDescription({ title: "Recorded publisher title" }, "", "huggingface.co", true);
  assert.equal(description, "Recorded publisher title. Source unavailable.");
  assert.doesNotMatch(description, /Read the original/);
});

test("article pages and cards suppress confirmed unavailable source links", () => {
  for (const path of ["../pages/article/[id].astro", "../components/ArticleListIsland.tsx"]) {
    const source = readFileSync(new URL(path, import.meta.url), "utf8");
    assert.match(source, /unavailableArticleSource/);
    assert.match(source, /Source unavailable/);
    assert.match(source, path.endsWith(".astro")
      ? /originalUrl && !sourceUnavailable/
      : /safeUrl = sourceUnavailable \? "" : getSafeArticleUrl/);
  }
});

test("only verified missing URLs are recorded with their check dates", async () => {
  const { unavailableArticleSource } = await import("./articleSourceAvailability.mjs");
  for (const url of missingSources) {
    assert.equal(unavailableArticleSource(url + "/#comments")?.url, url);
  }
  for (const url of [
    "https://github.com/NousResearch/hermes-agent/releases/tag/v1.0.2",
    "https://huggingface.co/blog/other-live-post",
    "https://github.com/NVIDIA-NeMo/Evaluator",
    "https://huggingface.co/blog/nvidia/model-evaluation-skill-extra",
    "https://other.example/blog/nvidia/model-evaluation-skill",
    "https://cohere.com/blog/embed-5",
    "https://cohere.com/blog/ai-in-oil-and-gas-extra",
    "https://other.example/blog/ai-in-oil-and-gas",
    "javascript:alert(1)",
    "",
  ]) assert.equal(unavailableArticleSource(url), null);
});

test("percent-encoded release tag URLs match their recorded unavailable source", async () => {
  const { unavailableArticleSource } = await import("./articleSourceAvailability.mjs");
  const expected = "https://github.com/MoonshotAI/kimi-code/releases/tag/@moonshot-ai/kimi-code@0.0.0-dev.2";
  assert.equal(
    unavailableArticleSource("https://github.com/MoonshotAI/kimi-code/releases/tag/%40moonshot-ai%2Fkimi-code%400.0.0-dev.2")?.url,
    expected,
  );
  assert.equal(
    unavailableArticleSource("https://github.com/MoonshotAI/kimi-code/releases/tag/%40moonshot-ai%2fkimi-code%400.0.0-dev.2/#assets")?.url,
    expected,
  );
  assert.equal(
    unavailableArticleSource("https://github.com/MoonshotAI/kimi-code/releases/tag/%40moonshot-ai%2Fkimi-code%402.4.0"),
    null,
  );
  assert.equal(
    unavailableArticleSource("https://github.com/MoonshotAI/kimi-code/releases/tag/%ZZinvalid"),
    null,
  );
});

test("available-source metadata and real publisher excerpts remain unchanged", () => {
  assert.equal(
    articleMetaDescription({ title: "Recorded publisher title" }, "", "huggingface.co"),
    "Recorded publisher title. Read the original at huggingface.co.",
  );
  assert.equal(
    articleMetaDescription({ title: "Recorded publisher title" }, "A preserved publisher excerpt.", "huggingface.co", true),
    articleMetaDescription({ title: "Recorded publisher title" }, "A preserved publisher excerpt.", "huggingface.co"),
  );
});
