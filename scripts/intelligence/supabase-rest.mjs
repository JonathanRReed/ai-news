import { setTimeout as delay } from 'node:timers/promises';
import {
  cancelResponseBody,
  fetchExactOriginResponse,
  readBoundedText,
  SourceResponseSizeError,
  SourceUrlPolicyError,
} from './source-policy.mjs';

const MAX_BATCH_SIZE = 250;
const REQUEST_TIMEOUT_MS = 15_000;
const RETRY_DELAYS_MS = [1_000, 4_000];
// Shared by all calls of one client, so repeats add at most about 2.5 minutes to a run when the database is down.
const MAX_RETRIES_PER_CLIENT = 8;
const MAX_RESPONSE_BYTES = 16 * 1024 * 1024;
const IDENTIFIER_PATTERN = /^[a-z][a-z0-9_]*$/;

function requireIdentifier(value, label) {
  if (typeof value !== 'string' || !IDENTIFIER_PATTERN.test(value)) {
    throw new Error(`${label} must be a lowercase SQL identifier`);
  }
  return value;
}

function requireUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Supabase URL must be a valid HTTP or HTTPS URL');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Supabase URL must be a credential-free HTTP or HTTPS URL');
  }
  url.pathname = '/';
  url.search = '';
  url.hash = '';
  return url;
}

function requireServiceRoleKey(value) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error('A server-only Supabase service role key is required');
  }
  return value.trim();
}

class TransientError extends Error {}

function isTransientStatus(status) {
  return status === 408 || status === 429 || status >= 500;
}

function batches(rows, batchSize) {
  const output = [];
  for (let index = 0; index < rows.length; index += batchSize) {
    output.push(rows.slice(index, index + batchSize));
  }
  return output;
}

async function parseSuccessfulResponse(response, signal) {
  if (response.status === 204) return null;
  const body = await readBoundedText(response, MAX_RESPONSE_BYTES, signal);
  if (!body) return null;
  try {
    return JSON.parse(body);
  } catch {
    return body;
  }
}

export function createAdminClient({
  url, serviceRoleKey, fetchImpl = globalThis.fetch, requestTimeoutMs = REQUEST_TIMEOUT_MS,
  retryDelaysMs = RETRY_DELAYS_MS,
}) {
  const baseUrl = requireUrl(url);
  const credential = requireServiceRoleKey(serviceRoleKey);
  if (typeof fetchImpl !== 'function') throw new Error('Network fetch is unavailable');

  const headers = {
    apikey: credential,
    authorization: `Bearer ${credential}`,
    'content-type': 'application/json',
  };

  let retriesLeft = MAX_RETRIES_PER_CLIENT;

  async function requestOnce(path, options) {
    const target = new URL(path, baseUrl);
    const signal = globalThis.AbortSignal.timeout(requestTimeoutMs);
    try {
      const response = await fetchExactOriginResponse(baseUrl, target, {
        fetchImpl,
        method: options.method,
        headers: { ...headers, ...options.headers },
        body: options.body,
        signal,
        maxRedirects: 0,
      });
      if (!response.ok) {
        cancelResponseBody(response);
        const message = `Supabase request failed with HTTP ${response.status}`;
        throw isTransientStatus(response.status) ? new TransientError(message) : new Error(message);
      }
      if (response.status === 204 && options.method === 'GET') return [];
      return await parseSuccessfulResponse(response, signal);
    } catch (error) {
      if (error instanceof SourceResponseSizeError) {
        throw new Error('Supabase response exceeded size limit');
      }
      if (error instanceof Error && error.message.startsWith('Supabase request failed with HTTP')) {
        throw error;
      }
      const message = 'Supabase network request failed';
      throw error instanceof SourceUrlPolicyError ? new Error(message) : new TransientError(message);
    }
  }

  // One lost request must not end a whole refresh. Every call may run twice without a second
  // effect, except an RPC that does not say so: its first try may have reached the database.
  async function request(path, options = {}) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await requestOnce(path, options);
      } catch (error) {
        const mayRepeat = options.repeatable !== false && error instanceof TransientError;
        if (!mayRepeat || attempt >= retryDelaysMs.length || retriesLeft <= 0) throw error;
        retriesLeft -= 1;
        await delay(retryDelaysMs[attempt]);
      }
    }
  }

  return {
    async selectRows(table, query = {}) {
      const target = new URL(`/rest/v1/${requireIdentifier(table, 'table')}`, baseUrl);
      for (const [key, value] of Object.entries(query)) {
        if (value !== null && value !== undefined) target.searchParams.set(key, String(value));
      }
      const result = await request(`${target.pathname}${target.search}`, { method: 'GET' });
      if (!Array.isArray(result)) throw new Error('Supabase response invalid: expected a list of rows');
      return result;
    },

    async upsertRows(table, rows, options = {}) {
      if (!Array.isArray(rows)) throw new Error('upsert rows must be an array');
      if (!rows.length) return;
      const batchSize = Math.min(Math.max(options.batchSize ?? MAX_BATCH_SIZE, 1), MAX_BATCH_SIZE);
      const target = new URL(`/rest/v1/${requireIdentifier(table, 'table')}`, baseUrl);
      if (options.onConflict) target.searchParams.set('on_conflict', options.onConflict);
      const resolution = options.ignoreDuplicates ? 'ignore-duplicates' : 'merge-duplicates';
      for (const batch of batches(rows, batchSize)) {
        await request(`${target.pathname}${target.search}`, {
          method: 'POST',
          headers: { prefer: `resolution=${resolution},return=minimal` },
          body: JSON.stringify(batch),
        });
      }
    },

    async patchRows(table, filters, values) {
      const target = new URL(`/rest/v1/${requireIdentifier(table, 'table')}`, baseUrl);
      for (const [key, value] of Object.entries(filters ?? {})) {
        target.searchParams.set(key, String(value));
      }
      await request(`${target.pathname}${target.search}`, {
        method: 'PATCH',
        headers: { prefer: 'return=minimal' },
        body: JSON.stringify(values),
      });
    },

    async rpc(name, body = {}, { repeatable = false } = {}) {
      const functionName = requireIdentifier(name, 'RPC name');
      return request(`/rest/v1/rpc/${functionName}`, {
        method: 'POST',
        body: JSON.stringify(body),
        repeatable,
      });
    },
  };
}
