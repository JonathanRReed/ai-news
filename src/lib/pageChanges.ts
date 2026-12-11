import recordedChanges from "../data/page-changes.json";
import { escapeXml, FEED_ITEM_LIMIT, SITE_URL } from "./feeds.js";

export interface PageChange {
  key: string;
  entity: string;
  publisher: string;
  observer: "AI News";
  name: string;
  url: string;
  detected_at: string;
  previous_hash: string;
  new_hash: string;
  added: string[];
  removed: string[];
  truncated: boolean;
}

const changeLog: PageChange[] = recordedChanges.map((change) => {
  const { observer } = change;
  if (observer !== "AI News") throw new Error(`Unexpected observer for ${change.key}`);
  return { ...change, observer };
});

export const CHANGE_LABEL = "Observed change to an official page";
export const CHANGES_PATH = "/changes/";
export const CHANGES_FEED = "/feed/changes.xml";
export const CHANGES_DESCRIPTION = "AI News tracks edits to official model catalogs, pricing pages, and deprecation schedules.";
export const changeId = (change: PageChange) => `${change.key}-${change.detected_at.replace(/[^\d]/g, "")}`;
export const snapshotHistory = (key: string) => `https://github.com/JonathanRReed/ai-news/commits/main/data/page-watch/${encodeURIComponent(key)}.txt`;

export function newestChanges(changes: PageChange[] = changeLog): PageChange[] {
  return changes.toSorted((a, b) => b.detected_at.localeCompare(a.detected_at) || a.key.localeCompare(b.key));
}

export function buildChangesRss(changes: PageChange[] = changeLog): string {
  const newest = newestChanges(changes);
  const channel = SITE_URL + CHANGES_PATH;
  const entries = newest.slice(0, FEED_ITEM_LIMIT).map((change) => {
    const permalink = `${channel}#${changeId(change)}`;
    const description = [
      `${CHANGE_LABEL} by ${change.observer}.`,
      ...change.removed.map((line) => `Removed: ${line}`),
      ...change.added.map((line) => `Added: ${line}`),
      ...(change.truncated ? ["See snapshot history for the full diff."] : []),
    ].join("\n");
    return `    <item>
      <title>${escapeXml(`${CHANGE_LABEL}: ${change.publisher}, ${change.name}`)}</title>
      <link>${escapeXml(permalink)}</link>
      <guid>${escapeXml(permalink)}</guid>
      <dc:creator>${escapeXml(change.observer)}</dc:creator>
      <pubDate>${new Date(change.detected_at).toUTCString()}</pubDate>
      <description>${escapeXml(description)}</description>
    </item>`;
  });
  const lastBuild = newest[0] ? `    <lastBuildDate>${new Date(newest[0].detected_at).toUTCString()}</lastBuildDate>\n` : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Official page changes | AI News</title>
    <link>${channel}</link>
    <description>${escapeXml(CHANGES_DESCRIPTION)}</description>
    <language>en-us</language>
${lastBuild}    <atom:link href="${SITE_URL}${CHANGES_FEED}" rel="self" type="application/rss+xml"/>
${entries.join("\n")}
  </channel>
</rss>
`;
}
