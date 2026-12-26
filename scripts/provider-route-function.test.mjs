import { expect, test } from 'bun:test';
import { onRequest } from '../functions/article/[[path]].js';
import { onRequest as middleware } from '../functions/article/_middleware.js';

const table = {
  redirects: { 'provider-aaaaaaaaaaaaaaaaaa': '/article/current-id/' },
  live: ['provider-bbbbbbbbbbbbbbbbbb'],
};

function context(path, { tableResponse = Response.json(table), method = 'GET' } = {}) {
  let nextCalls = 0;
  return {
    request: new Request(`https://ai-news.helloworldfirm.com${path}`, { method }),
    env: { ASSETS: { fetch: async () => tableResponse.clone() } },
    next: async () => { nextCalls += 1; return new Response('static', { status: 200 }); },
    get nextCalls() { return nextCalls; },
  };
}

test('moved provider routes redirect permanently to the current page', async () => {
  const response = await onRequest(context('/article/provider-aaaaaaaaaaaaaaaaaa/'));
  expect(response.status).toBe(301);
  expect(response.headers.get('location')).toBe('https://ai-news.helloworldfirm.com/article/current-id/');
});

test('provider routes that are still pages are served as they are', async () => {
  const ctx = context('/article/provider-bbbbbbbbbbbbbbbbbb/');
  const response = await onRequest(ctx);
  expect(response.status).toBe(200);
  expect(ctx.nextCalls).toBe(1);
});

test('provider routes with no current source are gone', async () => {
  for (const method of ['GET', 'HEAD']) {
    const response = await onRequest(context('/article/provider-cccccccccccccccccc', { method }));
    expect(response.status).toBe(410);
    expect(response.headers.get('x-robots-tag')).toBe('noindex');
  }
});

test('other article paths fall through to the static site', async () => {
  const other = context('/article/0a8aedb6-46bc-5c62-84be-e20dacf7921b/');
  expect((await onRequest(other)).status).toBe(200);
  expect(other.nextCalls).toBe(1);
});

test('article middleware passes provider IDs through to their existing handler', async () => {
  const provider = context('/article/provider-aaaaaaaaaaaaaaaaaa/');
  const response = await middleware({ ...provider, next: () => onRequest(provider) });
  expect(response.status).toBe(301);
  expect(response.headers.get('location')).toBe('https://ai-news.helloworldfirm.com/article/current-id/');
});
