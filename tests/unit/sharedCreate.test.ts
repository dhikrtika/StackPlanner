import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "@/shared/types";

const project: Project = {
  version: 2,
  nodes: [{ id: "n_web", kind: "frontend", label: "Web", x: 0, y: 0, service: null, plan: "free" }],
  edges: [],
  workload: { dau: 1_000, requestsPerUser: 20, aiCallsPerUser: 3, tokensIn: 800, tokensOut: 300 },
};

/** Loads createProject with a fake network that gives these answers in order. */
async function loadCreateProject(...answers: (Response | Error)[]) {
  const fetchSpy = vi.fn<typeof fetch>(async () => {
    const answer = answers.shift();
    if (answer instanceof Response) return answer;
    throw answer ?? new Error("Unexpected extra request");
  });
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-anon-key");
  vi.stubGlobal("fetch", fetchSpy);
  vi.resetModules();
  const { createProject } = await import("@/db/projects");
  const requests = () =>
    fetchSpy.mock.calls.map(([url, init]) => ({
      url: String(url),
      method: init?.method,
      body: JSON.parse(String(init?.body)),
    }));
  return { createProject, fetchSpy, requests };
}

const saved = () => new Response(null, { status: 204 });
const failed = (code: string, status = 400) =>
  new Response(JSON.stringify({ code, message: "refused" }), {
    status,
    headers: { "content-type": "application/json" },
  });

const request = (id: string) => ({
  url: "https://example.supabase.co/rest/v1/rpc/create_project",
  method: "POST",
  body: { project_id: id, project_data: project, project_version: 2 },
});

describe("creating a shared project", () => {
  beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => undefined));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("sends one create_project call and never asks for the row back", async () => {
    const { createProject, fetchSpy, requests } = await loadCreateProject(saved());
    await expect(createProject(project, () => "abcdEFGH")).resolves.toEqual({ ok: true, id: "abcdEFGH" });
    expect(requests()).toEqual([request("abcdEFGH")]);
    const headers = new Headers(fetchSpy.mock.calls[0][1]?.headers);
    expect(headers.get("prefer") ?? "").not.toContain("return=representation");
  });

  it("makes its own valid id by default", async () => {
    const { createProject, requests } = await loadCreateProject(saved());
    const result = await createProject(project);
    expect(result).toEqual({ ok: true, id: expect.stringMatching(/^[A-Za-z0-9]{8}$/) });
    expect(requests()[0].body.project_id).toBe(result.ok && result.id);
  });

  it("tries a second id when the first one is taken", async () => {
    const { createProject, requests } = await loadCreateProject(failed("23505", 409), saved());
    const ids = ["takenAA1", "freshBB2"];
    await expect(createProject(project, () => ids.shift() ?? "")).resolves.toEqual({ ok: true, id: "freshBB2" });
    expect(requests()).toEqual([request("takenAA1"), request("freshBB2")]);
  });

  it("gives up after two taken ids", async () => {
    const { createProject, fetchSpy } = await loadCreateProject(failed("23505", 409), failed("23505", 409));
    await expect(createProject(project)).resolves.toEqual({ ok: false, reason: "server" });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("reports data the database refuses as too_large", async () => {
    const { createProject, fetchSpy } = await loadCreateProject(failed("23514"));
    await expect(createProject(project)).resolves.toEqual({ ok: false, reason: "too_large" });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["permission is denied", failed("42501", 401)],
    ["the function doesn't exist yet", failed("PGRST202", 404)],
    ["the server is down", failed("PGRST000", 503)],
    ["Supabase can't be reached", new TypeError("fetch failed")],
  ])("reports a server problem when %s, without trying again", async (_name, answer) => {
    const { createProject, fetchSpy } = await loadCreateProject(answer);
    await expect(createProject(project)).resolves.toEqual({ ok: false, reason: "server" });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
