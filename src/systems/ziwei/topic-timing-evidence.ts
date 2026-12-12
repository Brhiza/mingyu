import type { ZiweiPalace } from './topic-focus-helpers';
import { safeZiweiPalaceName } from './topic-focus-helpers';
import { getYearSixtyCycle } from '../ganzhi-foundation';
import { parseIsoTimestamp } from '../shared/civil-time';
import { getLunarDayAt } from '../lunar-calendar';
import { getCivilDateTimeAtFixedOffset } from '../shared/fixed-offset-time';
import type { ZiweiExactData } from '../ziwei';
import { getMutagensByStem, getPalaceNames, resolveOppositePalaceIndex, type HeavenlyStem } from './index';

export function summarizeHoroscopeTrigger(
  palaces: readonly ZiweiPalace[],
  primary: ZiweiPalace,
  data: ZiweiExactData,
  isMinor: boolean,
  referenceTime?: string,
): string {
  const oppIdx = resolveOppositePalaceIndex(primary.index);
  const primaryLabel = safeZiweiPalaceName(primary.name, isMinor);

  if (data.reference) {
    const decLabel = data.reference.decadalPeriod.kind === 'childhood' ? '童限' : '大限';
    const formatLayerTrigger = (
      label: string,
      layer: NonNullable<ZiweiExactData['reference']>['layers']['decadal'],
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
    const decText = formatLayerTrigger(decLabel, data.reference.layers.decadal);
    const yrText = formatLayerTrigger('流年', data.reference.layers.yearly);
    return `运限引动：${decText}；${yrText}。`;
  }

  if (!referenceTime) return '';
  const refTs = parseIsoTimestamp(referenceTime);
  if (!Number.isFinite(refTs)) return '';
  const birthTs = parseIsoTimestamp(data.basis.utcDateTime);
  const ry = data.basis.rules.ageDivide === 'birthday'
    ? getCivilDateTimeAtFixedOffset(new Date(refTs), data.basis.timezone).year
    : getLunarDayAt(refTs, data.basis.timezone).getYear();
  const by = data.basis.rules.ageDivide === 'birthday'
    ? Number(data.basis.effectiveDate.slice(0, 4))
    : Number.isFinite(birthTs)
      ? getLunarDayAt(birthTs, data.basis.timezone).getYear()
      : Number(data.basis.effectiveDate.slice(0, 4));
  const nomAge = Number.isFinite(by) ? Math.max(1, ry - by + 1) : NaN;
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

  const decPal = Number.isFinite(nomAge)
    ? palaces.find((p) => p.decadal?.range?.length === 2 && nomAge >= p.decadal.range[0] && nomAge <= p.decadal.range[1])
    : undefined;
  let decPart = '';
  if (decPal) {
    const decOverlay = safeZiweiPalaceName(getPalaceNames(decPal.index)[primary.index] ?? '', isMinor);
    const { hits, fallback } = checkLuJiHits(decPal.heavenlyStem as HeavenlyStem, '大限');
    decPart = `虚岁${nomAge}岁${safeZiweiPalaceName(decPal.name, isMinor)}${decPal.heavenlyStem}${decPal.earthlyBranch}限(大${decOverlay}叠${primaryLabel}·${hits.join('/') || fallback})`;
  }

  const yearParts = [ry, ry + 1, ry + 2].map((year) => {
    const gz = getYearSixtyCycle(year);
    const { hits, fallback } = checkLuJiHits(gz[0] as HeavenlyStem, '流');
    return `${year}${gz}(${hits.join('·') || fallback})`;
  });

  return `运限引动：${decPart ? `${decPart}；` : ''}近3年禄忌[${yearParts.join('｜')}]。`;
}
