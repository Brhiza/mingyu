export const FIRST_PERIOD_YEAR = 1900;
export const LAST_PERIOD_YEAR = 2100;
export const PERIOD_SHARD_YEARS = 25;
export const YEARLY_PERIOD_STEP_MS = 2 * 86_400_000;

type PackedModel = {
  coarse: number;
  node: string;
  stations: string;
  ingresses: string;
};

export type PackedQizhengYear = {
  start: number;
  end: number;
  planets: string;
  true: PackedModel;
  mean: PackedModel;
};

export type QizhengPeriodShard = { years: Record<string, PackedQizhengYear> };

export function yearlyGrid(start: number, end: number) {
  const times: number[] = [];
  for (let timestamp = start; timestamp < end; timestamp += YEARLY_PERIOD_STEP_MS) times.push(timestamp);
  times.push(end);
  return times;
}

export function mergePeriodFrames(grid: number[], ...extra: number[][]) {
  return [...new Set(grid.concat(...extra))].sort((a, b) => a - b);
}
