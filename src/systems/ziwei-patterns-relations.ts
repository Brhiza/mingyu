import catalog from './ziwei/data/independent-ziwei-patterns-catalog.json';
import { indexBy, kvLines } from './shared/declarative';
import type { ZiweiPattern, ZiweiPatternPalace } from './ziwei-patterns';
import { collectSurroundedItems, createPatternContext, findStarPalace, getBirthMutagenStars, getFlankingMatch, getMatchedStarNames, getNeighborPalaces, getPalaceByName, getPalaceByOffset, getSoulAndBodyPalaces, getStar, getSurroundedPalaces, getTrinePalaces, hasAllStars, hasStar, hasXingJiClamp, isPalace, normalizePalaceName, palaceImpairReasons, uniquePalaces, type IndexedPalace, type PatternContext } from './ziwei-patterns-context';
import { BREAKING_STARS, FIRE_GREED_IDS, collectZiweiPatternSynergies } from './ziwei/pattern-synergies';

export {
  createPatternContext,
  findStarPalace,
  getBirthMutagenStars,
  getFlankingMatch,
  getMatchedStarNames,
  getNeighborPalaces,
  getPalaceByName,
  getPalaceByOffset,
  getSoulAndBodyPalaces,
  getStar,
  getSurroundedPalaces,
  getTrinePalaces,
  hasAllStars,
  hasStar,
  isPalace,
  normalizePalaceName,
  uniquePalaces,
  type IndexedPalace,
  type PatternContext,
};

export interface ZiweiPatternDamagedItem {
  patternId: string;
  patternName: string;
  status: '成中有破';
  breakers: string[];
}

export interface ZiweiPatternRescueItem {
  targetName: string;
  sourceKind: '凶格' | '落陷格';
  status: '有救可转' | '略有缓解（救应偏弱）' | '原局无明救';
  rescues: string[];
}

export interface ZiweiPatternRelations {
  synergies: string[];
  damagedAuspicious: ZiweiPatternDamagedItem[];
  inauspiciousRescues: ZiweiPatternRescueItem[];
  hasShaPoLang: boolean;
  impairedAuxReasons?: Record<string, string[]>;
}

const RESCUE_AUX_STARS = catalog.RESCUE_AUX_STARS;

/**
 * 基于本命十二宫与实际命中格局，客观计算格局叠合、成中有破与凶格救应链。
 */
export function analyzeZiweiPatternRelations(
  palaces: readonly ZiweiPatternPalace[],
  patterns: readonly ZiweiPattern[],
): ZiweiPatternRelations {
  const context = createPatternContext(palaces);
  const { soulPalace } = context;
  const palaceByNormName = indexBy(context.palaces, (palace) => normalizePalaceName(palace.name));
  const surrounded = getSurroundedPalaces(context, soulPalace);
  const auspicious = patterns.filter((item) => item.kind === 'auspicious');
  const inauspicious = patterns.filter((item) => item.kind === 'inauspicious');

  const {
    synergies, effectiveMajorsByIndex, goodMutagens, validLuCun, findEffectiveMajor,
    shaPoLang, fireGreed, hasLingTan, lingTanBreakers, jiYueTongLiang, jiYueBreakers,
  } = collectZiweiPatternSynergies(context, patterns, surrounded, auspicious);

  const flankChecks = catalog.flankChecks;
  const soulFlankBreakers = flankChecks.flatMap(([first, second, label]) => {
    const flanks = getFlankingMatch(context, soulPalace, first, second);
    return flanks ? [`邻宫${label}（${flanks.map(({ name }) => name).join('、')}）`] : [];
  });
  const yangTuoFlanks = getFlankingMatch(context, soulPalace, '擎羊', '陀罗');
  if (yangTuoFlanks) {
    const flankNames = yangTuoFlanks.map(({ name }) => name).join('、');
    if (getBirthMutagenStars(soulPalace, ['忌']).length > 0) {
      soulFlankBreakers.push(`邻宫羊陀夹忌（${flankNames}）`);
    } else if (getMatchedStarNames(soulPalace, BREAKING_STARS).length > 0) {
      soulFlankBreakers.push(`邻宫羊陀夹煞（${flankNames}）`);
    }
  }
  const damagedAuspicious = auspicious.flatMap((pattern): ZiweiPatternDamagedItem[] => {
    const patternPalaces = uniquePalaces(pattern.palaces
      .map((name) => palaceByNormName.get(normalizePalaceName(name))).filter(isPalace));
    const isFireGreed = FIRE_GREED_IDS.has(pattern.id);
    const patternPalaceIndices = new Set(patternPalaces.map((p) => p.index));
    const patternStarSet = new Set(pattern.stars);
    const breakers = patternPalaces.flatMap((palace) => {
      const malefics = getMatchedStarNames(palace, BREAKING_STARS)
        .filter((name) => !(name === '火星' && isFireGreed));
      const emptyVaultVoid = hasStar(palace, '天府')
        ? getMatchedStarNames(palace, ['空亡', '旬空', '截空', '截路']).map((v) => `天府逢${v}(空库)`)
        : [];
      const jiStars = getBirthMutagenStars(palace, ['忌']).map(({ name }) => `${name}化忌`);
      const sunkenStars = palace.stars
        .filter((s) => s.brightness === '陷' && (
          patternStarSet.has(s.name)
          || palace.majorStars.some((m) => m.name === s.name)
          || (isFireGreed && (s.name === '火星' || s.name === '铃星'))
        ))
        .map((s) => `${s.name}落陷`);
      const flankPair = palace.index !== soulPalace.index ? getFlankingMatch(context, palace, '擎羊', '陀罗') : null;
      const flankBreaker: string[] = [];
      if (flankPair) {
        if (jiStars.length > 0) flankBreaker.push('邻宫羊陀夹忌');
        else if (malefics.length > 0) flankBreaker.push('邻宫羊陀夹煞');
        else if (!hasStar(palace, '禄存')) flankBreaker.push('邻宫羊陀夹');
      }
      const xingJiSeal = hasXingJiClamp(context, palace) ? ['邻宫刑忌夹印'] : [];
      const opp = getPalaceByOffset(context, palace, 6);
      const oppJi = opp && !patternPalaceIndices.has(opp.index)
        ? getBirthMutagenStars(opp, ['忌']).map(({ name }) => `对宫${opp.name}${name}化忌直冲`)
        : [];
      const items = [...malefics, ...emptyVaultVoid, ...jiStars, ...sunkenStars, ...flankBreaker, ...xingJiSeal, ...oppJi];
      return items.length ? [`${palace.name}见${items.join('、')}`] : [];
    });
    if (patternPalaces.some(({ index }) => index === soulPalace.index)) breakers.push(...soulFlankBreakers);
    return breakers.length ? [{ patternId: pattern.id, patternName: pattern.name,
      status: '成中有破', breakers: [...new Set(breakers)] }] : [];
  });
  const damagedIds = new Set(damagedAuspicious.map((d) => d.patternId));
  const intactFireGreed = patterns.filter(({ id }) => FIRE_GREED_IDS.has(id) && !damagedIds.has(id)).map(({ name }) => name);
  const synIdx = synergies.findIndex((s) => fireGreed.some((fg) => s.startsWith(`${fg}叠见`) || s.startsWith(fg)));
  if (synIdx >= 0 && !intactFireGreed.length) {
    synergies.splice(synIdx, 1);
  }

  const rescueAuxNoLu = RESCUE_AUX_STARS.filter((s) => s !== '禄存');
  const allAuxItems = collectSurroundedItems(surrounded, rescueAuxNoLu);
  const validAuxItems: string[] = [];
  const impairedAuxItems: string[] = [];
  const impairedAuxReasons = new Map<string, string[]>();
  for (const item of allAuxItems) {
    const pal = surrounded.find((p) => item.startsWith(`${p.name}宫`) || item.startsWith(p.name));
    const reasons = pal ? palaceImpairReasons(pal) : [];
    if (reasons.length > 0) {
      impairedAuxItems.push(item);
      impairedAuxReasons.set(item, reasons);
    } else {
      validAuxItems.push(item);
    }
  }
  const rescueCandidates = [...goodMutagens, ...validAuxItems, ...validLuCun];
  const filterForPattern = (items: readonly string[], excludedPalaces: Set<string>, excludedStars: Set<string>, isLuTrap: boolean) =>
    items.filter((item) => {
      const hitPalace = [...excludedPalaces].find((pName) =>
        item.startsWith(`${pName}宫`) || item.startsWith(pName));
      if (!hitPalace) return true;
      if (isLuTrap && (item.includes('禄存') || item.includes('化禄'))) return false;
      for (const star of excludedStars) {
        if (item.includes(star)) return false;
      }
      return true;
    });
  const rescue = (
    targetName: string,
    sourceKind: ZiweiPatternRescueItem['sourceKind'],
    candidates: string[] = rescueCandidates,
    impairedCandidates: string[] = [],
  ): ZiweiPatternRescueItem & { impairedRescues?: string[] } => {
    const status: ZiweiPatternRescueItem['status'] = candidates.length >= 2
      ? '有救可转'
      : candidates.length === 1 || impairedCandidates.length > 0
        ? '略有缓解（救应偏弱）'
        : '原局无明救';
    return { targetName, sourceKind, status, rescues: candidates, ...(impairedCandidates.length ? { impairedRescues: impairedCandidates } : {}) };
  };
  const inauspiciousRescues = inauspicious.map((pattern) => {
    const excludedPalaces = new Set(pattern.palaces.map((p) => normalizePalaceName(p)));
    const excludedStars = new Set(pattern.stars);
    const isLuTrap = pattern.id === 'lu-feng-liang-sha' || pattern.id === 'ma-luo-kong-wang';
    const filtered = filterForPattern(rescueCandidates, excludedPalaces, excludedStars, isLuTrap);
    const impairedFiltered = filterForPattern(impairedAuxItems, excludedPalaces, excludedStars, isLuTrap);
    return rescue(pattern.name, '凶格', filtered, impairedFiltered);
  });

  const hasReversePattern = inauspicious.some(({ id }) => id === 'ri-yue-cang-hui');
  const reversePair = [['戌', '太阳'], ['辰', '太阴']].every(([branch, star]) =>
    surrounded.some((palace) => palace.earthlyBranch === branch && hasStar(palace, star)));
  if (!hasReversePattern && reversePair) inauspiciousRescues.push(rescue('日月反背（太阳在戌、太阴在辰）', '落陷格', rescueCandidates, impairedAuxItems));
  const fallen = soulPalace.majorStars.filter(({ brightness }) => brightness === '陷').map(({ name }) => name);
  if (fallen.length) inauspiciousRescues.push(rescue(`命宫主星落陷（${fallen.join('、')}）`, '落陷格', rescueCandidates, impairedAuxItems));
  if (!soulPalace.majorStars.length) {
    const borrowedFallen = (effectiveMajorsByIndex.get(soulPalace.index)?.stars ?? [])
      .filter(({ brightness }) => brightness === '陷')
      .map(({ name }) => name);
    if (borrowedFallen.length) {
      inauspiciousRescues.push(rescue(`命宫空宫借对宫落陷主星（${borrowedFallen.join('、')}）`, '落陷格', rescueCandidates, impairedAuxItems));
    }
  }
  const hasLingChangTuoWu = Boolean(
    findStarPalace(surrounded, '铃星')
    && findStarPalace(surrounded, '文昌')
    && findStarPalace(surrounded, '陀罗')
    && findEffectiveMajor('武曲'),
  );
  if (hasLingChangTuoWu) {
    const withJi = surrounded.some((p) =>
      getBirthMutagenStars(p, ['忌']).some((s) => s.name === '文昌' || s.name === '武曲'));
    inauspiciousRescues.push(
      rescue(withJi ? '铃昌陀武（兼文昌/武曲化忌加重）' : '铃昌陀武（命宫三方会齐）', '凶格', rescueCandidates, impairedAuxItems),
    );
  }
  const xingJiPalaces = ['命宫', '身宫', '财帛', '官禄', '夫妻', '福德', '迁移', '田宅']
    .map((n) => (n === '身宫' ? context.palaces.find((p) => p.isBodyPalace) : getPalaceByName(context, n)))
    .filter(isPalace);
  const hitXingJi = uniquePalaces(xingJiPalaces).find((p) => hasXingJiClamp(context, p));
  if (hitXingJi) {
    inauspiciousRescues.push(rescue(`刑忌夹印（${hitXingJi.name}天相受邻宫刑忌夹制）`, '凶格', rescueCandidates, impairedAuxItems));
  }
  if (jiYueTongLiang && jiYueBreakers.length > 0) {
    inauspiciousRescues.push(rescue(`机月同梁遇煞忌破格（${[...new Set(jiYueBreakers)].slice(0, 3).join('、')}）`, '凶格', rescueCandidates, impairedAuxItems));
  }
  if (hasLingTan && lingTanBreakers.length > 0) {
    inauspiciousRescues.push(rescue(`铃贪逢煞忌（${[...new Set(lingTanBreakers)].slice(0, 3).join('、')}，防横发横破）`, '凶格', rescueCandidates, impairedAuxItems));
  }

  return {
    synergies,
    damagedAuspicious,
    inauspiciousRescues,
    hasShaPoLang: shaPoLang,
    impairedAuxReasons: Object.fromEntries(impairedAuxReasons),
  };
}

/**
 * 将紫微格局叠合与成败制衡关系格式化为客观结构化提示词区块。
 */
export function formatZiweiPatternRelations(
  palaces: readonly ZiweiPatternPalace[],
  patterns: readonly ZiweiPattern[],
  options?: { compact?: boolean },
): string {
  const { synergies, damagedAuspicious, inauspiciousRescues, impairedAuxReasons } = analyzeZiweiPatternRelations(palaces, patterns);
  const damages = damagedAuspicious.map(({ patternName, status, breakers }) => `${patternName}［${status}：${breakers.join('，')}］`);
  const formatImpairedList = (items: string[]) => items.map((item) => {
    const reasons = impairedAuxReasons?.[item];
    return reasons?.length ? `${item}(同宫逢${reasons.join('/')})` : item;
  }).join('、');
  const rescues = inauspiciousRescues.map(({ targetName, sourceKind, status, rescues, ...rest }) => {
    const impairedRescues = (rest as { impairedRescues?: string[] }).impairedRescues ?? [];
    const evidence = rescues.length
      ? `见${rescues.join('、')}${impairedRescues.length ? `（另见${formatImpairedList(impairedRescues)}减力）` : ''}`
      : impairedRescues.length
        ? `虽见${formatImpairedList(impairedRescues)}但受同宫减力，救应偏弱`
        : catalog.prompt.noRescueEvidence;
    return `${targetName}（${sourceKind}）→ ${status}［三方四正${evidence}］`;
  });
  return kvLines([
    ['吉格叠加协同', synergies.length ? `${synergies.join('；')}。` : options?.compact ? undefined : catalog.prompt.noSynergy],
    ['吉格受破警示', damages.length ? `${damages.join('；')}。`
      : !options?.compact && patterns.some(({ kind }) => kind === 'auspicious') ? catalog.prompt.noDamage : undefined],
    ['凶格/落陷格救应链', rescues.length ? `${rescues.join('；')}。` : options?.compact ? undefined : catalog.prompt.noRescueNeeded],
  ]).join('\n');
}
