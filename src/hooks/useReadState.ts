/* global Event */
import { useCallback, useEffect, useState } from "react";

const SEEN_KEY = "ai-news-seen";
const SAVED_KEY = "ai-news-saved";
const SEEN_CAP = 2000;
const PROBE_KEY = "ai-news-storage-probe";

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
  if (typeof window === "undefined") return;
  try {
    const arr = [...set];
    window.localStorage.setItem(key, JSON.stringify(cap ? arr.slice(-cap) : arr));
  } catch {
    /* storage full or unavailable, non-fatal */
  }
}

export interface ReadState {
  seen: Set<string>;
  saved: Set<string>;
  markSeen: (id: string) => void;
  toggleSaved: (id: string) => void;
  hydrated: boolean;
  /** True when this browser refuses to store anything, so saves last for this visit only. */
  storageBlocked?: boolean;
}

// Durable cross-session memory of what's been opened (seen) and starred (saved).
// SSR-safe: starts empty, hydrates from localStorage after mount.
export function useReadState(): ReadState {
  const [seen, setSeen] = useState<Set<string>>(() => new Set());
  const [saved, setSaved] = useState<Set<string>>(() => new Set());
  const [hydrated, setHydrated] = useState(false);
  const [storageBlocked, setStorageBlocked] = useState(false);

  useEffect(() => {
    const read = () => {
      setSeen(new Set(load(SEEN_KEY)));
      setSaved(new Set(load(SAVED_KEY)));
    };
    let blocked = false;
    try {
      window.localStorage.setItem(PROBE_KEY, "1");
      window.localStorage.removeItem(PROBE_KEY);
    } catch {
      blocked = true;
    }
    /* eslint-disable react-hooks/set-state-in-effect */
    read();
    setHydrated(true);
    if (blocked) setStorageBlocked(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    if (blocked) return;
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
    setSaved((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      persist(SAVED_KEY, next);
      return next;
    });
  }, []);

  return { seen, saved, markSeen, toggleSaved, hydrated, storageBlocked };
}
