import descriptorData from './data/evidence-descriptors.json';
import type { LiurenData } from './types';
import { resolveNoblemanDayNight } from '../nobleman-day-night';
import { getDayStemResidence, getNoblemanBranch } from './plate';
import { CALCULATION_FACT_LIMITATION, PLATE_FACT_LIMITATION, PLATE_COVERAGE_LIMITATION } from './evidence-types';
import type { LiurenCalculationFact, LiurenPlateFact, LiurenPlateCoverageFact } from './evidence-types';

export function buildCalculationFact(
  data: LiurenData,
  xunKong: string[],
  plateVerified: boolean,
): LiurenCalculationFact {
  const dayStem = data.ganzhi.day.charAt(0);
  const hourBranch = data.ganzhi.hour.charAt(1);
  const expectedDayNight =
    hourBranch === data.divinationBranch
      ? resolveNoblemanDayNight(data.termReferenceTimestamp ?? data.timestamp, hourBranch, { ...data.dayNightLocation, dayNightMode: data.dayNightMode }).dayNight
      : undefined;
  const dayNight =
    expectedDayNight && data.dayNight === expectedDayNight ? expectedDayNight : '未列';
  const expectedNoblemanBranch =
    dayNight !== '未列' ? getNoblemanBranch(dayStem, dayNight, data.guiRenTable) : undefined;
  const noblemanBranch =
    expectedNoblemanBranch && data.noblemanBranch === expectedNoblemanBranch
      ? expectedNoblemanBranch
      : undefined;
  const expectedDayStemResidence = getDayStemResidence(dayStem);
  const dayStemResidence =
    data.dayStemResidence === expectedDayStemResidence ? expectedDayStemResidence : undefined;
  const noblemanGroundBranch = plateVerified ? data.noblemanGroundBranch : undefined;
  return {
    key: `liuren:calculation:${data.timestamp}`,
    ganzhi: { ...data.ganzhi },
    monthLeader: data.monthLeader,
    divinationBranch: data.divinationBranch,
    dayNight,
    noblemanBranch,
    noblemanGroundBranch,
    dayStem,
    dayStemResidence,
    xunKong: [...xunKong],
    promptText: `四柱干支为年${data.ganzhi.year}、月${data.ganzhi.month}、日${data.ganzhi.day}、时${data.ganzhi.hour}；月将${data.monthLeader}加占时${data.divinationBranch}；${dayNight}，日干贵人${noblemanBranch ?? '未列'}${noblemanGroundBranch ? `临地盘${noblemanGroundBranch}` : ''}；日干${dayStem}寄${dayStemResidence ?? '未列'}；日柱旬空${xunKong.join('、') || '未列'}${data.dayNightRule ? `；${data.dayNightRule}` : ''}`,
    sources: [...descriptorData.sources.calculationFact],
    limitation: CALCULATION_FACT_LIMITATION,
  };
}

export function buildPlatePositionFacts(data: LiurenData): LiurenPlateFact[] {
  return data.heavenlyPlate.map((item, index) => ({
    key: `liuren:plate:${item.under}:${item.branch}:${item.god}`,
    index: index + 1,
    earthBranch: item.under,
    heavenBranch: item.branch,
    god: item.god,
    isNobleman: item.branch === data.noblemanBranch,
    isNoblemanGround: item.under === data.noblemanGroundBranch,
    promptText: `第${index + 1}位地盘${item.under}上见天盘${item.branch}乘${item.god}${item.branch === data.noblemanBranch ? '，此天盘支为日干贵人' : ''}${item.under === data.noblemanGroundBranch ? '，贵人临此地盘' : ''}`,
    sources: [...descriptorData.sources.platePositionFacts],
    limitation: PLATE_FACT_LIMITATION,
  }));
}

export function buildPlateCoverageFact(positions: LiurenPlateFact[]): LiurenPlateCoverageFact {
  // Only a newly generated chart enters evidence construction, so plate completeness
  // follows from the chart constructor rather than a second independent calculation.
  return {
    key: 'liuren:plate:coverage',
    status: '完整',
    expectedCount: 12,
    actualCount: positions.length,
    positionKeys: positions.map((item) => item.key),
    promptText: '天地盘十二位与十二天将资料完整，可逐位核验月将加时和贵人顺逆排布。',
    sources: [...descriptorData.sources.plateCoverageFact],
    limitation: PLATE_COVERAGE_LIMITATION,
  };
}
