"use client";

import type { Notice } from "./store";
import { useCanvas } from "./storeContext";

const NOTICE_TEXT: Record<Notice, string> = {
  "reset-corrupt":
    "Your saved canvas couldn't be read, so we backed it up in this browser and started a fresh one.",
  newer: "This canvas was saved by a newer version of StackPlanner. Refresh the page to open it.",
  imported: "Copied from a shared link. Your previous canvas in this browser (if any) was backed up.",
  "save-failed": "Couldn't save to this browser's storage. Changes may be lost when you refresh.",
};

export function NoticeBanner() {
  const notice = useCanvas((s) => s.notice);
  const dismiss = useCanvas((s) => s.dismissNotice);
  if (!notice) return null;

  return (
    <div
      role="status"
      className="flex items-center justify-between gap-4 border-b border-line bg-surface px-4 py-2 text-body text-ink"
    >
      <span>{NOTICE_TEXT[notice]}</span>
      <button type="button" onClick={dismiss} className="shrink-0 text-strong text-muted underline hover:text-ink">
        Dismiss
      </button>
    </div>
  );
}
