import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withPromiseTimeout } from "./promise-timeout";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("withPromiseTimeout", () => {
  it("passes through the resolved value and clears the timer", async () => {
    const value = { saved: true };
    const result = withPromiseTimeout(Promise.resolve(value), 100, "No reply");
    expect(vi.getTimerCount()).toBe(1);
    await expect(result).resolves.toBe(value);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("passes through the original rejection and clears the timer", async () => {
    const error = new TypeError("Write failed");
    await expect(withPromiseTimeout(Promise.reject(error), 100, "No reply")).rejects.toBe(error);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rejects at the deadline without canceling or retrying the in-flight write", async () => {
    const write = vi.fn(() => new Promise<string>(resolve => setTimeout(() => resolve("saved"), 200)));
    const request = write();
    const settled = vi.fn();
    const result = withPromiseTimeout(request, 100, "No reply");
    void result.catch(settled);
    const rejection = expect(result).rejects.toStrictEqual(new Error("No reply"));

    await vi.advanceTimersByTimeAsync(99);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await rejection;
    expect(vi.getTimerCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(100);
    await expect(request).resolves.toBe("saved");
    expect(write).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
});
