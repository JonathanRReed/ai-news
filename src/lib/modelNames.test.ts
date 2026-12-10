import { describe, expect, test } from "bun:test";
import { launchHeadline, modelNames, normalizeHeadline } from "./modelNames.js";

// Headlines copied from public/data/provider-articles.json unless marked otherwise.
const names = (title: string) => modelNames(normalizeHeadline(title)).map((model) => model.name);
const keys = (title: string) => modelNames(normalizeHeadline(title)).map((model) => model.key);
const launched = (title: string, publisher: string) => launchHeadline(normalizeHeadline(title), publisher).names.map((model) => model.name);

describe("model names in headlines", () => {
  test.each([
    ["Grok 4.7 is now available on Amazon Bedrock", ["Grok 4.7"]],
    ["Build long-horizon agents with Grok 4.7 on Amazon Bedrock", ["Grok 4.7"]],
    ["xAI’s Grok 4.6 is now available in Amazon Bedrock", ["Grok 4.6"]],
    ["GLM-5.4 Is Live in AutoClaw: Z.ai", ["GLM-5.4"]],
    ["Claude Opus 5.5 is now available on AWS", ["Claude Opus 5.5"]],
    ["Safety overview: GPT-6 Astra", ["GPT-6 Astra"]],
    ["GPT‑6 Cyber: Advancing the frontier of aligned cybersecurity agents", ["GPT-6 Cyber"]],
    ["GPT-5.5 System Card", ["GPT-5.5"]],
    ["GPT-6 Use Cases for Startups", ["GPT-6"]],
    ["Mistral Large 4 (Le Chonk) is now open weight", ["Mistral Large 4"]],
    ["ERNIE 4.5 Open-source", ["ERNIE 4.5"]],
    ["DeepSeek V4 Preview Release", ["DeepSeek V4"]],
    ["The 4 Things Qwen-3’s Chat Template Teaches Us", ["Qwen-3"]],
    ["FLUX.2 [klein]: Towards Interactive Visual Intelligence", ["FLUX.2 [klein]"]],
    ["Introducing the Gemini 2.5 Computer Use model", ["Gemini 2.5 Computer Use"]],
    ["Cohere Releases Command A+ for Sovereign AI", ["Command A+"]],
  ])("reads the whole name in %p", (title, expected) => {
    expect(names(title)).toEqual(expected);
  });

  test("treats spaces and hyphens alike", () => {
    expect(keys("GLM 5.4 is now available on Mistral Cloud")).toEqual(keys("Meet GLM-5.4 in AutoClaw."));
    expect(keys("Welcome FLUX.3 Image Klein in Diffusers")).toEqual(keys("FLUX 3 Image Klein: open weights, 5.6B parameters"));
    expect(keys("Creating agent and human collaboration with GPT 4o")).toEqual(["gpt 4o"]);
  });

  // Each pair is a shorter name and a headline that must not count as naming it.
  test.each([
    ["Grok 4", "Introducing Grok 4.7"],
    ["Grok 4.1", "Grok 4.1 Fast and Agent Tools API"],
    ["Gemini 4", "Introducing Gemini 4 Live & Gemini 4 Live Translate"],
    ["Gemini 4 Live", "Gemini 4 Live Translate"],
    ["Claude Opus 5", "Introducing Claude Opus 5.5"],
    ["GPT-6", "Safety overview: GPT-6 Astra"],
    ["GPT-5", "Introducing GPT-5.1 for developers"],
    ["GPT-5.3-Codex", "Introducing GPT-5.3-Codex-Spark"],
    ["GPT-5.5", "GPT-5.5 Instant: smarter, clearer, and more personalized"],
    ["GLM-5.3", "GLM-5.3-Flash: More Intelligence with Less Compute"],
    ["GLM-5.3", "GLM-5.3-flashX-Legal Is Now Available in AutoClaw"],
    ["Gemma 4", "Introducing Gemma 4 12B: a unified, encoder-free multimodal model"],
    ["Gemma 2", "Introducing MedGemma 2: Our most capable open model for health AI developers"],
    ["Command A", "Cohere Releases Command A+ for Sovereign AI"],
    ["Qwen3", "Qwen3.8-Max: A New Bar for Coding and Cowork"],
    ["Qwen3", "Qwen3-Coder: Agentic Coding in the World"],
    ["DeepSeek V3.2", "Introducing DeepSeek-V3.2-Exp"],
    // Not in the cache: a hyphenated suffix belongs to the name.
    ["GPT-4", "Matching GPT-4-level quality on a laptop"],
  ])("does not read %s in %p", (shorter, title) => {
    expect(keys(title)).not.toContain(keys(shorter)[0]);
  });

  test("ignores family words without a version, and words that only contain a family word", () => {
    expect(names("Introducing ChatGPT Images 2.5")).toEqual([]);
    expect(names("Sora is here")).toEqual([]);
    expect(names("Introducing Muse Spark Open, The Most Capable US Open‑Weight Model to Date")).toEqual([]);
    expect(names("Automate replenishment with MMF, Databricks Genie, and Amazon Quick")).toEqual([]);
    expect(names("Introducing Grok Bot 1.0")).toEqual([]);
  });

  test.each([
    ["Introducing GPT-6 Sol and Luna", ["GPT-6 Sol", "GPT-6 Luna"]],
    ["Introducing GPT-6.2 Astra and Sol", ["GPT-6.2 Astra", "GPT-6.2 Sol"]],
    ["Introducing GPT-5.4 mini and nano", ["GPT-5.4 mini", "GPT-5.4 nano"]],
    ["OpenAI GPT-5.6 Sol, Terra, and Luna are now generally available on Amazon Bedrock", ["GPT-5.6 Sol", "GPT-5.6 Terra", "GPT-5.6 Luna"]],
    ["Introducing Gemini 3.8 Live and 3.8 Live Extended Thinking", ["Gemini 3.8 Live", "Gemini 3.8 Live Extended Thinking"]],
    ["Introducing Gemini 3.6 Flash, 3.5 Flash-Lite, and 3.5 Flash Cyber", ["Gemini 3.6 Flash", "Gemini 3.5 Flash-Lite", "Gemini 3.5 Flash Cyber"]],
    ["Introducing Claude Fable 5.2 and Claude Mythos 5.2", ["Claude Fable 5.2", "Claude Mythos 5.2"]],
    ["Introducing OpenAI o3 and o4-mini", ["o3", "o4-mini"]],
    ["Retiring GPT-4o, GPT-4.1, GPT-4.1 mini, and OpenAI o4-mini in ChatGPT", ["GPT-4o", "GPT-4.1", "GPT-4.1 mini", "o4-mini"]],
  ])("reads each name in a list: %p", (title, expected) => {
    expect(names(title)).toEqual(expected);
  });

  test("does not borrow a name across an unrelated list", () => {
    expect(names("GPT-6 and Intelligent UI for everyone")).toEqual(["GPT-6"]);
    expect(names("GPT-5.6 Sol, 2x faster")).toEqual(["GPT-5.6 Sol"]);
  });
});

describe("launch headlines", () => {
  test.each([
    ["Introducing Grok 4.7", "xAI", ["Grok 4.7"]],
    ["Meet GLM-5.4 in AutoClaw.", "Z.AI", ["GLM-5.4"]],
    ["Introducing Claude Sonnet 5.5", "Anthropic", ["Claude Sonnet 5.5"]],
    ["Claude Fable 5 and Claude Mythos 5", "Anthropic", ["Claude Fable 5", "Claude Mythos 5"]],
    ["Introducing Muse Code and Muse Spark 1.2", "Meta AI", ["Muse Spark 1.2"]],
    ["Introducing OpenAI o1", "OpenAI", ["o1"]],
    ["Previewing GPT-5.6 Sol: a next-generation model", "OpenAI", ["GPT-5.6 Sol"]],
    ["GLM-5", "Z.AI", ["GLM-5"]],
    ["Gemini 2.5 Pro Preview", "Google DeepMind", ["Gemini 2.5 Pro"]],
    ["Gemini 2.5 Pro Preview: improved coding", "Google DeepMind", ["Gemini 2.5 Pro"]],
  ])("%p launches the names it opens with", (title, publisher, expected) => {
    expect(launched(title, publisher)).toEqual(expected);
  });

  test.each([
    ["Introducing computer use in Gemini 3.5 Flash", "Google DeepMind"],
    ["Grok 4.6 on Amazon Bedrock", "xAI"],
    ["GPT-5.5 System Card", "OpenAI"],
    ["GPT-5.2 derives a new result in theoretical physics", "OpenAI"],
    ["Cyber evaluations of Claude 4", "Anthropic"],
    ["Previewing Ultrafast mode: GPT-5.6 Sol at up to 14X the speed", "OpenAI"],
  ])("%p launches nothing", (title, publisher) => {
    expect(launched(title, publisher)).toEqual([]);
  });
});
