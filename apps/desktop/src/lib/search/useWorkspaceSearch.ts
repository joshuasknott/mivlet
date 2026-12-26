import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  scope: object;
  results: SearchResult[];
  error: string;
  truncated: boolean;
  nextCursor?: string;
  scanned: SearchScanSummary | null;
}

const EMPTY_PAGE: Omit<SearchPage, "scope"> = {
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
  const [settledPage, setSettledPage] = useState<SearchPage>();
  const [loading, setLoading] = useState(false);
  const trimmedQuery = query.trim();

  const sequence = useRef(0);
  const kindsKey = (kinds ?? []).join(",");
  // A new identity also fences A → B → A edits and distinct revision types.
  const scope = useMemo(() => ({}), [
    workspaceId, dataRevision, includeArchived, kindsKey, limit, enabled, trimmedQuery,
  ]);
  const canSearch = enabled && !!workspaceId && trimmedQuery.length >= MINIMUM_QUERY_LENGTH;
  const page = canSearch && settledPage?.scope === scope ? settledPage : undefined;
  const { results, error, truncated, nextCursor, scanned } = page ?? EMPTY_PAGE;

  const request = useCallback(
    async (cursor?: string) => {
      if (!canSearch || !workspaceId) return;
      const id = ++sequence.current;
      setLoading(true);
      if (!cursor) {
        setSettledPage((current) =>
          current?.scope === scope && current.error
            ? { ...current, error: "" }
            : current,
        );
      }
      try {
        const response = await searchWorkspace({
          workspaceId,
          query: trimmedQuery,
          includeArchived: includeArchived || undefined,
          kinds: kindsKey ? (kindsKey.split(",") as SearchObjectKind[]) : undefined,
          limit,
          cursor,
        });
        if (id !== sequence.current) return;
        setSettledPage((current) => {
          let results = response.results;
          if (cursor && current?.scope === scope) {
            const seen = new Set(current.results.map(searchResultKey));
            results = [
              ...current.results,
              ...results.filter((result) => !seen.has(searchResultKey(result))),
            ];
          }
          return {
            scope,
            results,
            nextCursor: response.nextCursor,
            truncated: response.truncated,
            scanned: response.scanned,
            error: "",
          };
        });
      } catch (caught) {
        if (id !== sequence.current) return;
        setSettledPage((current) => ({
          ...(current?.scope === scope
            ? current
            : EMPTY_PAGE),
          scope,
          error: caught instanceof Error ? caught.message : "Search failed.",
        }));
      } finally {
        if (id === sequence.current) {
          setLoading(false);
        }
      }
    },
    [canSearch, workspaceId, includeArchived, kindsKey, limit, scope, trimmedQuery],
  );

  useEffect(() => {
    // Invalidate on the edit itself. Only the next native call is debounced,
    // so returning to the same text cannot revive a previous page or cursor.
    setSettledPage(undefined);
    setLoading(false);
    let timer: number | undefined;
    if (canSearch) {
      if (debounceMs <= 0) void request();
      else timer = window.setTimeout(() => void request(), debounceMs);
    }
    return () => {
      window.clearTimeout(timer);
      sequence.current += 1;
    };
  }, [canSearch, debounceMs, request]);

  const loadMore = useCallback(() => {
    if (!nextCursor || loading) return;
    void request(nextCursor);
  }, [nextCursor, loading, request]);

  const refresh = useCallback(() => {
    if (page) void request();
  }, [request, page]);

  const reset = useCallback(() => {
    sequence.current += 1;
    setQuery("");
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
