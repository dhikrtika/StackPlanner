"use client";

import { useState } from "react";
import { validateProject } from "@/core/project";
import type { ShareProject } from "@/shared/types";
import { flowToProject } from "./flowMapping";
import { ShareIcon } from "./icons";
import { useCanvasStore } from "./storeContext";

type ShareError = "too_large" | "invalid" | "server" | "network";

type ShareState =
  | { status: "idle" }
  | { status: "sharing" }
  | { status: "done"; url: string }
  | { status: "error"; error: ShareError };

const ERROR_TEXT: Record<ShareError, string> = {
  too_large: "This canvas is too big to share (limit is 100 KB). Remove some cards and try again.",
  invalid: "This canvas has data we can't share. Try removing the last change.",
  server: "The share service had a problem. Your canvas is safe — try again.",
  network: "Couldn't reach the server. Check your connection; your canvas is safe.",
};

export function ShareButton({ onShare }: { onShare: ShareProject }) {
  const store = useCanvasStore();
  const [state, setState] = useState<ShareState>({ status: "idle" });
  const [copied, setCopied] = useState(false);

  const share = async () => {
    const { nodes, edges, workload } = store.getState();
    const check = validateProject(flowToProject(nodes, edges, workload));
    if (!check.ok) {
      setState({ status: "error", error: check.reason });
      return;
    }
    setState({ status: "sharing" });
    setCopied(false);
    try {
      const result = await onShare(check.project);
      if (result.ok) {
        setState({ status: "done", url: `${window.location.origin}/p/${result.id}` });
      } else {
        setState({ status: "error", error: result.reason });
      }
    } catch {
      setState({ status: "error", error: "network" });
    }
  };

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const canRetry = state.status === "error" && state.error !== "too_large" && state.error !== "invalid";

  return (
    <div className="relative">
      <button
        type="button"
        onClick={share}
        disabled={state.status === "sharing"}
        className="flex h-8 items-center gap-1.5 rounded-lg bg-zinc-900 px-3 text-[13px] font-medium text-white hover:bg-zinc-700 disabled:opacity-60"
      >
        <ShareIcon size={13} />
        {state.status === "sharing" ? "Sharing…" : "Share"}
      </button>

      {state.status === "done" && (
        <div className="absolute right-0 top-10 z-20 w-80 rounded-lg border border-zinc-200 bg-white p-3 shadow-[0_1px_2px_rgba(24,24,27,.05)]">
          <p className="text-sm font-medium text-zinc-900">Read-only link ready</p>
          <div className="mt-2 flex gap-2">
            <input
              readOnly
              value={state.url}
              aria-label="Share link"
              onFocus={(e) => e.currentTarget.select()}
              className="min-w-0 flex-1 rounded-md border border-zinc-200 px-2 py-1 font-mono text-xs"
            />
            <button
              type="button"
              onClick={() => copy(state.url)}
              className="rounded-md border border-zinc-200 px-2 py-1 text-xs hover:bg-zinc-50"
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <button
            type="button"
            onClick={() => setState({ status: "idle" })}
            className="mt-2 text-xs text-zinc-500 hover:text-zinc-900"
          >
            Close
          </button>
        </div>
      )}

      {state.status === "error" && (
        <div
          role="alert"
          className="absolute right-0 top-10 z-20 w-80 rounded-lg border border-zinc-200 bg-white p-3 shadow-[0_1px_2px_rgba(24,24,27,.05)]"
        >
          <p className="text-[13px] text-red-600">{ERROR_TEXT[state.error]}</p>
          <div className="mt-2 flex gap-3">
            {canRetry && (
              <button type="button" onClick={share} className="text-xs font-medium text-red-900 underline">
                Retry
              </button>
            )}
            <button
              type="button"
              onClick={() => setState({ status: "idle" })}
              className="text-xs text-red-700 hover:text-red-900"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
