import copy from '../data/score-dimensions.json';
import { clampRange, toTrend, type DimId } from '../calibration';
import type { FortuneDimension } from '../types';
import type { ScoreState } from './state';
import { DIM_IDS } from './state';

const MINOR_DIM_LABELS: Partial<Record<DimId, string>> = {
  career: '学业成长',
  wealth: '日常用度',
  relationship: '同伴人际',
};

export function buildDimensions(
  overallScore: number,
  state: ScoreState,
  hasBazi: boolean,
  solarTermCare?: string,
  dayOfficer?: string,
  isMinor = false,
) {
  const { dimPolar, dimReasons } = state;
  // 8. 五维正交分化 + 一致性护栏（保证单日极差 >= 14 且与总分逻辑协调）
  let polarMean = 0;
  for (const k of DIM_IDS) polarMean += dimPolar[k];
  polarMean /= 5;
  const deltas: Record<DimId, number> = {
    career: dimPolar.career - polarMean,
    wealth: dimPolar.wealth - polarMean,
    relationship: dimPolar.relationship - polarMean,
    health: dimPolar.health - polarMean,
    decision: dimPolar.decision - polarMean,
  };
  let sqSum = 0;
  for (const k of DIM_IDS) sqSum += deltas[k] * deltas[k];
  const sDelta = Math.sqrt(sqSum / 5);
  const effectiveDimScale = Math.max(sDelta * 1.15, hasBazi ? 4.2 : 3.0);

  const capUp = Math.min(
    96,
    dayOfficer === '破'
      ? (overallScore < 60 ? Math.min(60, overallScore + 4) : overallScore < 62 ? Math.min(64, overallScore + 8) : Math.min(69, Math.max(overallScore, 66)))
      : overallScore < 62
        ? Math.min(73, overallScore + 13)
        : overallScore + 14,
  );
  const capDown = Math.min(capUp, Math.max(
    36,
    overallScore >= 84
      ? Math.max(68, overallScore - 14)
      : (dayOfficer === '破' && overallScore < 60 ? overallScore - 5 : overallScore - 15),
  ));
  const calcDimScore = (id: DimId) => {
    const offset = 13.5 * Math.tanh(deltas[id] / effectiveDimScale);
    return Math.round(clampRange(overallScore + offset, capDown, capUp));
  };

  const rawDims = DIM_IDS.map((id) => {
    const { label: baseLabel, summary, tip } = copy[id];
    const label = (isMinor && MINOR_DIM_LABELS[id]) || baseLabel;
    return {
      id, label, score: calcDimScore(id),
      fallbackSummary: (score: number) => summary[score >= 78 ? 0 : score >= 62 ? 1 : 2],
      fallbackTip: id === 'health' ? solarTermCare || tip : tip,
    };
  });

  let topDimItem = rawDims[0]!;
  let lowDimItem = topDimItem;
  // Preserve stable sort's first best and last lowest dimension on ties.
  for (const item of rawDims) {
    if (item.score > topDimItem.score) topDimItem = item;
    if (item.score <= lowDimItem.score) lowDimItem = item;
  }
  const bestId = topDimItem && topDimItem.score >= 70 ? topDimItem.id : undefined;
  const watchId =
    lowDimItem &&
    lowDimItem.id !== bestId &&
    (lowDimItem.score < 66 || (topDimItem && topDimItem.score - lowDimItem.score >= 10 && lowDimItem.score < 72))
      ? lowDimItem.id
      : undefined;

  const dimensions: FortuneDimension[] = rawDims.map((item) => {
    const primaryReason = dimReasons[item.id];
    const summary = primaryReason
      ? `${primaryReason.text}${primaryReason.tip && !primaryReason.text.includes(primaryReason.tip) ? `；建议${primaryReason.tip}` : ''}。`
      : `${item.fallbackSummary(item.score)}。`;
    return {
      id: item.id,
      label: item.label,
      score: item.score,
      trend: toTrend(item.score),
      ...(item.id === bestId ? { highlight: 'best' as const } : item.id === watchId ? { highlight: 'watch' as const } : {}),
      actionTip: primaryReason?.tip || item.fallbackTip,
      summary,
    };
  });
  return { dimensions, topDimItem, watchId };
}
