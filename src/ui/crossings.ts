import type { LineGeometry } from "./edgeStyle";

type Piece = LineGeometry["pieces"][number];
export type Gap = { segment: number; from: number; to: number };
type Run = {
  piece: Piece; segment: number; order: number; start: number; end: number;
  at: number; lo: number; hi: number; zoom: number; crossings?: Map<number, Crossing | null>;
};
type Crossing = { horizontal: boolean; winner: Run };

export const arrowLength = (width: number) => 7 + 0.7 * width;

// All copies of a coincident run consult the same winner at each intersection.
export function cutCrossings(lines: Iterable<LineGeometry>) {
  const horizontal: Run[] = [], vertical: Run[] = [];
  let order = 0;
  for (const { pieces, zoom } of lines) {
    for (const piece of pieces) {
      const { points, width } = piece;
      for (let segment = 1; segment < points.length; segment++) {
        const a = points[segment - 1], b = points[segment], flat = a.y === b.y;
        const start = flat ? a.x : a.y, end = flat ? b.x : b.y;
        const arrow = piece === pieces.at(-1) && segment === points.length - 1;
        (flat ? horizontal : vertical).push({ piece, segment, order, start, end, zoom,
          at: flat ? a.y : a.x, lo: Math.min(start, end),
          hi: Math.max(start, end) - (arrow ? arrowLength(width) / zoom : 0) });
      }
    }
    order++;
  }
  // Only examine columns inside the horizontal span.
  vertical.sort((a, b) => a.at - b.at);
  const columns = new Map<number, Map<number, Crossing>>();
  for (const h of horizontal) {
    let lo = 0, hi = vertical.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (vertical[mid].at <= h.lo + 1e-7) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < vertical.length; i++) {
      const v = vertical[i];
      if (v.at >= h.hi - 1e-7) break;
      if (h.at <= v.lo + 1e-7 || h.at >= v.hi - 1e-7) continue;
      let column = columns.get(v.at);
      if (!column) columns.set(v.at, column = new Map());
      let crossing = column.get(h.at);
      if (!crossing) column.set(h.at, crossing = { horizontal: true, winner: h });
      for (const run of [h, v]) {
        const { winner } = crossing;
        if (run.piece.width > winner.piece.width ||
          (run.piece.width === winner.piece.width && run.order < winner.order)) {
          crossing.winner = run;
          crossing.horizontal = run === h;
        }
        (run.crossings ??= new Map()).set(Math.abs((run === h ? v.at : h.at) - run.start), crossing);
      }
    }
  }
  if (!columns.size) return;
  for (const runs of [horizontal, vertical]) {
    const lanes = Map.groupBy(runs, run => run.at);
    for (const run of runs) {
      if (!run.crossings) continue;
      // A fork can leave the width unchanged, so it need not be a piece boundary.
      for (const other of lanes.get(run.at)!) {
        if (other === run) continue;
        for (const at of [other.start, other.end]) {
          if (at <= run.lo + 1e-7 || at >= run.hi - 1e-7) continue;
          const d = Math.abs(at - run.start);
          if (!run.crossings.has(d)) run.crossings.set(d, null);
        }
      }
      openGaps(run, run.crossings, runs === horizontal);
    }
  }
}

function openGaps(run: Run, crossings: Map<number, Crossing | null>, horizontal: boolean) {
  const { piece, segment, zoom, start, end } = run;
  const centers = [...crossings.keys()].sort((a, b) => a - b);
  const cut = (d: number) => crossings.get(d)?.horizontal === !horizontal;
  const limit = end > start ? run.hi - start : start - run.lo;
  const half = 5 / zoom, minimum = 2 / zoom;
  for (let i = 0; i < centers.length; i++) {
    if (!cut(centers[i])) continue;
    const first = centers[i], left = centers[i - 1] ?? 0;
    // Merge before trimming so we never bridge a join or a winning crossing.
    while (cut(centers[i + 1]) && centers[i + 1] - centers[i] < 2 * half + minimum) i++;
    const last = centers[i], right = centers[i + 1] ?? limit;
    const from = Math.max(first - half, left + Math.min(minimum, (first - left) / 2));
    const to = Math.min(last + half, right - Math.min(minimum, (right - last) / 2));
    (piece.gaps ??= []).push({ segment, from, to });
  }
}
