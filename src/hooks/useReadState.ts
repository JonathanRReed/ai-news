/* global Event */
import { useCallback, useEffect, useRef, useState } from "react";

const SEEN_KEY = "ai-news-seen";
const SAVED_KEY = "ai-news-saved";
const SEEN_CAP = 2000;

function load(key: string): string[] | null {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(key) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : null;
  } catch {
    return null;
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
  toggleSaved: (ids: string[]) => void;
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

  // Keep the last good list if a read fails. Never replace an unreadable list with an empty one.
  const stored = useRef(new Set<string>());
  const syncSaved = useCallback((write = false) => {
    const ids = load(SAVED_KEY);
    if (ids) stored.current = new Set(ids);
    const next = new Set(stored.current);
    for (const [id, keep] of pending.current) {
      if (next.has(id) === keep) pending.current.delete(id);
      else if (keep) next.add(id);
      else next.delete(id);
    }
    if (write && ids && pending.current.size && persist(SAVED_KEY, next)) {
      stored.current = next;
      pending.current.clear();
    }
    setSaved(next);
    setStorageBlocked(pending.current.size > 0);
  }, []);

  useEffect(() => {
    const read = () => {
      setSeen(new Set(load(SEEN_KEY)));
      syncSaved();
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
  }, [syncSaved]);

  const markSeen = useCallback((id: string) => {
    setSeen((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      persist(SEEN_KEY, next, SEEN_CAP);
      return next;
    });
  }, []);

  const toggleSaved = useCallback((ids: string[]) => {
    // Use the action the reader saw. A second Save before a storage event is still a Save.
    const apply = () => {
      for (const id of ids) pending.current.set(id, !saved.has(id));
      syncSaved(true);
    };
    // Serialize the read and write across tabs when Web Locks are available.
    try {
      if (navigator.locks) {
        void navigator.locks.request(SAVED_KEY, apply).catch(apply);
        return;
      }
    } catch { /* Blocked storage can also block access to Web Locks. */ }
    apply();
  }, [saved, syncSaved]);

  return { seen, saved, markSeen, toggleSaved, hydrated, storageBlocked };
}
