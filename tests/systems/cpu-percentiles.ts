export function cpuPercentiles(samples: readonly number[]) {
  const sorted = [...samples].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return {
    p50: sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle],
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
    min: sorted[0],
    max: sorted[sorted.length - 1],
  };
}

export function formatPercentiles({ p50, p95 }: ReturnType<typeof cpuPercentiles>) {
  return `P50 ${p50.toFixed(3)} ms, P95 ${p95.toFixed(3)} ms`;
}
