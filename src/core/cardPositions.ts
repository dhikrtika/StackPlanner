type Point = { x: number; y: number };
type Card = Point & { id: string };
export const CARD_STEP = { x: 350, y: 166 };

export function tooClose(a: Point, b: Point) {
  return Math.abs(a.x - b.x) < CARD_STEP.x && Math.abs(a.y - b.y) < CARD_STEP.y;
}

/** Translate a selection as one piece, lining up the grabbed card. */
export function snapOffset(moving: Point[], fixed: Point[], anchor = moving[0]) {
  if (!anchor) return { x: 0, y: 0 };
  let x = 0, distance = Infinity;
  for (const p of fixed) {
    const dx = p.x - anchor.x;
    if (Math.abs(dx) > CARD_STEP.x / 2) continue;
    if (Math.abs(dx) < distance || (Math.abs(dx) === distance && dx < x)) {
      x = dx;
      distance = Math.abs(dx);
    }
  }

  // Each obstacle forbids an open interval of vertical translations. Walk
  // out of the union both ways, leaving exact gaps between endpoints free.
  const centers: number[] = [];
  for (const a of moving) for (const b of fixed) {
    if (Math.abs(a.x + x - b.x) < CARD_STEP.x) centers.push(b.y - a.y);
  }
  centers.sort((a, b) => a - b);
  let up = 0, down = 0;
  for (const center of centers) {
    if (Math.abs(center - down) < CARD_STEP.y) down = center + CARD_STEP.y;
  }
  for (let i = centers.length - 1; i >= 0; i--) {
    if (Math.abs(centers[i] - up) < CARD_STEP.y) up = centers[i] - CARD_STEP.y;
  }
  return { x, y: down <= -up ? down : up };
}

/** Keep existing rows and columns. Resolve mostly horizontal conflicts first,
 * then satisfy every remaining vertical constraint in top-to-bottom order. */
export function spreadCards(cards: Card[]) {
  const positions = new Map(cards.map(({ id, x, y }) => [id, { x, y }]));
  const sorted = [...cards].sort((a, b) => a.x - b.x || a.y - b.y || (a.id < b.id ? -1 : 1));
  // Stacks at identical coordinates have no ordering constraints. Start
  // enough columns for a roughly square block, then let the rows settle.
  for (let start = 0, end; start < sorted.length; start = end) {
    const { x, y } = sorted[start];
    end = start + 1;
    while (end < sorted.length && sorted[end].x === x && sorted[end].y === y) end++;
    const rows = Math.ceil(Math.sqrt((end - start) * CARD_STEP.x / CARD_STEP.y));
    for (let i = start + rows; i < end; i++) {
      positions.get(sorted[i].id)!.x += Math.floor((i - start) / rows) * CARD_STEP.x;
    }
  }
  for (const axis of ["x", "y"] as const) {
    if (axis === "y") sorted.sort((a, b) => a.y - b.y);
    const placed: Card[] = [];
    for (const card of sorted) {
      const p = positions.get(card.id)!;
      // Only original neighbors constrain order. They can share a row or column.
      for (const other of placed) {
        if (card[axis] > other[axis] && tooClose(card, other)) {
          p[axis] = Math.max(p[axis], positions.get(other.id)![axis]);
        }
      }
      // Visit corrected coordinates in order so moving past one obstacle
      // cannot land on an earlier one.
      for (const other of placed) {
        const q = positions.get(other.id)!;
        if (axis === "x") {
          const dx = card.x - other.x, dy = Math.abs(card.y - other.y);
          if (!dx || dx / CARD_STEP.x < dy / CARD_STEP.y) continue;
        }
        if (tooClose(p, q)) p[axis] = Math.ceil(q[axis] + CARD_STEP[axis]);
      }
      const index = placed.findIndex(other => positions.get(other.id)![axis] > p[axis]);
      if (index < 0) placed.push(card);
      else placed.splice(index, 0, card);
    }
  }
  return positions;
}
