import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { generateProjectId, isValidProjectId, readProject } from "@/core/project";
import type { Project, ShareResult } from "@/shared/types";

const UNIQUE_VIOLATION = "23505";
const CHECK_VIOLATION = "23514";

let client: SupabaseClient | null = null;

/**
 * Created on first use, not at import, so `next build` works without env vars.
 * Uses the public anon key on purpose: the database decides what it may do.
 */
function supabase(): SupabaseClient {
  if (client) return client;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY (see .env.example)");
  }
  client = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}

/** Saves a project under a new random id. Retries once if the id is already taken. */
export async function createProject(project: Project, makeId: () => string = generateProjectId): Promise<ShareResult> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const id = makeId();
    const { error } = await supabase().rpc("create_project", {
      project_id: id,
      project_data: project,
      project_version: project.version,
    });
    if (!error) return { ok: true, id };
    if (error.code === UNIQUE_VIOLATION) continue;
    if (error.code === CHECK_VIOLATION) return { ok: false, reason: "too_large" };
    console.error("createProject failed", error.code, error.message);
    return { ok: false, reason: "server" };
  }
  return { ok: false, reason: "server" };
}

/** Loads a shared project. Returns null when the id is malformed, unknown, or the stored data is unusable. */
export async function getProject(id: string): Promise<Project | null> {
  if (!isValidProjectId(id)) return null;
  // `get: true` because supabase-js only retries GET requests, and rpc sends POST by default.
  const { data, error } = await supabase()
    .rpc("get_project", { project_id: id }, { get: true })
    .maybeSingle<{ data: unknown }>();
  if (error) throw new Error(`Could not load project: ${error.message}`);
  if (!data) return null;
  const check = readProject(data.data);
  if (!check.ok && check.reason === "newer") console.error("Shared canvas was saved by a newer version");
  return check.ok ? check.project : null;
}
