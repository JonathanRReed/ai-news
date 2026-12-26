/* global AbortController */
import { afterEach, expect, spyOn, test } from 'bun:test';
import { displayedSourceHealth, SOURCE_CHECK_MAX_AGE_MS } from './source-health.js';
import { fetchSourceHealth, watchSourceHealth } from './fetchSourceHealth.js';

const file = { read_at: '2026-12-25T18:30:00.000Z', sources: [] };
const answer = (response: Response) => spyOn(globalThis, 'fetch').mockResolvedValue(response);
const read = (options?: { fresh?: boolean }) => fetchSourceHealth(new AbortController().signal, options);

afterEach(() => { spyOn(globalThis, 'fetch').mockRestore(); });

test('reads our own file, and only a reload asks past the browser copy', async () => {
  const request = answer(Response.json(file));
  expect(await read()).toEqual(file);
  expect(request.mock.calls[0]).toEqual(['/data/source-health.json', expect.objectContaining({ cache: 'default' })]);
  answer(Response.json(file));
  await read({ fresh: true });
  expect(request.mock.calls.at(-1)?.[1]).toMatchObject({ cache: 'no-cache' });
});

test('a missing, broken or undated file is an error, not a status', async () => {
  for (const response of [
    Response.json(file, { status: 404 }),
    new Response('<!doctype html>'),
    Response.json({ sources: [] }),
    Response.json({ ...file, read_at: 'soon' }),
    Response.json({ ...file, sources: null }),
  ]) {
    answer(response);
    expect(await read().then(() => "a status", () => "an error")).toBe("an error");
  }
});

test('an open page checks again when its last success expires', async () => {
  const controller = new AbortController();
  const success = new Date(Date.now() - SOURCE_CHECK_MAX_AGE_MS + 500).toISOString();
  const snapshot = { ...file, sources: [{ active: true, health: 'healthy', last_success_at: success }] };
  const request = answer(Response.json(snapshot));
  const states: string[] = [];
  try {
    await new Promise<void>((resolve, reject) => {
      watchSourceHealth(controller.signal, () => {
        states.push(displayedSourceHealth('healthy', success));
        if (states.length === 2) resolve();
      }, reject);
    });
    expect(states).toEqual(['healthy', 'stale']);
    expect(request).toHaveBeenCalledTimes(1);
  } finally {
    controller.abort();
  }
});
