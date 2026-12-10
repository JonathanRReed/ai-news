// Typo tolerance for search. The browser snapshot and the live query build their patterns here,
// so both match the same records. Nothing is scored or reordered.

import { intelligenceEntities } from './intelligenceCatalog.js';

// A space or one punctuation mark. The class is valid in JavaScript and in Postgres.
const SEPARATOR = '[-_. ‐‑‒–]';
const LOOSENABLE = /^[a-z0-9]+(?:[ _-][a-z0-9]+|\.\d+[a-z0-9]*)*$/;

/** Keep the word immediately before a version with that version. */
export function searchTokens(query: string): string[] {
  return query.match(/(?<!\S)[a-z]{2,} \d+(?:\.\d+)*(?:[a-z])?(?!\S)|\S+/g) ?? [];
}

/**
 * A pattern for a term that joins words and numbers, so "gpt5", "gpt-5" and "GPT 5" are one
 * search. Null when the term has no such join and a plain substring match is already right.
 */
export function termPattern(term: string): string | null {
  if (!LOOSENABLE.test(term)) return null;
  const parts = term.match(/[a-z]+|[0-9]+(?:\.[0-9]+)*/g) ?? [];
  if (parts.length < 2) return term.includes('.') ? term.replaceAll('.', '[.]') : null;
  return parts.reduce((pattern, part, index) => {
    // A single letter ("o3", "e-mail") may take a hyphen but never a space: "o 3" would
    // match "to 3 million".
    const singleLetter = [parts[index - 1], part].some((side) => /^[a-z]$/.test(side));
    return `${pattern}${singleLetter ? '-?' : `${SEPARATOR}?`}${part.replaceAll('.', '[.]')}`;
  });
}

export function termSource(term: string): string {
  return termPattern(term) ?? term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const squash = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');

/** True for one insertion, deletion, substitution or swap of neighbours, or no change. */
export function withinOneEdit(left: string, right: string): boolean {
  if (Math.abs(left.length - right.length) > 1) return false;
  let start = 0;
  while (start < left.length && left[start] === right[start]) start++;
  let leftEnd = left.length;
  let rightEnd = right.length;
  while (leftEnd > start && rightEnd > start && left[leftEnd - 1] === right[rightEnd - 1]) {
    leftEnd--;
    rightEnd--;
  }
  const a = left.slice(start, leftEnd);
  const b = right.slice(start, rightEnd);
  if (a.length <= 1 && b.length <= 1) return true;
  return a.length === 2 && b.length === 2 && a[0] === b[1] && a[1] === b[0];
}

const FUZZY_MIN_LENGTH = 5;

// What people type for a publisher: the full name, the name without "AI" or "Labs", and the
// model family that stands in for a few of them.
const SHORT_NAMES: Record<string, string> = {
  'Google DeepMind': 'deepmind',
  'Alibaba Qwen': 'qwen',
  'Tencent Hunyuan': 'hunyuan',
  'Baidu ERNIE': 'ernie',
};
const PUBLISHER_NAMES = intelligenceEntities.flatMap(({ name }) => (
  [name, name.replace(/[ .](AI|Labs?)$/, ''), SHORT_NAMES[name] ?? name]
    .map((spelling) => ({ spelling: squash(spelling), publisher: name }))
));

function publisherNamed(value: string): string | null {
  const wanted = squash(value);
  if (wanted.length < 3) return null;
  const exact = PUBLISHER_NAMES.find(({ spelling }) => spelling === wanted);
  if (exact) return exact.publisher;
  if (wanted.length < FUZZY_MIN_LENGTH) return null;
  const near = new Set(PUBLISHER_NAMES
    .filter(({ spelling }) => withinOneEdit(wanted, spelling))
    .map(({ publisher }) => publisher));
  // Two publishers one edit away is a guess, so neither is chosen.
  return near.size === 1 ? [...near][0] : null;
}

export interface PublisherCorrection {
  /** The publisher the search was read as. */
  publisher: string;
  /** The words left over after the publisher name, still searched as text. */
  q: string;
}

/**
 * Reads a search as a publisher name, allowing one typo. Callers use it only after the text
 * search found nothing, so it never adds records beside real matches.
 */
export function publisherCorrection(query: string): PublisherCorrection | null {
  const words = query.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  const whole = publisherNamed(words.join(' '));
  if (whole) return { publisher: whole, q: '' };
  if (words.length < 2) return null;
  for (let index = 0; index < words.length; index++) {
    if (squash(words[index]).length < FUZZY_MIN_LENGTH) continue;
    const publisher = publisherNamed(words[index]);
    if (publisher) return { publisher, q: words.filter((_, other) => other !== index).join(' ') };
  }
  return null;
}
