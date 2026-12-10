import { isModelRelease } from "./modelReleases.js";
import type { Article } from "../types/article.js";

type RecordEvidence = Pick<Article, "title" | "url" | "summary" | "content" | "published_at" | "item_type">;
type SourceEvidence = { entitySlug?: string; sourceRole?: string; itemType?: string; archiveOnly?: boolean };

const LAUNCH = /^(?:introducing|announcing|launching|releasing|unveiling|meet)\s+(?:the\s+)?/i;
const MODEL_DESCRIPTION = /\b(?:foundation|language|vision|audio|speech|image(?: generation)?|video|multimodal|reasoning|embedding|open[ -]weight) models?\b/i;
const MODEL_MAKERS: Record<string, RegExp> = {
  openai: /^(?:GPT[- ](?:\d|live\b|rosalind\b|oss\b|image\b)|o[134]\b|Sora\b|DALL[·-]E\b)/i,
  anthropic: /^Claude\s+(?:Opus|Sonnet|Haiku|Fable|Mythos|Instant|\d)\b/i,
  "google-deepmind": /^(?:Gemini|Gemma|Veo|Imagen|Lyria)\s*\d/i,
  "meta-ai": /^Llama\s*\d/i,
  "alibaba-qwen": /^Qwen[- ]?\d/i,
  deepseek: /^DeepSeek[- ](?:V\d|R\d)/i,
  "z-ai": /^GLM[- ]\d/i,
  "moonshot-ai": /^Kimi[- ]K\d/i,
  minimax: /^MiniMax[- ]M\d/i,
  "mistral-ai": /^(?:Mistral|Mixtral|Magistral|Codestral|Devstral|Voxtral|Pixtral|Ministral)\b/i,
  cohere: /^(?:Command|Embed|Rerank|Aya)\b/i,
  xai: /^Grok\s*\d/i,
  "amazon-ai": /^(?:Amazon )?Nova\s+(?:\d|Micro|Lite|Pro|Premier|Canvas|Reel|Sonic)/i,
  "black-forest-labs": /^FLUX[ .-]*\d/i,
  ai2: /^(?:Olmo|Molmo|Tulu|Vernier|SPECTER)\b/i,
};

const DEPRECATION = /^(?:\[deprecated\]|retiring\s+(?:the\s+)?(?:[\w.-]*\d|.*\b(?:API|models?|endpoint)\b)|(?:API|model|endpoint) deprecation\b)|\b(?:deprecation of older models|end of support for (?:the )?(?:API|model|endpoint))\b/i;
const SECURITY = /^(?:security advisory\b|(?:fix|patch)(?:es|ed|ing)?\b.*\bCVE-\d{4}-\d+\b|updating (?:our |the )?coordinated vulnerability disclosure policy\b)/i;
const API_CHANGE = /^(?:introducing|announcing|launching|new|updating|upgrading)\b.*\bAPI\b|\bAPI\s+(?:upgrade|updates?|general availability)\b/i;
const BENCHMARK = /^(?:introducing\s+[^:]*\bbenchmark\b|a new benchmark for\b)|:\s+a new benchmark for\b/i;
const ANNOUNCEMENT = /^(?:introducing|announcing|launching|unveiling)\b|\bannounc(?:e|es|ed)\b.*\b(?:partnership|alliance|agreement|collaboration|financial results|public offering)\b/i;
const MODEL_AS_TOOL = /\b(?:API|SDK|CLI|desktop|app|fine-tuning|fine-tuned|integration|workshop|agent platform)\b/i;
const MODEL_ON_PLATFORM = /\b(?:on|in)\s+(?:AWS\b|Amazon Bedrock\b|Microsoft Azure\b|Azure AI\b|GitHub Copilot\b|Gemini Enterprise\b)/i;
const MODEL_COMMENTARY = /\b(?:developer guide|tutorial|system card|launching .{1,40} responsibly)\b/i;

export function classifyRecordType(record: RecordEvidence, source?: SourceEvidence): string {
  if (record.item_type && record.item_type !== "other") return record.item_type;
  const fallback = source?.itemType || "other";
  if (!source || source.archiveOnly || /^(?:harness_release|model_release)$/.test(fallback)) return fallback;

  const title = record.title.replace(/[\u2010-\u2015]/g, "-").replace(/^\*+|\*+$/g, "").trim();
  const path = new URL(record.url).pathname;
  if (source.entitySlug === "hugging-face" && /^\/blog\/(?!huggingface\/)[^/]+\/[^/]/i.test(path)) return fallback;
  if (DEPRECATION.test(title) || (/^\/[^/]*deprecations?\//i.test(path) && source.sourceRole === "changelog")) return "deprecation";
  if (SECURITY.test(title)) return "security";
  if (BENCHMARK.test(title)) return "benchmark";

  const subject = title.replace(LAUNCH, "").split(/:|,|\s+(?:in|on|for|with|using)\s+/i)[0];
  const ownFamily = MODEL_MAKERS[source.entitySlug ?? ""]?.test(subject);
  const declaredModel = LAUNCH.test(title) && MODEL_DESCRIPTION.test(title);
  if ((ownFamily || declaredModel) && !MODEL_AS_TOOL.test(subject) && !MODEL_ON_PLATFORM.test(title)
    && !MODEL_COMMENTARY.test(title) && isModelRelease({ ...record, title })) {
    return "model_release";
  }
  if (API_CHANGE.test(title) && !/\b(?:partnership|tutorial|guide|how to)\b/i.test(title)) return "api_change";
  if (source.sourceRole === "research" || (
    ["anthropic", "minimax", "google-deepmind", "runway"].includes(source.entitySlug ?? "")
      && /^\/(?:news\/)?research\/[^/]+/.test(path)
  )) return "research";
  if (ANNOUNCEMENT.test(title)) return "announcement";
  return fallback;
}
