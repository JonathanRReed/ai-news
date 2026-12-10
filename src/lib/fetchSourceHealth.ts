/* global AbortController, AbortSignal */
import { SUPABASE_REST_HEADERS, SUPABASE_URL } from './supabaseClient.js';

export function fetchSourceHealth(params: URLSearchParams, signal: AbortSignal, timeoutMs = 8000): Promise<unknown> {
  return readPublic(`intelligence_source_health_v1?${params}`, signal, timeoutMs);
}

/** Stored records for each source, counted by the database in one request. */
export function fetchSourceItemCounts(signal: AbortSignal, timeoutMs = 8000): Promise<unknown> {
  const params = new URLSearchParams({ select: 'source_key,content_items(count)', active: 'eq.true', limit: '200' });
  return readPublic(`sources?${params}`, signal, timeoutMs);
}

async function readPublic(path: string, signal: AbortSignal, timeoutMs: number): Promise<unknown> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal.aborted) controller.abort();
  else signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, timeoutMs);
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      headers: SUPABASE_REST_HEADERS,
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Source health responded ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}
