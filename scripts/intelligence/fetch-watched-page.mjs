import { URL } from 'node:url';
import { extractWatchedPage } from './extract-watched-page.mjs';
import { cancelResponseBody, fetchExactOriginResponse, readBoundedText } from './source-policy.mjs';

const ROBOT = 'ai-news-page-watch';
const HTML_BYTES = 2 * 1024 * 1024;
const ROBOTS_BYTES = 512 * 1024;
const TIMEOUT_MS = 10_000;

function robotsPath(value) {
  return encodeURI(value).replace(/%25([\da-f]{2})/gi, (_, hex) => {
    const character = String.fromCharCode(Number.parseInt(hex, 16));
    return /[\w.~-]/.test(character) ? character : `%${hex.toUpperCase()}`;
  });
}

export function robotsAllows(text, url) {
  const groups = [];
  let group;
  for (const line of text.split(/\r?\n/)) {
    const match = line.split('#', 1)[0].match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/);
    if (!match) continue;
    const [, field, value] = match;
    switch (field.toLowerCase()) {
      case 'user-agent':
        if (!group || group.hasRules) {
          group = { agents: [], rules: [], hasRules: false };
          groups.push(group);
        }
        group.agents.push(value.toLowerCase());
        break;
      case 'allow':
      case 'disallow':
        if (!group) break;
        group.hasRules = true;
        if (value.startsWith('/')) group.rules.push({ path: value, allow: field.toLowerCase() === 'allow' });
        break;
    }
  }

  const specific = groups.filter(({ agents }) => agents.includes(ROBOT));
  const applies = specific.length ? specific : groups.filter(({ agents }) => agents.includes('*'));
  const path = robotsPath(url.pathname + url.search);
  let best = { length: -1, allow: true };
  for (const { rules } of applies) {
    for (const rule of rules) {
      const pattern = robotsPath(rule.path);
      const exact = pattern.endsWith('$');
      const parts = (exact ? pattern.slice(0, -1) : pattern).split(/\*+/);
      let end = parts[0].length;
      if (!path.startsWith(parts[0])) continue;
      let matches = true;
      for (const part of parts.slice(1, exact ? -1 : undefined)) {
        const index = path.indexOf(part, end);
        if (index === -1) { matches = false; break; }
        end = index + part.length;
      }
      if (exact) {
        const last = parts.at(-1);
        matches &&= parts.length === 1 ? end === path.length
          : path.endsWith(last) && end <= path.length - last.length;
      }
      if (!matches) continue;
      const length = parts.join('').length;
      if (length > best.length || (length === best.length && rule.allow)) {
        best = { length, allow: rule.allow };
      }
    }
  }
  return best.allow;
}

export function watchedPageReader(fetchImpl = globalThis.fetch) {
  const robotsByOrigin = new Map();
  async function request({ origin, href }, accept, maxBytes, maxRedirects) {
    const signal = globalThis.AbortSignal.timeout(TIMEOUT_MS);
    const response = await fetchExactOriginResponse(origin, href, {
      fetchImpl, signal, maxRedirects, headers: { accept, 'user-agent': `${ROBOT}/1.0` },
    });
    if (!response.ok) {
      cancelResponseBody(response);
      return { status: response.status, body: '' };
    }
    const contentType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (contentType !== accept) {
      cancelResponseBody(response);
      throw new Error(`expected ${accept}`);
    }
    return { status: response.status, body: await readBoundedText(response, maxBytes, signal) };
  }

  async function readRobots(origin) {
    const { status, body } = await request(new URL('/robots.txt', origin), 'text/plain', ROBOTS_BYTES, 3);
    if (status === 404 || status === 410) return '';
    if (status !== 200) throw new Error(`robots.txt returned HTTP ${status}`);
    return body;
  }

  return async (page) => {
    const url = new URL(page.url);
    if (url.protocol !== 'https:' || url.hash) throw new Error('expected a canonical HTTPS page URL');
    if (!robotsByOrigin.has(url.origin)) robotsByOrigin.set(url.origin, readRobots(url.origin));
    if (!robotsAllows(await robotsByOrigin.get(url.origin), url)) throw new Error('robots.txt disallows this page');
    const { status, body } = await request(url, 'text/html', HTML_BYTES, 0);
    if (status !== 200) throw new Error(`page returned HTTP ${status}`);
    return extractWatchedPage(body, page);
  };
}
