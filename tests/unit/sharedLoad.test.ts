import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The shared page shows "Couldn't load this canvas · Try again" when getProject throws,
// and "not found" when it returns null. These tests keep those two cases apart.
async function loadGetProject(fetchImpl: typeof fetch) {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-anon-key");
  vi.stubGlobal("fetch", fetchImpl);
  vi.resetModules();
  return (await import("@/db/projects")).getProject;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("loading a shared project", () => {
  beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => undefined));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  // supabase-js retries a failed read 3 times (after 1s, 2s and 4s) before giving up.
  async function settleRetries(promise: Promise<unknown>) {
    const outcome = expect(promise).rejects.toThrow(/Could not load project/);
    await vi.runAllTimersAsync();
    await outcome;
  }

  it("throws when Supabase can't be reached, so the page offers Try again", async () => {
    vi.useFakeTimers();
    const fetchSpy = vi.fn<typeof fetch>(() => Promise.reject(new TypeError("fetch failed")));
    const getProject = await loadGetProject(fetchSpy);
    await settleRetries(getProject("abcdEFGH"));
    expect(fetchSpy).toHaveBeenCalledTimes(4);
  });

  it("throws when Supabase answers with a server error", async () => {
    vi.useFakeTimers();
    const getProject = await loadGetProject(async () => json({ message: "upstream down", code: "PGRST000" }, 503));
    await settleRetries(getProject("abcdEFGH"));
  });

  it("returns null for an id that doesn't exist, so the page says not found", async () => {
    const getProject = await loadGetProject(async () => json([]));
    await expect(getProject("abcdEFGH")).resolves.toBeNull();
  });

  it("never calls Supabase for a malformed id", async () => {
    const fetchSpy = vi.fn<typeof fetch>();
    const getProject = await loadGetProject(fetchSpy);
    await expect(getProject("not-valid")).resolves.toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
