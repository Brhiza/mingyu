import { mountains, mountainTrigram, trigrams } from '../compass';
import { flyStars, mountainFlightDirection } from './foundation';
import type { XuankongPalaceResult } from './combinations';

const gongRing = [1, 8, 3, 4, 9, 2, 7, 6] as const;

/** 《沈氏玄空学》卷一〈论城门〉：向首两旁取同元山，河图生成配为正，旁一宫为副。 */
export function castleGate(yun: number, facingMountain: string, palaces?: readonly XuankongPalaceResult[]) {
  const index = mountains.indexOf(facingMountain);
  if (index < 0) throw new Error('城门朝向须为有效的二十四山。');
  const plate = flyStars(yun, '顺飞'), yuan = (index + 1) % 3;
  const facingRingIndex = trigrams.indexOf(mountainTrigram(facingMountain));
  const facingGong = gongRing[facingRingIndex];
  const sheng = yun % 9 + 1;
  const candidates = [-1, 1].map((step) => {
    const ringIndex = (facingRingIndex + step + 8) % 8, gong = gongRing[ringIndex], gongName = trigrams[ringIndex];
    const mountain = mountains[(ringIndex * 3 + yuan + 23) % 24];
    const yunStar = plate[gong - 1], referenceGong = yunStar === 5 ? yun : yunStar;
    const referenceRingIndex = gongRing.findIndex((number) => number === referenceGong);
    const referenceMountain = referenceRingIndex >= 0
      ? mountains[(referenceRingIndex * 3 + yuan + 23) % 24]
      : facingMountain;
    const flyDirection = mountainFlightDirection(referenceMountain);
    const arrivalStar = flyStars(yunStar, flyDirection)[gong - 1];
    const waterStar = palaces?.find((p) => p.earth === gong)?.water ?? null;
    const receivesWang = arrivalStar === yun;
    const waterTimeliness = waterStar === yun ? '旺气' as const
      : waterStar === sheng && sheng !== 5 ? '生气' as const : null;
    const hasWaterSupport = waterTimeliness !== null || (arrivalStar === sheng && sheng !== 5);
    return {
      gong, gongName, mountain, role: Math.abs(facingGong - gong) === 5 ? '正城门' as const : '副城门' as const,
      yunStar, flyDirection, arrivalStar, status: receivesWang ? '旺星到位' as const : '旺星未到位' as const,
      // 真、假是盘面分级。正、副由方位决定，两者都可因旺星到位成为真候选。
      classification: receivesWang ? '真城门候选' as const
        : hasWaterSupport ? '假城门候选' as const : '未成城门' as const,
      evidence: {
        facingGong, referenceMountain, referenceGong, waterStar, waterTimeliness,
        arrivalTimeliness: receivesWang ? '旺气' as const
          : arrivalStar === sheng && sheng !== 5 ? '生气' as const : null,
        siteStatus: '待核实' as const,
      },
      ...(yunStar === 5 ? { note: '城门运星为五黄，借当运本宫同元山定顺逆。' } : {}),
    };
  });
  return {
    hasWangStarGate: candidates.some((candidate) => candidate.status === '旺星到位'),
    candidates,
    limitation: '真城门候选取城门飞盘旺星到位，假城门候选取生气或向盘旺生水神待核。实际可用性须结合同元方的门路、水口与来去水核实。',
  };
}
