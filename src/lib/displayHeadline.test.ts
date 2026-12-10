import { expect, test } from "bun:test";
import { displayHeadline } from "./displayHeadline.js";

const shown = (company: string, title: string) => displayHeadline({ company, title });

test("drops the site name a publisher appends to its own titles", () => {
  const cases: Array<[string, string, string]> = [
    ["Cohere", "Crunchbase in North | Cohere", "Crunchbase in North"],
    ["Cohere", "Introducing Command A: Max performance, minimal compute | Cohere Blog", "Introducing Command A: Max performance, minimal compute"],
    ["Mistral AI", "GLM 5.4 is now available on Mistral Cloud | Mistral", "GLM 5.4 is now available on Mistral Cloud"],
    ["Mistral AI", "Mistral AI partners with NVIDIA | Mistral AI", "Mistral AI partners with NVIDIA"],
    ["AI21 Labs", "Introducing Teel - Turbo-Efficient Execution Library | AI21", "Introducing Teel - Turbo-Efficient Execution Library"],
    ["MiniMax", "MiniMax M4: The Intelligence Frontier - MiniMax Research", "MiniMax M4: The Intelligence Frontier"],
    ["MiniMax", "Dare to Dream, Build in the Open - MiniMax News", "Dare to Dream, Build in the Open"],
    ["Z.AI", "Meet GLM-5.4 in AutoClaw: Z.ai", "Meet GLM-5.4 in AutoClaw"],
    ["Z.AI", "New Released - Overview - Z.AI DEVELOPER DOCUMENT", "New Released - Overview"],
    ["Stability AI", "Creative production platform for brands — Stability AI", "Creative production platform for brands"],
  ];
  for (const [company, title, expected] of cases) expect(shown(company, title)).toBe(expected);
});

test("keeps headline text that only mentions the publisher", () => {
  const kept: Array<[string, string]> = [
    ["OpenAI", "Research acceleration: The view inside OpenAI"],
    ["OpenAI", "Addendum to o3 and o4-mini system card: Codex"],
    ["OpenAI", "Introducing Aardvark: OpenAI’s agentic security researcher"],
    ["Anthropic", "Education Report: How educators use Claude"],
    ["Hugging Face", "Llama 2 is here - get it on Hugging Face"],
    ["Cohere", "A new office for Cohere"],
    ["Cohere", "Partner story: Cohere News"],
    // Another company's name is part of the headline, not this publisher's site name.
    ["Hugging Face", "Now serving | Cohere"],
    ["Cohere", "| Cohere"],
  ];
  for (const [company, title] of kept) expect(shown(company, title)).toBe(title);
});

test("works for a publisher the catalog adds later", () => {
  expect(shown("Example AI", "A new model | Example")).toBe("A new model");
  expect(shown("Example Labs", "A new model - Example Labs Blog")).toBe("A new model");
});
