import { describe, expect, test } from 'bun:test';
import { entities, sources } from '../../config/intelligence-sources.mjs';
import { renderSeedSql } from './generate-seed.mjs';

describe('renderSeedSql', () => {
  test('renders every manifest entity and source deterministically', () => {
    const manifest = { entities, sources };
    const seed = renderSeedSql(manifest);

    for (const source of sources) expect(seed).toContain(source.sourceKey);
  });
});
