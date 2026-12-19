"use server";

import { validateProject } from "@/core/project";
import { createProject } from "@/db/projects";
import type { ShareResult } from "@/shared/types";

/** Saves the canvas as a read-only share link. Input comes from the browser, so it is re-validated here. */
export async function shareProject(input: unknown): Promise<ShareResult> {
  const check = validateProject(input);
  if (!check.ok) return { ok: false, reason: check.reason };
  try {
    return await createProject(check.project);
  } catch (error) {
    console.error("shareProject failed", error);
    return { ok: false, reason: "server" };
  }
}
