type Point = { x: number; y: number };

export const NORMAL = { width: 188, height: 77, limit: 23 };
export const SMALL = { width: 156, height: 64, limit: 19 };
export const BREAKPOINT = 0.65;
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
  // Keep the control panel clear when cards fill the width. With 15px
  // margins and 26px buttons it needs 43px horizontally or 95px vertically.
  const fit = (size: typeof NORMAL) => Math.min(1,
    dx ? (width - size.width - 24) / dx : 1,
    dy ? (availableHeight - size.height - 60) / dy : 1);
  const normal = fit(NORMAL);
  const preferred = normal >= BREAKPOINT ? normal : Math.min(0.64, fit(SMALL));
  const zoom = Math.max(minimum, preferred);
  const size = zoom < BREAKPOINT ? SMALL : NORMAL;
  const marginX = (width - size.width - dx * zoom) / 2;
  const spareY = availableHeight - size.height - dy * zoom;
  const horizontal = marginX < 48 && spareY < 112;
  const bottom = marginX >= 48 ? 24 : horizontal ? 48 : 100;
  const marginY = spareY < bottom ? spareY / 2 : Math.min(spareY / 2, spareY - bottom);
  const y = bannerBottom ? bannerBottom + Math.max(0, marginY) : marginY;
  return {
    viewport: { x: marginX - left * zoom, y: y - top * zoom, zoom },
    horizontal,
  };
}
