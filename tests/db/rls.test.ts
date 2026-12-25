import { createClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { generateProjectId, projectSizeBytes } from "@/core/project";
import { createProject, getProject } from "@/db/projects";
import { MAX_PROJECT_BYTES } from "@/shared/constants";
import type { Project } from "@/shared/types";

// Talks to the real Supabase project in .env.local with the public anon key,
// exactly as the app does. Rows created here cannot be deleted (that is the point).

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url || !anonKey) throw new Error("Fill NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local");

const anon = createClient(url, anonKey, { auth: { persistSession: false } });

const project: Project = {
  version: 2,
  nodes: [
    { id: "n_web", kind: "frontend", label: "RLS test web", x: 0, y: 0, service: null, plan: "free" },
    { id: "n_api", kind: "backend", label: "RLS test api", x: 240, y: 0, service: null, plan: "free" },
  ],
  edges: [{ id: "e_1", source: "n_web", target: "n_api" }],
  workload: { dau: 1_000, requestsPerUser: 20, aiCallsPerUser: 3, tokensIn: 800, tokensOut: 300 },
};

async function readData(id: string) {
  const { data, error } = await anon.rpc("get_project", { project_id: id }, { get: true });
  expect(error).toBeNull();
  return data;
}

/** Calls the function directly, to send data the app itself would never send. */
const createRaw = (id: string, data: unknown) =>
  anon.rpc("create_project", { project_id: id, project_data: data, project_version: 2 });

let sharedId = "";

beforeAll(async () => {
  const result = await createProject(project);
  if (!result.ok) throw new Error(`setup insert failed: ${result.reason}`);
  sharedId = result.id;
});

describe("anon can create and read", () => {
  it("loads back exactly what was saved", async () => {
    expect(sharedId).toMatch(/^[A-Za-z0-9]{8}$/);
    expect(await getProject(sharedId)).toEqual(project);
  });

  it("returns null for an unknown id", async () => {
    expect(await getProject("zzzzzzzz")).toBeNull();
  });

  it("retries once with a fresh id when the first one is taken", async () => {
    const fresh = generateProjectId();
    const ids = [sharedId, fresh];
    const result = await createProject(project, () => ids.shift() ?? generateProjectId());
    expect(result).toEqual({ ok: true, id: fresh });
  });
});

describe("anon cannot read the table directly", () => {
  it("rejects listing every canvas", async () => {
    const { data, error } = await anon.from("projects").select("id").limit(1);
    expect(error?.code).toBe("42501");
    expect(data).toBeNull();
  });

  it("rejects reading a row by id", async () => {
    const { data, error } = await anon.from("projects").select("data").eq("id", sharedId);
    expect(error?.code).toBe("42501");
    expect(data).toBeNull();
  });
});

describe("anon cannot insert into the table directly", () => {
  it("rejects a single row", async () => {
    const { error } = await anon.from("projects").insert({ id: generateProjectId(), data: project, version: 2 });
    expect(error?.code).toBe("42501");
  });

  it("gives a bulk insert the same answer whether or not one of the ids exists", async () => {
    for (const id of [sharedId, generateProjectId()]) {
      const { error } = await anon.from("projects").insert([
        { id, data: project },
        { id: "bad", data: project },
      ]);
      expect(error?.code).toBe("42501");
    }
  });
});

describe("anon cannot change or remove", () => {
  it("UPDATE is refused and leaves the canvas unchanged (verified by reading it again)", async () => {
    const { error } = await anon.from("projects").update({ version: 99, data: { hacked: true } }).eq("id", sharedId);
    expect(error?.code).toBe("42501");
    expect(await readData(sharedId)).toEqual([{ data: project }]);
  });

  it("creating with a taken id is refused and leaves the canvas unchanged", async () => {
    const { error } = await createRaw(sharedId, { hacked: true });
    expect(error?.code).toBe("23505");
    expect(await readData(sharedId)).toEqual([{ data: project }]);
  });

  it("DELETE is refused and leaves the canvas in place (verified by reading it again)", async () => {
    const { error } = await anon.from("projects").delete().eq("id", sharedId);
    expect(error?.code).toBe("42501");
    expect(await readData(sharedId)).toEqual([{ data: project }]);
  });
});

describe("database checks", () => {
  it("rejects data over 100 KB", async () => {
    // {"pad": "xxx…"} prints as 11 bytes plus the padding.
    const pad = "x".repeat(MAX_PROJECT_BYTES - 11 + 1);
    const { error } = await createRaw(generateProjectId(), { pad });
    expect(error?.code).toBe("23514");
  });

  it("createProject reports an oversized project as too_large", async () => {
    const big: Project = {
      version: 2,
      nodes: Array.from({ length: 2000 }, (_, i) => ({
        id: `n_${i}`,
        kind: "backend" as const,
        label: "A fairly long service label for padding",
        x: i,
        y: i,
        service: null,
        plan: "free" as const,
      })),
      edges: [],
      workload: { dau: 1_000, requestsPerUser: 20, aiCallsPerUser: 3, tokensIn: 800, tokensOut: 300 },
    };
    expect(projectSizeBytes(big)).toBeGreaterThan(MAX_PROJECT_BYTES);
    expect(await createProject(big)).toEqual({ ok: false, reason: "too_large" });
  });

  it("rejects malformed ids", async () => {
    for (const id of ["short", "has-dash", "toolong123"]) {
      const { error } = await createRaw(id, project);
      expect(error?.code).toBe("23514");
    }
  });
});
