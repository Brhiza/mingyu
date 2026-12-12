import type { ZiweiPalace } from './topic-focus-helpers';
import { safeZiweiPalaceName } from './topic-focus-helpers';
import type { ZiweiExactData } from '../ziwei';
import { getMutagensByStem, MUTAGEN_LABELS, resolveOppositePalace, resolveOppositePalaceIndex, type HeavenlyStem } from './index';

const CORE_CLASH_PALACES = new Set(['命宫', '夫妻', '财帛', '官禄', '田宅', '父母']);

export function summarizePrimaryFlying(
  palaces: readonly ZiweiPalace[],
  primary: ZiweiPalace,
  data: ZiweiExactData,
  isMinor: boolean,
): string {
  const starPalaceMap = new Map<string, ZiweiPalace>();
  for (const p of palaces) {
    for (const s of [...p.majorStars, ...p.minorStars]) {
      starPalaceMap.set(s.name, p);
    }
  }
  const oppIdx = resolveOppositePalaceIndex(primary.index);
  const mutagens = getMutagensByStem(primary.heavenlyStem as HeavenlyStem, data.basis.rules.mutagenSchool);
  const flights: string[] = [];
  const selfMutagens: string[] = [];
  let jiTarget: ZiweiPalace | undefined;

  MUTAGEN_LABELS.forEach((mutagen, idx) => {
    const star = mutagens[idx];
    if (!star) return;
    const target = starPalaceMap.get(star);
    if (mutagen === '忌') jiTarget = target;
    const isSelf = target?.index === primary.index;
    const isOpp = target?.index === oppIdx;
    if (isSelf) selfMutagens.push(`自化${mutagen}(${star})`);
    const targetName = target ? safeZiweiPalaceName(target.name, isMinor) : '?';
    flights.push(`${mutagen}${star}→${targetName}${isSelf ? '(自化)' : isOpp ? '(对宫)' : ''}`);
  });

  const jiStar = mutagens[3] ?? '';
  const jiClash = jiTarget ? resolveOppositePalace(palaces, jiTarget) : undefined;
  let jiClashNote = '';
  if (jiTarget && jiClash) {
    const targetName = safeZiweiPalaceName(jiTarget.name, isMinor);
    const clashName = safeZiweiPalaceName(jiClash.name, isMinor);
    if (jiTarget.index === primary.index) {
      jiClashNote = `忌冲：离心自化忌(${jiStar})冲对宫${clashName}`;
    } else if (CORE_CLASH_PALACES.has(jiClash.name)) {
      jiClashNote = `忌冲：化忌入${targetName}冲本命核心${clashName}`;
    } else {
      jiClashNote = `忌冲：化忌入${targetName}冲${clashName}(未冲命夫财官田父)`;
    }
  }

  return `宫干${primary.heavenlyStem}四化：${flights.join('、')}；离心自化：${selfMutagens.join('、') || '无'}${jiClashNote ? `；${jiClashNote}` : ''}`;
}
