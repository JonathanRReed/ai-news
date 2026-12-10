import { createContext, useContext, useMemo } from "react";
import type { ReactNode } from "react";
import type { UseInfiniteQueryResult, InfiniteData } from "@tanstack/react-query";
import { useArticles } from "./useArticles.js";
import type { ArticleFilters } from "./fetchArticlesPage.js";
import type { PageData } from "../types/article.js";
import type { FeedCursor } from "../types/intelligence.js";

type Props = { filters: ArticleFilters; initialData?: InfiniteData<PageData, FeedCursor | null>; children: ReactNode };

type ArticlesContextValue = Pick<UseInfiniteQueryResult<InfiniteData<PageData>, Error>,
  "data" | "isFetching" | "isPlaceholderData" | "error" | "fetchNextPage" | "hasNextPage" | "refetch"
> & { filters: ArticleFilters };

const ArticlesContext = createContext<ArticlesContextValue | null>(null);

export function ArticlesProvider({ filters, initialData, children }: Props) {
  const { data, isFetching, isPlaceholderData, error, fetchNextPage, hasNextPage, refetch } = useArticles(filters, initialData);
  const value = useMemo(() => ({ data, isFetching, isPlaceholderData, error, fetchNextPage, hasNextPage, refetch, filters }),
    [data, isFetching, isPlaceholderData, error, fetchNextPage, hasNextPage, refetch, filters]);
  return (
    <ArticlesContext.Provider value={value}>
      {children}
    </ArticlesContext.Provider>
  );
}

export function useArticlesContext(): ArticlesContextValue {
  const ctx = useContext(ArticlesContext);
  if (!ctx) throw new Error("useArticlesContext must be used within an ArticlesProvider");
  return ctx;
}
