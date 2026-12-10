// Reads the maker's family, version and variants from headlines. Names are compared whole,
// so "Grok 4" differs from "Grok 4.7", and "Gemini 4" differs from "Gemini 4 Live".
// Names without a version number are not read at all.

export interface ModelName {
  /** Entity slug of the company that makes the family. */
  maker: string;
  /** Identity: lower case, spaces and hyphens equivalent. */
  key: string;
  /** The name as the headline writes it. */
  name: string;
  /** The name without its version, shared by earlier and later versions of one model. */
  line: string;
  start: number;
  end: number;
}

interface Family {
  maker: string;
  root: string;
  version?: RegExp;
  /** When set, the only words allowed between the family word and the version. */
  lineWords?: RegExp;
}

const VERSION = /^[VKMRH]?\d{1,3}(?:\.\d+)*(?:[a-z]|B)?$/;

const families = (maker: string, ...roots: string[]): Family[] => roots.map((root) => ({ maker, root }));

const FAMILIES: Family[] = [
  ...families("openai", "GPT", "Sora", "DALL·E"),
  { maker: "openai", root: "o", version: /^[1-9]$/ },
  { maker: "anthropic", root: "Claude", lineWords: /^(?:Opus|Sonnet|Haiku|Fable|Mythos|Instant)$/ },
  ...families("google-deepmind", "Gemini", "Gemma", "Veo", "Imagen", "Lyria", "Genie"),
  ...families("meta-ai", "Llama", "Muse"),
  ...families("xai", "Grok"),
  ...families("mistral-ai", "Mistral", "Mixtral", "Ministral", "Magistral", "Codestral", "Devstral", "Voxtral", "Pixtral", "Leanstral"),
  ...families("z-ai", "GLM"),
  ...families("moonshot-ai", "Kimi"),
  ...families("minimax", "MiniMax"),
  ...families("alibaba-qwen", "Qwen"),
  ...families("deepseek", "DeepSeek"),
  { maker: "cohere", root: "Command", version: /^(?:\d{1,3}(?:\.\d+)*|[AR](?:\d+B)?\+?)$/ },
  ...families("cohere", "Embed", "Rerank", "Cohere Transcribe"),
  ...families("ai2", "Olmo", "Molmo"),
  ...families("black-forest-labs", "FLUX"),
  ...families("baidu-ernie", "ERNIE"),
  ...families("ai21-labs", "Jamba"),
  ...families("nvidia-ai", "Nemotron"),
  ...families("ibm-research", "Granite"),
  ...families("stability-ai", "Stable Audio", "Stable Diffusion"),
  ...families("liquid-ai", "LFM"),
  ...families("cognition", "SWE"),
  ...families("thinking-machines", "Inkling"),
];

const familyByRoot = new Map(FAMILIES.map((family) => [family.root, family]));
// A family word cannot be the tail of another word: "MedGemma" and "ChatGPT" are not read.
const ROOT = new RegExp(
  `(?<![\\p{L}\\p{N}_.-])(?:${[...familyByRoot.keys()].sort((a, b) => b.length - a.length).join("|")})(?![\\p{Ll}])`,
  "gu",
);

const TOKEN = /^(\[[A-Za-z]+\]|[\p{L}\p{N}]+(?:\.\d+[A-Za-z]*)*\+?)/u;
// Words that end a name even when a title-case headline capitalises them. "Preview" is a
// stage of a release, not part of the model's name.
const STOP = /^(?:is|are|now|in|on|for|with|and|or|to|at|from|by|of|as|the|a|an|vs|x|preview|release|released|system|model|models|series|family|technical|brings|delivers|powers)$/i;
const OPEN_RELEASE = /^open[ -]?(?:source|weight)/i;
// Official variants also appear separated by spaces, including multiword names.
const VARIANT = /^(?:arabic|argon|astra|audio|carbon|codex|cyber|dev|embedding|fast|flash|hydrogen|image|instant|klein|kontext|krea|large|lite|live|luna|max|mini|nano|neon|omni|plus|pro|realtime|small|sol|speech|super|terra|text|thinking|transcribe|translate|tts|turbo|ultra|video|vision|voice)$/i;
const COORDINATED_VARIANT = /^(?:Sol|Luna|Astra|Terra|mini|nano)$/;
const COORDINATOR = /^(?:\s*,\s*(?:and\s+|&\s*)?|\s+and\s+|\s*&\s*)/;
// "Grok Bot 1.0" and the like are apps that carry a family's name, not models.
const APP_WORD = /^(?:Bot|App|Studio|CLI|Desktop)$/;

interface Token {
  text: string;
  separator: string;
  end: number;
}

function tokenAt(text: string, position: number, first: boolean): Token | null {
  // The version may be joined to the family word by a dot or nothing ("FLUX.2", "Qwen4").
  const separator = (first ? /^[ .-]?/ : /^[ -]?/).exec(text.slice(position))![0];
  const match = TOKEN.exec(text.slice(position + separator.length));
  if (!match || (!first && !separator)) return null;
  return { text: match[1], separator, end: position + separator.length + match[1].length };
}

function endsName(text: string, token: Token): boolean {
  return STOP.test(token.text) || OPEN_RELEASE.test(text.slice(token.end - token.text.length));
}

function continuesName(text: string, token: Token): boolean {
  if (endsName(text, token)) return false;
  // Anything hyphenated onto the name belongs to it ("GLM-5.3-flashX", "GPT-4-level").
  return token.separator === "-"
    || token.text.startsWith("[")
    || /^\d+(?:\.\d+)?[BKM]$/i.test(token.text)
    || VARIANT.test(token.text)
    || /^(?:computer[ -]use|extended[ -]thinking)\b/i.test(text.slice(token.end - token.text.length))
    || /\bcomputer[ -]use$/i.test(text.slice(0, token.end));
}

interface Parts {
  family: Family;
  /** Family word and line words, before the version. */
  head: string[];
  version: string;
  variants: string[];
}

interface Reading {
  name: ModelName;
  parts: Parts;
}

function readVariants(text: string, position: number): { variants: string[]; end: number } | null {
  const variants: string[] = [];
  let end = position;
  for (let token = tokenAt(text, end, false); token && continuesName(text, token); token = tokenAt(text, end, false)) {
    // A bare number after the version leaves the name's identity unclear.
    if (/^\d+(?:\.\d+)*$/.test(token.text)) return null;
    variants.push(token.text);
    end = token.end;
    if (/^['’]s\b/.test(text.slice(end))) break;
  }
  return { variants, end };
}

function buildName(parts: Parts, text: string, start: number, end: number, name = text.slice(start, end)): ModelName {
  const words = (list: string[]) => list.join(" ").toLowerCase().replace(/[[\]]/g, "");
  // "o3" is one word, so it keys and slugs as one.
  const stem = parts.family.root === "o" ? [`o${parts.version}`] : [...parts.head, parts.version];
  return {
    maker: parts.family.maker,
    key: words([...stem, ...parts.variants]),
    name,
    line: words([...parts.head, ...parts.variants]),
    start,
    end,
  };
}

function readName(text: string, start: number, root: string): Reading | null {
  const family = familyByRoot.get(root)!;
  const version = family.version ?? VERSION;
  const head = [root];
  let position = start + root.length;
  let token = tokenAt(text, position, true);
  while (token && !version.test(token.text)) {
    if (head.length > 3 || !token.separator || endsName(text, token) || !/^\p{Lu}/u.test(token.text) || APP_WORD.test(token.text)
      || (family.lineWords && !family.lineWords.test(token.text))) return null;
    head.push(token.text);
    position = token.end;
    token = tokenAt(text, position, false);
  }
  // "o3" is written as one word; "o 3" is not a model.
  if (!token || (root === "o" && token.separator)) return null;
  const rest = readVariants(text, token.end);
  if (!rest) return null;
  const parts = { family, head, version: token.text, variants: rest.variants };
  return { name: buildName(parts, text, start, rest.end), parts };
}

/**
 * Names that borrow the front of the previous one: "GPT-6 Sol and Luna",
 * "Gemini 3.8 Flash and 3.8 Flash Cyber", "Claude Opus 5 and Sonnet 5".
 */
function readCoordinated(text: string, previous: Reading): Reading | null {
  const joiner = COORDINATOR.exec(text.slice(previous.name.end));
  if (!joiner) return null;
  const start = previous.name.end + joiner[0].length;
  const rest = text.slice(start);
  const { family, head, version, variants } = previous.parts;
  const root = head[0];

  const bareVersion = /^(\d{1,3}\.\d+) (?=\p{Lu})/u.exec(rest);
  const tier = family.lineWords && /^(\p{Lu}\p{Ll}+) (\d{1,3}(?:\.\d+)*)(?![\p{L}\p{N}])/u.exec(rest);
  if (bareVersion || (tier && family.lineWords!.test(tier[1]))) {
    const nextHead = bareVersion ? head : [root, tier![1]];
    const nextVersion = bareVersion ? bareVersion[1] : tier![2];
    const tail = readVariants(text, start + (bareVersion ? bareVersion[1].length : tier![0].length));
    if (!tail) return null;
    const parts = { family, head: nextHead, version: nextVersion, variants: tail.variants };
    return { name: buildName(parts, text, start, tail.end, `${root} ${text.slice(start, tail.end)}`), parts };
  }

  const word = /^\p{L}+/u.exec(rest)?.[0];
  const last = variants.at(-1);
  if (!word || !last || !COORDINATED_VARIANT.test(word) || !COORDINATED_VARIANT.test(last)) return null;
  const end = start + word.length;
  const following = tokenAt(text, end, false);
  if (following && continuesName(text, following)) return null;
  const parts = { family, head, version, variants: [...variants.slice(0, -1), word] };
  const prefix = previous.name.name.slice(0, -last.length);
  return { name: buildName(parts, text, start, end, `${prefix}${word}`), parts };
}

export function normalizeHeadline(title: string): string {
  return title.replace(/[‐-―−]/g, "-").replace(/\s+/g, " ").trim();
}

/** Every versioned model name in a headline, in reading order. Pass a normalized headline. */
export function modelNames(headline: string): ModelName[] {
  const found: ModelName[] = [];
  for (const match of headline.matchAll(ROOT)) {
    if (found.length && match.index < found.at(-1)!.end) continue;
    let read = readName(headline, match.index, match[0]);
    while (read) {
      found.push(read.name);
      read = readCoordinated(headline, read);
    }
  }
  return found;
}

const LAUNCH_VERB = /^(?:introducing|announcing|launching|releasing|unveiling|previewing|meet|hello)\b:?\s+(?:(?:the|our)\s+)?/i;
const PUBLISHER_VERB = /^(?:releases|introduces|announces|launches|previews)\s+/i;
// An unversioned product of the same family listed first ("Muse Code and Muse Spark 1.2").
const SIBLING_PRODUCT = /^(\p{Lu}\p{L}+)(?:\s\p{Lu}\p{L}+)*\s+(?:and|&)\s+(?=\1\b)/u;
const AFTER_VERB_NAME = /^(?:$|\s*[:,.(|&]|\s+-\s|\s+(?:for|in|with|and|on|to|preview|model|models)\b)/i;
const AFTER_BARE_NAME = /^(?:$|\s*[:,(|&]|\s+-\s|\s+(?:and|is|are|now)\b|\s+preview(?:\s+release\b|\s*(?:$|\p{P}))|\s+open[ -]?(?:source|weight))/iu;

export interface LaunchHeadline {
  names: ModelName[];
  /** True when the headline says it is a launch ("Introducing ..."), not only names the model. */
  declared: boolean;
}

/**
 * The names a headline launches: the run of names it opens with, either after a launch verb
 * ("Introducing Grok 4.7", "Cohere Releases Command A+") or as its subject ("GLM-5").
 */
export function launchHeadline(headline: string, publisher: string): LaunchHeadline {
  const publisherName = new RegExp(`^${publisher.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+`, "i");
  const byPublisher = publisherName.exec(headline)?.[0] ?? "";
  const publisherVerb = byPublisher && PUBLISHER_VERB.exec(headline.slice(byPublisher.length))?.[0];
  const verb = publisherVerb ? byPublisher + publisherVerb : LAUNCH_VERB.exec(headline)?.[0] ?? "";
  const declared = Boolean(verb);
  const all = modelNames(headline);
  let start = verb.length;
  if (declared && !all.some((name) => name.start === start)) {
    const lead = headline.slice(start);
    start += (publisherName.exec(lead) ?? SIBLING_PRODUCT.exec(lead))?.[0].length ?? 0;
  }
  const names: ModelName[] = [];
  for (const name of all) {
    const previous = names.at(-1);
    const joins = previous ? !headline.slice(previous.end, name.start).replace(COORDINATOR, "") : name.start === start;
    if (joins) names.push(name);
  }
  const last = names.at(-1);
  const stated = last && (declared ? AFTER_VERB_NAME : AFTER_BARE_NAME).test(headline.slice(last.end));
  return { names: stated ? names : [], declared };
}
