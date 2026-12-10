// Browser side of the chunked snapshot: the fallback when the live feed does not answer.
// Each part has its own timeout, so a slow connection gets the newest stories first instead
// of waiting for one file of several megabytes. A failed download is never remembered.

/* global AbortSignal */
import { admittedArticles, articleSourceRouteIds } from './articleAdmission.js';
import { staticPage } from './intelligenceClient.js';
import type { IntelligenceFilters } from './intelligenceClient.js';
import type { Article } from '../types/article.js';
import type { FeedCursor, FeedPage } from '../types/intelligence.js';

export const ARCHIVE_TIMEOUT_MS = 8_000;
const MANIFEST_PATH = '/data/archive/index.json';

export interface ArchivePart {
  part: number;
  version: string;
  oldest: string;
  companies: string[];
}

export interface ArchiveManifest {
  newest: string | null;
  /** Newest part first. */
  parts: ArchivePart[];
}

export interface ArchiveProgress {
  checked: number;
  total: number;
}

let manifestPromise: Promise<ArchiveManifest | null> | null = null;
const partPromises = new Map<string, Promise<Article[] | null>>();
let progress: ArchiveProgress | null = null;
const listeners = new Set<() => void>();

export function subscribeArchiveProgress(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function archiveProgress(): ArchiveProgress | null {
  return progress;
}

function setProgress(next: ArchiveProgress | null) {
  progress = next;
  for (const listener of listeners) listener();
}

async function getJson(path: string): Promise<unknown> {
  const response = await fetch(path, { signal: AbortSignal.timeout(ARCHIVE_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`${path} responded ${response.status}`);
  return response.json();
}

function isManifest(value: unknown): value is ArchiveManifest {
  const manifest = value as ArchiveManifest | null;
  return Boolean(manifest) && Array.isArray(manifest!.parts) && manifest!.parts.every((part) => (
    Number.isInteger(part.part) && typeof part.version === 'string'
    && typeof part.oldest === 'string' && Array.isArray(part.companies)
  ));
}

function isArticle(value: unknown): value is Article {
  if (!value || typeof value !== 'object') return false;
  const article = value as Record<string, unknown>;
  return (
    typeof article.id === 'string'
    && typeof article.company === 'string'
    && typeof article.title === 'string'
    && typeof article.url === 'string'
    && typeof article.published_at === 'string'
  );
}

async function loadManifest(): Promise<ArchiveManifest | null> {
  manifestPromise ??= getJson(MANIFEST_PATH)
    .then((value) => (isManifest(value) ? value : null))
    .catch(() => null);
  const manifest = await manifestPromise;
  if (!manifest) manifestPromise = null;
  return manifest;
}

async function loadPart({ part, version }: ArchivePart): Promise<Article[] | null> {
  const path = `/data/archive/${part}.json?v=${version}`;
  let pending = partPromises.get(path);
  if (!pending) {
    pending = getJson(path)
      .then((value) => (
        Array.isArray(value) ? admittedArticles(value.filter(isArticle), { includeInternalBuilds: true }) : null
      ))
      .catch(() => null);
    partPromises.set(path, pending);
  }
  const rows = await pending;
  if (!rows) {
    partPromises.delete(path);
    // A new deploy may have replaced the part, so the next try reads the list again too.
    manifestPromise = null;
  }
  return rows;
}

/**
 * One page from the snapshot, loading parts until the page is full. Null when nothing could
 * be loaded. `partial` marks a page that stopped at a part that failed.
 */
export async function fetchArchivePage(
  filters: IntelligenceFilters,
  cursor: FeedCursor | null,
  pageSize: number,
  state: FeedPage['state'],
): Promise<(FeedPage & { partial?: boolean }) | null> {
  const manifest = await loadManifest();
  if (!manifest) return null;
  const cursorTime = cursor ? Date.parse(cursor.publishedAt) : Infinity;
  const company = filters.company && filters.company !== 'All' ? filters.company : null;
  const parts = manifest.parts.filter((part) => (
    Date.parse(part.oldest) <= cursorTime && (!company || part.companies.includes(company))
  ));
  const read = (rows: Article[]) => staticPage(filters, cursor, {
    supabaseUrl: '', anonKey: '', staticArticles: rows, pageSize,
  }, state);

  let rows: Article[] = [];
  let page = read(rows);
  let partial = false;
  try {
    for (const [index, part] of parts.entries()) {
      // The first part is an ordinary wait. A longer scan says how far it has got.
      if (index > 0) setProgress({ checked: index, total: parts.length });
      const loaded = await loadPart(part);
      if (!loaded) {
        partial = true;
        break;
      }
      rows = rows.concat(loaded);
      page = read(rows);
      if (page.nextCursor) break;
    }
  } finally {
    if (progress) setProgress(null);
  }

  if (partial) {
    const last = page.data.at(-1);
    if (!last) return null;
    // These rows are not the end of the list. A cursor lets Load more try the rest again.
    page = { ...page, nextCursor: { publishedAt: last.published_at, id: last.id } };
  }
  return { ...page, cacheFreshness: manifest.newest, ...(partial ? { partial } : {}) };
}

export class ArchiveUnavailableError extends Error {
  constructor(readonly found: Article[]) {
    super('The saved story archive is unavailable');
  }
}

/** Saved ids can be any age, so parts load until every id is found. */
export async function fetchSavedArticles(ids: string[]): Promise<Article[]> {
  const wanted = new Set(ids.filter(Boolean));
  if (wanted.size === 0) return [];
  const manifest = await loadManifest();
  if (!manifest) throw new ArchiveUnavailableError([]);
  const missing = new Set(wanted);
  const found: Article[] = [];
  for (const part of manifest.parts) {
    const rows = await loadPart(part);
    if (!rows) throw new ArchiveUnavailableError(found);
    for (const article of rows) {
      const routeIds = articleSourceRouteIds(article);
      if (!routeIds.some((id) => wanted.has(id))) continue;
      found.push(article);
      for (const id of routeIds) missing.delete(id);
    }
    if (missing.size === 0) break;
  }
  return found;
}
