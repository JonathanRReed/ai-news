import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const scripts = [
  readFileSync(new URL('./site-theme.source.js', import.meta.url), 'utf8'),
  readFileSync(new URL('../public/site-theme.js', import.meta.url), 'utf8'),
];

function boot(script, saved = null, storageBlocked = false) {
  const events = new Map();
  const root = {
    dataset: {},
    classList: { light: false, toggle(_name, enabled) { this.light = enabled; } },
    style: {},
  };
  const meta = { content: '', setAttribute(_name, value) { this.content = value; } };
  const window = { addEventListener(name, listener) { events.set(name, listener); } };
  const localStorage = {
    getItem() {
      if (storageBlocked) throw new Error('storage blocked');
      return saved;
    },
    setItem(_key, value) {
      if (storageBlocked) throw new Error('storage blocked');
      saved = value;
    },
  };
  const document = {
    documentElement: root,
    querySelector() { return meta; },
    addEventListener(name, listener) { events.set(name, listener); },
  };
  runInNewContext(script, { window, document, localStorage });
  return { window, root, meta, events, localStorage };
}

test('the readable and published theme boots agree before paint and after navigation', () => {
  for (const script of scripts) {
    const page = boot(script, 'light');
    expect(page.root.dataset.theme).toBe('light');
    expect(page.root.classList.light).toBeTrue();
    expect(page.root.style.colorScheme).toBe('light');
    expect(page.meta.content).toBe('#f4f2ee');
    page.window.__ecoTheme.toggle();
    expect(page.root.dataset.theme).toBe('dark');
    expect(page.window.__ecoTheme.get()).toBe('dark');
    page.events.get('astro:after-swap')();
    expect(page.root.dataset.theme).toBe('dark');

    const blocked = boot(script, null, true);
    expect(blocked.root.dataset.theme).toBe('dark');
    blocked.window.__ecoTheme.toggle();
    expect(blocked.root.dataset.theme).toBe('light');
    expect(blocked.window.__ecoTheme.get()).toBe('light');
    blocked.window.__ecoTheme.toggle();
    expect(blocked.root.dataset.theme).toBe('dark');
  }
});

test('restoring a page from history follows the choice made on the next page', () => {
  for (const script of scripts) {
    const page = boot(script, 'light');
    page.localStorage.setItem('theme', 'dark');
    page.events.get('pageshow')?.({ persisted: true });
    expect(page.root.dataset.theme).toBe('dark');
    expect(page.meta.content).toBe('#0a0a0a');
    page.window.__ecoTheme.toggle();
    expect(page.root.dataset.theme).toBe('light');
  }
});

test('the published theme boot can sit inside a page', () => {
  // Every page carries it in a script tag, and this text would end the tag early.
  expect(scripts[1]).not.toMatch(/<\/script|<!--/i);
});

test('the button toggles the visible theme when another tab has changed the saved choice', () => {
  for (const script of scripts) {
    const page = boot(script, 'light');
    page.localStorage.setItem('theme', 'dark');
    page.window.__ecoTheme.toggle();
    expect(page.root.dataset.theme).toBe('dark');
  }
});

test('the button still works after a failed write and a successful one', () => {
  for (const script of scripts) {
    const page = boot(script);
    const save = page.localStorage.setItem;
    page.localStorage.setItem = () => { throw new Error('storage full'); };
    page.window.__ecoTheme.toggle();
    page.localStorage.setItem = save;
    page.window.__ecoTheme.toggle();
    expect(page.window.__ecoTheme.get()).toBe('dark');
    page.window.__ecoTheme.toggle();
    expect(page.root.dataset.theme).toBe('light');
  }
});
