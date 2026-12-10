import { expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { URL } from 'node:url';
import { sources } from '../../config/intelligence-sources.mjs';
import { parseAtom, parseRss } from './parse-feed.mjs';
import { parsePageMetadata } from './parse-sitemap.mjs';

const fixture = (name) => readFile(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const sourceFor = (key) => sources.find(({ sourceKey }) => sourceKey === key);

test('Sakana Atom resolves rooted links on the publisher origin and uses the published date', async () => {
  const source = sourceFor('sakana-ai-blog');
  const items = parseAtom(source, await fixture('sakana-atom.xml'));
  expect(items.map(({ url, published_at }) => ({ url, published_at }))).toEqual([{
    url: 'https://sakana.ai/sakana-namazu-small/',
    published_at: '2026-11-24T15:00:00.000Z',
  }]);
});

test('GitHub changelog selection uses the publisher’s Copilot label', async () => {
  const source = sourceFor('github-copilot-changelog');
  const items = parseRss(source, await fixture('github-copilot-rss.xml'));
  expect(items.map(({ title }) => title)).toEqual(['Severity filters for GitHub Copilot code review']);
});

test('Anthropic launch pages can use the date next to the table of contents', async () => {
  const source = sourceFor('anthropic-launch-pages');
  const html = await fixture('anthropic-opus-5-5.html');
  const url = 'https://www.anthropic.com/claude-opus-5-5';
  const options = { lastModified: '2026-12-09' };
  expect(parsePageMetadata(source, html, url, options)).toMatchObject({
    title: 'Introducing Claude Opus 5.5',
    published_at: '2026-09-22T00:00:00.000Z',
  });
  expect(parsePageMetadata(source, html.replace('September 22, 2026', 'About this launch'), url, options)).toBeNull();
});

test('Thinking Machines uses the article date and skips pages that only have a sitemap date', async () => {
  const source = sourceFor('thinking-machines-blog');
  const html = await fixture('thinking-machines-page.html');
  const url = 'https://thinkingmachines.ai/blog/a-safe-path-to-open-weights/';
  const options = { lastModified: '2026-12-09' };
  expect(parsePageMetadata(source, html, url, options)?.published_at).toBe('2026-07-31T00:00:00.000Z');
  expect(parsePageMetadata(source, html.replace('datePublished', 'dateModified'), url, options)).toBeNull();
  expect(parsePageMetadata(source, html.replace(url, 'https://thinkingmachines.ai/'), url, options)).toBeNull();
});
