import catalog from './data/independent-ziwei-patterns-catalog.json';
import { resolveEffectivePalaceMajorStars } from './palace-utils';
import type { ZiweiPattern, ZiweiPatternStar } from '../ziwei-patterns';
import { collectPalaceMutagens, collectSurroundedItems, findStarPalace, getBirthMutagenStars, getMatchedStarNames, type IndexedPalace, type PatternContext } from '../ziwei-patterns-context';

export const FIRE_GREED_IDS = new Set(catalog.FIRE_GREED_IDS);
export const BREAKING_STARS = catalog.BREAKING_STARS;

/** 计算吉格叠合及救应共用的三方四正星曜证据。 */
export function collectZiweiPatternSynergies(
  context: PatternContext,
  patterns: readonly ZiweiPattern[],
  surrounded: readonly IndexedPalace[],
  auspicious: readonly ZiweiPattern[],
) {
  // 1. 吉格叠加协同（含空宫借星对三方四正之精确联动：借主星/四化/亮度、不借六煞与禄存）
  const synergies: string[] = [];
  if (auspicious.length >= 2) synergies.push(`多吉格并见：${auspicious.map(({ name }) => name).join(' + ')}`);
  const effectiveMajorsByIndex = new Map<number, { stars: readonly ZiweiPatternStar[]; isBorrowed: boolean; source?: IndexedPalace }>();
  for (const p of surrounded) {
    const eff = resolveEffectivePalaceMajorStars(context.palaces, p);
    effectiveMajorsByIndex.set(p.index, {
      stars: eff.stars,
      isBorrowed: eff.isBorrowed,
      source: eff.sourcePalace ? context.palaceByIndex.get(eff.sourcePalace.index) : undefined,
    });
  }
  const collectSurroundedEffectiveMutagens = (mutagen: string): string[] => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const palace of surrounded) {
      for (const star of getBirthMutagenStars(palace, [mutagen])) {
        const key = `${palace.index}:${star.name}`;
        if (!seen.has(key)) {
          seen.add(key);
          out.push(`${palace.name}${star.name}化${star.mutagen}`);
        }
      }
      const eff = effectiveMajorsByIndex.get(palace.index);
      if (eff?.isBorrowed && eff.source && !surrounded.some((s) => s.index === eff.source!.index)) {
        for (const star of eff.stars) {
          if (star.mutagen !== mutagen) continue;
          const key = `${eff.source.index}:${star.name}`;
          if (!seen.has(key)) {
            seen.add(key);
            out.push(`${palace.name}(借${eff.source.name})${star.name}化${star.mutagen}`);
          }
        }
      }
    }
    return out;
  };
  const [lu, quan, ke] = ['禄', '权', '科'].map(collectSurroundedEffectiveMutagens);
  const validLuCun = collectSurroundedItems(surrounded, ['禄存']).filter((item) => {
    const pal = surrounded.find((p) => item.startsWith(`${p.name}宫`) || item.startsWith(p.name));
    if (!pal) return true;
    const allInPal = [...pal.majorStars, ...pal.minorStars, ...pal.adjectiveStars].map((s) => s.name);
    const broken = allInPal.some((n) => ['地空', '地劫', '截空', '旬空', '空亡'].includes(n))
      || getBirthMutagenStars(pal, ['忌']).length > 0;
    return !broken;
  });
  const luCun = validLuCun;
  const supportPairs = catalog.supportPairs;
  const boosterTags = luCun.length && lu.length ? [`双禄会照（${[...luCun, ...lu].join('、')}）`] : [];
  for (const { names, label } of supportPairs) {
    if (names.every((star) => findStarPalace(surrounded, star))) {
      boosterTags.push(`${label}（${collectSurroundedItems(surrounded, names).join('、')}）`);
    }
  }
  const goodMutagens = [...lu, ...quan, ...ke];
  const goodKinds = [lu, quan, ke].filter((items) => items.length).length;
  if (goodKinds >= 2) {
    const label = goodKinds === 3 ? '三奇加会' : '双吉化会照';
    boosterTags.push(`${label}（${goodMutagens.join('、')}）`);
  }

  const findEffectiveMajor = (starName: string) => {
    const direct = findStarPalace(surrounded, starName);
    if (direct) return { palace: direct, isBorrowed: false };
    for (const p of surrounded) {
      const eff = effectiveMajorsByIndex.get(p.index);
      if (eff?.isBorrowed && eff.stars.some((s) => s.name === starName)) return { palace: p, isBorrowed: true };
    }
    return undefined;
  };
  const splMatches = ['七杀', '破军', '贪狼'].map(findEffectiveMajor);
  const shaPoLang = splMatches.every(Boolean);
  const splBorrowed = splMatches.some((m) => m?.isBorrowed);
  const fireGreed = patterns.filter(({ id }) => FIRE_GREED_IDS.has(id)).map(({ name }) => name);
  const boost = [...luCun, ...lu, ...quan, ...collectSurroundedItems(surrounded, supportPairs[0].names)].join('、');
  if (fireGreed.length && boost) synergies.push(`${fireGreed.join('、')}叠见${boost}，爆发力与承接力协同增强`);
  if (shaPoLang && boost) {
    synergies.push(`命宫三方四正成${splBorrowed ? '借星' : ''}杀破狼架构并叠见${boost}，动局得禄权辅弼增力`);
  }
  const hasLingTan = Boolean(findEffectiveMajor('贪狼') && findStarPalace(surrounded, '铃星'));
  const lingTanBreakers = hasLingTan
    ? [
        ...collectSurroundedItems(surrounded, ['地空', '地劫', '擎羊', '陀罗']),
        ...surrounded.flatMap((p) => collectPalaceMutagens(p, ['忌'])),
        ...surrounded.flatMap((p) =>
          [...p.majorStars, ...p.minorStars]
            .filter((s) => (s.name === '贪狼' || s.name === '铃星') && s.brightness === '陷')
            .map((s) => `${p.name}${s.name}落陷`),
        ),
      ]
    : [];
  if (hasLingTan && !lingTanBreakers.length) {
    synergies.push(`命宫三方四正成铃贪会照${boost ? `并叠见${boost}` : ''}，主暗劲突进与偏财爆发`);
  }
  const jiYueTongLiang = patterns.find((p) => p.id === 'ji-yue-tong-liang');
  const jiYueBreakers = jiYueTongLiang
    ? [
        ...collectSurroundedItems(surrounded, BREAKING_STARS),
        ...surrounded.flatMap((p) => collectPalaceMutagens(p, ['忌'])),
        ...surrounded.flatMap((p) =>
          p.majorStars
            .filter((s) => ['天机', '太阴', '天同', '天梁'].includes(s.name) && s.brightness === '陷')
            .map((s) => `${p.name}${s.name}落陷`),
        ),
      ]
    : [];
  if (jiYueTongLiang && !jiYueBreakers.length && (goodMutagens.length > 0 || boosterTags.length > 0)) {
    synergies.push(`机月同梁清纯无煞忌破格，得${[...goodMutagens, ...validLuCun].slice(0, 3).join('、') || '吉曜'}辅持`);
  }
  if (auspicious.length && boosterTags.length) synergies.push(`命宫三方四正协同增力：${boosterTags.join('；')}`);
  const tianMaPal = findStarPalace(surrounded, '天马');
  const luForMa = [...validLuCun, ...lu];
  if (tianMaPal && luForMa.length > 0 && !patterns.some((p) => p.id === 'lu-ma-jiao-chi')) {
    const maBroken = getMatchedStarNames(tianMaPal, ['地空', '地劫', '截空', '旬空', '空亡']).length > 0
      || getBirthMutagenStars(tianMaPal, ['忌']).length > 0;
    if (!maBroken) {
      synergies.push(`命宫三方禄马交驰（${luForMa[0]}×${tianMaPal.name}天马，利驿动拓财）`);
    }
  }

  return {
    synergies, effectiveMajorsByIndex, goodMutagens, validLuCun, findEffectiveMajor,
    shaPoLang, fireGreed, hasLingTan, lingTanBreakers, jiYueTongLiang, jiYueBreakers,
  };
}
