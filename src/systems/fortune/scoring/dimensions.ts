import { clampRange, toTrend, type DimId } from '../calibration';
import type { FortuneDimension } from '../types';
import type { ScoreState } from './state';
import { DIM_IDS } from './state';

export function buildDimensions(
  overallScore: number,
  state: ScoreState,
  hasBazi: boolean,
  solarTermCare?: string,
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

  const capUp = Math.min(96, overallScore < 62 ? Math.min(73, overallScore + 13) : overallScore + 14);
  const capDown = Math.max(36, overallScore >= 84 ? Math.max(68, overallScore - 14) : overallScore - 15);
  const calcDimScore = (id: DimId) => {
    const offset = 13.5 * Math.tanh(deltas[id] / effectiveDimScale);
    return Math.round(clampRange(overallScore + offset, capDown, capUp));
  };

  const rawDims: Array<{ id: DimId; label: string; score: number; fallbackSummary: (s: number) => string; fallbackTip: string }> = [
    {
      id: 'career',
      label: '事业学业',
      score: calcDimScore('career'),
      fallbackSummary: (s) =>
        s >= 78
          ? '推进条理清晰，适合攻克核心任务与对接重点项目'
          : s >= 63
            ? '按部就班交付既有工作，重要节点提前对齐进度'
            : '杂事或变量偏多，先抓一件最紧要的任务收口',
      fallbackTip: '先完成最核心的一件交付',
    },
    {
      id: 'wealth',
      label: '财富资源',
      score: calcDimScore('wealth'),
      fallbackSummary: (s) =>
        s >= 78
          ? '资源流动顺畅，利于谈合作回报、对账回款与规划收支'
          : s >= 63
            ? '正财平稳，日常花销按预算把控、大额决策先比较'
            : '易有计划外支出或竞争分流，守住现金流与合约细节',
      fallbackTip: '控制冲动开支，重要账目留凭据',
    },
    {
      id: 'relationship',
      label: '感情人际',
      score: calcDimScore('relationship'),
      fallbackSummary: (s) =>
        s >= 78
          ? '亲和度与默契较好，适合约见沟通、推进合作与破冰'
          : s >= 63
            ? '以真诚倾听为主，少在琐碎细节上较真'
            : '易因情绪急躁擦出摩擦，沟通前先稳住语气',
      fallbackTip: '先听清对方诉求再表达态度',
    },
    {
      id: 'health',
      label: '身心节律',
      score: calcDimScore('health'),
      fallbackSummary: (s) =>
        s >= 78
          ? '精气神在线，适合规律运动、专注工作与温和社交'
          : s >= 63
            ? '能量平稳，注意劳逸结合、别久坐熬夜'
            : '消耗感偏明显，优先保睡眠、减少高负荷连轴转',
      fallbackTip: solarTermCare || '保住睡眠时长与午间短休',
    },
    {
      id: 'decision',
      label: '决策行动',
      score: calcDimScore('decision'),
      fallbackSummary: (s) =>
        s >= 78
          ? '判断力与外部助力配合较好，适合拍板推进重要安排'
          : s >= 63
            ? '可按常规推进，重要承诺做好二次核对更稳妥'
            : '变数信号偏多，重大签约或跨步转向宜暂缓观望',
      fallbackTip: '大事多核对一遍条件再落锤',
    },
  ];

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
