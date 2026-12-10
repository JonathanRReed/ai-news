/* global Event */
import { useEffect, useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";
import { setFeedRestore, writeFeedSnapshot, type FeedSnapshot } from "../lib/feedReturn.js";

const GIVE_UP_MS = 10_000;
const HEADER_PX = 56;
const ROWS = "[data-article-id], [data-build-group]";

const rowKey = (row: HTMLElement) => row.dataset.articleId ?? row.dataset.buildGroup ?? null;

/**
 * Records where the reader is when they leave the feed, and puts them back when the feed has
 * to load again. A page restored from the back/forward cache needs neither.
 */
export function useFeedReturn(options: {
  root: RefObject<HTMLDivElement | null>;
  restore: FeedSnapshot | null;
  view: FeedSnapshot["view"];
  visible: number;
  setVisible: (count: number) => void;
  groups: Set<string>;
  setGroups: (groups: Set<string>) => void;
  pages: number;
  hasNextPage: boolean;
  fetchNextPage: () => unknown;
  /** The rows on screen belong to the current filters and nothing is still loading. */
  settled: boolean;
}) {
  const { root, restore, view, visible, setVisible, groups, setGroups, pages, hasNextPage, fetchNextPage, settled } = options;
  const pending = useRef<FeedSnapshot | null>(null);
  const requestedFrom = useRef(0);

  // A layout effect, so the list's own "filters changed" reset can see a restore is under way.
  useLayoutEffect(() => {
    pending.current = restore;
    requestedFrom.current = 0;
  }, [restore]);

  useEffect(() => {
    if (!restore) return;
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    // The reader's own scroll or tap wins over the restore.
    const stop = () => { pending.current = null; };
    const events = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    for (const name of events) window.addEventListener(name, stop, { passive: true });
    const timer = window.setTimeout(stop, GIVE_UP_MS);
    return () => {
      window.history.scrollRestoration = previous;
      window.clearTimeout(timer);
      for (const name of events) window.removeEventListener(name, stop);
    };
  }, [restore]);

  useEffect(() => {
    const target = pending.current;
    if (!target || !settled) return;
    // One try per page: a page that fails is left for the reader to retry.
    if (pages < target.pages && hasNextPage && requestedFrom.current !== pages) {
      requestedFrom.current = pages;
      fetchNextPage();
      return;
    }
    if (visible < target.visible) setVisible(target.visible);
    if (target.groups.length) setGroups(new Set(target.groups));
    const frame = window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      if (pending.current !== target) return;
      pending.current = null;
      const row = [...(root.current?.querySelectorAll<HTMLElement>(ROWS) ?? [])]
        .find((candidate) => rowKey(candidate) === target.anchor);
      const top = row ? window.scrollY + row.getBoundingClientRect().top - target.anchorTop : target.y;
      window.scrollTo({ top, behavior: "instant" });
    }));
    return () => window.cancelAnimationFrame(frame);
  }, [settled, pages, hasNextPage, fetchNextPage, visible, setVisible, setGroups, root]);

  useEffect(() => {
    const leave = () => {
      const first = [...(root.current?.querySelectorAll<HTMLElement>(ROWS) ?? [])]
        .find((row) => row.getBoundingClientRect().bottom > HEADER_PX);
      writeFeedSnapshot({
        url: `${window.location.pathname}${window.location.search}`,
        y: window.scrollY,
        anchor: first ? rowKey(first) : null,
        anchorTop: first?.getBoundingClientRect().top ?? 0,
        visible,
        pages,
        view,
        groups: [...groups],
      });
    };
    const shown = (event: Event) => {
      if ((event as Event & { persisted?: boolean }).persisted) setFeedRestore(false);
    };
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", shown);
    return () => {
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", shown);
    };
  }, [root, view, visible, pages, groups]);

  return pending;
}
