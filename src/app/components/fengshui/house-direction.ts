export function bearingToEightDirection(bearing: number): string {
  const dirs = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'] as const;
  const idx = Math.floor(((((bearing + 22.5) % 360) + 360) % 360) / 45);
  return dirs[idx]!;
}
