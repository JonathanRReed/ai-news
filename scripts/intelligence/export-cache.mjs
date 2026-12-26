import { correctedPublicationDate } from '../../src/lib/publicationCorrections.mjs';
import { correctedTitleFields } from '../../src/lib/titleCorrections.mjs';
import { randomUUID } from 'node:crypto';
import { open, readFile, rename } from 'node:fs/promises';
import { createAdminClient } from './supabase-rest.mjs';
import { verifyDuplicateArticleRoutes, verifyRouteAliases } from './verify-routes.mjs';
import { sources as defaultSources } from '../../config/intelligence-sources.mjs';
import { admittedHttpsUrl } from './source-policy.mjs';
import deepMindSourceUrls from '../../src/data/deepmind-source-urls.json';

const FEED_FIELDS = 'id,legacy_id,entity_name,title,canonical_url,published_at,excerpt,source_key,source_url,source_type,item_type';
const CONTENT_BATCH_SIZE = 100;
// The first scheduled run of the day starts before this hour (UTC) and reads every text again.
const FULL_READ_BEFORE_HOUR = 6;
// With this many new or changed rows, reading everything is simpler and costs about the same.
const MAX_CONTENT_READS = 1_000;

const verifiedDeepMindUrls = new Map(deepMindSourceUrls.map(({ id, from, to }) => [id, { from, to }]));

function toLegacyArticle(row, sourceByKey) {
  const source = sourceByKey.get(row.source_key);
  if (!source) throw new Error(`export row references unknown source ${row.source_key}`);
  const routeId = row.legacy_id || row.id;
  const verified = row.source_key === 'deepmind-blog' ? verifiedDeepMindUrls.get(routeId) : null;
  const url = verified?.from === row.canonical_url ? verified.to : row.canonical_url;
  const canonicalUrl = admittedHttpsUrl(source, url).toString();
  return {
    id: routeId,
    company: row.entity_name,
    ...correctedTitleFields(row.source_key, canonicalUrl, row.title),
    url: canonicalUrl,
    published_at: correctedPublicationDate(row.source_key, canonicalUrl, row.published_at),
    source_type: row.source_type || 'rss_official',
    summary: row.excerpt || '',
    content: row.content || '',
    source_url: row.source_url || '',
    source_key: row.source_key,
    item_type: row.item_type || 'other',
  };
}

function cursorFilter(row) {
  return `(${[
    `published_at.lt.${row.published_at}`,
    `and(published_at.eq.${row.published_at},id.lt.${row.id})`,
  ].join(',')})`;
}

export async function* exportLegacyArticles({
  client,
  pageSize = 250,
  manifestSources = defaultSources,
}) {
  const sourceByKey = new Map(manifestSources.map((source) => [source.sourceKey, source]));
  for await (const rows of feedPages({ client, pageSize, fields: `${FEED_FIELDS},content` })) {
    yield rows.map((row) => toLegacyArticle(row, sourceByKey));
  }
}

async function* feedPages({ client, pageSize, fields }) {
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 1000) {
    throw new Error('pageSize must be an integer between 1 and 1000');
  }
  let cursor = null;
  const seenCursors = new Set();

  while (true) {
    const query = {
      select: fields,
      order: 'published_at.desc,id.desc',
      limit: pageSize,
    };
    if (cursor) query.or = cursorFilter(cursor);
    const rows = await client.selectRows('intelligence_feed_v1', query);
    if (!rows.length) return;
    yield rows;
    if (rows.length < pageSize) return;
    cursor = rows.at(-1);
    const cursorKey = `${cursor.published_at}:${cursor.id}`;
    if (seenCursors.has(cursorKey)) throw new Error('keyset export cursor did not advance');
    seenCursors.add(cursorKey);
  }
}

export async function collectLegacyArticles(options) {
  const articles = [];
  for await (const page of exportLegacyArticles(options)) articles.push(...page);
  return articles;
}

// Only a scheduled run may take the lighter way. A run started by hand reads every text, so
// starting one, or running the export after a backfill, always gives the stored state.
export async function collectArticles({ event, now, previousArticles, ...options }) {
  const light = event === 'schedule' && new Date(now).getUTCHours() >= FULL_READ_BEFORE_HOUR;
  return light ? collectChangedArticles({ ...options, previousArticles }) : collectLegacyArticles(options);
}

function sameExceptContent(left, right) {
  return JSON.stringify({ ...left, content: '' }) === JSON.stringify({ ...right, content: '' });
}

// Gives the same list as collectLegacyArticles, but takes the text of unchanged stories from the last
// export. Text is most of the download. It cannot see a stored text that changed while every other
// field stayed the same. Ingest never updates a stored text; a backfill or an edit by hand can.
// The next full read picks that up.
async function collectChangedArticles({ client, previousArticles, pageSize = 1000, manifestSources = defaultSources }) {
  const previousById = new Map(previousArticles.map((article) => [article.id, article]));
  const sourceByKey = new Map(manifestSources.map((source) => [source.sourceKey, source]));
  const articles = [];
  const unread = new Map();
  for await (const rows of feedPages({ client, pageSize, fields: FEED_FIELDS })) {
    for (const row of rows) {
      const article = toLegacyArticle(row, sourceByKey);
      const previous = previousById.get(article.id);
      if (previous && sameExceptContent(previous, article)) article.content = previous.content;
      else unread.set(row.id, article);
      articles.push(article);
    }
  }
  if (unread.size > MAX_CONTENT_READS) return collectLegacyArticles({ client, manifestSources });

  const ids = [...unread.keys()];
  for (let start = 0; start < ids.length; start += CONTENT_BATCH_SIZE) {
    const batch = ids.slice(start, start + CONTENT_BATCH_SIZE);
    // A correction between requests must not pair an earlier headline with a later text.
    const rows = await client.selectRows('intelligence_feed_v1', {
      select: `${FEED_FIELDS},content`,
      id: `in.(${batch.join(',')})`,
    });
    if (rows.length !== batch.length) throw new Error('a story changed while its text was read');
    const expected = new Set(batch);
    for (const row of rows) {
      const article = unread.get(row.id);
      if (!expected.delete(row.id) || (row.content !== null && typeof row.content !== 'string')
        || !sameExceptContent(article, toLegacyArticle(row, sourceByKey))) {
        throw new Error('a story changed while its text was read');
      }
      article.content = row.content ?? '';
    }
  }
  return articles;
}

export async function* exportRouteAliases({ client, pageSize = 1000 }) {
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 1000) {
    throw new Error('pageSize must be an integer between 1 and 1000');
  }
  let cursor = null;
  while (true) {
    const query = {
      select: 'legacy_id,destination_path',
      order: 'legacy_id.asc',
      limit: pageSize,
    };
    if (cursor) query.legacy_id = `gt.${cursor}`;
    const rows = await client.selectRows('intelligence_route_aliases_v1', query);
    if (!rows.length) return;
    yield rows;
    if (rows.length < pageSize) return;
    const nextCursor = rows.at(-1).legacy_id;
    if (nextCursor === cursor) throw new Error('route alias cursor did not advance');
    cursor = nextCursor;
  }
}

export async function collectRouteAliases(options) {
  const aliases = [];
  for await (const page of exportRouteAliases(options)) aliases.push(...page);
  return aliases;
}

// The site reads this file instead of asking the database on every page view.
// It keeps inactive sources too, because their company pages show a status.
export async function collectSourceHealth({ client, now = () => new Date() }) {
  const readAt = now().toISOString();
  const sources = await client.selectRows('intelligence_source_health_v1', {
    select: 'source_key,name,active,last_checked_at,last_success_at,last_item_at,consecutive_failures,health',
    order: 'source_key.asc',
    limit: 1000,
  });
  requireRows(sources, 'source health');
  return { read_at: readAt, sources };
}

export function serializeLegacyArticles(articles) {
  return `${JSON.stringify(articles, null, 2)}\n`;
}

function requireRows(values, label) {
  if (!Array.isArray(values) || values.length === 0) {
    throw new Error(`refusing to replace ${label} with an empty export`);
  }
}

async function writeJsonArray(values, path, label) {
  requireRows(values, label);
  await writeJson(values, path);
  return { path, rows: values.length };
}

async function writeJson(value, path) {
  const serialized = serializeLegacyArticles(value);
  JSON.parse(serialized);
  const temporaryPath = `${path}.${globalThis.process.pid}.${randomUUID()}.tmp`;
  const handle = await open(temporaryPath, 'wx', 0o644);
  try {
    await handle.writeFile(serialized, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  await rename(temporaryPath, path);
}

export async function writeLegacyArticles(articles, path) {
  return writeJsonArray(articles, path, 'the cache');
}

export async function writeRouteAliases(aliases, path) {
  return writeJsonArray(aliases, path, 'route aliases');
}

export function assertExportAliases(articles, aliases, previousAliases) {
  const result = verifyRouteAliases(articles, aliases, previousAliases);
  if (result.ok) return;
  const summary = Object.entries(result).filter(([, ids]) => Array.isArray(ids) && ids.length)
    .map(([reason, ids]) => `${reason} (${ids.length}): ${JSON.stringify(ids.slice(0, 3))}`);
  throw new Error(`route verification failed before cache replacement: ${summary.join(', ')}`);
}

if (import.meta.main) {
  const client = createAdminClient({
    url: globalThis.process.env.SUPABASE_URL,
    serviceRoleKey: globalThis.process.env.SUPABASE_SERVICE_ROLE_KEY,
  });
  const previousArticles = JSON.parse(await readFile('public/data/provider-articles.json', 'utf8'));
  const [articles, aliases, sourceHealth] = await Promise.all([
    collectArticles({ client, previousArticles, event: globalThis.process.env.GITHUB_EVENT_NAME, now: Date.now() }),
    collectRouteAliases({ client }),
    collectSourceHealth({ client }),
  ]);
  const previousAliases = JSON.parse(await readFile('public/data/route-aliases.json', 'utf8'));
  assertExportAliases(articles, aliases, previousAliases);
  const duplicateVerification = verifyDuplicateArticleRoutes(articles);
  const nextIds = new Set(articles.map(({ id }) => id));
  const aliasIds = new Set(aliases.map(({ legacy_id: id }) => id));
  const missingPreviousIds = previousArticles
    .map(({ id }) => id)
    .filter((id) => !nextIds.has(id) && !aliasIds.has(id));
  if (missingPreviousIds.length) {
    throw new Error(`route verification failed before cache replacement (${missingPreviousIds.length} previous IDs missing)`);
  }
  if (!duplicateVerification.ok) throw new Error(`duplicate route verification failed: ${duplicateVerification.invalid.join(', ')}`);
  await writeLegacyArticles(articles, 'public/data/provider-articles.json');
  await writeRouteAliases(aliases, 'public/data/route-aliases.json');
  await writeJson(sourceHealth, 'public/data/source-health.json');
  globalThis.console.log(JSON.stringify({
    articles: articles.length,
    aliases: aliases.length,
    sources: sourceHealth.sources.length,
    missingPreviousIds: missingPreviousIds.length,
  }));
}
