import type { LiuyaoYaoDetail } from './types';

export function indexLiuyaoLines(lines: readonly LiuyaoYaoDetail[]) {
  const byPosition = new Map<number, LiuyaoYaoDetail>();
  let world: LiuyaoYaoDetail | undefined;
  let response: LiuyaoYaoDetail | undefined;
  for (const line of lines) {
    if (!byPosition.has(line.position)) byPosition.set(line.position, line);
    if (line.isWorld) world ??= line;
    if (line.isResponse) response ??= line;
  }
  return { byPosition, isWorld: world, isResponse: response };
}

/** Check the positional coverage of a six-line hexagram, independent of its casting method. */
export function inspectSixLinePositions(lines: readonly { position: number }[]) {
  const expectedPositions = Array.from({ length: 6 }, (_, index) => index + 1);
  const counts = new Map<number, number>();
  for (const { position } of lines) counts.set(position, (counts.get(position) ?? 0) + 1);
  const actualPositions = [...counts.keys()].sort((left, right) => left - right);
  return {
    expectedPositions, actualPositions,
    missingPositions: expectedPositions.filter((position) => !counts.has(position)),
    duplicatePositions: actualPositions.filter((position) => !Number.isNaN(position) && counts.get(position)! > 1),
    invalidPositions: actualPositions.filter((position) => !Number.isInteger(position) || position < 1 || position > 6),
  };
}
