type Point = { x: number; y: number };

export const NORMAL = { small: false, width: 188, height: 77, limit: 23, gauge: 12, text: 114, gap: 9, padding: 11 };
const SMALL = { small: true, width: 156, height: 64, limit: 19, gauge: 10, text: 91, gap: 7, padding: 8 };
const BREAKPOINT = 0.65;
export const cardSize = (zoom: number) => zoom < BREAKPOINT ? SMALL : NORMAL;
const MIN_ZOOM = 0.56;
export const GAP = 8;

// Every zoom above the floor must be safe, including the jump to normal cards.
// At 65% the normal card needs more space in both axes than a small one at 56%.
export function minimumZoom(points: Point[]) {
  let required = 0;
  for (let i = 0; i < points.length; i++) {
    for (let j = 0; j < i; j++) {
      const dx = Math.abs(points[i].x - points[j].x);
      const dy = Math.abs(points[i].y - points[j].y);
      if (dx < NORMAL.width + GAP && dy < NORMAL.height + GAP) continue;
      required = Math.max(required, Math.min((NORMAL.width + GAP) / dx, (NORMAL.height + GAP) / dy));
      if (required >= 1) return 1;
    }
  }
  return required > BREAKPOINT ? required : MIN_ZOOM;
}

export function fitCards(points: Point[], width: number, height: number, minimum: number, bannerBottom = 0) {
  if (!points.length) return null;
  const availableHeight = height - bannerBottom;
  const xs = points.map(p => p.x);
  const ys = points.map(p => p.y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  const dx = Math.max(...xs) - left;
  const dy = Math.max(...ys) - top;
  // Only distances between top-left corners scale. Leave space for the last card.
  const inset = 12, shortSide = 48, longSide = 100;
  const fit = (size: typeof NORMAL) => Math.min(1,
    dx ? (width - size.width - 2 * inset) / dx : 1,
    dy ? (availableHeight - size.height - shortSide - inset) / dy : 1);
  const normal = fit(NORMAL);
  const preferred = normal >= BREAKPOINT ? normal : Math.min(BREAKPOINT - 0.01, fit(SMALL));
  const zoom = Math.max(minimum, preferred);
  const { width: w, height: h } = cardSize(zoom);
  const marginX = (width - w - dx * zoom) / 2;
  const spareY = availableHeight - h - dy * zoom;
  const horizontal = marginX < shortSide && spareY < longSide + inset;
  const bottom = marginX >= shortSide ? 2 * inset : horizontal ? shortSide : longSide;
  const marginY = spareY < bottom ? spareY / 2 : Math.min(spareY / 2, spareY - bottom);
  const y = bannerBottom ? bannerBottom + Math.max(0, marginY) : marginY;
  return {
    viewport: { x: marginX - left * zoom, y: y - top * zoom, zoom },
    horizontal,
  };
}
