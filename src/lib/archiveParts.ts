// Build side of the chunked snapshot. Parts are cut from the oldest record, so a new story
// changes only the newest part and the rest keep their cached copies.

import { createHash } from "node:crypto";
import { providerFeedRows } from "./providerFeed.js";
import type { ArchiveManifest } from "./archive.js";

export const ARCHIVE_PART_SIZE = 400;

type Row = ReturnType<typeof providerFeedRows>[number];

export function archiveParts<T extends Row>(rows: T[], size = ARCHIVE_PART_SIZE): { manifest: ArchiveManifest; parts: Map<number, T[]> } {
  // The same order the browser pages through: newest first, then id.
  const sorted = [...rows].sort((left, right) => (
    Date.parse(right.published_at) - Date.parse(left.published_at) || right.id.localeCompare(left.id)
  ));
  const count = Math.ceil(sorted.length / size);
  const parts = new Map<number, T[]>();
  const manifest: ArchiveManifest = { newest: sorted[0]?.published_at ?? null, parts: [] };
  for (let part = count; part >= 1; part--) {
    const end = sorted.length - (part - 1) * size;
    const slice = sorted.slice(Math.max(0, end - size), end);
    parts.set(part, slice);
    manifest.parts.push({
      part,
      version: createHash("sha256").update(JSON.stringify(slice)).digest("hex").slice(0, 10),
      oldest: slice[slice.length - 1].published_at,
      companies: [...new Set(slice.map((row) => row.company))].sort(),
    });
  }
  return { manifest, parts };
}

let built: ReturnType<typeof archiveParts<Row>> | null = null;

export function providerArchive() {
  return (built ??= archiveParts(providerFeedRows()));
}
