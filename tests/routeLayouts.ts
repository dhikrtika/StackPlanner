export function randomLayouts(seed: number, count: number) {
  const pick = (n: number) => Math.floor(n * ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32));
  return Array.from({ length: count }, (_, i) => {
    const size = 2 + pick(39);
    const columns = Math.ceil(Math.sqrt(size * 1.5));
    const nodes = Array.from({ length: size }, (_, j) => {
      const x = (j % columns) * 480;
      const y = Math.floor(j / columns) * 310;
      // At both zoom floors the card plus 40 screen pixels fits in 351 × 186.
      return { id: String(j), x: x + (i % 2 ? pick(129) : 0), y: y + (i % 2 ? pick(124) : 0) };
    });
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
