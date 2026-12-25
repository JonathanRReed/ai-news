import { readdir, stat } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const MIB = 1024 * 1024;
// Cloudflare Pages refuses the whole deploy when one file is over 25 MiB. Stop earlier, while there is time to act.
export const MAX_FILE_BYTES = 20 * MIB;

export async function oversizedFiles(directory, limit = MAX_FILE_BYTES) {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  const sizes = await Promise.all(entries.filter((entry) => entry.isFile()).map(async (entry) => {
    const file = join(entry.parentPath, entry.name);
    return { file, bytes: (await stat(file)).size };
  }));
  return sizes.filter(({ bytes }) => bytes > limit).sort((a, b) => b.bytes - a.bytes);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const oversized = await oversizedFiles(process.argv[2] ?? 'dist');
  for (const { file, bytes } of oversized) {
    console.error(`${file} is ${(bytes / MIB).toFixed(1)} MiB. The limit here is ${MAX_FILE_BYTES / MIB} MiB, because Cloudflare Pages refuses a deploy with a file over 25 MiB. Split the file or keep it out of the build.`);
  }
  if (oversized.length) process.exitCode = 1;
  else console.log(`No published file is over ${MAX_FILE_BYTES / MIB} MiB.`);
}
