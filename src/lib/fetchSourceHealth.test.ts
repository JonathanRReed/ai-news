/* global AbortController */
import { afterEach, expect, spyOn, test } from 'bun:test';
import { fetchSourceHealth } from './fetchSourceHealth.js';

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
