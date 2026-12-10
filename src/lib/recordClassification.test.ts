import { expect, test } from "bun:test";
import { sources } from "../../config/intelligence-sources.mjs";
import cache from "../../public/data/provider-articles.json";
import legacy from "../data/legacy-article-records.json";
import { classifyRecordType } from "./recordClassification.js";
import { classifyMajorUpdate } from "./majorUpdates.js";

const cases = [
  ["Introducing GPT-4.1 in the API", "openai-news", "model_release"],
  ["Introducing our latest image generation model in the API", "openai-news", "model_release"],
  ["Introducing Claude Fable 5.2 and Claude Mythos 5.2", "anthropic-launch-pages", "model_release"],
  ["Introducing Claude Fable 5.2 on AWS", "aws-machine-learning", "announcement"],
  ["New tools and features in the Responses API", "openai-news", "api_change"],
  ["Retiring GPT-4o, GPT-4.1, GPT-4.1 mini, and OpenAI o4-mini in ChatGPT", "openai-news", "deprecation"],
  ["Updating our coordinated vulnerability disclosure policy timelines", "anthropic-sitemap", "security"],
  ["Claude Fable 5.2 solves two open problems in the physics of black holes", "anthropic-sitemap", "research"],
  ["FACTS Grounding: A new benchmark for evaluating the factuality of large language models", "deepmind-blog", "benchmark"],
  ["Announcing our partnership with the Republic of Korea", "deepmind-blog", "announcement"],
  ["Using quantum to understand the OS of the universe", "ibm-research", "research"],
  ["How enabling two settings tripled our scores on the ARC-AGI-3 benchmark", "openai-news", "other"],
  ["Partnering with Hacktron to find vulnerabilities in OpenAI’s systems", "openai-news", "other"],
  ["Consensus accelerates research with GPT-5 and Responses API", "openai-news", "other"],
  ["Introducing the GPT Store", "openai-news", "announcement"],
  ["Introducing the llama.cpp benchmark dashboard for AMD Ryzen and Radeon", "hugging-face-blog", "other"],
  ["Introducing Reflection Beam: an open-weight model for agentic coding on AWS", "aws-machine-learning", "announcement"],
] as const;

for (const [title, sourceKey, expected] of cases) {
  test(title, () => {
    const source = sources.find((entry) => entry.sourceKey === sourceKey);
    const row = cache.find((entry) => entry.title === title && entry.source_key === sourceKey)
      ?? legacy.find((entry) => entry.title === title && entry.source_url === source?.endpointUrl);
    expect(row).toBeDefined();
    expect(classifyRecordType(row!, source)).toBe(expected);
  });
}

test("the AWS availability notice keeps its Major updates reason", () => {
  const row = cache.find(({ title }) => title === "Introducing Claude Fable 5.2 on AWS")!;
  const source = sources.find(({ sourceKey }) => sourceKey === row.source_key);
  const item_type = classifyRecordType(row, source);
  expect(item_type).toBe("announcement");
  const projected = { ...row, item_type };
  expect(classifyMajorUpdate(projected)).toEqual({
    significance: "major",
    reason: "Named model version from another maker",
  });
});
