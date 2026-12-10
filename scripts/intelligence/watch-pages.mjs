import { createHash, randomUUID } from 'node:crypto';
import { appendFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { entityBySlug } from '../../config/intelligence-sources.mjs';
import { watchedPages } from '../../config/page-watch.mjs';
import { WATCH_EXTRACTOR_VERSION } from './extract-watched-page.mjs';
import { watchedPageReader } from './fetch-watched-page.mjs';

const LINE_LIMIT = 8;
const CHARACTER_LIMIT = 300;
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const snapshotHeader = `# AI News watch extractor v${WATCH_EXTRACTOR_VERSION}\n`;
const snapshotVersion = (snapshot) => Number(snapshot?.match(/^# AI News watch extractor v(\d+)\n/)?.[1] ?? 1);

class PageWatchStateError extends Error {}

async function readSnapshot(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

async function writeAtomic(path, text) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, text);
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

function lineDiff(previous, pending) {
  const diff = globalThis.Bun.spawnSync([
    'git', 'diff', '--no-index', '--no-ext-diff', '--no-textconv', '--no-color',
    '--text', '--unified=0', '--diff-algorithm=myers', '--no-indent-heuristic',
    '--output-indicator-new=+', '--output-indicator-old=-', '--', previous, pending,
  ]);
  if (diff.exitCode !== 1) throw new Error('git could not diff the snapshots');
  const result = { added: [], removed: [], truncated: false };
  let inHunk = false;
  for (const line of diff.stdout.toString().split('\n')) {
    if (line.startsWith('@@ ')) inHunk = true;
    if (!inHunk || (line[0] !== '+' && line[0] !== '-')) continue;
    const lines = line[0] === '+' ? result.added : result.removed;
    if (lines.length === LINE_LIMIT) {
      result.truncated = true;
      continue;
    }
    const characters = [...line.slice(1)];
    if (characters.length > CHARACTER_LIMIT) result.truncated = true;
    lines.push(characters.slice(0, CHARACTER_LIMIT).join(''));
  }
  return result;
}

export async function watchPages({
  root = process.cwd(), pages = watchedPages, fetchImpl, now = new Date(),
} = {}) {
  const checkedAt = now.toISOString();
  const snapshotDir = join(root, 'data', 'page-watch');
  const pendingDir = join(snapshotDir, 'pending');
  const logPath = join(root, 'src', 'data', 'page-changes.json');
  const changes = JSON.parse(await readFile(logPath, 'utf8'));
  const latest = new Map(changes.map((change) => [change.key, change]));
  const publishers = new Map(pages.map((page) => [page.key, entityBySlug(page.entity)?.name]));
  if (publishers.size !== pages.length
    || pages.some(({ key }) => !/^[a-z\d]+(?:-[a-z\d]+)*$/.test(key) || !publishers.get(key))) {
    throw new Error('watch list requires unique page keys and catalog publishers');
  }
  await mkdir(pendingDir, { recursive: true });

  const readPage = watchedPageReader(fetchImpl);
  const reads = await Promise.allSettled(pages.map(readPage));
  const results = [];

  for (const [index, page] of pages.entries()) {
    const previousPath = join(snapshotDir, `${page.key}.txt`);
    const pendingPath = join(pendingDir, `${page.key}.txt`);
    let [previous, pending] = await Promise.all([readSnapshot(previousPath), readSnapshot(pendingPath)]);
    let previousHash = previous === null ? null : sha256(previous);
    const lastChange = latest.get(page.key);

    // A re-baseline starts a new version without editing the earlier log.
    // Within a version, recover only a pending snapshot that matches an interrupted log write.
    if (lastChange && (lastChange.extractor_version ?? 1) >= snapshotVersion(previous)
      && lastChange.new_hash !== previousHash) {
      if (lastChange.previous_hash !== previousHash || pending === null || sha256(pending) !== lastChange.new_hash) {
        throw new PageWatchStateError(`${page.key} snapshot and change log disagree`);
      }
      await rename(pendingPath, previousPath);
      previous = pending;
      previousHash = lastChange.new_hash;
      pending = null;
    }

    const read = reads[index];
    let status;
    if (read.status === 'rejected') {
      await rm(pendingPath, { force: true });
      results.push({ key: page.key, status: 'failed', error: read.reason.message });
      continue;
    }

    const snapshot = snapshotHeader + read.value;
    const newHash = sha256(snapshot);
    if (previous === null || snapshotVersion(previous) < WATCH_EXTRACTOR_VERSION) {
      await writeAtomic(previousPath, snapshot);
      status = 'baseline';
    } else if (newHash === previousHash) {
      status = 'unchanged';
    } else if (pending === null || newHash !== sha256(pending)) {
      await writeAtomic(pendingPath, snapshot);
      results.push({ key: page.key, status: 'pending', bytes: Buffer.byteLength(snapshot) });
      continue;
    } else {
      changes.push({
        key: page.key,
        entity: page.entity,
        publisher: publishers.get(page.key),
        observer: 'AI News',
        name: page.name,
        url: page.url,
        detected_at: checkedAt,
        extractor_version: WATCH_EXTRACTOR_VERSION,
        previous_hash: previousHash,
        new_hash: newHash,
        ...lineDiff(previousPath, pendingPath),
      });
      await writeAtomic(logPath, `${JSON.stringify(changes, null, 2)}\n`);
      await rename(pendingPath, previousPath);
      status = 'confirmed';
    }
    await rm(pendingPath, { force: true });
    results.push({ key: page.key, status, bytes: Buffer.byteLength(snapshot) });
  }
  return results;
}

if (import.meta.main) {
  const output = globalThis.process.env.GITHUB_OUTPUT;
  try {
    for (const { key, status, bytes, error } of await watchPages()) {
      if (error) console.warn(`${key}: ${status} (${error})`);
      else console.log(`${key}: ${status} (${bytes} bytes)`);
    }
    if (output) await appendFile(output, 'state_mismatch=false\n');
  } catch (error) {
    if (output && error instanceof PageWatchStateError) await appendFile(output, 'state_mismatch=true\n');
    throw error;
  }
}
