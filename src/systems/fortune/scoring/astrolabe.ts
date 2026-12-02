import { clampRange, type DimId } from '../calibration';
import type { ScoreState, ScoringInput } from './state';

function mapAstroPlanetToDim(planetName: string): { dim: DimId; topic: string } {
  if (/水星/.test(planetName)) return { dim: 'decision', topic: '沟通文书与思维判断' };
  if (/金星/.test(planetName)) return { dim: 'relationship', topic: '情感人际与消费审美' };
  if (/火星/.test(planetName)) return { dim: 'career', topic: '行动力度与脾气火候' };
  if (/木星/.test(planetName)) return { dim: 'wealth', topic: '机会拓展与资源放大' };
  if (/土星/.test(planetName)) return { dim: 'career', topic: '责任压力与规则收尾' };
  if (/月亮/.test(planetName)) return { dim: 'health', topic: '情绪起伏与作息睡眠' };
  if (/太阳/.test(planetName)) return { dim: 'career', topic: '自信表现与核心目标' };
  return { dim: 'decision', topic: '阶段节奏转换' };
}

export function scoreAstrolabe({ scope, astrolabe }: ScoringInput, state: ScoreState) {
  const { factors, activeSigmas, addDimReason, pushDimPolar } = state;
  // 6. 西洋星盘行运相位（按紧密度强度加权）
  if (astrolabe && astrolabe.topAspects.length > 0) {
    let astroDelta = 0;
    for (const asp of astrolabe.topAspects) {
      const s = clampRange((asp.strength ?? 50) / 100, 0.1, 1);
      if (asp.aspectLabel === '拱相') astroDelta += 2.8 * s;
      else if (asp.aspectLabel === '六合') astroDelta += 2.0 * s;
      else if (asp.aspectLabel === '合相') {
        const isBenefic = /木星|金星|太阳|月亮/.test(asp.movingName);
        const isMalefic = /土星|火星|天王|海王|冥王/.test(asp.movingName);
        astroDelta += (isBenefic ? 1.8 : isMalefic ? -1.4 : 0.5) * s;
      } else if (asp.aspectLabel === '刑相') astroDelta -= 3.2 * s;
      else if (asp.aspectLabel === '冲相') astroDelta -= 3.6 * s;
    }
    state.totalDelta += astroDelta;
    activeSigmas.push(scope === 'daily' ? 3.0 : scope === 'monthly' ? 2.8 : 2.5);

    const harmonious = astrolabe.topAspects.find((a) => a.aspectLabel === '拱相' || a.aspectLabel === '六合' || a.aspectLabel === '合相');
    const challenging = astrolabe.topAspects.find((a) => a.aspectLabel === '刑相' || a.aspectLabel === '冲相');
    if (harmonious) {
      const top = harmonious;
      const mapped = mapAstroPlanetToDim(top.movingName);
      pushDimPolar({ [mapped.dim]: 3.0 }, 0.85);
      addDimReason(mapped.dim, 4, `${mapped.topic}节奏对齐、推进更省力`);
      factors.push({
        label: `行运${top.movingName}${top.aspectLabel}本命${top.natalName}`,
        category: 'astrolabe',
        impact: Math.round(2.4 * ((top.strength ?? 60) / 100) * 10) / 10,
        sentiment: 'positive',
        detail: `星盘在「${mapped.topic}」形成和谐共振（紧密度 ${Math.round(top.strength)}%），心境与节奏更易对齐。`,
      });
    }
    if (challenging) {
      const top = challenging;
      const mapped = mapAstroPlanetToDim(top.movingName);
      pushDimPolar({ [mapped.dim]: -3.0 }, 0.85);
      addDimReason(mapped.dim, 4, `${mapped.topic}存在拉扯张力，宜放平心态`, '保持弹性少钻牛角尖');
      factors.push({
        label: `行运${top.movingName}${top.aspectLabel}本命${top.natalName}`,
        category: 'astrolabe',
        impact: -Math.round(3.0 * ((top.strength ?? 60) / 100) * 10) / 10,
        sentiment: 'caution',
        detail: `星盘在「${mapped.topic}」存在张力相位（紧密度 ${Math.round(top.strength)}%），提示该议题需多一分耐心。`,
      });
    }
  }
}
