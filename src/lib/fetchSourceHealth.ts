/* global AbortController, AbortSignal */
import { SOURCE_CHECK_MAX_AGE_MS } from './source-health.js';

const SOURCE_HEALTH_PATH = '/data/source-health.json';

type SourceHealthFile = { read_at: string; sources: unknown[] };

function isSourceHealthFile(value: unknown): value is SourceHealthFile {
  if (!value || typeof value !== 'object') return false;
  const file = value as Record<string, unknown>;
  return typeof file.read_at === 'string' && Number.isFinite(Date.parse(file.read_at)) && Array.isArray(file.sources);
}

// The feed job writes this file after every run. `fresh` asks past the browser's copy.
export async function fetchSourceHealth(signal: AbortSignal, { fresh = false, timeoutMs = 8000 } = {}): Promise<SourceHealthFile> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal.aborted) controller.abort();
  else signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, timeoutMs);
  try {
    const response = await fetch(SOURCE_HEALTH_PATH, {
      cache: fresh ? 'no-cache' : 'default',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Source health responded ${response.status}`);
    const file: unknown = await response.json();
    if (!isSourceHealthFile(file)) throw new Error('Source health file has an invalid shape');
    return file;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

// An open tab can outlive a receipt. Recheck the file when the first success expires.
// Nearby expirations reuse the browser's five-minute cache.
export function watchSourceHealth(
  signal: AbortSignal,
  receive: (file: SourceHealthFile) => void,
  unavailable: () => void,
  fresh = false,
) {
  let timer: ReturnType<typeof setTimeout>;
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true });

  async function read(cached?: SourceHealthFile, reuseUntil = 0) {
    try {
      const reuse = cached && Date.now() < reuseUntil;
      const file = reuse ? cached : await fetchSourceHealth(signal, { fresh });
      if (signal.aborted) return;
      fresh = false;
      const now = Date.now();
      if (!reuse) reuseUntil = now + 5 * 60 * 1000;
      receive(file);
      let next = Infinity;
      for (const source of file.sources) {
        if (!source || typeof source !== 'object' || !('health' in source) || source.health !== 'healthy'
          || !('last_success_at' in source)
          || typeof source.last_success_at !== 'string') continue;
        const expires = Date.parse(source.last_success_at) + SOURCE_CHECK_MAX_AGE_MS + 1;
        if (expires > now && expires <= now + SOURCE_CHECK_MAX_AGE_MS + 1) next = Math.min(next, expires);
      }
      if (Number.isFinite(next)) timer = setTimeout(() => read(file, reuseUntil), next - now);
    } catch {
      if (!signal.aborted) unavailable();
    }
  }

  void read();
}
