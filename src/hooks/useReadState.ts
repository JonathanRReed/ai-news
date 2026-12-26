/* global Event */
import { useCallback, useEffect, useRef, useState } from "react";

const SEEN_KEY = "ai-news-seen";
const SAVED_KEY = "ai-news-saved";
const SEEN_CAP = 2000;

// A storage event or restoring the page with Back must not erase this visit's edits.
function readSaved(pending: Map<string, boolean>) {
  const saved = new Set(load(SAVED_KEY));
  for (const [id, keep] of pending) {
    if (saved.has(id) === keep) pending.delete(id);
    else if (keep) saved.add(id);
    else saved.delete(id);
  }
  return saved;
}

function load(key: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(key) || "[]");
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function persist(key: string, set: Set<string>, cap?: number) {
  if (typeof window === "undefined") return false;
  try {
    const arr = [...set];
    window.localStorage.setItem(key, JSON.stringify(cap ? arr.slice(-cap) : arr));
    return true;
  } catch {
    return false;
  }
}

export interface ReadState {
  seen: Set<string>;
  saved: Set<string>;
  markSeen: (id: string) => void;
  toggleSaved: (id: string) => void;
  hydrated: boolean;
  /** True while changes to saved stories exist only on this page. */
  storageBlocked?: boolean;
}

// Durable cross-session memory of what's been opened (seen) and starred (saved).
// SSR-safe: starts empty, hydrates from localStorage after mount.
export function useReadState(): ReadState {
  const [seen, setSeen] = useState<Set<string>>(() => new Set());
  const [saved, setSaved] = useState<Set<string>>(() => new Set());
  const [hydrated, setHydrated] = useState(false);
  const pending = useRef(new Map<string, boolean>());
  const [storageBlocked, setStorageBlocked] = useState(false);

  useEffect(() => {
    const read = () => {
      setSeen(new Set(load(SEEN_KEY)));
      setSaved(readSaved(pending.current));
      setStorageBlocked(pending.current.size > 0);
    };
    /* eslint-disable react-hooks/set-state-in-effect */
    read();
    setHydrated(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    // A story saved on its own page, or in another tab, must show here. Without this, Back
    // brings up the old list and the next save would write over the newer one.
    const onPageShow = (event: Event) => { if ((event as Event & { persisted?: boolean }).persisted) read(); };
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("storage", read);
    };
  }, []);

  const markSeen = useCallback((id: string) => {
    setSeen((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      persist(SEEN_KEY, next, SEEN_CAP);
      return next;
    });
  }, []);

  const toggleSaved = useCallback((id: string) => {
    // Read the latest list for each toggle, including multiple addresses toggled in one click.
    const next = readSaved(pending.current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    if (persist(SAVED_KEY, next)) pending.current.clear();
    else if (pending.current.has(id)) pending.current.delete(id);
    else pending.current.set(id, next.has(id));
    setSaved(next);
    setStorageBlocked(pending.current.size > 0);
  }, []);

  return { seen, saved, markSeen, toggleSaved, hydrated, storageBlocked };
}
