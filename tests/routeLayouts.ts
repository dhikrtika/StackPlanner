export function randomLayouts(seed: number, count: number) {
  const pick = (n: number) => Math.floor(n * ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32));
  return Array.from({ length: count }, (_, i) => {
    const size = 2 + pick(39);
    const columns = Math.ceil(Math.sqrt(size * 1.5));
    const nodes: { id: string; x: number; y: number }[] = [];
    // At both zoom floors a card plus 40 screen pixels fits in 351 × 186.
    while (nodes.length < size) {
      const j = nodes.length;
      const x = i % 2 ? pick(columns * 535) : (j % columns) * 480;
      const y = i % 2 ? pick(Math.ceil(size / columns) * 360) : Math.floor(j / columns) * 310;
      if (nodes.every(p => Math.abs(p.x - x) >= 351 || Math.abs(p.y - y) >= 186)) nodes.push({ id: String(j), x, y });
    }
    const pairs = nodes.flatMap(a => nodes.filter(b => a !== b).map(b => ({ source: a.id, target: b.id })));
    const edges = Array.from({ length: 1 + pick(Math.min(60, pairs.length)) }, (_, j) =>
      ({ id: String(j), ...pairs.splice(pick(pairs.length), 1)[0] }));
    return { nodes, edges };
  });
}

export const largeLayout = {
  nodes: Array.from({ length: 200 }, (_, i) => ({ id: String(i), x: (i % 20) * 350, y: Math.floor(i / 20) * 190 })),
  edges: Array.from({ length: 199 }, (_, i) => ({ id: String(i), source: String(i), target: String(i + 1) })),
};
