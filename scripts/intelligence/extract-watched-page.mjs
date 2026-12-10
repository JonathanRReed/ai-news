import { URL } from 'node:url';

export const WATCH_EXTRACTOR_VERSION = 2;

const HTML_NOISE = [
  'nav', '[role="navigation"]', '[role="toolbar"]', 'footer', 'script', 'style',
  'template', 'svg', '[aria-hidden="true"]', '[hidden]:not([data-content-switcher-pane])', '.last-updated',
  '[data-last-updated]', '[data-build-timestamp]',
].join(', ');
const BLOCKS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li', 'div', 'section', 'blockquote', 'pre', 'dd', 'dt'];
const SNAPSHOT_LIMIT = 128 * 1024;
const TRACKING_PARAMETER = /^(?:utm_.*|fbclid|gclid|trk|cachebuster|cb|_)$/i;
const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ensp: ' ', emsp: ' ',
  thinsp: ' ', lrm: '', rlm: '', shy: '', ndash: '–', mdash: '—', hellip: '…',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', middot: '·', times: '×',
};

function decodeText(raw) {
  return raw.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
    if (entity[0] !== '#') return Object.hasOwn(ENTITIES, entity) ? ENTITIES[entity] : match;
    const code = /^#x/i.test(entity) ? Number.parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)
      ? String.fromCodePoint(code) : '\uFFFD';
  });
}

function normalizeText(raw) {
  return decodeText(raw)
    .replace(/\p{Cc}/gu, (character) => (/\s/.test(character) ? ' ' : ''))
    .replace(/[\u200B-\u200F\uFEFF\uE000-\uF8FF]/g, '')
    .replace(/https?:\/\/[^\s<>"']*[^\s<>"'.,;:!?)]/g, (url) => url
      .replace(/([?&])(?:utm_\w+|fbclid|gclid|trk|cachebuster|cb|_)=[^&#]*/gi, '$1')
      .replace(/\?&+/, '?').replace(/&{2,}/g, '&').replace(/[?&](?=#|$)/, ''))
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();
}

function linkDestination(href, pageUrl) {
  if (!href?.trim()) return null;
  try {
    const url = new URL(decodeText(href), pageUrl);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
    for (const key of [...url.searchParams.keys()]) {
      if (TRACKING_PARAMETER.test(key)) url.searchParams.delete(key);
    }
    return url.href;
  } catch {
    return null;
  }
}

function htmlLines(html, selector, pageUrl, ignore) {
  const within = (...tags) => tags.map((tag) => `${selector} ${tag}`).join(', ');
  let roots = 0;
  let pending = '';
  let cells = null;
  const lines = [];
  const flush = () => {
    if (cells) {
      pending += ' ';
    } else {
      const line = normalizeText(pending);
      if (line) lines.push(line);
      pending = '';
    }
  };
  const cleaned = new globalThis.HTMLRewriter().on([HTML_NOISE, ignore].filter(Boolean).join(', '), {
    element(element) { element.remove(); },
  }).transform(html);
  new globalThis.HTMLRewriter()
    .on(selector, {
      element(element) { roots++; element.onEndTag(flush); },
      text(text) { pending += text.text; },
    })
    .on(within(...BLOCKS), {
      element(element) { flush(); element.onEndTag(flush); },
    })
    .on(within('br', 'td > span.flex > span', 'th > span.flex > span'), {
      element() { pending += ' '; },
    })
    .on(within('a[href]'), {
      element(element) {
        const destination = linkDestination(element.getAttribute('href'), pageUrl);
        if (destination) element.onEndTag(() => { pending += ` <${destination}>`; });
      },
    })
    .on(within('tr'), {
      element(element) {
        flush();
        cells = [];
        element.onEndTag(() => {
          if (cells?.some(Boolean)) lines.push(cells.join(' | ').trimEnd());
          cells = null;
          pending = '';
        });
      },
    })
    .on(within('td', 'th'), {
      element(element) {
        if (!cells) return;
        pending = '';
        element.onEndTag(() => { cells?.push(normalizeText(pending)); pending = ''; });
      },
    })
    .transform(cleaned);
  if (roots !== 1 || lines.length < 2) throw new Error('expected one nonempty content section');
  return lines;
}

function geminiHtml(html, selector) {
  let raw = '';
  new globalThis.HTMLRewriter().on(selector, {
    text(text) { raw += text.text; },
  }).transform(html);
  const documents = [...raw.matchAll(/<pre>([\s\S]*?)<\/pre>/gi)];
  if (documents.length !== 1) throw new Error('expected one Gemini fallback document');

  const markdown = decodeText(documents[0][1])
    .replace(/^> ## AI Agent Context[^\n]*\n(?:>[^\n]*\n)*/, '')
    .replace(/\{% table\s*%\}([\s\S]*?)\{% \/table\s*%\}/g, (_, table) => {
      const rows = table.trim().split(/\n\s*---\s*\n/).map((row) => row
        .trim().split(/(?:^|\n)\s*\* +/).slice(1)
        .map((cell) => cell.trim().replace(/\s+/g, ' ').replace(/(?<!\\)\|/g, '\\|')));
      if (rows.length < 2 || !rows[0].length) throw new Error('could not read Gemini pricing table');
      rows.splice(1, 0, rows[0].map(() => '---'));
      return `\n\n${rows.map((row) => `| ${row.join(' | ')} |`).join('\n')}\n\n`;
    })
    .replace(/\{% (?:card|tab)\s+([^%]*)%\}/g, (_, attributes) => {
      const title = attributes.match(/(?:^|\s)title="([^"]*)"/)?.[1];
      const description = attributes.match(/(?:^|\s)description="([^"]*)"/)?.[1];
      return title ? `\n\n#### ${title}\n\n${description ?? ''}\n\n` : '';
    })
    .replace(/\{%\s+\/?[\w-]+[\s\S]*?%\}/g, '')
    .replace(/^ +/gm, '');
  if (!/^# \S/m.test(markdown)) throw new Error('Gemini fallback has no page title');
  return `<main>${globalThis.Bun.markdown.html(markdown)}</main>`;
}

export function extractWatchedPage(html, page) {
  const lines = page.format === 'gemini-markdown'
    ? htmlLines(geminiHtml(html, page.selector), 'main', page.url)
    : htmlLines(html, page.selector, page.url, page.ignore);
  const snapshot = `${lines.join('\n')}\n`;
  if (Buffer.byteLength(snapshot) > SNAPSHOT_LIMIT) throw new Error('normalized snapshot exceeded size limit');
  return snapshot;
}
