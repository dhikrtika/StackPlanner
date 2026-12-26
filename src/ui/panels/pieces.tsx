"use client";

import type { ReactNode } from "react";
import type { NodeKind } from "@/shared/types";
import { KIND_ICONS } from "../icons";

export function GlyphBox({ kind, size = 32 }: { kind: NodeKind; size?: number }) {
  const Glyph = KIND_ICONS[kind];
  return (
    <span
      className="flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
    >
      <Glyph size={size > 28 ? 16 : 13} className="text-ink" />
    </span>
  );
}

export function SectionLabel({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between">
      <h3 className="text-xs font-medium text-muted">{children}</h3>
      {right && <span className="tabular-nums text-xs text-muted">{right}</span>}
    </div>
  );
}

export function Row({ label, value, strong }: { label: ReactNode; value: ReactNode; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 tabular-nums text-xs ${strong ? "font-medium text-ink" : "text-muted"}`}>
      <span className="min-w-0">{label}</span>
      <span className="shrink-0 text-ink">{value}</span>
    </div>
  );
}
