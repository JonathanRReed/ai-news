import { appendFileSync } from 'node:fs';
import { correctedPublicationDate } from '../../src/lib/publicationCorrections.mjs';
import { entities, sources } from '../../config/intelligence-sources.mjs';
import { fetchSource, SOURCE_TIMEOUT_ERROR, SOURCE_TIMEOUT_MS } from './fetch-source.mjs';
import { eventBundleForItems } from './events.mjs';
import { normalizeItem, stableItemId, stableRecordId } from './normalize.mjs';
import { hashReceipt, writeReceipt } from './receipt.mjs';
import { sourceAdmissionHosts, withAbort } from './source-policy.mjs';
import { createAdminClient } from './supabase-rest.mjs';

const EXISTING_CONTENT_PAGE_SIZE = 1_000;
const SOURCE_FETCH_CONCURRENCY = 6;

function isoDate(value) {
  const date = new Date(value ?? Date.now());
  if (Number.isNaN(date.getTime())) throw new Error('now must be a valid date');
  return date.toISOString();
}

function verifiedAt(value) {
  return isoDate(value.length === 10 ? `${value}T00:00:00.000Z` : value);
}

export function manifestRows(manifest) {
  const entityIdBySlug = new Map();
  const entityRows = manifest.entities.map((entity) => {
    const id = stableRecordId('entity', entity.slug);
    entityIdBySlug.set(entity.slug, id);
    return {
      id,
      slug: entity.slug,
      name: entity.name,
      entity_type: entity.entityType,
      status: entity.status,
      homepage_url: entity.homepageUrl || null,
      summary: entity.summary || null,
      metadata: {},
    };
  });

  const sourceRows = manifest.sources.map((source) => {
    const entityId = entityIdBySlug.get(source.entitySlug);
    if (!entityId) throw new Error(`source ${source.sourceKey} references a missing entity`);
    const allowedHosts = sourceAdmissionHosts(source);
    return {
      id: stableRecordId('source', source.sourceKey),
      source_key: source.sourceKey,
      entity_id: entityId,
      name: source.name,
      official_url: source.officialUrl,
      endpoint_url: source.endpointUrl,
      allowed_hosts: allowedHosts,
      transport_type: source.transportType,
      source_role: source.sourceRole,
      parser_key: source.parserKey,
      active: source.active,
      required: source.required,
      verified_at: verifiedAt(source.verifiedAt),
      metadata: {
        allowed_hosts: allowedHosts,
        archive_only: source.archiveOnly ?? false,
        include_paths: source.includePaths ?? [],
        source_type: source.sourceType,
        item_type: source.itemType,
        ...(source.pageDatesOnly ? { page_dates_only: true } : {}),
        ...(source.rssCategories?.length ? { rss_categories: source.rssCategories } : {}),
      },
    };
  });

  return { entityRows, sourceRows, entityIdBySlug };
}

function contentRow(item, sourceId) {
  return {
    id: item.id,
    legacy_id: item.legacy_id,
    source_id: sourceId,
    external_id: item.external_id,
    canonical_url: item.canonical_url,
    title: item.title,
    excerpt: item.summary || null,
    content: item.content || null,
    item_type: item.item_type,
    published_at: item.published_at,
    source_updated_at: item.source_updated_at,
    first_seen_at: item.first_seen_at,
    last_seen_at: item.last_seen_at,
    content_hash: item.content_hash,
    metadata: item.metadata,
  };
}

async function readExistingContentItems(client) {
  const rows = [];
  for (let offset = 0; ; offset += EXISTING_CONTENT_PAGE_SIZE) {
    const page = await client.selectRows('content_items', {
      select: 'id,legacy_id,source_id,external_id,canonical_url,title,item_type,published_at,first_seen_at',
      order: 'id.asc',
      limit: EXISTING_CONTENT_PAGE_SIZE,
      offset,
    });
    rows.push(...page);
    if (page.length < EXISTING_CONTENT_PAGE_SIZE) return rows;
  }
}

function preserveExistingIdentity(item, existing, incomingSourceId) {
  if (!existing) return item;
  return {
    ...item,
    id: existing.id,
    external_id: existing.source_id === incomingSourceId
      ? existing.external_id ?? item.external_id
      : existing.external_id ?? null,
    legacy_id: existing.legacy_id ?? item.legacy_id,
    published_at: existing.published_at,
    first_seen_at: existing.first_seen_at,
  };
}

class SourceIdentityConflictError extends Error {
  constructor() { super('conflicting source item identities'); }
}

function externalIdentityKey(sourceId, externalId) {
  return externalId ? JSON.stringify([sourceId, externalId]) : null;
}

export function alreadyPublishedAtXai(item, byUrl) {
  if (item.source_key !== 'xai-spacexsi-news-sitemap' && item.source_key !== 'xai-grok-news-sitemap') return false;
  const url = new URL(item.canonical_url);
  if (url.hostname !== 'spacexsi.com' && url.hostname !== 'grok.com') return false;
  url.hostname = 'x.ai';
  const old = byUrl.get(url.href);
  if (!old) return false;
  // Some x.ai records were stored with a sitemap edit date and corrected later.
  const published = correctedPublicationDate('xai-news-sitemap', old.canonical_url, old.published_at);
  return published.slice(0, 10) === item.published_at.slice(0, 10);
}

function resolveSourceItems(items, source, sourceId, byUrl, byExternalId) {
  const batchUrls = new Map();
  const batchExternalIds = new Map();
  const disputedUrls = new Set();
  const disputedExternalIds = new Set();
  for (const item of items) {
    if (!item.external_id) continue;
    const externalKey = externalIdentityKey(sourceId, item.external_id);
    const urlGuid = batchUrls.get(item.canonical_url);
    const guidUrl = batchExternalIds.get(externalKey);
    if (urlGuid && urlGuid !== item.external_id) disputedUrls.add(item.canonical_url);
    if (guidUrl && guidUrl !== item.canonical_url) disputedExternalIds.add(externalKey);
    batchUrls.set(item.canonical_url, item.external_id);
    batchExternalIds.set(externalKey, item.canonical_url);
  }
  const resolved = new Map();
  const quarantined = new Set();
  const reissued = new Set();
  for (const rawItem of items) {
    // Enrich same-URL duplicates before lookup so null/GUID copies resolve to
    // one historical target, even when the publisher changed that URL.
    let item = rawItem.external_id ? rawItem : {
      ...rawItem, external_id: batchUrls.get(rawItem.canonical_url) ?? null,
    };
    const byCanonical = byUrl.get(item.canonical_url);
    const externalKey = externalIdentityKey(sourceId, item.external_id);
    const byGuid = byExternalId.get(externalKey);
    const existing = byCanonical ?? byGuid;
    const targetUrl = existing?.canonical_url ?? item.canonical_url;
    if (disputedUrls.has(item.canonical_url) || disputedExternalIds.has(externalKey)
      || (byCanonical && byGuid && byCanonical.id !== byGuid.id)) {
      quarantined.add(targetUrl);
      if (byGuid) quarantined.add(byGuid.canonical_url);
      continue;
    }
    if (byCanonical?.source_id === sourceId && byCanonical.external_id && item.external_id
      && byCanonical.external_id !== item.external_id) {
      // A reissue is safe only if no other entry claims the stored GUID.
      if (batchExternalIds.has(externalIdentityKey(sourceId, byCanonical.external_id))) {
        quarantined.add(targetUrl);
        continue;
      }
      reissued.add(targetUrl);
      item = { ...item, published_at: byCanonical.published_at };
    }
    const canonical = existing && existing.canonical_url !== item.canonical_url
      ? {
        ...item,
        // A publisher GUID identifies an existing record, not a new redirect.
        // Keep its historical canonical URL and stable event key unchanged.
        canonical_url: existing.canonical_url,
        id: stableItemId(source.sourceKey, existing.canonical_url, {
          fragment: new URL(existing.canonical_url).hash,
        }),
        published_at: existing.published_at,
      }
      : item;
    const prior = resolved.get(canonical.canonical_url);
    if (prior?.external_id && canonical.external_id && prior.external_id !== canonical.external_id)
      quarantined.add(targetUrl);
    if (!prior) resolved.set(canonical.canonical_url, canonical);
    else if (!prior.external_id && canonical.external_id)
      resolved.set(canonical.canonical_url, { ...prior, external_id: canonical.external_id });
  }
  for (const url of quarantined) {
    resolved.delete(url);
    reissued.delete(url);
  }
  return { items: [...resolved.values()], reissuedItems: reissued.size, identityConflicts: quarantined.size };
}

function statusFromResults(results) {
  const failed = results.filter(({ status }) => status === 'failed');
  if (!failed.length) return 'success';
  return failed.some(({ required }) => required) ? 'failed' : 'partial';
}

function maxPublishedAt(items, previous) {
  return items.reduce((latest, item) => (
    !latest || Date.parse(item.published_at) > Date.parse(latest) ? item.published_at : latest
  ), previous ?? null);
}

async function* fetchActiveSources(activeSources, previousByKey, { fetchSourceImpl, fetchImpl, sourceTimeoutMs, startedAt }) {
  for (let index = 0; index < activeSources.length; index += SOURCE_FETCH_CONCURRENCY) {
    const batch = activeSources.slice(index, index + SOURCE_FETCH_CONCURRENCY);
    const pending = batch.map(async (source) => {
      const previous = previousByKey.get(source.sourceKey) ?? {};
      const signal = globalThis.AbortSignal.timeout(sourceTimeoutMs);
      let fetchResult;
      try {
        const fetchOptions = {
          fetchImpl,
          signal,
          previousState: {
            // Failed writes must retry the body even if older runs saved its validators.
            etag: previous.consecutive_failures > 0 ? null : previous.etag ?? null,
            lastModified: previous.consecutive_failures > 0 ? null : previous.last_modified ?? null,
          },
          now: startedAt,
        };
        // The built-in adapter handles aborts itself so it can return completed sitemap pages.
        fetchResult = await (fetchSourceImpl === fetchSource
          ? fetchSource(source, fetchOptions)
          : withAbort(signal, () => fetchSourceImpl(source, fetchOptions)));
      } catch {
        fetchResult = {
          status: 'failed',
          items: [],
          httpStatus: null,
          fetchedAt: startedAt,
          etag: null,
          lastModified: null,
          error: signal.aborted ? SOURCE_TIMEOUT_ERROR : 'source adapter failed',
        };
      }
      return { source, previous, fetchResult };
    });
    // Writes stay in manifest order because sources can share a canonical URL.
    for (const result of pending) yield await result;
  }
}

export async function runIngestion({
  manifest,
  client,
  fetchImpl = globalThis.fetch,
  fetchSourceImpl = fetchSource,
  sourceTimeoutMs = SOURCE_TIMEOUT_MS,
  now,
  clock = () => new Date(),
  triggerSource = 'manual',
}) {
  const startedAt = isoDate(now ?? clock());
  const activeSources = manifest.sources.filter(({ active }) => active);
  const { entityRows, sourceRows, entityIdBySlug } = manifestRows(manifest);
  const sourceRowByKey = new Map(sourceRows.map((source) => [source.source_key, source]));
  const entityBySlug = new Map(manifest.entities.map((entity) => [entity.slug, entity]));

  await client.upsertRows('entities', entityRows, { onConflict: 'slug' });
  await client.upsertRows('sources', sourceRows, { onConflict: 'source_key' });

  const existingSourceRows = await client.selectRows('sources', {
    select: 'id,source_key,etag,last_modified,consecutive_failures,last_success_at,last_item_at',
  });
  const existingByKey = new Map(existingSourceRows.map((source) => [source.source_key, source]));
  const existingContent = await readExistingContentItems(client);
  const existingContentByUrl = new Map(existingContent.map((item) => [item.canonical_url, item]));
  const existingContentByExternalId = new Map(existingContent
    .filter((item) => item.external_id)
    .map((item) => [externalIdentityKey(item.source_id, item.external_id), item]));
  const runId = await client.rpc('start_intelligence_ingestion', {
    p_trigger_source: triggerSource,
    p_source_count: activeSources.length,
    p_metadata: { manifest_entities: entityRows.length, manifest_sources: sourceRows.length },
  });
  const results = [];

  for await (const { source, previous, fetchResult: fetched } of fetchActiveSources(
    activeSources, existingByKey, { fetchSourceImpl, fetchImpl, sourceTimeoutMs, startedAt },
  )) {
    const sourceRow = sourceRowByKey.get(source.sourceKey);
    const entity = entityBySlug.get(source.entitySlug);
    let fetchResult = fetched;

    let normalizedItems = [];
    let reissuedItems = 0;
    let identityConflicts = 0;
    if (fetchResult.items.length) {
      try {
        const candidates = fetchResult.items.map((item) => normalizeItem(item, {
          ...source,
          entityName: entity.name,
        }, { now: startedAt })).filter((item) => !alreadyPublishedAtXai(item, existingContentByUrl));
        const resolvedSource = resolveSourceItems(
          candidates, source, sourceRow.id, existingContentByUrl, existingContentByExternalId,
        );
        const canonicalItems = resolvedSource.items;
        reissuedItems = resolvedSource.reissuedItems;
        identityConflicts = resolvedSource.identityConflicts;
        if (identityConflicts && !canonicalItems.length) throw new SourceIdentityConflictError();
        normalizedItems = canonicalItems.map((item) => preserveExistingIdentity(
          item,
          existingContentByUrl.get(item.canonical_url),
          sourceRow.id,
        ));
        const storedIdByCanonicalId = new Map(canonicalItems.map((item, index) => (
          [item.id, normalizedItems[index].id]
        )));
        const itemRows = normalizedItems.map((item) => contentRow(
          item,
          existingContentByUrl.get(item.canonical_url)?.source_id ?? sourceRow.id,
        ));
        await client.upsertRows('content_items', itemRows, {
          onConflict: 'canonical_url',
          ignoreDuplicates: true,
        });
        const ownedItems = canonicalItems.flatMap((item) => {
          const stored = existingContentByUrl.get(item.canonical_url);
          if (stored && stored.source_id !== sourceRow.id) return [];
          return [{
            ...item,
            title: stored?.title ?? item.title,
            item_type: stored?.item_type ?? item.item_type,
            published_at: stored?.published_at ?? item.published_at,
          }];
        });
        for (const itemRow of itemRows) {
          const stored = existingContentByUrl.get(itemRow.canonical_url);
          if (stored) {
            if (stored.source_id === sourceRow.id && stored.external_id === null && itemRow.external_id) {
              await client.patchRows('content_items', { id: `eq.${stored.id}`, external_id: 'is.null' }, {
                external_id: itemRow.external_id,
              });
            }
            continue;
          }
          existingContentByUrl.set(itemRow.canonical_url, itemRow);
          if (itemRow.external_id) existingContentByExternalId.set(
            externalIdentityKey(itemRow.source_id, itemRow.external_id), itemRow,
          );
        }
        await client.upsertRows(
          'content_item_entities',
          ownedItems.map((item) => ({
            content_item_id: storedIdByCanonicalId.get(item.id),
            entity_id: entityIdBySlug.get(source.entitySlug),
            role: 'publisher',
          })),
          { onConflict: 'content_item_id,entity_id,role', ignoreDuplicates: true },
        );
        const eventBundle = eventBundleForItems(ownedItems, {
          sourceName: source.name,
          entityId: entityIdBySlug.get(source.entitySlug),
        });
        const eventRows = eventBundle.events.map((event) => ({
          ...event,
          anchor_item_id: storedIdByCanonicalId.get(event.anchor_item_id),
        }));
        const eventItemRows = eventBundle.eventItems.map((eventItem) => ({
          ...eventItem,
          content_item_id: storedIdByCanonicalId.get(eventItem.content_item_id),
        }));
        await client.upsertRows('events', eventRows, { onConflict: 'id', ignoreDuplicates: true });
        await client.upsertRows('event_items', eventItemRows, {
          onConflict: 'event_id,content_item_id',
          ignoreDuplicates: true,
        });
        await client.upsertRows('event_entities', eventBundle.eventEntities, {
          onConflict: 'event_id,entity_id,role',
          ignoreDuplicates: true,
        });
      } catch (error) {
        fetchResult = { ...fetchResult, status: 'failed', error: error instanceof SourceIdentityConflictError
          ? error.message : 'item normalization or write failed' };
        normalizedItems = [];
        reissuedItems = 0;
      }
    }

    const completedAt = isoDate(fetchResult.fetchedAt ?? startedAt);
    const status = fetchResult.status;
    const consecutiveFailures = status === 'failed' ? (previous.consecutive_failures ?? 0) + 1 : 0;
    const sourceResult = {
      sourceKey: source.sourceKey,
      required: source.required,
      status,
      httpStatus: fetchResult.httpStatus ?? null,
      itemCount: normalizedItems.length,
      reissuedItems,
      identityConflicts,
      consecutiveFailures,
      error: fetchResult.error ?? null,
    };
    results.push(sourceResult);

    const keepValidators = status === 'failed' || fetchResult.incomplete === true;
    const healthPatch = {
      last_checked_at: completedAt,
      // Failed writes and incomplete sitemap scans must refetch rather than accept a later 304.
      etag: keepValidators ? previous.etag ?? null : fetchResult.etag ?? previous.etag ?? null,
      last_modified: keepValidators ? previous.last_modified ?? null : fetchResult.lastModified ?? previous.last_modified ?? null,
      consecutive_failures: consecutiveFailures,
    };
    if (status !== 'failed') healthPatch.last_success_at = completedAt;
    if (status !== 'failed' || normalizedItems.length) {
      healthPatch.last_item_at = maxPublishedAt(normalizedItems, previous.last_item_at);
    }
    await client.patchRows('sources', { id: `eq.${sourceRow.id}` }, healthPatch);
    await client.rpc('record_intelligence_source_run', {
      p_ingestion_run_id: runId,
      p_source_id: sourceRow.id,
      p_started_at: startedAt,
      p_completed_at: completedAt,
      p_status: status,
      p_http_status: fetchResult.httpStatus ?? null,
      p_item_count: normalizedItems.length,
      p_etag: fetchResult.etag ?? null,
      p_last_modified: fetchResult.lastModified ?? null,
      p_sanitized_error: fetchResult.error ?? null,
      p_metadata: {},
    }, { repeatable: true });
  }

  const status = statusFromResults(results);
  const counts = {
    sources: results.length,
    succeeded: results.filter(({ status: sourceStatus }) => sourceStatus !== 'failed').length,
    failed: results.filter(({ status: sourceStatus }) => sourceStatus === 'failed').length,
    items: results.reduce((total, source) => total + source.itemCount, 0),
  };
  const completedAt = isoDate(clock());
  const receipt = {
    runId,
    startedAt,
    completedAt,
    status,
    counts,
    requiredFailures: results
      .filter((source) => source.required && source.status === 'failed')
      .map(({ sourceKey }) => sourceKey),
    sources: results,
  };
  const sha256 = hashReceipt(receipt);
  await client.rpc('finish_intelligence_ingestion', {
    p_ingestion_run_id: runId,
    p_completed_at: completedAt,
    p_status: status,
    p_succeeded_count: counts.succeeded,
    p_failed_count: counts.failed,
    p_item_count: counts.items,
    p_receipt_sha256: sha256,
    p_metadata: {},
  }, { repeatable: true });
  return receipt;
}

const MAX_LOGGED_ERROR_LENGTH = 160;

// Collector errors are short fixed strings, but the CI log is public: keep it to one
// bounded line with no URLs, query strings, or response bodies.
export function sanitizedLogError(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const cleaned = value
    .replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, '[url]')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > MAX_LOGGED_ERROR_LENGTH
    ? `${cleaned.slice(0, MAX_LOGGED_ERROR_LENGTH - 1)}…`
    : cleaned;
}

export function runSummary(receipt, storedReceipt) {
  return {
    status: receipt.status,
    counts: receipt.counts,
    requiredFailures: receipt.requiredFailures,
    failures: receipt.sources
      .filter(({ status }) => status === 'failed')
      .map(({ sourceKey, httpStatus, error }) => ({
        sourceKey,
        httpStatus: httpStatus ?? null,
        error: sanitizedLogError(error),
      })),
    // Accepted, but worth seeing: posts a publisher reissued at a known URL under a new GUID.
    reissued: receipt.sources
      .filter(({ reissuedItems }) => reissuedItems > 0)
      .map(({ sourceKey, reissuedItems }) => ({ sourceKey, items: reissuedItems })),
    identityConflicts: receipt.sources
      .filter(({ identityConflicts }) => identityConflicts > 0)
      .map(({ sourceKey, identityConflicts }) => ({ sourceKey, targets: identityConflicts })),
    receipt: storedReceipt,
  };
}

if (import.meta.main) {
  const url = globalThis.process.env.SUPABASE_URL;
  const serviceRoleKey = globalThis.process.env.SUPABASE_SERVICE_ROLE_KEY;
  const client = createAdminClient({ url, serviceRoleKey });
  const receipt = await runIngestion({ manifest: { entities, sources }, client });
  const timestamp = receipt.completedAt.replaceAll(':', '-');
  const path = `docs/operations/receipts/ingestion-${timestamp}.json`;
  const stored = await writeReceipt(receipt, path);
  globalThis.console.log(JSON.stringify(runSummary(receipt, stored)));
  // The run finished and every source that worked is already written. The workflow
  // uses this to publish those records even when a required source failed.
  const outputPath = globalThis.process.env.GITHUB_OUTPUT;
  if (outputPath) appendFileSync(outputPath, `completed=true\nstatus=${receipt.status}\nreceipt_path=${stored.path}\n`);
  if (receipt.status === 'failed') globalThis.process.exitCode = 1;
}
