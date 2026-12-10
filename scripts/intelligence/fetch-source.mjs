import { setTimeout as delay } from 'node:timers/promises';
import { parseAtom, parseRss } from './parse-feed.mjs';
import { discoveryDate, parseChangelogSections, parsePageMetadata, parseSitemap } from './parse-sitemap.mjs';
import {
  cancelResponseBody,
  fetchAdmittedResponse,
  readBoundedText,
  SourceResponseSizeError,
  SourceUrlPolicyError,
} from './source-policy.mjs';

const USER_AGENT = 'ai-news-intelligence-index/2.0 (+https://ai-news.helloworldfirm.com)';
const MAX_SITEMAPS = 8;
const MAX_SITEMAP_PAGES = 25;
const MAX_FEED_BYTES = 2 * 1024 * 1024;
const MAX_SITEMAP_BYTES = 1024 * 1024;
const MAX_HTML_BYTES = 2 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 10_000;
const RETRY_DELAY_MS = 500;
export const SOURCE_TIMEOUT_MS = 45_000;
export const SOURCE_TIMEOUT_ERROR = 'source deadline exceeded';

function sortableDate(value) {
  const timestamp = Date.parse(value ?? '');
  return Number.isNaN(timestamp) ? Number.NEGATIVE_INFINITY : timestamp;
}

function requestHeaders(source, previousState = {}, acceptOverride = '') {
  const accept = acceptOverride || (
    source.transportType === 'sitemap'
      ? 'application/xml, text/xml;q=0.9, text/html;q=0.8'
      : 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9'
  );
  const headers = { accept, 'user-agent': USER_AGENT };
  if (previousState.etag) headers['if-none-match'] = previousState.etag;
  if (previousState.lastModified) headers['if-modified-since'] = previousState.lastModified;
  return headers;
}

function isoNow(value) {
  const date = new Date(value ?? Date.now());
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

function failedResult({ items = [], fetchedAt, httpStatus = null, error, etag = null, lastModified = null }) {
  return { status: 'failed', items, httpStatus, fetchedAt, etag, lastModified, error };
}

function isTransientStatus(status) {
  return status === 408 || status === 429 || status >= 500;
}

// A page that is gone or blocked is skipped for good. Only a failure that can
// pass on its own leaves the scan incomplete, so the next refresh tries again.
function isTransientError(error) {
  return !(error instanceof SourceUrlPolicyError || error instanceof SourceResponseSizeError);
}

async function requestSource(source, url, { fetchImpl, headers, maxBytes, signal, requestTimeoutMs }) {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    const attemptSignal = globalThis.AbortSignal.any([signal, globalThis.AbortSignal.timeout(requestTimeoutMs)]);
    try {
      const response = await fetchAdmittedResponse(source, url, { fetchImpl, headers, signal: attemptSignal });
      if (response.ok) {
        return { response, body: await readBoundedText(response, maxBytes, attemptSignal) };
      }
      cancelResponseBody(response);
      if (attempt || !isTransientStatus(response.status)) return { response, body: '' };
    } catch (error) {
      if (attempt || signal.aborted || error instanceof SourceUrlPolicyError
        || error instanceof SourceResponseSizeError) throw error;
    }
    await delay(RETRY_DELAY_MS, undefined, { signal });
  }
}

async function fetchSitemapItems(source, request, initialXml, parsePage, signal) {
  const discovered = parseSitemap(source, initialXml);
  const sitemapQueue = discovered.filter(({ isSitemap }) => isSitemap).slice(0, MAX_SITEMAPS);
  const pages = discovered.filter(({ isSitemap }) => !isSitemap);
  let incomplete = false;

  for (const entry of sitemapQueue) {
    try {
      const { response, body } = await request(entry.url, requestHeaders(source), MAX_SITEMAP_BYTES);
      if (response.ok) pages.push(...parseSitemap(source, body).filter(({ isSitemap }) => !isSitemap));
      else if (isTransientStatus(response.status)) incomplete = true;
    } catch (error) {
      if (signal.aborted) return { items: [], timedOut: true, incomplete: true };
      if (isTransientError(error)) incomplete = true;
    }
  }

  const candidates = new Map();
  for (const entry of pages) {
    const candidate = { ...entry, discoveredAt: sortableDate(discoveryDate(source, entry)) };
    const existing = candidates.get(entry.url);
    if (!existing || candidate.discoveredAt > existing.discoveredAt) candidates.set(entry.url, candidate);
  }
  const uniquePages = [...candidates.values()]
    .sort((left, right) => (
      (right.discoveredAt - left.discoveredAt || 0)
      || left.url.localeCompare(right.url)
    ))
    .slice(0, MAX_SITEMAP_PAGES);
  const items = [];

  for (const page of uniquePages) {
    try {
      const { response, body } = await request(
        page.url,
        requestHeaders(source, {}, 'text/html, application/xhtml+xml;q=0.9'),
        MAX_HTML_BYTES,
      );
      if (response.ok) items.push(...parsePage(body, page));
      else if (isTransientStatus(response.status)) incomplete = true;
    } catch (error) {
      if (signal.aborted) break;
      if (isTransientError(error)) incomplete = true;
    }
  }

  return { items, timedOut: signal.aborted, incomplete: incomplete || signal.aborted };
}

export async function fetchSource(source, options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const previousState = options.previousState ?? {};
  const fetchedAt = isoNow(options.now);
  const signal = options.signal ?? globalThis.AbortSignal.timeout(SOURCE_TIMEOUT_MS);
  if (typeof fetchImpl !== 'function') {
    return failedResult({ fetchedAt, error: 'network fetch is unavailable' });
  }

  const request = (url, headers, maxBytes) => requestSource(source, url, {
    fetchImpl, headers, maxBytes, signal, requestTimeoutMs: options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS,
  });
  try {
    const { response, body } = await request(
      source.endpointUrl,
      requestHeaders(source, previousState),
      source.transportType === 'sitemap' ? MAX_SITEMAP_BYTES : MAX_FEED_BYTES,
    );
    const etag = response.headers.get('etag');
    const lastModified = response.headers.get('last-modified');

    if (response.status === 304) {
      return {
        status: 'not_modified',
        items: [],
        httpStatus: 304,
        fetchedAt,
        etag: etag ?? previousState.etag ?? null,
        lastModified: lastModified ?? previousState.lastModified ?? null,
        error: null,
      };
    }
    if (!response.ok) {
      return failedResult({
        fetchedAt,
        httpStatus: response.status,
        etag,
        lastModified,
        error: `HTTP ${response.status}`,
      });
    }
    let items;
    let incomplete = false;
    if (source.parserKey === 'rss') items = parseRss(source, body);
    else if (source.parserKey === 'atom') items = parseAtom(source, body);
    else if (source.parserKey === 'sitemap' || source.parserKey === 'sitemap_changelog') {
      const scan = await fetchSitemapItems(source, request, body, (html, page) => {
        if (source.parserKey === 'sitemap_changelog') return parseChangelogSections(source, html, page.url);
        const item = parsePageMetadata(source, html, page.url, { lastModified: page.lastModified });
        return item ? [item] : [];
      }, signal);
      items = scan.items;
      incomplete = scan.incomplete;
      if (scan.timedOut) {
        return failedResult({ items, fetchedAt, httpStatus: response.status, etag, lastModified, error: SOURCE_TIMEOUT_ERROR });
      }
    } else {
      return failedResult({
        fetchedAt,
        httpStatus: response.status,
        etag,
        lastModified,
        error: `unsupported parser ${source.parserKey}`,
      });
    }

    if (!items.length) {
      return failedResult({
        fetchedAt,
        httpStatus: response.status,
        etag,
        lastModified,
        error: 'parsed 0 valid items',
      });
    }

    return {
      status: 'success',
      items,
      incomplete,
      httpStatus: response.status,
      fetchedAt,
      etag,
      lastModified,
      error: null,
    };
  } catch (error) {
    if (signal.aborted) return failedResult({ fetchedAt, error: SOURCE_TIMEOUT_ERROR });
    if (error instanceof SourceUrlPolicyError) {
      return failedResult({ fetchedAt, error: 'source request blocked by URL policy' });
    }
    if (error instanceof SourceResponseSizeError) {
      return failedResult({ fetchedAt, error: error.message });
    }
    return failedResult({ fetchedAt, error: 'network request failed' });
  }
}
