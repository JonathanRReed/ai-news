import { readFileSync } from 'node:fs';
import { expect, test } from 'bun:test';
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the runtime pins match the package engines and both workflows use them', () => {
  const pkg = JSON.parse(read('package.json'));
  const bunVersion = pkg.packageManager.replace(/^bun@/, '');
  const nodeVersion = read('.node-version').trim();
  expect(pkg.engines.bun).toBe(`>=${bunVersion}`);
  expect(pkg.engines.node).toBe(`>=${nodeVersion} <${Number(nodeVersion.split('.')[0]) + 1}`);
  expect(read('.nvmrc').trim()).toBe(nodeVersion);

  for (const path of ['.github/workflows/verify.yml', '.github/workflows/refresh-feeds.yml']) {
    const source = read(path);
    expect(source).toContain(`bun-version: "${bunVersion}"`);
    expect(source).toContain('node-version-file: .node-version');
  }
});
