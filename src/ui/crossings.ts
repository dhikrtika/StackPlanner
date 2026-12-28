import { groupLanes, lineTolerance } from "@/core/lineRoutes";
import type { LineGeometry } from "./edgeStyle";

type Piece = LineGeometry["pieces"][number];
export type Gap = { segment: number; from: number; to: number };
type Run = {
  piece: Piece; segment: number; order: number; start: number; end: number;
  at: number; lo: number; hi: number; zoom: number;
};
type Fork = { run: Run; at: number };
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
  if (!horizontal.length || !vertical.length) return;
  const tolerance = lineTolerance(horizontal[0].zoom);
  const rows = groupLanes(horizontal, tolerance), cols = groupLanes(vertical, tolerance);
  for (const lanes of [rows, cols]) {
    for (const [at, runs] of lanes) for (const run of runs) run.at = at;
  }
  // Only examine columns inside the horizontal span.
  const columnCrossings = new Map<number, Map<number, Crossing>>();
  const rowCrossings = new Map<number, Map<number, Crossing>>();
  for (const h of horizontal) {
    let lo = 0, hi = vertical.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (vertical[mid].at <= h.lo + tolerance) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < vertical.length; i++) {
      const v = vertical[i];
      if (v.at >= h.hi - tolerance) break;
      if (h.at <= v.lo + tolerance || h.at >= v.hi - tolerance) continue;
      let column = columnCrossings.get(v.at);
      if (!column) columnCrossings.set(v.at, column = new Map());
      let crossing = column.get(h.at);
      if (!crossing) {
        crossing = { horizontal: true, winner: h };
        column.set(h.at, crossing);
        let row = rowCrossings.get(h.at);
        if (!row) rowCrossings.set(h.at, row = new Map());
        row.set(v.at, crossing);
      }
      for (const run of [h, v]) {
        const { winner } = crossing;
        if (run.piece.width > winner.piece.width ||
          (run.piece.width === winner.piece.width && run.order < winner.order)) {
          crossing.winner = run;
          crossing.horizontal = run === h;
        }
      }
    }
  }
  const forks: Fork[] = [];
  for (const [at, crossings] of rowCrossings) openGaps(rows.get(at)!, crossings, true, forks);
  for (const [at, crossings] of columnCrossings) openGaps(cols.get(at)!, crossings, false, forks);
  // A blocked fork limits the radius of nearby bends. Insert from the end so earlier
  // segment indices and distances remain valid, and leave the route itself untouched.
  for (const { run, at } of forks.sort((a, b) => b.run.segment - a.run.segment ||
    Math.abs(b.at - b.run.start) - Math.abs(a.at - a.run.start))) {
    const { piece, segment, start } = run;
    const a = piece.points[segment - 1], b = piece.points[segment];
    const distance = Math.abs(at - start);
    piece.points = piece.points.toSpliced(segment, 0, a.y === b.y ? { x: at, y: a.y } : { x: a.x, y: at });
    for (const gap of piece.gaps ?? []) {
      if (gap.segment > segment) gap.segment++;
      else if (gap.segment === segment && gap.from >= distance) {
        gap.segment++;
        gap.from -= distance;
        gap.to -= distance;
      }
    }
  }
}

// Decide once in lane coordinates, then copy each cut to every stroke that passes through it.
function openGaps(runs: Run[], crossings: Map<number, Crossing>, horizontal: boolean, forks: Fork[]) {
  const zoom = runs[0].zoom, tolerance = lineTolerance(zoom);
  const half = 5 / zoom, minimum = 2 / zoom, spacing = 2 * half + minimum;
  const stops = new Set(runs.flatMap(run => [run.lo, run.hi]));
  const centers = [...new Set([...stops, ...crossings.keys()])].sort((a, b) => a - b);
  const inside = (run: Run, at: number) => run.lo + tolerance < at && at < run.hi - tolerance;
  const cuts = centers.map((at, i) => {
    const crossing = crossings.get(at);
    if (!crossing || crossing.horizontal === horizontal) return false;
    const room = Math.min(at - centers[i - 1], centers[i + 1] - at);
    if (!stops.has(at)) return room >= tolerance;
    // At a fork keep an isolated tie, but never merge across the join or cut under a thicker stroke.
    if (room >= spacing && runs.every(run => at < run.lo || at > run.hi ||
      run.piece.width === crossing.winner.piece.width)) return true;
    for (const run of runs) if (inside(run, at)) forks.push({ run, at });
    return false;
  });
  for (let i = 0; i < centers.length; i++) {
    if (!cuts[i]) continue;
    const first = centers[i], left = centers[i - 1];
    while (cuts[i + 1] && centers[i + 1] - centers[i] < spacing) i++;
    const last = centers[i], right = centers[i + 1];
    const from = Math.max(first - half, left + Math.min(minimum, (first - left) / 2));
    const to = Math.min(last + half, right - Math.min(minimum, (right - last) / 2));
    for (const run of runs) {
      if (!inside(run, first)) continue;
      const { piece, segment, start, end } = run;
      const gaps = piece.gaps ??= [];
      if (start < end) gaps.push({ segment, from: from - start, to: to - start });
      else gaps.unshift({ segment, from: start - to, to: start - from });
    }
  }
}
