"use client";

import type { ReactNode } from "react";
import { NODE_KIND_META } from "@/shared/constants";
import type { NodeKind } from "@/shared/types";
import { KIND_ICONS } from "../icons";

export function GlyphBox({ kind, size = 32 }: { kind: NodeKind; size?: number }) {
  const Glyph = KIND_ICONS[kind];
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-lg border border-zinc-200 bg-white"
      style={{ width: size, height: size }}
    >
      <Glyph size={size > 28 ? 16 : 13} style={{ color: NODE_KIND_META[kind].color }} />
    </span>
  );
}

export function SectionLabel({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between">
      <h3 className="text-xs font-medium text-zinc-500">{children}</h3>
      {right && <span className="font-mono text-[10px] text-zinc-400">{right}</span>}
    </div>
  );
}

export function Row({ label, value, strong }: { label: ReactNode; value: ReactNode; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 font-mono text-[11px] ${strong ? "font-medium text-zinc-900" : "text-zinc-600"}`}>
      <span className="min-w-0">{label}</span>
      <span className="shrink-0 text-zinc-900">{value}</span>
    </div>
  );
}
