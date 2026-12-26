/* global DecompressionStream */
import { packedEntry, packedId, packPath } from '../../src/lib/packedArticle.js';

// Middleware also sees repeated slashes, which skip the [[path]] handler.
// All other paths continue through the provider handler and Pages assets.
export async function onRequest(context) {
  const url = new URL(context.request.url);
  const { request } = context;
  if (request.method !== 'GET' && request.method !== 'HEAD') return context.next();
  let pathname;
  try { pathname = decodeURIComponent(url.pathname).replace(/\/+/g, '/'); } catch { return context.next(); }
  const id = packedId(pathname);
  if (!id) return context.next();

  // Do not forward the client's validator or range to the container asset.
  const asset = await context.env.ASSETS.fetch(new URL(packPath(id), url));
  if (asset.status === 404) return context.next();
  if (!asset.ok || !asset.headers.get('content-type')?.startsWith('application/octet-stream')) {
    return new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  const entry = packedEntry(new Uint8Array(await asset.arrayBuffer()), id);
  if (!entry) return context.next();

  // Packs sit outside /data so their static responses carry the same global
  // _headers rules as articles. Discard the pack's own representation headers.
  const headers = new Headers(asset.headers);
  for (const name of ['Content-Type', 'Content-Length', 'Content-Encoding', 'Content-Disposition', 'ETag', 'Last-Modified', 'X-Robots-Tag']) {
    headers.delete(name);
  }
  if (url.hostname === 'ai-news-df6.pages.dev' || url.hostname.endsWith('.ai-news-df6.pages.dev')) {
    headers.set('X-Robots-Tag', 'noindex');
  }
  if (!pathname.endsWith('/')) {
    headers.delete('X-Server-Env');
    headers.set('Location', `/article/${id}/${url.search}`);
    return new Response(null, { status: 308, headers });
  }
  const validator = request.headers.get('If-None-Match');
  if (validator === entry.etag || validator === 'W/' + entry.etag) {
    headers.delete('X-Server-Env');
    return new Response(null, { status: 304, headers });
  }
  headers.set('ETag', entry.etag);
  headers.set('Content-Type', 'text/html; charset=utf-8');
  const body = request.method === 'HEAD' ? null : new Response(entry.gzip).body.pipeThrough(new DecompressionStream('gzip'));
  return new Response(body, { headers });
}
