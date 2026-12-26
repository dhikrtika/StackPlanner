import type { Status } from "@/core/costEngine";
import { formatPercent } from "@/core/format";
import { TriangleIcon, OverIcon } from "../icons";

export const statusLabels = { calm: "OK", warn: "Near limit", over: "Over limit", none: "No limit" };

/** Calm is grey on purpose, never green. */
export const STATUS_STYLE: Record<Status, { bar: string; text: string }> = {
  calm: { bar: "bg-control", text: "text-muted" },
  warn: { bar: "bg-status-near", text: "text-status-near" },
  over: { bar: "bg-status-over", text: "text-status-over" },
  none: { bar: "bg-control", text: "text-muted" },
};

export function StatusPercent({ status, percent }: { status: Status; percent: number }) {
  return (
    <span className={`flex items-center gap-1 tabular-nums text-xs font-medium ${STATUS_STYLE[status].text}`}>
      {status === "warn" && <TriangleIcon size={11} />}
      {status === "over" && <OverIcon size={11} />}
      {formatPercent(percent)}
    </span>
  );
}

export function UsageBar({ status, percent, className }: { status: Status; percent: number; className: string }) {
  return (
    <div className={`overflow-hidden rounded-xs bg-tone ${className}`}>
      <div className={`h-full rounded-xs ${STATUS_STYLE[status].bar}`} style={{ width: `${Math.min(100, percent)}%` }} />
    </div>
  );
}
