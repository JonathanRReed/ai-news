import { expect, test } from 'bun:test';
import { gzipSync } from 'node:zlib';
import { onRequest } from '../functions/article/_middleware.js';

const id = '0a8aedb6-46bc-5c62-84be-e20dacf7921b';
const page = '<title>Résumé</title>正文';
const data = gzipSync(page);
const index = { [id]: [2, data.length, 'abc'] };
const pack = Buffer.concat([Buffer.from(JSON.stringify(index) + '\n'), Buffer.from('xx'), data, Buffer.from('yy')]);
const headers = {
  'Content-Type': 'application/octet-stream',
  'Cache-Control': 'public, max-age=300, must-revalidate, stale-while-revalidate=86400',
  'Content-Security-Policy': "default-src 'self'",
  'X-Robots-Tag': 'noindex',
  ETag: '"pack"',
};

function article(path, init, host = 'ai-news.helloworldfirm.com') {
  return onRequest({
    request: new Request(`https://${host}/article/${path}`, init),
    env: { ASSETS: { fetch: async () => new Response(pack, { headers }) } },
    next: () => new Response('not found', { status: 404 }),
  });
}

test('a packed URL serves just its HTML with the page headers and validator', async () => {
  const response = await article(id + '/?ref=test');
  expect(response.status).toBe(200);
  expect(await response.text()).toBe(page);
  expect(response.headers.get('content-type')).toMatch(/^text\/html/i);
  expect(response.headers.get('content-security-policy')).toBe(headers['Content-Security-Policy']);
  expect(response.headers.get('cache-control')).toBe(headers['Cache-Control']);
  expect(response.headers.get('etag')).toBe('"abc"');
  expect(response.headers.has('x-robots-tag')).toBe(false);
  const preview = await article(id + '/', {}, 'branch.ai-news-df6.pages.dev');
  expect(preview.headers.get('x-robots-tag')).toBe('noindex');
});

test('packed URLs preserve slash redirects, HEAD, conditional requests and missing routes', async () => {
  for (const suffix of ['', '/index.html']) {
    const response = await article(id + suffix + '?x=1', { method: 'HEAD' });
    expect(response.status).toBe(308);
    expect(response.headers.get('location')).toBe(`/article/${id}/?x=1`);
  }
  expect(await (await article(id + '//')).text()).toBe(page);
  const head = await article(id + '/', { method: 'HEAD' });
  expect(head.status).toBe(200);
  expect(head.headers.get('etag')).toBe('"abc"');
  expect(await head.text()).toBe('');
  for (const tag of ['"abc"', 'W/"abc"']) {
    const cached = await article(id + '/', { headers: { 'If-None-Match': tag } });
    expect(cached.status).toBe(304);
    expect(await cached.text()).toBe('');
  }
  expect((await article(id + '/', { headers: { 'If-None-Match': '"pack"' } })).status).toBe(200);
  for (const path of [id + '/nested/', id.slice(0, -1) + 'c/', 'bogus/']) {
    expect((await article(path)).status).toBe(404);
  }
});

test('an unavailable pack does not turn an article into a cacheable 404', async () => {
  const response = await onRequest({
    request: new Request(`https://ai-news.helloworldfirm.com/article/${id}/`),
    env: { ASSETS: { fetch: async () => new Response(null, { status: 500 }) } },
    next: () => new Response(null, { status: 404 }),
  });
  expect(response.status).toBe(503);
  expect(response.headers.get('cache-control')).toBe('no-store');
});
