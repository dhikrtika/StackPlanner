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
    const check = validateProject(flowToProject(store.getState()));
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
        className="button-primary gap-1.5 disabled:bg-tone disabled:text-muted"
      >
        <ShareIcon size={13} />
        {state.status === "sharing" ? "Sharing…" : "Share"}
      </button>

      {state.status === "done" && (
        <div className="absolute right-0 top-10 z-20 w-[352px] rounded border border-line bg-surface p-3">
          <p className="text-strong text-ink">Read-only link ready</p>
          <div className="mt-2 flex gap-2">
            <input
              readOnly
              value={state.url}
              aria-label="Share link"
              onFocus={(e) => e.currentTarget.select()}
              className="h-9 min-w-0 flex-1 rounded border border-control bg-surface px-2 text-field text-ink"
            />
            <button
              type="button"
              onClick={() => copy(state.url)}
              className="h-9 rounded border border-control bg-surface px-4 text-strong text-ink hover:border-ink"
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <button
            type="button"
            onClick={() => setState({ status: "idle" })}
            className="mt-2 text-strong text-muted hover:text-ink"
          >
            Close
          </button>
        </div>
      )}

      {state.status === "error" && (
        <div
          role="alert"
          className="absolute right-0 top-10 z-20 w-[352px] rounded border border-line bg-surface px-3 py-6"
        >
          <p className="text-body text-balance text-ink">{ERROR_TEXT[state.error]}</p>
          <div className="mt-2 flex gap-3">
            {canRetry && (
              <button type="button" onClick={share} className="text-strong text-ink underline">
                Retry
              </button>
            )}
            <button
              type="button"
              onClick={() => setState({ status: "idle" })}
              className="text-strong text-muted hover:text-ink"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
