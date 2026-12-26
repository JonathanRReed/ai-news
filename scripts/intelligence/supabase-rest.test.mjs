import { describe, expect, test } from 'bun:test';
import { createAdminClient } from './supabase-rest.mjs';

const serviceRoleKey = 'service-role-secret-for-tests';

describe('createAdminClient', () => {
  test('times out if Supabase sends headers and stalls the response body', async () => {
    let calls = 0;
    const client = createAdminClient({
      url: 'https://local-fixture.example',
      serviceRoleKey: 'test-key',
      requestTimeoutMs: 50,
      fetchImpl: async () => {
        calls += 1;
        return new globalThis.Response(new globalThis.ReadableStream());
      },
    });

    await expect(client.rpc('record_intelligence_source_run')).rejects.toThrow('Supabase network request failed');
    expect(calls).toBe(1);
  }, 1_500);

  test('repeats a lost request, but never an RPC that could run twice', async () => {
    const lost = () => { throw new TypeError('connection reset'); };
    const status = (code) => () => new Response('', { status: code });
    const attempts = async (answers, call) => {
      let calls = 0;
      const client = createAdminClient({
        url: 'https://example.supabase.co',
        serviceRoleKey,
        retryDelaysMs: [0, 0],
        fetchImpl: async () => answers[Math.min(calls++, answers.length - 1)](),
      });
      const failed = await call(client).then(() => false, () => true);
      return { calls, failed };
    };
    const ok = status(204);
    const patch = (client) => client.patchRows('sources', { id: 'eq.1' }, { etag: null });

    expect(await attempts([lost, ok], patch)).toEqual({ calls: 2, failed: false });
    expect(await attempts([lost, status(503), ok], patch)).toEqual({ calls: 3, failed: false });
    expect(await attempts([lost], patch)).toEqual({ calls: 3, failed: true });
    expect(await attempts([status(408), ok], patch)).toEqual({ calls: 2, failed: false });
    expect(await attempts([status(429), ok], patch)).toEqual({ calls: 2, failed: false });
    expect(await attempts([status(409), ok], patch)).toEqual({ calls: 1, failed: true });
    expect(await attempts([lost, ok], (client) => client.upsertRows('events', [{ id: '1' }]))).toEqual({ calls: 2, failed: false });
    expect(await attempts([lost, ok], (client) => client.selectRows('sources'))).toEqual({ calls: 2, failed: false });
    expect(await attempts([lost, ok], (client) => client.rpc('start_intelligence_ingestion'))).toEqual({ calls: 1, failed: true });
    expect(await attempts([lost, ok], (client) => client.rpc('finish_intelligence_ingestion', {}, { repeatable: true })))
      .toEqual({ calls: 2, failed: false });
  });

  test.each(['', 'null', '[{"id":', '{"error":"failure"}', '<html>'])(
    'a malformed success after a lost read is not an empty page: %s', async (body) => {
      let calls = 0;
      const client = createAdminClient({
        url: 'https://example.supabase.co',
        serviceRoleKey,
        retryDelaysMs: [0, 0],
        fetchImpl: async () => {
          if (++calls === 1) throw new TypeError('connection reset');
          return new Response(body);
        },
      });
      await expect(client.selectRows('sources')).rejects.toThrow('expected a list of rows');
      expect(calls).toBe(2);
    },
  );

  test('repeats without being asked to, and stops when the whole database is down', async () => {
    let calls = 0;
    let down = false;
    const client = (options) => createAdminClient({
      url: 'https://example.supabase.co',
      serviceRoleKey,
      fetchImpl: async () => new Response(null, { status: calls++ === 0 || down ? 503 : 204 }),
      ...options,
    });
    const patch = (target) => target.patchRows('sources', { id: 'eq.1' }, { etag: null });

    await patch(client());
    expect(calls).toBe(2);

    down = true;
    calls = 0;
    const offline = client({ retryDelaysMs: [0, 0] });
    for (let source = 0; source < 66; source++) await expect(patch(offline)).rejects.toThrow('HTTP 503');
    expect(calls).toBe(66 + 8);
  }, 3_000);

  test('batches upserts and sends the service credential only in headers', async () => {
    const calls = [];
    const client = createAdminClient({
      url: 'https://example.supabase.co',
      serviceRoleKey,
      fetchImpl: async (url, options) => {
        calls.push({ url, options });
        return new Response('', { status: 201 });
      },
    });

    await client.upsertRows(
      'content_items',
      Array.from({ length: 501 }, (_, index) => ({ id: `${index}` })),
      { onConflict: 'canonical_url' },
    );

    expect(calls).toHaveLength(3);
    expect(calls.map(({ options }) => JSON.parse(options.body).length)).toEqual([250, 250, 1]);
    expect(calls[0].url).toBe(
      'https://example.supabase.co/rest/v1/content_items?on_conflict=canonical_url',
    );
    expect(calls[0].options.headers.authorization).toBe(`Bearer ${serviceRoleKey}`);
    expect(calls[0].options.headers.prefer).toBe('resolution=merge-duplicates,return=minimal');
    expect(calls[0].url).not.toContain(serviceRoleKey);
  });

  test('never includes a service credential in thrown errors', async () => {
    const client = createAdminClient({
      url: 'https://example.supabase.co',
      serviceRoleKey,
      retryDelaysMs: [],
      fetchImpl: async () => new Response(`database said ${serviceRoleKey}`, { status: 500 }),
    });

    let message = '';
    try {
      await client.selectRows('sources', { select: 'id' });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).toContain('HTTP 500');
    expect(message).not.toContain(serviceRoleKey);
  });

  test('sends insert-only conflict resolution when requested', async () => {
    let headers;
    const client = createAdminClient({
      url: 'https://example.supabase.co',
      serviceRoleKey,
      fetchImpl: async (_url, options) => {
        headers = options.headers;
        return new Response('', { status: 201 });
      },
    });

    await client.upsertRows('content_items', [{ canonical_url: 'https://example.com/item' }], {
      onConflict: 'canonical_url',
      ignoreDuplicates: true,
    });
    expect(headers.prefer).toBe('resolution=ignore-duplicates,return=minimal');
  });

  test('supports service-role RPC calls without exposing the key in the payload', async () => {
    let call;
    const client = createAdminClient({
      url: 'https://example.supabase.co/',
      serviceRoleKey,
      fetchImpl: async (url, options) => {
        call = { url, options };
        return Response.json('run-id');
      },
    });

    const result = await client.rpc('start_intelligence_ingestion', {
      p_trigger_source: 'manual',
      p_source_count: 2,
    });

    expect(result).toBe('run-id');
    expect(call.url).toBe(
      'https://example.supabase.co/rest/v1/rpc/start_intelligence_ingestion',
    );
    expect(call.options.body).not.toContain(serviceRoleKey);
  });

  test('blocks a cross-origin redirect before forwarding the service credential', async () => {
    const calls = [];
    const client = createAdminClient({
      url: 'https://example.supabase.co',
      serviceRoleKey,
      fetchImpl: async (url, options) => {
        calls.push({ url: String(url), options });
        return new Response(null, {
          status: 302,
          headers: { location: 'https://attacker.example/collect' },
        });
      },
    });

    await expect(client.selectRows('sources', { select: 'id' }))
      .rejects.toThrow('Supabase network request failed');
    expect(calls).toHaveLength(1);
    expect(calls[0].options.redirect).toBe('manual');
  });
});
