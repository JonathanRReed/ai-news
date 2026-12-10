import process from 'node:process';
import corrections from '../../src/data/title-corrections.json' with { type: 'json' };
import { sources } from '../../config/intelligence-sources.mjs';
import { parsePageTitle } from './parse-sitemap.mjs';
import { fetchAdmittedResponse, readBoundedText } from './source-policy.mjs';

for (const { sourceKey, url, title } of corrections) {
  const source = sources.find((entry) => entry.sourceKey === sourceKey);
  const response = await fetchAdmittedResponse(source, url, {
    headers: { accept: 'text/html', 'user-agent': process.env.VERIFY_USER_AGENT || 'AI News Metadata Verifier/1.0' },
  });
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
  const html = await readBoundedText(response, 2 * 1024 * 1024);
  const actual = parsePageTitle(source, html, url);
  if (actual !== title) throw new Error(`${url} returned title ${JSON.stringify(actual)}`);
  process.stdout.write(`${url}  ${title}\n`);
}
