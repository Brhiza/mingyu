import type { ZiweiPalace } from './topic-focus-helpers';
import { safeZiweiPalaceName } from './topic-focus-helpers';
import { getYearSixtyCycle } from '../ganzhi-foundation';
import type { ZiweiPromptFlow } from './horoscope-range';
import type { ZiweiExactData } from '../ziwei';
import { getMutagensByStem, resolveOppositePalaceIndex, type HeavenlyStem } from './index';

export function summarizeHoroscopeTrigger(
  palaces: readonly ZiweiPalace[],
  primary: ZiweiPalace,
  data: ZiweiExactData,
  isMinor: boolean,
  flow: ZiweiPromptFlow | undefined,
  question: string,
): string {
  const oppIdx = resolveOppositePalaceIndex(primary.index);
  const primaryLabel = safeZiweiPalaceName(primary.name, isMinor);

  const layers = flow ?? data.reference?.layers;
  if (!layers) return '';
  const decLabel = (flow?.kind ?? data.reference?.decadalPeriod.kind) === 'childhood' ? '童限' : '大限';
  const formatLayerTrigger = (
    label: string,
    layer: ZiweiPromptFlow['decadal'],
  ) => {
    const overlay = safeZiweiPalaceName(layer.palaceNames[primary.index] ?? '', isMinor);
    const hits: string[] = [];
    for (const m of layer.mutagenPlacements) {
      if (m.targetIndex === primary.index) {
        hits.push(`化${m.mutagen}${m.star}入主宫`);
      } else if (m.targetIndex === oppIdx) {
        hits.push(`化${m.mutagen}${m.star}${m.mutagen === '忌' ? '冲' : '照'}主宫`);
      }
    }
    return `${label}${overlay}叠${primaryLabel}(${hits.join('、') || '四化未直入/冲主宫'})`;
  };
  const decText = formatLayerTrigger(decLabel, layers.decadal);
  const yrText = formatLayerTrigger('流年', layers.yearly);
  const timing = `运限引动：${decText}；${yrText}`;
  if (data.reference || !flow || !/(?:未来|接下来|近)(?:几|三|3)年/.test(question)) return `${timing}。`;
  const ry = flow.year;
  const starIdxMap = new Map<string, number>();
  for (const p of palaces) {
    for (const s of [...p.majorStars, ...p.minorStars]) {
      starIdxMap.set(s.name, p.index);
    }
  }

  const checkLuJiHits = (stem: HeavenlyStem, prefix: string) => {
    const [lu = '', , , ji = ''] = getMutagensByStem(stem, data.basis.rules.mutagenSchool);
    const luIdx = starIdxMap.get(lu);
    const jiIdx = starIdxMap.get(ji);
    const hits: string[] = [];
    if (luIdx === primary.index) hits.push(`${prefix}禄${lu}入`);
    else if (luIdx === oppIdx) hits.push(`${prefix}禄${lu}照`);
    if (jiIdx === primary.index) hits.push(`${prefix}忌${ji}入`);
    else if (jiIdx === oppIdx) hits.push(`${prefix}忌${ji}冲`);
    const luPal = luIdx !== undefined ? safeZiweiPalaceName(palaces[luIdx]?.name ?? '', isMinor) : '';
    const jiPal = jiIdx !== undefined ? safeZiweiPalaceName(palaces[jiIdx]?.name ?? '', isMinor) : '';
    return { hits, fallback: `禄${lu}@${luPal}/忌${ji}@${jiPal}` };
  };

  const yearParts = [ry, ry + 1, ry + 2].map((year) => {
    const gz = getYearSixtyCycle(year);
    const { hits, fallback } = checkLuJiHits(gz[0] as HeavenlyStem, '流');
    return `${year}${gz}(${hits.join('·') || fallback})`;
  });

  return `${timing}；近3年禄忌[${yearParts.join('｜')}]。`;
}
