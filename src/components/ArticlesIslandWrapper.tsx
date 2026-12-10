import React, { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { InfiniteData } from "@tanstack/react-query";
import { ArticlesProvider } from "../hooks/useArticlesContext.js";
import { PAGE_SIZE } from "../hooks/useArticles.js";
import ArticleListIsland from "./ArticleListIsland.js";
import FiltersIsland from "./FiltersIsland.js";
import { useReadState } from "../hooks/useReadState.js";
import type { ArticleFilters } from "../hooks/fetchArticlesPage.js";
import type { Article, PageData } from "../types/article.js";
import type { FeedCursor } from "../types/intelligence.js";
import { normalizeSearchQuery } from "../lib/intelligenceClient.js";

// One request per pause in typing, not one per keystroke.
const SEARCH_DEBOUNCE_MS = 250;

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

export type FeedView = "all" | "unread" | "saved";
// "news" is everything that is not a release record; "releases" is the release records.
export type FeedKind = "all" | "news" | "releases";

// The record type travels in the URL like every other filter, so a shared link reproduces the view.
function urlKind(): FeedKind {
  if (typeof window === "undefined") return "all";
  const type = new URLSearchParams(window.location.search).get("type");
  return type === "news" || type === "releases" ? type : "all";
}

function urlFilters(): ArticleFilters | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const company = params.get("company");
  const topic = params.get("topic");
  // Sibling sites (AI Stats model passport) link here with ?model=; treat it as a search.
  const q = params.get("q") || params.get("model");
  if (!company && !topic && !q) return null;
  return {
    company: company || "All",
    topics: (topic || "").split(",").map((s) => s.trim()).filter(Boolean),
    q: normalizeSearchQuery(q || ""),
  };
}

export default function ArticlesIslandWrapper({
  initialArticles = [],
  now = 0,
  archiveDays = [],
}: {
  initialArticles?: Article[];
  now?: number;
  archiveDays?: string[];
}) {
  // Start from defaults so the server render and the first client render match (no
  // hydration mismatch); URL filters and saved density are applied after mount.
  const [ready, setReady] = useState(false);
  const [filters, setFilters] = useState<ArticleFilters>({ company: "All", topics: [], q: "" });
  const [density, setDensity] = useState<"comfortable" | "compact">("comfortable");
  const [view, setView] = useState<FeedView>("all");
  const [kind, setKind] = useState<FeedKind>("all");
  const readState = useReadState();
  const firstWrite = useRef(true);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    const fromUrl = urlFilters();
    if (fromUrl) setFilters(fromUrl);
    setKind(urlKind());
    try {
      const savedDensity = window.localStorage.getItem("ai-news-density");
      if (savedDensity === "compact" || savedDensity === "comfortable") setDensity(savedDensity);
    } catch { /* Browsing still works when optional preference storage is blocked. */ }
    setReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  useEffect(() => {
    try { window.localStorage.setItem("ai-news-density", density); } catch { /* Preference storage is optional. */ }
  }, [density]);

  // Keep the URL in sync so any filtered view is shareable (skip the first run so we
  // don't clobber inbound URL params before they're applied).
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (firstWrite.current) {
      firstWrite.current = false;
      return;
    }
    const params = new URLSearchParams();
    if (filters.company && filters.company !== "All") params.set("company", filters.company);
    if (filters.topics && filters.topics.length) params.set("topic", filters.topics.join(","));
    if (filters.q && filters.q.trim()) params.set("q", normalizeSearchQuery(filters.q));
    if (kind !== "all") params.set("type", kind);
    const qs = params.toString();
    window.history.replaceState(null, "", qs ? `${window.location.pathname}?${qs}` : window.location.pathname);
  }, [filters, kind]);

  const { company, topics, q } = filters;
  // The input stays instant; only the term the query key is built from waits for a pause.
  const [debouncedQ, setDebouncedQ] = useState(filters.q ?? "");
  useEffect(() => {
    const next = q ?? "";
    const timer = window.setTimeout(() => setDebouncedQ(next), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [q]);
  const stableFilters = useMemo<ArticleFilters>(
    // The field may hold a trailing space mid-typing; the query never does.
    () => ({ company, topics, q: normalizeSearchQuery(debouncedQ) }),
    [company, topics, debouncedQ],
  );
  const isDefault = company === "All" && !(topics && topics.length) && !(debouncedQ && debouncedQ.trim());
  const clearFeedFilters = useCallback(() => {
    setFilters({ company: "All", topics: [], q: "" });
    setView("all");
    setKind("all");
  }, []);

  const lastInitialArticle = initialArticles.at(-1);
  const initialData: InfiniteData<PageData, FeedCursor | null> | undefined =
    isDefault && initialArticles.length
      ? {
        pages: [{
          data: initialArticles,
          next: initialArticles.length >= PAGE_SIZE && lastInitialArticle
            ? { publishedAt: lastInitialArticle.published_at, id: lastInitialArticle.id }
            : undefined,
          state: "static",
          cacheFreshness: initialArticles[0]?.published_at ?? null,
        }],
        pageParams: [null],
      }
      : undefined;

  return (
    <QueryClientProvider client={queryClient}>
      <ArticlesProvider filters={stableFilters} initialData={initialData}>
        <fieldset disabled={!ready} aria-busy={!ready} aria-label="News filters and saved stories" className="min-w-0 border-0 p-0">
        <div className="mb-5">
          <FiltersIsland
            filters={filters}
            setFilters={setFilters}
            density={density}
            setDensity={setDensity}
            view={view}
            setView={setView}
            kind={kind}
            setKind={setKind}
            savedCount={readState.saved.size}
          />
        </div>
        <ArticleListIsland
          density={density}
          view={view}
          kind={kind}
          readState={readState}
          now={now}
          archiveDays={archiveDays}
          onClearFilters={clearFeedFilters}
        />
        </fieldset>
      </ArticlesProvider>
    </QueryClientProvider>
  );
}
