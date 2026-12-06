import { normalizeDegrees } from '../astronomy/circle-math';

/** The 108 padas share start-inclusive, end-exclusive boundaries with the D9 and nakshatras. */
export function locateNakshatraPada(longitude: number) {
  const lon = normalizeDegrees(longitude);
  let padaIndex = Math.min(107, Math.floor(lon * 3 / 10));
  // Multiplication can round a longitude just below a boundary up to the next index.
  // Compare against the actual rational boundary rounded only once, including on exact cusps.
  if (lon < padaIndex * 10 / 3) padaIndex--;
  else if (lon >= (padaIndex + 1) * 10 / 3) padaIndex++;
  const index = Math.floor(padaIndex / 4);
  const start = index * 40 / 3;
  const end = (index + 1) * 40 / 3;
  return { index, pada: padaIndex % 4 + 1, d9SignIndex: padaIndex % 12, remaining: (end - lon) / (end - start) };
}
