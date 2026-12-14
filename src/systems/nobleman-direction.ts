import catalog from './liuren/data/plate-catalog.json';
import { mod } from './shared/declarative';

/** 月将加占时。金口诀、大六壬由地盘求天盘，奇门三门、地私门等由天盘回推地盘。 */
export function monthLeaderPlate(leaderIndex: number, hourIndex: number) {
  const offset = leaderIndex - hourIndex;
  return {
    heavenAt: (ground: number) => mod(ground + offset, 12),
    groundAt: (heaven: number) => mod(heaven - offset, 12),
  };
}

/** 十二天将次序以贵人为首，不依赖金口诀本属表的字段顺序。 */
export const TIANJIANG = [
  '贵人', '螣蛇', '朱雀', '六合', '勾陈', '青龙', '天空', '白虎', '太常', '玄武', '太阴', '天后',
] as const;

/** 原点与目标必须在同一层盘上。两种起法由调用方分别给出逆布依据。 */
export function generalAt(origin: number, target: number, reversed: boolean) {
  return TIANJIANG[mod(reversed ? origin - target : target - origin, TIANJIANG.length)];
}

const reverseGround = new Set(catalog.REVERSE_GENERAL_GROUND_BRANCHES);

/** 金口诀从所取贵人支起布，大六壬从该天盘支所临的地盘支起布。 */
export function isNoblemanReversed(startBranch: string): boolean {
  return reverseGround.has(startBranch);
}
