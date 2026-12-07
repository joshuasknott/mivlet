import { useCallback, useEffect, useRef, useState } from "react";
import type {
  SearchObjectKind,
  SearchResult,
  SearchScanSummary,
} from "@mivlet/protocol";
import { searchWorkspace } from "../../runtime/domains/search";
import { searchResultKey } from "./results";

export interface UseWorkspaceSearchOptions {
  workspaceId: string | undefined;
  enabled?: boolean;
  includeArchived?: boolean;
  kinds?: readonly SearchObjectKind[];
  /** Bump after a domain mutation or deletion so cached rows are dropped. */
  dataRevision?: number | string;
  debounceMs?: number;
  limit?: number;
}

export interface WorkspaceSearchState {
  query: string;
  setQuery: (value: string) => void;
  results: SearchResult[];
  loading: boolean;
  error: string;
  truncated: boolean;
  hasMore: boolean;
  scanned: SearchScanSummary | null;
  loadMore: () => void;
  refresh: () => void;
  reset: () => void;
}

const MINIMUM_QUERY_LENGTH = 2;

interface SearchPage {
  query: string;
  scopeKey: string;
  results: SearchResult[];
  error: string;
  truncated: boolean;
  nextCursor?: string;
  scanned: SearchScanSummary | null;
}

const EMPTY_PAGE: Omit<SearchPage, "query" | "scopeKey"> = {
  results: [],
  error: "",
  truncated: false,
  scanned: null,
};

/** Bounded, incrementally paged scoped search. Never loads transcripts into
 * React: each request returns a native-bounded page, stale responses are
 * fenced, and any scope/revision change clears cached rows immediately. */
export function useWorkspaceSearch(
  options: UseWorkspaceSearchOptions,
): WorkspaceSearchState {
  const {
    workspaceId,
    enabled = true,
    includeArchived = false,
    kinds,
    dataRevision,
    debounceMs = 160,
    limit,
  } = options;
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [settledPage, setSettledPage] = useState<SearchPage>();
  const [loading, setLoading] = useState(false);
  const trimmedQuery = query.trim();

  const sequence = useRef(0);
  const kindsKey = (kinds ?? []).join(",");
  const scopeKey = [
    workspaceId ?? "",
    String(dataRevision ?? ""),
    includeArchived ? "1" : "0",
    kindsKey,
    limit ?? "",
    enabled ? "1" : "0",
  ].join("\u0000");
  const scopeRef = useRef(scopeKey);
  const canSearch =
    enabled &&
    Boolean(workspaceId) &&
    trimmedQuery.length >= MINIMUM_QUERY_LENGTH;
  const page =
    canSearch &&
    trimmedQuery === debouncedQuery &&
    settledPage?.query === trimmedQuery &&
    settledPage.scopeKey === scopeKey
      ? settledPage
      : undefined;
  const { results, error, truncated, nextCursor, scanned } = page ?? EMPTY_PAGE;

  const request = useCallback(
    async (text: string, cursor?: string) => {
      const requestedKinds = kindsKey
        ? (kindsKey.split(",") as SearchObjectKind[])
        : undefined;
      if (!enabled || !workspaceId || text.length < MINIMUM_QUERY_LENGTH) {
        sequence.current += 1;
        setSettledPage(undefined);
        setLoading(false);
        return;
      }
      const id = sequence.current + 1;
      sequence.current = id;
      setLoading(true);
      if (!cursor) {
        setSettledPage((current) =>
          current?.query === text && current.error
            ? { ...current, error: "" }
            : current,
        );
      }
      try {
        const response = await searchWorkspace({
          workspaceId,
          query: text,
          includeArchived: includeArchived || undefined,
          kinds: requestedKinds,
          limit,
          cursor,
        });
        if (id !== sequence.current || scopeRef.current !== scopeKey) return;
        setSettledPage((current) => {
          let results = response.results;
          if (cursor && current?.query === text && current.scopeKey === scopeKey) {
            const seen = new Set(current.results.map(searchResultKey));
            results = [
              ...current.results,
              ...results.filter((result) => !seen.has(searchResultKey(result))),
            ];
          }
          return {
            query: text,
            scopeKey,
            results,
            nextCursor: response.nextCursor,
            truncated: response.truncated,
            scanned: response.scanned,
            error: "",
          };
        });
      } catch (caught) {
        if (id !== sequence.current || scopeRef.current !== scopeKey) return;
        setSettledPage((current) => ({
          ...(current?.query === text && current.scopeKey === scopeKey
            ? current
            : EMPTY_PAGE),
          query: text,
          scopeKey,
          error: caught instanceof Error ? caught.message : "Search failed.",
        }));
      } finally {
        if (id === sequence.current && scopeRef.current === scopeKey) {
          setLoading(false);
        }
      }
    },
    [enabled, workspaceId, includeArchived, kindsKey, limit, scopeKey],
  );

  useEffect(() => {
    scopeRef.current = scopeKey;
    sequence.current += 1;
    setSettledPage(undefined);
  }, [scopeKey]);

  useEffect(() => {
    if (debounceMs <= 0) {
      setDebouncedQuery(trimmedQuery);
      return;
    }
    const timer = window.setTimeout(
      () => setDebouncedQuery(trimmedQuery),
      debounceMs,
    );
    return () => window.clearTimeout(timer);
  }, [trimmedQuery, debounceMs]);

  useEffect(() => {
    void request(debouncedQuery);
  }, [request, debouncedQuery]);

  const loadMore = useCallback(() => {
    if (!nextCursor || loading) return;
    void request(debouncedQuery, nextCursor);
  }, [nextCursor, loading, request, debouncedQuery]);

  const refresh = useCallback(() => {
    if (trimmedQuery === debouncedQuery) void request(debouncedQuery);
  }, [request, debouncedQuery, trimmedQuery]);

  const reset = useCallback(() => {
    sequence.current += 1;
    setQuery("");
    setDebouncedQuery("");
    setSettledPage(undefined);
    setLoading(false);
  }, []);

  return {
    query,
    setQuery,
    results,
    loading: canSearch && (loading || !page),
    error,
    truncated,
    hasMore: Boolean(nextCursor),
    scanned,
    loadMore,
    refresh,
    reset,
  };
}
