import referenceData from './data/chart-data.json';
import type { LiuyaoData, LiuyaoGuaShenMatch } from './types';
import { getSeasonState, isSheng, isKe, isLiuchong } from './relations';
import { hiddenEarthEndsAtSi } from './life-stage';
import { matchRules } from '../shared/declarative';
import { getNaJiaAndLiuQin, palaceHexagrams } from './hexagram';

const GUA_SHEN_BRANCHES = referenceData.GUA_SHEN_BRANCHES;

export function getLiuyaoGuaShenBranch(shiPosition: number, shiYaoIsYang: boolean): string {
  if (!Number.isInteger(shiPosition) || shiPosition < 1 || shiPosition > 6) {
    throw new Error(`六爻世爻位置无效：${shiPosition}`);
  }
  if (typeof shiYaoIsYang !== 'boolean') throw new Error('六爻世爻阴阳标记必须是布尔值');
  const branch = (shiYaoIsYang ? GUA_SHEN_BRANCHES.yang : GUA_SHEN_BRANCHES.yin)[shiPosition - 1];
  if (!branch) throw new Error(`六爻月卦身资料缺失：世爻${shiPosition}，${shiYaoIsYang ? '阳' : '阴'}`);
  return branch;
}

export function findLiuyaoGuaShenMatches(
  lines: LiuyaoData['yaosDetail'], branch: string,
): LiuyaoGuaShenMatch[] {
  return lines
    .filter((line) => line.najiaDizhi === branch)
    .map(({ position, sixRelative }) => ({ branch, position, sixRelative }));
}

type Line = LiuyaoData['yaosDetail'][number];

/**
 * 记录飞伏生克与空破条件（依据《增删卜易·飞伏神章》与《卜筮正宗》）。
 * 当前参数不足以完成出伏或成败判定，因此只返回条件事实及所需的后续核验。
 */
export function evaluateLiuyaoHiddenSpiritInteraction(params: {
  hiddenWuxing: string;
  hiddenVoid: boolean;
  flyingWuxing: string;
  flyingDizhi: string;
  flyingVoid: boolean;
  monthBranch?: string;
}): string {
  const { hiddenWuxing, hiddenVoid, flyingWuxing, flyingDizhi, flyingVoid, monthBranch } = params;
  const text = referenceData.hiddenSpiritInteraction;
  const conditions = matchRules(params, [
    { when: () => hiddenVoid, produce: text.hiddenVoid },
    { when: () => flyingVoid, produce: text.flyingVoid },
    { when: () => Boolean(monthBranch && isLiuchong(flyingDizhi, monthBranch)), produce: text.flyingMonthBroken },
  ]);
  const relation = [
    [monthBranch && hiddenEarthEndsAtSi(hiddenWuxing, flyingDizhi, getSeasonState(hiddenWuxing, monthBranch)), '伏土休囚逢飞巳，论绝不论生'],
    [isSheng(flyingWuxing, hiddenWuxing), text.flyingGenerates],
    [isKe(hiddenWuxing, flyingWuxing), text.hiddenControls],
    [isKe(flyingWuxing, hiddenWuxing), text.flyingControls],
    [isSheng(hiddenWuxing, flyingWuxing), text.hiddenGenerates],
    [hiddenWuxing === flyingWuxing, text.equal],
  ].find(([matches]) => matches)?.[1] ?? text.noRelation;
  return [...conditions, relation, text.review].join('；');
}

type LineIdentity = Pick<Line, 'position' | 'sixRelative' | 'najiaDizhi' | 'wuxing'>;

export function buildHiddenSpirits(
  originalName: string, palace: LiuyaoData['palace'],
  yaosDetail: readonly Line[], voidBranches: string[], monthBranch: string,
) {
  const home = palaceHexagrams[palace.name]?.[0];
  if (!home || home === originalName) return [];
  const appeared = new Set(yaosDetail.map(({ sixRelative }) => sixRelative));
  return getNaJiaAndLiuQin(home, palace).flatMap(({ liuqin, dizhi, wuxing }, index) => {
    if (appeared.has(liuqin)) return [];
    const { position, sixRelative, najiaDizhi, wuxing: flyingWuxing } = yaosDetail[index];
    const underYao: LineIdentity = { position, sixRelative, najiaDizhi, wuxing: flyingWuxing };
    const isVoid = voidBranches.includes(dizhi);
    return [{
      sixRelative: liuqin, position: index + 1, najiaDizhi: dizhi, wuxing, isVoid, underYao,
      interactionEffect: evaluateLiuyaoHiddenSpiritInteraction({
        hiddenWuxing: wuxing, hiddenVoid: isVoid, flyingWuxing, flyingDizhi: najiaDizhi,
        flyingVoid: voidBranches.includes(najiaDizhi), monthBranch,
      }),
    }];
  });
}
