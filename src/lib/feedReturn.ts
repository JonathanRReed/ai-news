// Where the reader was in the feed, kept for this tab so an article page can send them back
// to the same filters and the same row.

const KEY = "ai-news-feed-return";

export interface FeedSnapshot {
  /** Path and query of the feed, which carries the filters. */
  url: string;
  y: number;
  /** The first row on screen, and how far from the top of the window it sat. */
  anchor: string | null;
  anchorTop: number;
  visible: number;
  pages: number;
  view: "all" | "unread" | "saved";
  groups: string[];
  /** Set by "Back to the feed" when it has to load the feed again. */
  restore?: boolean;
}

export function readFeedSnapshot(): FeedSnapshot | null {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(KEY) ?? "null") as FeedSnapshot | null;
    const valid = value
      && typeof value.url === "string" && /^\/($|\?)/.test(value.url)
      && [value.y, value.anchorTop, value.visible, value.pages].every(Number.isFinite)
      && ["all", "unread", "saved"].includes(value.view)
      && Array.isArray(value.groups);
    return valid ? value : null;
  } catch {
    return null;
  }
}

export function writeFeedSnapshot(snapshot: FeedSnapshot): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(snapshot));
  } catch { /* Back still reaches the feed without the position. */ }
}

export function setFeedRestore(restore: boolean): void {
  const snapshot = readFeedSnapshot();
  if (snapshot) writeFeedSnapshot({ ...snapshot, restore });
}

export interface BackPlan {
  href: string;
  /** The previous history entry is the feed, so going back keeps it exactly as it was. */
  useHistory: boolean;
  /** The feed has to load again and should return to the saved position. */
  restore: boolean;
}

export function planBack(
  referrer: string,
  origin: string,
  historyLength: number,
  snapshot: FeedSnapshot | null,
): BackPlan {
  let from: URL | null = null;
  try {
    from = new URL(referrer);
  } catch { /* No referrer: the reader arrived directly. */ }
  // Someone who arrived from another site gets the plain home feed.
  if (!from || from.origin !== origin) return { href: "/", useHistory: false, restore: false };
  if (from.pathname === "/") {
    const href = `/${from.search}`;
    const useHistory = historyLength > 1;
    return { href, useHistory, restore: !useHistory && snapshot?.url === href };
  }
  return { href: snapshot?.url ?? "/", useHistory: false, restore: Boolean(snapshot) };
}
