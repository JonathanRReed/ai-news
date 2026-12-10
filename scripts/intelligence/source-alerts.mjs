import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';

const FAILURE_THRESHOLD = 4;
const ALERT_MARKER = /^<!-- ai-news-source-alert: [a-z0-9]+(?:-[a-z0-9]+)* -->$/;
const PAGE_WATCH_MARKER = '<!-- ai-news-page-watch-alert -->';
const ACTIONS_BOT = 'github-actions[bot]';
const execFileAsync = promisify(execFile);

async function githubApi(args) {
  const { stdout } = await execFileAsync('gh', ['api', ...args], { timeout: 15_000 });
  return stdout;
}

async function botIssues(endpoint, request) {
  const pages = JSON.parse(await request([
    '--paginate', '--slurp', `${endpoint}?state=all&creator=${encodeURIComponent(ACTIONS_BOT)}&per_page=100`,
  ]));
  return pages.flat().filter((issue) => issue.user.login === ACTIONS_BOT);
}

export async function syncSourceAlerts(receipt, { repository, runUrl, request = githubApi }) {
  const endpoint = `repos/${repository}/issues`;
  const alertIssues = (await botIssues(endpoint, request))
    .map((issue) => [issue.body?.split('\n', 1)[0], issue])
    .filter(([marker]) => ALERT_MARKER.test(marker));
  const issues = new Map(alertIssues);
  const activeMarkers = new Set();

  for (const { sourceKey, status, consecutiveFailures } of receipt.sources) {
    const marker = `<!-- ai-news-source-alert: ${sourceKey} -->`;
    activeMarkers.add(marker);
    const issue = issues.get(marker);
    if (status === 'success' || status === 'not_modified') {
      if (issue?.state === 'open') {
        await request(['--method', 'PATCH', `${endpoint}/${issue.number}`, '-f', 'state=closed', '-f', 'state_reason=completed']);
      }
    } else if (status === 'failed' && consecutiveFailures >= FAILURE_THRESHOLD) {
      const body = [
        marker,
        `The source has failed ${consecutiveFailures} consecutive refreshes.`,
        `[Latest refresh run](${runUrl})`,
      ].join('\n\n');
      if (!issue) {
        const title = `Source ${sourceKey} keeps failing`;
        await request(['--method', 'POST', endpoint, '-f', `title=${title}`, '-f', `body=${body}`]);
      } else if (issue.state !== 'open' || issue.body !== body) {
        await request(['--method', 'PATCH', `${endpoint}/${issue.number}`, '-f', 'state=open', '-f', `body=${body}`]);
      }
    }
  }
  for (const [marker, issue] of alertIssues) {
    if (issue.state === 'open' && !activeMarkers.has(marker)) {
      await request(['--method', 'PATCH', `${endpoint}/${issue.number}`, '-f', 'state=closed', '-f', 'state_reason=not_planned']);
    }
  }
}

export async function syncPageWatchAlert(status, { repository, runUrl, request = githubApi }) {
  const endpoint = `repos/${repository}/issues`;
  const issue = (await botIssues(endpoint, request)).find(({ body }) => body?.split('\n', 1)[0] === PAGE_WATCH_MARKER);
  if (status === 'ok') {
    if (issue?.state === 'open') {
      await request(['--method', 'PATCH', `${endpoint}/${issue.number}`, '-f', 'state=closed', '-f', 'state_reason=completed']);
    }
  } else if (issue?.state !== 'open') {
    const title = 'Page watch snapshot and change log disagree';
    const body = `${PAGE_WATCH_MARKER}\n\nThe page watch stopped. [See the failed run](${runUrl}).`;
    if (issue) {
      await request(['--method', 'PATCH', `${endpoint}/${issue.number}`, '-f', 'state=open', '-f', `body=${body}`]);
    } else {
      await request(['--method', 'POST', endpoint, '-f', `title=${title}`, '-f', `body=${body}`]);
    }
  }
}

if (import.meta.main) {
  const { argv, env } = globalThis.process;
  const options = {
    repository: env.GITHUB_REPOSITORY,
    runUrl: `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`,
  };
  if (argv[2] === '--page-watch') {
    await syncPageWatchAlert(env.PAGE_WATCH_STATE_MISMATCH === 'true' ? 'mismatch' : 'ok', options);
  } else {
    const receipt = JSON.parse(await readFile(argv[2], 'utf8'));
    await syncSourceAlerts(receipt, options);
  }
}
