import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiClientError, REQUEST_TIMEOUT_MS, apiRequest } from "../lib/api";

/** A fetch that never answers until it is aborted, like a sleeping Render server. */
function sleepingServerFetch(_url: string, init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () =>
      reject(new DOMException("The operation was aborted.", "AbortError")),
    );
  });
}

describe("apiRequest cold-start wait (VEN-39)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(sleepingServerFetch));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("keeps waiting while a sleeping server wakes up (30 s)", async () => {
    let settled = false;
    const request = apiRequest("/api/v1/health", { baseUrl: "https://api.example" }).finally(() => {
      settled = true;
    });
    request.catch(() => undefined);

    await vi.advanceTimersByTimeAsync(30_000);

    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
  });

  it("gives up with a friendly timeout message after the limit", async () => {
    const request = apiRequest("/api/v1/health", { baseUrl: "https://api.example" });
    const outcome = request.catch((error: unknown) => error);

    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);

    const error = await outcome;
    expect(error).toBeInstanceOf(ApiClientError);
    expect((error as ApiClientError).code).toBe("TIMEOUT");
  });
});
