import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SearchResponse, SearchResult } from "@mivlet/protocol";
import { useWorkspaceSearch } from "./useWorkspaceSearch";

const mocks = vi.hoisted(() => ({ searchWorkspace: vi.fn() }));
vi.mock("../../runtime/domains/search", () => ({
  searchWorkspace: mocks.searchWorkspace,
}));

function makeResult(id: string, title: string): SearchResult {
  return {
    reference: { workspaceId: "ws", kind: "conversation", id },
    objectKind: "conversation",
    title,
    snippet: `${title} snippet`,
    matchedField: "title",
    score: 4,
    archived: false,
    context: { conversationId: id },
  };
}

function response(
  results: SearchResult[],
  nextCursor?: string,
): SearchResponse {
  return {
    query: "aurora",
    results,
    nextCursor,
    truncated: Boolean(nextCursor),
    scanned: {
      conversationsScanned: results.length,
      messagesScanned: 0,
      workScanned: 0,
      projectsScanned: 0,
      agentsScanned: 0,
      filesScanned: 0,
    },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("useWorkspaceSearch", () => {
  it("stays idle until the query is meaningful", async () => {
    const { result } = renderHook(() =>
      useWorkspaceSearch({ workspaceId: "ws", debounceMs: 0 }),
    );
    act(() => result.current.setQuery("a"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(mocks.searchWorkspace).not.toHaveBeenCalled();
    expect(result.current.results).toEqual([]);
  });

  it("pages incrementally and dedupes repeated results", async () => {
    mocks.searchWorkspace
      .mockResolvedValueOnce(response([makeResult("thread-1", "Aurora one")], "1"))
      .mockResolvedValueOnce(
        response([makeResult("thread-2", "Aurora two"), makeResult("thread-1", "Aurora one")]),
      );
    const { result } = renderHook(() =>
      useWorkspaceSearch({ workspaceId: "ws", debounceMs: 0 }),
    );
    act(() => result.current.setQuery("aurora"));
    await waitFor(() => expect(result.current.results).toHaveLength(1));
    expect(result.current.hasMore).toBe(true);
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.results).toHaveLength(2));
    expect(result.current.results.map((entry) => entry.reference.id)).toEqual([
      "thread-1",
      "thread-2",
    ]);
    expect(mocks.searchWorkspace.mock.calls[1][0]).toMatchObject({
      workspaceId: "ws",
      query: "aurora",
      cursor: "1",
    });
  });

  it("drops cached rows when the data revision changes", async () => {
    mocks.searchWorkspace.mockResolvedValueOnce(
      response([makeResult("thread-old", "Old")]),
    );
    const { result, rerender } = renderHook(
      ({ revision }: { revision: number }) =>
        useWorkspaceSearch({ workspaceId: "ws", debounceMs: 0, dataRevision: revision }),
      { initialProps: { revision: 1 } },
    );
    act(() => result.current.setQuery("aurora"));
    await waitFor(() => expect(result.current.results).toHaveLength(1));
    mocks.searchWorkspace.mockResolvedValueOnce(
      response([makeResult("thread-new", "New")]),
    );
    rerender({ revision: 2 });
    await waitFor(() =>
      expect(result.current.results[0]?.reference.id).toBe("thread-new"),
    );
    expect(mocks.searchWorkspace).toHaveBeenCalledTimes(2);
  });

  it("distinguishes numeric and string revisions before a new page settles", async () => {
    const next = deferred<SearchResponse>();
    mocks.searchWorkspace
      .mockResolvedValueOnce(response([makeResult("old", "Old")], "1"))
      .mockReturnValueOnce(next.promise);
    const { result, rerender } = renderHook(
      (dataRevision: number | string) =>
        useWorkspaceSearch({ workspaceId: "ws", dataRevision, debounceMs: 0 }),
      { initialProps: 1 as number | string },
    );
    act(() => result.current.setQuery("aurora"));
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    rerender("1");
    expect(result.current.results).toEqual([]);
    expect(result.current.hasMore).toBe(false);
    expect(result.current.loading).toBe(true);
    await act(async () => next.resolve(response([makeResult("new", "New")])));
    expect(result.current.results[0]?.reference.id).toBe("new");
  });

  it("ignores a stale response after a newer query", async () => {
    const first = deferred<SearchResponse>();
    const second = deferred<SearchResponse>();
    mocks.searchWorkspace
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const { result } = renderHook(() =>
      useWorkspaceSearch({ workspaceId: "ws", debounceMs: 0 }),
    );
    act(() => result.current.setQuery("aurora"));
    await waitFor(() => expect(mocks.searchWorkspace).toHaveBeenCalledTimes(1));
    act(() => result.current.setQuery("borealis"));
    await waitFor(() => expect(mocks.searchWorkspace).toHaveBeenCalledTimes(2));
    await act(async () => {
      second.resolve(response([makeResult("thread-b", "Borealis")]));
      await second.promise;
    });
    await waitFor(() =>
      expect(result.current.results[0]?.reference.id).toBe("thread-b"),
    );
    await act(async () => {
      first.resolve(response([makeResult("thread-a", "Aurora")]));
      await first.promise;
    });
    expect(result.current.results[0]?.reference.id).toBe("thread-b");
  });

  it("discards pending pagination even when edits return to the same text within the debounce", async () => {
    vi.useFakeTimers();
    const stale = deferred<SearchResponse>();
    const fresh = deferred<SearchResponse>();
    mocks.searchWorkspace
      .mockResolvedValueOnce(response([makeResult("old", "Old")], "1"))
      .mockReturnValueOnce(stale.promise)
      .mockReturnValueOnce(fresh.promise);
    const { result } = renderHook(() =>
      useWorkspaceSearch({ workspaceId: "ws", debounceMs: 100 }),
    );
    try {
      act(() => result.current.setQuery("aurora"));
      await act(() => vi.advanceTimersByTimeAsync(100));
      act(() => result.current.loadMore());
      expect(mocks.searchWorkspace).toHaveBeenCalledTimes(2);
      act(() => result.current.setQuery("auroras"));
      await act(async () => stale.reject(new Error("Old page failed")));
      act(() => result.current.setQuery("aurora"));
      expect(result.current.results).toEqual([]);
      expect(result.current.hasMore).toBe(false);
      expect(result.current.error).toBe("");
      expect(result.current.scanned).toBeNull();
      expect(result.current.loading).toBe(true);
      await act(() => vi.advanceTimersByTimeAsync(100));
      expect(mocks.searchWorkspace).toHaveBeenCalledTimes(3);
      expect(mocks.searchWorkspace.mock.calls[2][0].cursor).toBeUndefined();
      await act(async () => fresh.resolve(response([makeResult("new", "New")])));
      expect(result.current.results.map(row => row.reference.id)).toEqual(["new"]);
      expect(result.current.loading).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("ignores a late page from a previous workspace with the same query", async () => {
    const previous = deferred<SearchResponse>();
    const current = deferred<SearchResponse>();
    mocks.searchWorkspace
      .mockReturnValueOnce(previous.promise)
      .mockReturnValueOnce(current.promise);
    const { result, rerender } = renderHook(
      (workspaceId: string) => useWorkspaceSearch({ workspaceId, debounceMs: 0 }),
      { initialProps: "previous" },
    );
    act(() => result.current.setQuery("aurora"));
    rerender("ws");
    expect(mocks.searchWorkspace.mock.calls[1][0].workspaceId).toBe("ws");
    await act(async () => previous.resolve(response([makeResult("old", "Old")], "1")));
    expect(result.current.results).toEqual([]);
    expect(result.current.loading).toBe(true);
    expect(result.current.hasMore).toBe(false);
    await act(async () => current.resolve(response([makeResult("new", "New")])));
    expect(result.current.results[0]?.reference.id).toBe("new");
    expect(result.current.loading).toBe(false);
  });

  it("forwards archive visibility and surfaces native errors", async () => {
    mocks.searchWorkspace.mockResolvedValueOnce(response([]));
    const { result, rerender } = renderHook(
      ({ includeArchived }: { includeArchived: boolean }) =>
        useWorkspaceSearch({ workspaceId: "ws", debounceMs: 0, includeArchived }),
      { initialProps: { includeArchived: false } },
    );
    act(() => result.current.setQuery("aurora"));
    await waitFor(() => expect(mocks.searchWorkspace).toHaveBeenCalledTimes(1));
    expect(mocks.searchWorkspace.mock.calls[0][0].includeArchived).toBeUndefined();
    mocks.searchWorkspace.mockResolvedValueOnce(response([]));
    rerender({ includeArchived: true });
    await waitFor(() => expect(mocks.searchWorkspace).toHaveBeenCalledTimes(2));
    expect(mocks.searchWorkspace.mock.calls[1][0].includeArchived).toBe(true);

    mocks.searchWorkspace.mockRejectedValueOnce(
      new Error("Search requires the installed desktop app."),
    );
    act(() => result.current.setQuery("nebula"));
    await waitFor(() =>
      expect(result.current.error).toContain("installed desktop app"),
    );
  });
});
