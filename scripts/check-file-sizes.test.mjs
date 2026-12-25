import { test, expect } from 'bun:test';
import { mkdtemp, mkdir, readFile, truncate, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_FILE_BYTES } from './check-file-sizes.mjs';

const script = join(import.meta.dir, 'check-file-sizes.mjs');

test('the build stops on a file that is close to the Cloudflare Pages limit', async () => {
  const root = await mkdtemp(join(tmpdir(), 'news-sizes-'));
  const check = () => {
    const run = globalThis.Bun.spawnSync([process.execPath, script, root]);
    return { code: run.exitCode, error: run.stderr.toString() };
  };
  try {
    await mkdir(join(root, 'data'));
    const file = join(root, 'data/export.json');
    await writeFile(file, '');
    await truncate(file, MAX_FILE_BYTES);
    expect(check()).toEqual({ code: 0, error: '' });
    await truncate(file, MAX_FILE_BYTES + 1);
    const { code, error } = check();
    expect(code).toBe(1);
    expect(error).toContain('data/export.json is 20.0 MiB');
    expect(error).toContain('Cloudflare Pages refuses');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('the site build runs the size check on what it publishes', async () => {
  const { scripts } = JSON.parse(await readFile(join(import.meta.dir, '../package.json'), 'utf8'));
  expect(scripts.build).toContain('astro build && bun scripts/check-file-sizes.mjs &&');
});
