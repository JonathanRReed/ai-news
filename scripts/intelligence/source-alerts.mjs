import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';

const FAILURE_THRESHOLD = 4;
const ACTIONS_BOT = 'github-actions[bot]';
const execFileAsync = promisify(execFile);

async function githubApi(args) {
  const { stdout } = await execFileAsync('gh', ['api', ...args], { timeout: 15_000 });
  return stdout;
}

export async function syncSourceAlerts(receipt, { repository, runUrl, request = githubApi }) {
  const endpoint = `repos/${repository}/issues`;
  const pages = JSON.parse(await request([
    '--paginate', '--slurp', `${endpoint}?state=all&creator=${encodeURIComponent(ACTIONS_BOT)}&per_page=100`,
  ]));
  const issues = new Map(pages.flat()
    .filter((issue) => issue.user.login === ACTIONS_BOT)
    .map((issue) => [issue.body?.split('\n', 1)[0], issue]));

  for (const { sourceKey, status, consecutiveFailures } of receipt.sources) {
    const marker = `<!-- ai-news-source-alert: ${sourceKey} -->`;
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
}

if (import.meta.main) {
  const { argv, env } = globalThis.process;
  const receipt = JSON.parse(await readFile(argv[2], 'utf8'));
  await syncSourceAlerts(receipt, {
    repository: env.GITHUB_REPOSITORY,
    runUrl: `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`,
  });
}
