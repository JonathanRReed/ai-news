/* global AbortController, AbortSignal */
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
