import { describe, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { URL } from 'node:url';
import * as sourceAlerts from './source-alerts.mjs';
import { syncSourceAlerts } from './source-alerts.mjs';

const refresh = await readFile(new URL('../../.github/workflows/refresh-feeds.yml', import.meta.url), 'utf8');
const verify = await readFile(new URL('../../.github/workflows/verify.yml', import.meta.url), 'utf8');
const useArticles = await readFile(new URL('../../src/hooks/useArticles.ts', import.meta.url), 'utf8');
const packageJson = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8'));
const bunVersion = packageJson.packageManager.replace(/^bun@/, '');
const checkoutSha = 'de0fac2e4500dabe0009e67214ff5f5447ce83dd';
const setupBunSha = '0c5077e51419868618aeaa5fe8019c62421857d6';

function position(text, value) {
  const index = text.indexOf(value);
  expect(index).toBeGreaterThanOrEqual(0);
  return index;
}

describe('refresh workflow', () => {
  test('uses Bun, least privilege, and no silent ingestion failure', () => {
    expect(refresh).toContain('contents: write');
    expect(refresh).not.toContain('continue-on-error: true');
    expect(refresh).toContain(`actions/checkout@${checkoutSha}`);
    expect(refresh).toContain(`oven-sh/setup-bun@${setupBunSha}`);
    expect(refresh).not.toMatch(/uses:\s+[^\s]+@v\d/);
    expect(refresh).toContain(`bun-version: "${bunVersion}"`);
    expect(verify).toContain(`bun-version: "${bunVersion}"`);
    expect(refresh).toContain('bun install --frozen-lockfile');
    expect(refresh).toContain('SUPABASE_SERVICE_ROLE_KEY: ${{ secrets.SUPABASE_SERVICE_ROLE_KEY }}');
  });

  test('validates, ingests, exports, and verifies before committing', () => {
    const validation = position(refresh, 'bun run sources:validate');
    const ingestion = position(refresh, 'bun run ingest');
    const exportCache = position(refresh, 'bun run cache:export');
    const routeVerification = position(refresh, 'bun run verify:routes');
    const commit = position(refresh, 'Commit refreshed cache');

    expect(validation).toBeLessThan(ingestion);
    expect(ingestion).toBeLessThan(exportCache);
    expect(exportCache).toBeLessThan(routeVerification);
    expect(routeVerification).toBeLessThan(commit);
  });

  test('publishes what worked when a required source fails, then fails the job', () => {
    // Nothing is exported unless the ingestion run itself finished.
    const stop = position(refresh, "if: steps.ingest.outputs.completed != 'true'");
    const exportCache = position(refresh, 'bun run cache:export');
    const commit = position(refresh, 'Commit refreshed cache');
    // The non-zero exit is kept and reported after the commit, never swallowed.
    const report = position(refresh, "if: steps.ingest.outputs.exit_code != '0'");
    expect(position(refresh, 'bun run ingest || exit_code=$?')).toBeLessThan(stop);
    expect(stop).toBeLessThan(exportCache);
    expect(commit).toBeLessThan(report);
    expect(refresh.slice(report)).toContain('exit 1');
    expect(refresh.slice(stop, exportCache)).toContain('exit 1');
  });

  test('watches official pages after publishing the cache under the same concurrency group', () => {
    const watch = position(refresh, 'Watch official pages');
    const report = position(refresh, 'Report a failed required source');
    const step = refresh.slice(watch, report);
    expect(position(refresh, 'Commit refreshed cache')).toBeLessThan(watch);
    expect(watch).toBeLessThan(report);
    expect(refresh).toContain('concurrency:\n  group: refresh-intelligence-sources\n  cancel-in-progress: false');
    expect(step).toContain('github.ref_name == github.event.repository.default_branch');
    expect(step).toContain('timeout-minutes: 2');
    expect(step).toContain('bun scripts/intelligence/watch-pages.mjs');
    expect(step).toContain('git add -A -- data/page-watch src/data/page-changes.json\n');
    expect(step).toContain('commit --only -m "chore: refresh official page watch" -- data/page-watch src/data/page-changes.json\n');
    expect(step).toContain('git push');
    expect(step).toContain('git pull --rebase');
    expect(step).not.toContain('SUPABASE');
  });

  test('syncs source alerts after publication using the completed receipt and job token', () => {
    expect(refresh).toContain('issues: write');
    const alert = position(refresh, 'Sync source alerts');
    expect(position(refresh, 'Report a failed required source')).toBeLessThan(alert);
    const step = refresh.slice(alert);
    expect(step).toContain("!cancelled() && steps.ingest.outputs.completed == 'true'");
    expect(step).toContain('GH_TOKEN: ${{ github.token }}');
    expect(step).toContain('RECEIPT_PATH: ${{ steps.ingest.outputs.receipt_path }}');
    expect(step).toContain('bun scripts/intelligence/source-alerts.mjs "$RECEIPT_PATH"');
    expect(step).not.toContain('SUPABASE');
  });

  test('reserves part of the job timeout for publication and alerting', () => {
    expect(refresh).toContain('timeout-minutes: 22');
    expect(refresh).toMatch(/id: ingest\n\s+timeout-minutes: 15/);
    expect(refresh.slice(position(refresh, 'Sync source alerts'))).toContain('timeout-minutes: 2');
  });
});

test('source alerts wait for four failures, update one issue, close on recovery, and reopen on relapse', async () => {
  const repository = 'owner/repo';
  const runUrl = 'https://github.com/owner/repo/actions/runs/12345';
  const sourceKey = 'test-source';
  const marker = '<!-- ai-news-source-alert: test-source -->';
  const requests = [];
  let issues = [];
  const request = async (args) => {
    if (args[0] === '--paginate') return JSON.stringify([[], issues]);
    requests.push(args);
    return '';
  };
  const sync = (status, consecutiveFailures) => syncSourceAlerts({
    sources: [{ sourceKey, status, consecutiveFailures }],
  }, { repository, runUrl, request });

  await sync('failed', 3);
  expect(requests).toHaveLength(0);
  await sync('failed', 4);
  const create = requests.pop();
  expect(create.slice(0, 5)).toEqual([
    '--method', 'POST', 'repos/owner/repo/issues', '-f', 'title=Source test-source keeps failing',
  ]);
  const body = create.at(-1).slice('body='.length);
  expect(body).toBe(`${marker}\n\nThe source has failed 4 consecutive refreshes.\n\n[Latest refresh run](${runUrl})`);

  const issue = { number: 12, state: 'open', body, user: { login: 'github-actions[bot]' } };
  issues = [issue, { ...issue, number: 13, user: { login: 'some-user' } }];
  await sync('failed', 4);
  expect(requests).toHaveLength(0);
  await sync('failed', 5);
  const update = requests.pop();
  expect(update.slice(0, 5)).toEqual(['--method', 'PATCH', 'repos/owner/repo/issues/12', '-f', 'state=open']);
  expect(update.at(-1)).toContain('failed 5 consecutive refreshes');

  await sync('not_modified', 0);
  expect(requests.pop()).toEqual([
    '--method', 'PATCH', 'repos/owner/repo/issues/12', '-f', 'state=closed', '-f', 'state_reason=completed',
  ]);
  issue.state = 'closed';
  await sync('success', 0);
  expect(requests).toHaveLength(0);
  await sync('failed', 4);
  expect(requests.pop().slice(0, 5)).toEqual(['--method', 'PATCH', 'repos/owner/repo/issues/12', '-f', 'state=open']);
});

test('closes open source alerts missing from the receipt', async () => {
  const requests = [];
  const alert = (number, sourceKey, state = 'open') => ({
    number, state, body: `<!-- ai-news-source-alert: ${sourceKey} -->\n\nFailure`,
    user: { login: 'github-actions[bot]' },
  });
  await syncSourceAlerts({
    sources: [{ sourceKey: 'active', status: 'failed', consecutiveFailures: 1 }],
  }, {
    repository: 'owner/repo',
    runUrl: 'https://github.com/owner/repo/actions/runs/12345',
    request: async (args) => {
      if (args[0] === '--paginate') return JSON.stringify([
        [alert(1, 'deactivated'), alert(2, 'active'), alert(3, 'gone', 'closed')],
        [{ ...alert(4, 'unrelated'), body: 'Unrelated issue' }],
      ]);
      requests.push(args);
      return '';
    },
  });
  expect(requests).toEqual([[
    '--method', 'PATCH', 'repos/owner/repo/issues/1', '-f', 'state=closed', '-f', 'state_reason=not_planned',
  ]]);
});

describe('verification workflow', () => {
  test('has no production credentials and runs every required gate', () => {
    expect(verify).toContain('contents: read');
    expect(verify).not.toContain('SUPABASE_SERVICE_ROLE_KEY');
    expect(verify).toContain(`actions/checkout@${checkoutSha}`);
    expect(verify).toContain(`oven-sh/setup-bun@${setupBunSha}`);
    expect(verify).not.toMatch(/uses:\s+[^\s]+@v\d/);
    for (const command of [
      'bun run lint',
      'bun run check',
      'bun run test:unit',
      'bun run sources:validate',
      'bun run test:db',
      'bun run build',
      'bun run test:e2e',
    ]) {
      expect(verify).toContain(command);
    }
  });
});

describe('browser query memory boundary', () => {
  test('retains a hard maximum for loaded infinite-query pages', () => {
    expect(useArticles).toMatch(/maxPages:\s*10\b/);
  });
});

test('page watch state alerts open once and close on recovery', async () => {
  expect(refresh).toContain('steps.watch.outputs.state_mismatch');
  const calls = [];
  let issues = [];
  const request = async (args) => {
    calls.push(args);
    return JSON.stringify([issues]);
  };
  const options = { repository: 'owner/repo', runUrl: 'https://github.com/owner/repo/actions/runs/1', request };
  await sourceAlerts.syncPageWatchAlert('mismatch', options);
  expect(calls.at(-1)).toContain('POST');
  issues = [{ number: 4, user: { login: 'github-actions[bot]' }, state: 'open', body: '<!-- ai-news-page-watch-alert -->' }];
  calls.length = 0;
  await sourceAlerts.syncPageWatchAlert('mismatch', options);
  expect(calls).toHaveLength(1);
  await sourceAlerts.syncPageWatchAlert('ok', options);
  expect(calls.at(-1)).toEqual(expect.arrayContaining(['PATCH', 'repos/owner/repo/issues/4', 'state=closed']));
});

test.each(['retry', 'conflict'])('watch publication handles a concurrent push: %s', (scenario) => {
  const step = refresh.split('      - name: Watch official pages\n')[1].split('\n      - name: ')[0];
  const commands = step.split('        run: |\n')[1].replace(/^ {10}/gm, '');
  const fixture = `
    pushes=0
    bun() { return 0; }
    git() {
      case "$1" in
        diff) return 1 ;;
        push)
          echo push
          pushes=$((pushes + 1))
          [[ "$pushes" -gt 1 ]]
          ;;
        pull)
          echo "pull $2"
          [[ "$SCENARIO" != conflict ]]
          ;;
        config|commit|add) return 0 ;;
        *) return 2 ;;
      esac
    }
  `;
  const result = globalThis.Bun.spawnSync(['bash', '-e', '-c', fixture + commands], {
    env: { ...globalThis.process.env, SCENARIO: scenario },
  });
  expect(result.exitCode).toBe(scenario === 'retry' ? 0 : 1);
  const calls = result.stdout.toString().trim().split('\n');
  expect(calls.slice(0, 2)).toEqual(['push', 'pull --rebase']);
  expect(calls.filter((call) => call === 'push')).toHaveLength(scenario === 'retry' ? 2 : 1);
});
