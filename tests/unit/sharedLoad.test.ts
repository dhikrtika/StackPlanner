import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "@/shared/types";
import { defaults, full, oldAtSize, v1, v2 } from "../canvases";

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

  it("throws when the database refuses the call or doesn't have the function yet", async () => {
    const denied = await loadGetProject(async () => json({ message: "permission denied", code: "42501" }, 401));
    await expect(denied("abcdEFGH")).rejects.toThrow(/Could not load project/);
    const missing = await loadGetProject(async () => json({ message: "no function", code: "PGRST202" }, 404));
    await expect(missing("abcdEFGH")).rejects.toThrow(/Could not load project/);
  });

  it("asks the get_project function for that one id and returns its canvas", async () => {
    const project: Project = {
      ...defaults,
      nodes: [{ id: "n_web", kind: "frontend", label: "Web", x: 0, y: 0, service: null, plan: "free" }],
      edges: [],
    };
    const fetchSpy = vi.fn<typeof fetch>(async () => json([{ data: project }]));
    const getProject = await loadGetProject(fetchSpy);
    await expect(getProject("abcdEFGH")).resolves.toEqual(project);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toBe("https://example.supabase.co/rest/v1/rpc/get_project?project_id=abcdEFGH");
    expect(init?.method).toBe("GET");
  });

  it("returns null when the stored data is unusable", async () => {
    const getProject = await loadGetProject(async () => json([{ data: { hacked: true } }]));
    await expect(getProject("abcdEFGH")).resolves.toBeNull();
  });

  it.each([JSON.parse(v1), JSON.parse(v2), oldAtSize(102_399), oldAtSize(102_400)])(
    "opens old link %# even if conversion grows past the size limit",
    async (data) => {
      const getProject = await loadGetProject(async () => json([{ data }]));
      const result = await getProject("abcdEFGH");
      expect(result?.version).toBe(3);
      expect(result?.nodes).toHaveLength(data.nodes.length);
      expect(result?.edges).toEqual(data.edges);
    },
  );

  it("opens repeated line IDs on old links", async () => {
    const data = JSON.parse(v2);
    data.edges[1].id = data.edges[0].id;
    const getProject = await loadGetProject(async () => json([{ data }]));
    expect((await getProject("abcdEFGH"))?.edges).toEqual(data.edges);
  });

  it("returns not-found for a newer link and logs only the reason", async () => {
    const data = { ...full, version: 4 };
    const getProject = await loadGetProject(async () => json([{ data }]));
    await expect(getProject("abcdEFGH")).resolves.toBeNull();
    expect(console.error).toHaveBeenCalledExactlyOnceWith("Shared canvas was saved by a newer version");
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
