export function fastest<T>(run: () => T) {
  const attempts = Array.from({ length: 3 }, () => {
    const start = performance.now();
    const result = run();
    return { result, elapsed: performance.now() - start };
  });
  return attempts.reduce((best, next) => next.elapsed < best.elapsed ? next : best);
}
