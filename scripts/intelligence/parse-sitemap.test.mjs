import { describe, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { URL } from 'node:url';
import { sources } from '../../config/intelligence-sources.mjs';
import { parsePageMetadata, parseSitemap } from './parse-sitemap.mjs';

const sitemap = await readFile(new URL('./fixtures/sitemap.xml', import.meta.url), 'utf8');
const page = await readFile(new URL('./fixtures/release-page.html', import.meta.url), 'utf8');
const source = {
  sourceKey: 'example-sitemap',
  officialUrl: 'https://example.com/news',
  endpointUrl: 'https://example.com/sitemap.xml',
  includePaths: ['/news/'],
};

describe('parseSitemap', () => {
  test('keeps only declared paths on official hosts', () => {
    expect(parseSitemap(source, sitemap)).toEqual([{
      url: 'https://example.com/news/model-release',
      lastModified: '2026-08-25T10:00:00.000Z',
      isSitemap: false,
    }]);
  });

  test('drops HTTP URLs even when their host is admitted', () => {
    expect(parseSitemap(source, sitemap.replaceAll('https://example.com/', 'http://example.com/'))).toEqual([]);
  });
});

describe('parsePageMetadata', () => {
  test('extracts first-party canonical metadata', () => {
    expect(parsePageMetadata(source, page, 'https://example.com/news/model-release')).toEqual({
      external_id: 'https://example.com/news/model-release',
      title: 'Example Model Release',
      url: 'https://example.com/news/model-release',
      published_at: '2026-08-24T09:00:00.000Z',
      summary: 'A first-party description of what changed.',
      content: 'A first-party description of what changed.',
      source_url: 'https://example.com/sitemap.xml',
    });
  });

  test('preserves quotes inside a title, excerpt and canonical URL', () => {
    const html = `<link rel="canonical" href="https://example.com/news/what's-new">
      <meta property="og:title" content="What's new in Example">
      <meta name="description" content='We released "Example" today.'>
      <meta property="article:published_time" content="2026-08-25">`;
    expect(parsePageMetadata(source, html, 'https://example.com/news/post')).toMatchObject({
      url: "https://example.com/news/what's-new",
      title: "What's new in Example",
      summary: 'We released "Example" today.',
    });
  });

  test('a greater-than sign inside quoted metadata does not close the tag', () => {
    const html = `<meta property="og:title" content="What's new in models > 1B">
      <meta name="description" data-content="wrong" content='First line
        and "another" > example'>
      <meta property="article:published_time" content="2026-08-25">`;
    expect(parsePageMetadata(source, html, 'https://example.com/news/post')).toMatchObject({
      title: "What's new in models > 1B",
      summary: 'First line and "another" > example',
    });
  });

  test('a stray quote in broken metadata does not swallow the tags behind it', () => {
    const html = `<title>Launch</title><meta name="description" content="The "world's best" model">
      <meta property="article:published_time" content="2026-08-25">`;
    expect(parsePageMetadata(source, html, 'https://example.com/news/post')?.published_at).toBe('2026-08-25T00:00:00.000Z');
  });

  test('uses an article heading when Open Graph and the HTML title contain section labels', () => {
    const html = `<meta property="og:site_name" content="Example Lab">
      <meta property="og:title" content="Blog | Example Lab"><title>Latest news</title>
      <h1>Introducing <span>the new model</span></h1>`;
    expect(parsePageMetadata(source, html, 'https://example.com/news/model-release', {
      lastModified: '2026-09-30',
    })?.title).toBe('Introducing the new model');
  });

  test('uses a matching article JSON-LD headline instead of a site label', () => {
    const html = `<meta property="og:site_name" content="Example Lab">
      <meta property="og:title" content="Example Lab"><h1>News</h1>
      <script type="application/ld+json">[
        {"@type":"Article","url":"/news/unrelated","headline":"An unrelated post"},
        {"@type":"BlogPosting","url":"/news/model-release","headline":"The model is out","datePublished":"2026-09-25"}
      ]</script>`;
    expect(parsePageMetadata(source, html, 'https://example.com/news/model-release')?.title).toBe('The model is out');
  });

  test('skips section labels with no article title and canonical URLs at a section root', () => {
    const html = '<title>Latest news</title><h1>Newsroom</h1>';
    const requestUrl = 'https://example.com/news/model-release';
    const date = { lastModified: '2026-09-30' };
    expect(parsePageMetadata(source, html, requestUrl, date)).toBeNull();
    expect(parsePageMetadata(source, page.replace(
      'https://example.com/news/model-release',
      'https://example.com/news/',
    ), requestUrl, date)).toBeNull();
  });

  test('skips verified section collections inside an otherwise admitted path', () => {
    const runway = sources.find(({ sourceKey }) => sourceKey === 'runway-news');
    expect(parsePageMetadata(runway, '<h1>RNA Sessions</h1>', 'https://runway.com/research/rna-sessions', {
      lastModified: '2026-09-30',
    })).toBeNull();
  });

  const spaceXSI = sources.find(({ sourceKey }) => sourceKey === 'xai-spacexsi-news-sitemap');
  const spaceXSIUrl = 'https://spacexsi.com/news/a-new-model';
  const spaceXSITitle = '<title>A new model | SpaceX Super Intelligence</title>';
  const spaceXSISitemapEntry = { lastModified: '2026-12-09' };

  test('skips a dateless SpaceXSI page even when the sitemap supplies lastmod', () => {
    expect(parsePageMetadata(spaceXSI, spaceXSITitle, spaceXSIUrl, spaceXSISitemapEntry)).toBeNull();
  });

  test('strips the SpaceX Super Intelligence suffix from the HTML title', () => {
    const html = spaceXSITitle + '<meta property="article:published_time" content="2026-11-19">';
    expect(parsePageMetadata(spaceXSI, html, spaceXSIUrl, spaceXSISitemapEntry)).toMatchObject({
      title: 'A new model',
      published_at: '2026-11-19T00:00:00.000Z',
    });
  });

  test('rejects an insecure or off-host canonical URL', () => {
    expect(parsePageMetadata(
      source,
      page.replace(
        'https://example.com/news/model-release',
        'http://example.com/news/model-release',
      ),
      'https://example.com/news/model-release',
    )).toBeNull();
    expect(parsePageMetadata(
      source,
      page.replace(
        'https://example.com/news/model-release',
        'https://attacker.example/news/model-release',
      ),
      'https://example.com/news/model-release',
    )).toBeNull();
  });

  test('drops a publisher-wide description that says nothing about the article', () => {
    const generic = 'The most powerful AI platform for enterprises. Customize, fine-tune, and deploy AI assistants, autonomous agents, and multimodal AI with open models.';
    const html = page.replace('A first-party description of what changed.', generic);
    const result = parsePageMetadata(
      { ...source, sourceKey: 'mistral-sitemap' },
      html,
      'https://example.com/news/model-release',
    );
    expect(result?.summary).toBe('');
    expect(result?.content).toBe('');
  });
});

test('uses article JSON-LD publication time before sitemap modification time', () => {
  const html = '<title>Updated article</title><script type="application/ld+json">' + JSON.stringify({ '@graph': [
    { '@type': 'Organization', datePublished: '2000-01-01' },
    { '@type': 'BlogPosting', mainEntityOfPage: { '@id': 'https://example.com/news/model-release' }, datePublished: '2025-01-29T15:38:00Z', dateModified: '2026-10-15T18:58:00Z' },
  ] }) + '</script>';
  expect(parsePageMetadata(source, html, 'https://example.com/news/model-release', { lastModified: '2026-09-30' })?.published_at).toBe('2025-01-29T15:38:00.000Z');
});

test('ignores malformed and unrelated structured articles', () => {
  const html = '<title>Current article</title><script type="application/ld+json">{invalid</script><script type="application/ld+json">' + JSON.stringify({ '@type': 'NewsArticle', url: 'https://example.com/news/another', datePublished: '2000-01-01' }) + '</script>';
  expect(parsePageMetadata(source, html, 'https://example.com/news/model-release', { lastModified: '2026-09-30' })?.published_at).toBe('2026-09-30T00:00:00.000Z');
});

test('matches article identity fragments without replacing publication time with modification time', () => {
  for (const identity of ['https://example.com/news/model-release#webpage', '/news/model-release#article', '#webpage']) {
    const html = '<title>Current article</title><script type="application/ld+json">' + JSON.stringify({ '@type': 'BlogPosting', mainEntityOfPage: { '@id': identity }, datePublished: '2025-01-29' }) + '</script>';
    expect(parsePageMetadata(source, html, 'https://example.com/news/model-release', { lastModified: '2026-10-15' })?.published_at).toBe('2025-01-29T00:00:00.000Z');
  }
});

test('article identity normalization preserves host, path and query checks', () => {
  for (const identity of ['https://attacker.example/news/model-release#webpage', 'http://example.com/news/model-release#article', 'https://example.com/news/other#article', 'https://example.com/news/model-release?other=1#article']) {
    const html = '<title>Current article</title><script type="application/ld+json">' + JSON.stringify({ '@type': 'BlogPosting', mainEntityOfPage: { '@id': identity }, datePublished: '2000-01-01' }) + '</script>';
    expect(parsePageMetadata(source, html, 'https://example.com/news/model-release', { lastModified: '2026-10-15' })?.published_at).toBe('2026-10-15T00:00:00.000Z');
  }
});


test('invalid higher-priority date metadata does not hide a valid publication date', () => {
  const html = '<title>Current article</title><meta property="article:published_time" content="not a date"><script type="application/ld+json">' + JSON.stringify({
    '@type': 'Article',
    url: 'https://example.com/news/model-release#article',
    datePublished: '2025-01-29',
  }) + '</script>';
  expect(parsePageMetadata(source, html, 'https://example.com/news/model-release', { lastModified: '2026-10-15' })?.published_at).toBe('2025-01-29T00:00:00.000Z');
});

test('publication date fallback preserves priority and rejects all-invalid dates', () => {
  const html = '<title>Current article</title><meta property="article:published_time" content="2025-02-01"><meta name="datePublished" content="2025-01-01">';
  const parse = content => parsePageMetadata(source, content, 'https://example.com/news/model-release', { lastModified: '2026-10-15' })?.published_at;
  expect(parse(html)).toBe('2025-02-01T00:00:00.000Z');
  expect(parse(html.replace('2025-02-01', 'invalid'))).toBe('2025-01-01T00:00:00.000Z');
  expect(parse(html.replace('2025-02-01', 'invalid').replace('2025-01-01', 'invalid'))).toBe('2026-10-15T00:00:00.000Z');
  expect(parsePageMetadata(source, '<title>Missing dates</title>', 'https://example.com/news/model-release', { lastModified: 'invalid' })).toBeNull();
});

describe('bounded sitemap paths', () => {
  const urlset = (paths) => `<?xml version="1.0"?><urlset>${paths.map((path) => (
    `<url><loc>https://example.com${path}</loc><lastmod>2026-11-20</lastmod></url>`
  )).join('')}</urlset>`;
  const paths = (currentSource, entries) => parseSitemap(currentSource, urlset(entries))
    .map(({ url }) => new URL(url).pathname);

  test('a section prefix admits pages inside the section but not the section index', () => {
    const blogSource = { ...source, includePaths: ['/en/blog/model/'] };
    expect(paths(blogSource, [
      '/en/blog/model/',
      '/en/blog/model',
      '/en/blog/model/GLM-5.4/',
      '/en/blog/tutorial/M11W5A/',
    ])).toEqual(['/en/blog/model/GLM-5.4/']);
  });

  test('a root slug prefix admits single root-level pages only', () => {
    const launchSource = { ...source, includePaths: ['/claude-'] };
    expect(paths(launchSource, [
      '/claude-fable-and-mythos-5-2',
      '/claude-corps',
      '/claude-corps/fellow',
      '/claude-',
      '/news/claude-opus-5-5',
      '/careers',
    ]).sort()).toEqual(['/claude-corps', '/claude-fable-and-mythos-5-2']);
  });
});

describe('root-level launch pages date themselves', () => {
  const launchSource = {
    sourceKey: 'example-launch-pages',
    officialUrl: 'https://example.com/news',
    endpointUrl: 'https://example.com/sitemap.xml',
    includePaths: ['/claude-'],
  };
  const launchPage = (body) => `<html><head>
    <link rel="canonical" href="https://example.com/claude-example-5-2"/>
    <meta property="og:title" content="Introducing Claude Example 5.2"/>
    </head><body>${body}</body></html>`;
  const parse = (body) => parsePageMetadata(
    launchSource,
    launchPage(body),
    'https://example.com/claude-example-5-2',
    { lastModified: '2026-11-11T18:10:20.077Z' },
  );

  test('uses the page time element, not sitemap lastmod', () => {
    expect(parse('<time dateTime="2026-11-09">November 9, 2026</time>')).toMatchObject({
      title: 'Introducing Claude Example 5.2',
      url: 'https://example.com/claude-example-5-2',
      published_at: '2026-11-09T00:00:00.000Z',
    });
  });

  test('skips a page without its own date instead of falling back to lastmod', () => {
    expect(parse('<p>Program details</p>')).toBeNull();
  });

  test('skips a page whose time elements disagree', () => {
    expect(parse('<time dateTime="2026-11-09"></time><time datetime="2026-10-01"></time>')).toBeNull();
  });

  test('section pages keep their existing date rules', () => {
    const sectionPage = launchPage('<time dateTime="2026-11-09"></time>')
      .replace('https://example.com/claude-example-5-2', 'https://example.com/news/example');
    expect(parsePageMetadata(source, sectionPage, 'https://example.com/news/example', {
      lastModified: '2026-11-11T00:00:00.000Z',
    })?.published_at).toBe('2026-11-11T00:00:00.000Z');
  });
});

test('Z.AI model blog pages date from the page and drop the site title suffix', () => {
  const zSource = {
    sourceKey: 'z-ai-model-blog',
    officialUrl: 'https://autoclaw.z.ai/en/blog/model/',
    endpointUrl: 'https://autoclaw.z.ai/sitemap.xml',
    includePaths: ['/en/blog/model/'],
  };
  const post = `<html><head>
    <link rel="canonical" href="https://autoclaw.z.ai/en/blog/model/GLM-5.4/">
    <meta property="og:title" content="Meet GLM-5.4 in AutoClaw. | AutoClaw Blog">
    <meta property="article:published_time" content="2026-11-23T09:39:22.000Z">
    </head></html>`;
  const index = `<html><head>
    <link rel="canonical" href="https://autoclaw.z.ai/en/blog/model/">
    <meta property="og:title" content="AutoClaw Models | GLM-5.4 and AI Agent Model Capabilities">
    </head></html>`;
  expect(parsePageMetadata(zSource, post, 'https://autoclaw.z.ai/en/blog/model/GLM-5.4/', {
    lastModified: '2026-11-30T00:00:00.000Z',
  })).toMatchObject({ title: 'Meet GLM-5.4 in AutoClaw.', published_at: '2026-11-23T09:39:22.000Z' });
  expect(parsePageMetadata(zSource, index, 'https://autoclaw.z.ai/en/blog/model/', {
    lastModified: '2026-11-23T00:00:00.000Z',
  })).toBeNull();
});

test('keeps the page title when section Open Graph metadata accompanies an unidentified sidebar article', () => {
  const html = `<meta property="og:title" content="News">
    <title>The first-party headline</title><h1>The first-party headline</h1>
    <script type="application/ld+json">
      {"@type":"NewsArticle","headline":"Unrelated sidebar article"}
    </script>`;
  expect(parsePageMetadata(source, html, 'https://example.com/news/model-release', {
    lastModified: '2026-09-30',
  })?.title).toBe('The first-party headline');
});

test('accepts a canonical JSON-LD node identified by @id even if url is unrelated', () => {
  const html = `<meta property="og:title" content="Blog"><h1>The fallback</h1>
    <meta property="article:published_time" content="2026-09-25">
    <script type="application/ld+json">
      {"@type":"Article","url":"/news/unrelated","@id":"/news/model-release#article","headline":"The identified headline","datePublished":"2026-09-25"}
    </script>`;
  expect(parsePageMetadata(source, html, 'https://example.com/news/model-release')?.title).toBe('The identified headline');
});

test('a JSON-LD date belongs to the same article as its headline', () => {
  const html = `<title>News</title><script type="application/ld+json">{"@graph":[
    {"@type":"Article","@id":"/news/other#article","headline":"Other","datePublished":"2020-01-01"},
    {"@type":"Article","mainEntityOfPage":{"url":"/news/model-release"},"headline":"Launch","datePublished":"2026-08-25"}
  ]}</script>`;
  expect(parsePageMetadata(source, html, 'https://example.com/news/model-release')).toMatchObject({
    title: 'Launch',
    published_at: '2026-08-25T00:00:00.000Z',
  });
});

test('a matching mainEntityOfPage URL can date a page without a sitemap date', () => {
  const html = `<title>Launch</title><script type="application/ld+json">
    {"@type":"BlogPosting","mainEntityOfPage":{"url":"/news/model-release#page"},"datePublished":"2026-08-25"}
  </script>`;
  expect(parsePageMetadata(source, html, 'https://example.com/news/model-release')?.published_at)
    .toBe('2026-08-25T00:00:00.000Z');
});

test('prefers a dated page match over an unidentified article but keeps a standalone date', () => {
  const page = 'https://example.com/news/post';
  const anonymous = { '@type': 'Article', datePublished: '2020-01-01' };
  const current = { '@type': 'Article', '@id': '#article', datePublished: '2026-08-25' };
  const date = (items) => parsePageMetadata(source,
    `<title>Launch</title><script type="application/ld+json">${JSON.stringify(items)}</script>`, page,
  )?.published_at;
  expect(date([anonymous])).toBe('2020-01-01T00:00:00.000Z');
  expect(date([anonymous, current])).toBe('2026-08-25T00:00:00.000Z');
});
