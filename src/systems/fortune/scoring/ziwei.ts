import { scoreZiweiLayerZeroMean, type DimId } from '../calibration';
import type { ScoreState, ScoringInput } from './state';

const ZIWEI_PALACE_DIM: Record<string, { dim: DimId; scene: string }> = {
  官禄: { dim: 'career', scene: '工作进度与个人表现' },
  财帛: { dim: 'wealth', scene: '资金周转与收入回报' },
  夫妻: { dim: 'relationship', scene: '亲密关系与重要搭档' },
  交友: { dim: 'relationship', scene: '团队协作与外部人脉' },
  迁移: { dim: 'decision', scene: '外出变动与外部机遇' },
  疾厄: { dim: 'health', scene: '身体精力与情绪负荷' },
  福德: { dim: 'health', scene: '精神状态与内心松弛度' },
  命宫: { dim: 'decision', scene: '自我主见与核心决断' },
  田宅: { dim: 'wealth', scene: '居家环境与家庭资产' },
  父母: { dim: 'career', scene: '长辈上级与文书契约' },
  子女: { dim: 'relationship', scene: '创意产出与晚辈互动' },
  兄弟: { dim: 'wealth', scene: '手头现金流与同辈协作' },
};

export function scoreZiwei({ scope, ziwei }: ScoringInput, state: ScoreState) {
  const { factors, keywords, activeSigmas, addDimReason, pushDimPolar } = state;
  // 5. 紫微流运叠宫 + 四化零均值质量 + 跨层共振
  if (ziwei) {
    const activePalace =
      scope === 'daily'
        ? ziwei.dailyPalace
        : scope === 'monthly'
          ? ziwei.monthlyPalace
          : ziwei.yearlyPalace;
    const activeMutagens =
      scope === 'daily'
        ? ziwei.dailyMutagens
        : scope === 'monthly'
          ? ziwei.monthlyMutagens
          : ziwei.yearlyMutagens;
    const scopeName = scope === 'daily' ? '流日' : scope === 'monthly' ? '流月' : '流年';

    const parentLuPalaces = new Set<string>([
      ...(scope === 'daily'
        ? ziwei.monthlyMutagens.filter((m) => m.mutagen === '禄' || m.mutagen === '权').map((m) => m.targetPalace.replace(/宫$/u, ''))
        : []),
      ...(scope !== 'yearly'
        ? ziwei.yearlyMutagens.filter((m) => m.mutagen === '禄' || m.mutagen === '权').map((m) => m.targetPalace.replace(/宫$/u, ''))
        : []),
    ]);
    const parentJiPalaces = new Set<string>([
      ...(scope === 'daily' ? ziwei.monthlyMutagens.filter((m) => m.mutagen === '忌').map((m) => m.targetPalace.replace(/宫$/u, '')) : []),
      ...(scope !== 'yearly' ? ziwei.yearlyMutagens.filter((m) => m.mutagen === '忌').map((m) => m.targetPalace.replace(/宫$/u, '')) : []),
    ]);

    const zwRes = scoreZiweiLayerZeroMean({
      activePalace,
      mutagens: activeMutagens,
      parentLuPalaces,
      parentJiPalaces,
    });
    state.totalDelta += zwRes.delta;
    activeSigmas.push(scope === 'daily' ? 4.2 : scope === 'monthly' ? 3.8 : 3.5);

    if (activePalace) {
      const palaceInfo = ZIWEI_PALACE_DIM[activePalace];
      if (palaceInfo) {
        pushDimPolar({ [palaceInfo.dim]: 2.5 }, 0.85);
        addDimReason(palaceInfo.dim, 3, `生活重心集中在${palaceInfo.scene}`, `优先打理好${palaceInfo.scene}`);
      }
      factors.push({
        label: `紫微${scopeName}叠入本命「${activePalace}宫」`,
        category: 'ziwei',
        impact: zwRes.palaceScore,
        sentiment: zwRes.palaceScore > 0 ? 'positive' : zwRes.palaceScore < 0 ? 'caution' : 'neutral',
        detail: palaceInfo ? `当前阶段精力与事件主要围绕「${palaceInfo.scene}」展开。` : `流运宫位锚定在本命${activePalace}宫。`,
      });
    }

    for (const m of zwRes.mutagenDetails) {
      const palaceMeta = ZIWEI_PALACE_DIM[m.targetPalace];
      const dimKey = palaceMeta?.dim;
      const sceneName = palaceMeta?.scene ?? `${m.targetPalace}事务`;
      if (m.mutagen === '禄') {
        if (dimKey) {
          pushDimPolar({ [dimKey]: 4.5, wealth: 2.0 }, 0.9);
          addDimReason(dimKey, 6, `${sceneName}机会与收获感明显上升`, `趁势推进${sceneName}`);
        }
        keywords.add(`化禄入${m.targetPalace}`);
        factors.push({
          label: `紫微${scopeName}${m.star}化禄入「${m.targetPalace}宫」${m.isResonanceLu ? '·叠禄' : ''}`,
          category: 'ziwei',
          impact: Math.round(m.impact * 10) / 10,
          sentiment: m.impact >= 0 ? 'positive' : 'neutral',
          detail: `资源与顺遂感落入本命${m.targetPalace}宫（${sceneName}），相关事务机会较多。`,
        });
      } else if (m.mutagen === '权') {
        if (dimKey) {
          pushDimPolar({ [dimKey]: 3.5 }, 0.85);
          addDimReason(dimKey, 5, `对${sceneName}的掌控感与推动力增强`, '主动扛起主导权');
        }
        factors.push({
          label: `紫微${scopeName}${m.star}化权入「${m.targetPalace}宫」`,
          category: 'ziwei',
          impact: Math.round(m.impact * 10) / 10,
          sentiment: m.impact > 0 ? 'positive' : m.impact < 0 ? 'caution' : 'neutral',
          detail: `掌控感与推动力集中于本命${m.targetPalace}宫，适合主动担当、避免态度过硬。`,
        });
      } else if (m.mutagen === '科') {
        if (dimKey) {
          pushDimPolar({ [dimKey]: 2.5, decision: 2.0 }, 0.8);
          addDimReason(dimKey, 4, `${sceneName}利于梳理规范与赢得口碑`, '适合书面沟通或公开表达');
        }
        factors.push({
          label: `紫微${scopeName}${m.star}化科入「${m.targetPalace}宫」`,
          category: 'ziwei',
          impact: Math.round(m.impact * 10) / 10,
          sentiment: m.impact > 0 ? 'positive' : m.impact < 0 ? 'caution' : 'neutral',
          detail: `利于名声口碑、文书梳理与贵人点拨（本命${m.targetPalace}宫）。`,
        });
      } else if (m.mutagen === '忌') {
        const targetDim = dimKey ?? 'decision';
        pushDimPolar({ [targetDim]: m.isResonanceJi ? -6.5 : -4.5 }, 1.0);
        addDimReason(
          targetDim,
          m.isResonanceJi ? 8 : 6,
          `${sceneName}容易反复卡顿或过度纠结`,
          `给${sceneName}多留缓冲与备选方案`,
        );
        keywords.add(`留意${m.targetPalace}宫`);
        factors.push({
          label: `紫微${scopeName}${m.star}化忌入「${m.targetPalace}宫」${m.isResonanceJi ? '·叠忌' : ''}`,
          category: 'ziwei',
          impact: Math.round(m.impact * 10) / 10,
          sentiment: m.impact < 0 ? 'caution' : 'neutral',
          detail: `本命${m.targetPalace}宫（${sceneName}）易有牵绊、反复或过度执着，宜提前留白化解。`,
        });
      }
    }
  }
}
