import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const stylesheet = read('src/styles/fonts.css');
const faces = [...stylesheet.matchAll(/@font-face \{(.*)\}/g)].map(([, rule]) => ({
  family: rule.match(/font-family: "([^"]+)"/)[1],
  url: rule.match(/url\("([^"]+)"\)/)?.[1],
  style: `${rule.match(/font-weight: ([^;]+)/)?.[1]} ${rule.match(/font-style: ([^;]+)/)?.[1]}`,
  range: rule.match(/unicode-range: ([^;]+)/)?.[1],
}));
const first = faces.filter((face) => face.family === 'AI News Sans');
const more = faces.filter((face) => face.family === 'AI News Sans More');

function codepoints(range) {
  return range.split(', ').flatMap((part) => {
    const [start, end = start] = part.slice(2).split('-').map((hex) => Number.parseInt(hex, 16));
    return Array.from({ length: end - start + 1 }, (_, index) => start + index);
  });
}

test('every font file in the stylesheet exists', () => {
  const files = faces.filter((face) => face.url);
  expect(files).toHaveLength(14);
  for (const { url } of files) expect(existsSync(new URL(`../public${url}`, import.meta.url)), url).toBe(true);
});

// Browsers keep a font file for a year, so a changed file needs a new name.
test('the name of each split file carries a fingerprint of its content', () => {
  for (const { url } of [...first, ...more]) {
    const content = readFileSync(new URL(`../public${url}`, import.meta.url));
    expect(url).toContain(`.${createHash('sha256').update(content).digest('hex').slice(0, 8)}.woff2`);
  }
});

test('the pages preload font files that the stylesheet uses', () => {
  const preloads = [...read('src/layouts/Layout.astro').matchAll(/rel="preload" href="([^"]+\.woff2)"/g)].map(([, url]) => url);
  expect(preloads).toHaveLength(3);
  for (const url of preloads) expect(faces.map((face) => face.url)).toContain(url);
});

test('each style has a first file for every page and a second file with a limited range', () => {
  expect(first).toHaveLength(6);
  expect(more.map((face) => face.style)).toEqual(first.map((face) => face.style));
  expect(first.map((face) => face.range)).toEqual(Array(6).fill(undefined));
  expect(stylesheet).toContain('--font-sans: "AI News Sans", "AI News Sans More", ');
});

test('everyday text, Chinese, Japanese and emoji never ask for a second file', () => {
  for (const face of more) {
    const codes = new Set(codepoints(face.range));
    for (const char of 'Az09 éüñßøœ’“”–—…·×€™←→−本の🙂') expect(codes.has(char.codePointAt(0)), `${face.url} ${char}`).toBe(false);
    for (const char of 'łšďαπя\u0301') expect(codes.has(char.codePointAt(0)), `${face.url} ${char}`).toBe(true);
  }
});

test('the changed fonts keep their license and do not use the reserved name', () => {
  const license = read('public/fonts/ai-news-sans/LICENSE.txt');
  expect(license).toStartWith('AI News Sans is a changed version of Nebula Sans');
  expect(license).toContain('SIL OPEN FONT LICENSE Version 1.1');
  for (const face of faces) expect(`${face.family} ${face.url}`).not.toMatch(/nebula|source/i);
});
