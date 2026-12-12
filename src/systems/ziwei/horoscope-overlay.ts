import { resolveOppositePalaceIndex } from './palace-utils';
import type { ZiweiStar } from './types';
export {
  collectScopeHoroscopeStarEntries,
  DECADAL_HOROSCOPE_STAR_NAMES,
  formatHoroscopeStarEntries,
  YEARLY_HOROSCOPE_STAR_NAMES,
  type HoroscopeStarEntry,
} from './adjective-stars';

const VOID_OR_BROKEN_STARS = new Set(['地空', '地劫', '截空', '截路', '空亡', '旬空']);

export interface ZiweiHoroscopeOverlayItem {
  kind: 'double-lu' | 'yang-tuo-ji-clamp' | 'double-sha-clash' | 'lu-ma-chariot' | 'ji-clash-natal-decadal';
  label: string;
  palaceIndex: number;
  natalPalace: string;
  branch: string;
  stars: string[];
  detail: string;
}

export interface OverlayPalaceLike {
  index: number;
  name: string;
  earthlyBranch: string;
  majorStars: readonly { name: string; mutagen?: string }[];
  minorStars: readonly { name: string; mutagen?: string }[];
  adjectiveStars?: readonly { name: string }[];
}

export interface OverlayLayerLike {
  index: number;
  name?: string;
  heavenlyStem: string;
  earthlyBranch: string;
  palaceNames: readonly string[];
  mutagenPlacements: readonly {
    mutagen: string;
    star: string;
    targetIndex: number;
    natalPalace: string;
    targetBranch: string;
    scopePalace: string;
  }[];
  stars?: ReadonlyArray<ReadonlyArray<Pick<ZiweiStar, 'name'>>>;
}

interface TieredEntry {
  tier: 'natal' | 'decadal' | 'yearly';
  label: string;
}

const hasVoidOrJiInPalace = (
  palace: OverlayPalaceLike,
  jiCount: number,
): boolean => {
  if (jiCount > 0) return true;
  return [...palace.minorStars, ...(palace.adjectiveStars ?? [])].some((s) => VOID_OR_BROKEN_STARS.has(s.name));
};

/**
 * 紫微运限叠宫结构自动识别（本命 × 大限 × 流年）：
 * - 双禄交流 / 叠禄
 * - 羊陀夹忌 / 双羊双陀冲限冲命
 * - 流禄流马交驰
 * - 运忌流忌叠冲本命/大限
 */
export function buildZiweiHoroscopeOverlays(params: {
  palaces: readonly OverlayPalaceLike[];
  decadal: OverlayLayerLike;
  yearly?: OverlayLayerLike;
  decadalLabel?: '大限' | '童限';
}): ZiweiHoroscopeOverlayItem[] {
  const { palaces, decadal, yearly, decadalLabel = '大限' } = params;
  if (palaces.length !== 12) return [];
  const byIdx = new Map(palaces.map((p) => [p.index, p]));
  const soulPalace = palaces.find((p) => p.name === '命宫') ?? palaces[0]!;
  const decPalace = byIdx.get(decadal.index);
  const yearPalace = yearly ? byIdx.get(yearly.index) : undefined;

  const luMap = Array.from({ length: 12 }, () => [] as TieredEntry[]);
  const maMap = Array.from({ length: 12 }, () => [] as TieredEntry[]);
  const yangMap = Array.from({ length: 12 }, () => [] as TieredEntry[]);
  const tuoMap = Array.from({ length: 12 }, () => [] as TieredEntry[]);
  const jiMap = Array.from({ length: 12 }, () => [] as TieredEntry[]);

  for (const p of palaces) {
    for (const s of [...p.majorStars, ...p.minorStars]) {
      if (s.name === '禄存') luMap[p.index].push({ tier: 'natal', label: '禄存' });
      if (s.name === '天马') maMap[p.index].push({ tier: 'natal', label: '天马' });
      if (s.name === '擎羊') yangMap[p.index].push({ tier: 'natal', label: '擎羊' });
      if (s.name === '陀罗') tuoMap[p.index].push({ tier: 'natal', label: '陀罗' });
      if (s.mutagen === '禄') luMap[p.index].push({ tier: 'natal', label: `生年${s.name}化禄` });
      if (s.mutagen === '忌') jiMap[p.index].push({ tier: 'natal', label: `生年${s.name}化忌` });
    }
  }

  const pushLayerStars = (layer: OverlayLayerLike | undefined, tier: 'decadal' | 'yearly', tierText: string) => {
    if (!layer) return;
    for (const item of layer.mutagenPlacements) {
      if (item.mutagen === '禄') luMap[item.targetIndex]?.push({ tier, label: `${tierText}${item.star}化禄` });
      if (item.mutagen === '忌') jiMap[item.targetIndex]?.push({ tier, label: `${tierText}${item.star}化忌` });
    }
    if (!layer.stars || layer.stars.length !== 12) return;
    for (let i = 0; i < 12; i++) {
      for (const s of layer.stars[i] ?? []) {
        if (s.name === '运禄' || s.name === '流禄') luMap[i].push({ tier, label: s.name });
        else if (s.name === '运马' || s.name === '流马') maMap[i].push({ tier, label: s.name });
        else if (s.name === '运羊' || s.name === '流羊') yangMap[i].push({ tier, label: s.name });
        else if (s.name === '运陀' || s.name === '流陀') tuoMap[i].push({ tier, label: s.name });
      }
    }
  };
  pushLayerStars(decadal, 'decadal', decadalLabel);
  pushLayerStars(yearly, 'yearly', '流年');

  const items: ZiweiHoroscopeOverlayItem[] = [];
  const seenKeys = new Set<string>();
  const addItem = (item: ZiweiHoroscopeOverlayItem, dedupeKey: string) => {
    if (seenKeys.has(dedupeKey)) return;
    seenKeys.add(dedupeKey);
    items.push(item);
  };

  // 1. 同宫叠禄 & 双禄交流（对拱 / 三方）
  for (let i = 0; i < 12; i++) {
    const hits = luMap[i];
    if (hits.length < 2) continue;
    const tiers = new Set(hits.map((h) => h.tier));
    const hasDynamic = tiers.has('decadal') || tiers.has('yearly');
    if (!hasDynamic) continue;
    const p = byIdx.get(i)!;
    const broken = hasVoidOrJiInPalace(p, jiMap[i].length);
    const stars = hits.map((h) => h.label);
    const title = hits.length >= 3 ? '三禄叠聚' : '叠禄同宫';
    addItem({
      kind: 'double-lu',
      label: title,
      palaceIndex: i,
      natalPalace: p.name,
      branch: p.earthlyBranch,
      stars,
      detail: `${p.name}(${p.earthlyBranch})叠见${stars.join('＋')}${broken ? '（同宫见忌/空劫防先得后耗）' : ''}`,
    }, `lu-same:${i}`);
  }
  for (let i = 0; i < 6; i++) {
    const oppIdx = i + 6;
    const aHits = luMap[i];
    const bHits = luMap[oppIdx];
    if (!aHits.length || !bHits.length) continue;
    const combined = [...aHits, ...bHits];
    const tiers = new Set(combined.map((h) => h.tier));
    if (tiers.size < 2 || (!tiers.has('decadal') && !tiers.has('yearly'))) continue;
    const pA = byIdx.get(i)!;
    const pB = byIdx.get(oppIdx)!;
    addItem({
      kind: 'double-lu',
      label: '双禄交流',
      palaceIndex: i,
      natalPalace: pA.name,
      branch: pA.earthlyBranch,
      stars: combined.map((h) => h.label),
      detail: `${pA.name}(${pA.earthlyBranch})[${aHits.map((h) => h.label).join('·')}]与对宫${pB.name}(${pB.earthlyBranch})[${bHits.map((h) => h.label).join('·')}]双禄对拱交流`,
    }, `lu-opp:${i}`);
  }
  const anchorPairs: Array<[string, OverlayPalaceLike | undefined]> = [
    ['本命', soulPalace],
    [decadalLabel, decPalace],
    ['流年', yearPalace],
  ];
  for (const [scopeTag, anchor] of anchorPairs) {
    if (!anchor) continue;
    const trineIdxs = [anchor.index, (anchor.index + 4) % 12, (anchor.index + 8) % 12];
    const trineHits = trineIdxs.flatMap((idx) => luMap[idx].map((h) => ({ idx, ...h })));
    const distinctPalaces = new Set(trineHits.map((h) => h.idx));
    const distinctTiers = new Set(trineHits.map((h) => h.tier));
    if (distinctPalaces.size >= 2 && distinctTiers.size >= 2 && (distinctTiers.has('decadal') || distinctTiers.has('yearly'))) {
      const desc = [...distinctPalaces].map((idx) => {
        const pal = byIdx.get(idx)!;
        return `${pal.name}(${pal.earthlyBranch})${luMap[idx].map((h) => h.label).join('·')}`;
      }).join('会');
      addItem({
        kind: 'double-lu',
        label: `三方双禄交流(${scopeTag})`,
        palaceIndex: anchor.index,
        natalPalace: anchor.name,
        branch: anchor.earthlyBranch,
        stars: trineHits.map((h) => h.label),
        detail: `${scopeTag}命宫${anchor.name}(${anchor.earthlyBranch})三方${desc}`,
      }, `lu-trine:${anchor.index}`);
    }
  }

  // 2. 流禄流马交驰（及禄马交驰）
  const checkLuMaPair = (luList: TieredEntry[], maList: TieredEntry[]) => {
    if (!luList.length || !maList.length) return null;
    if (luList.some((l) => l.tier === 'yearly') && maList.some((m) => m.tier === 'yearly')) return '流禄流马交驰';
    if (luList.some((l) => l.tier !== 'natal') || maList.some((m) => m.tier !== 'natal')) return '禄马交驰';
    return null;
  };

  for (let i = 0; i < 12; i++) {
    const label = checkLuMaPair(luMap[i], maMap[i]);
    if (!label) continue;
    const p = byIdx.get(i)!;
    const broken = hasVoidOrJiInPalace(p, jiMap[i].length);
    const stars = [...luMap[i], ...maMap[i]].map((h) => h.label);
    addItem({
      kind: 'lu-ma-chariot',
      label,
      palaceIndex: i,
      natalPalace: p.name,
      branch: p.earthlyBranch,
      stars,
      detail: `${p.name}(${p.earthlyBranch})同见${stars.join('＋')}${broken ? '（逢忌/空劫防奔波耗损）' : ''}`,
    }, `luma-same:${i}`);
  }
  for (let i = 0; i < 6; i++) {
    const oppIdx = i + 6;
    for (const [aIdx, bIdx] of [[i, oppIdx], [oppIdx, i]] as const) {
      const label = checkLuMaPair(luMap[aIdx], maMap[bIdx]);
      if (!label) continue;
      const pA = byIdx.get(aIdx)!;
      const pB = byIdx.get(bIdx)!;
      const stars = [...luMap[aIdx], ...maMap[bIdx]].map((h) => h.label);
      addItem({
        kind: 'lu-ma-chariot',
        label: `对拱${label}`,
        palaceIndex: aIdx,
        natalPalace: pA.name,
        branch: pA.earthlyBranch,
        stars,
        detail: `${pA.name}(${pA.earthlyBranch})${luMap[aIdx].map((h) => h.label).join('·')}与对宫${pB.name}(${pB.earthlyBranch})${maMap[bIdx].map((h) => h.label).join('·')}对拱交驰`,
      }, `luma-opp:${Math.min(aIdx, bIdx)}`);
    }
  }

  // 3. 羊陀夹忌（含运羊/运陀/流羊/流陀跨代夹忌）
  for (let i = 0; i < 12; i++) {
    if (!jiMap[i].length) continue;
    const prev = (i + 11) % 12;
    const next = (i + 1) % 12;
    const pairAB = yangMap[prev].length > 0 && tuoMap[next].length > 0;
    const pairBA = tuoMap[prev].length > 0 && yangMap[next].length > 0;
    if (!pairAB && !pairBA) continue;
    const left = pairAB ? yangMap[prev] : tuoMap[prev];
    const right = pairAB ? tuoMap[next] : yangMap[next];
    const combined = [...left, ...right, ...jiMap[i]];
    if (!combined.some((h) => h.tier !== 'natal')) continue;
    const p = byIdx.get(i)!;
    const pPrev = byIdx.get(prev)!;
    const pNext = byIdx.get(next)!;
    const targetRole = [
      i === soulPalace.index ? '本命命宫' : '',
      i === decadal.index ? `${decadalLabel}命宫` : '',
      yearly && i === yearly.index ? '流年命宫' : '',
    ].filter(Boolean).join('/');
    addItem({
      kind: 'yang-tuo-ji-clamp',
      label: targetRole ? `羊陀夹忌(${targetRole})` : '羊陀夹忌',
      palaceIndex: i,
      natalPalace: p.name,
      branch: p.earthlyBranch,
      stars: combined.map((h) => h.label),
      detail: `${pPrev.name}${left.map((h) => h.label).join('·')}与${pNext.name}${right.map((h) => h.label).join('·')}夹制${p.name}(${p.earthlyBranch})${jiMap[i].map((h) => h.label).join('＋')}${targetRole ? `［夹${targetRole}］` : ''}`,
    }, `yt-ji:${i}`);
  }

  // 4. 双羊/双陀冲限冲命（坐命/坐限/对宫冲）
  const targetAnchors: Array<{ tag: string; palace: OverlayPalaceLike }> = [
    { tag: '本命', palace: soulPalace },
    ...(decPalace ? [{ tag: decadalLabel, palace: decPalace }] : []),
    ...(yearPalace ? [{ tag: '流年', palace: yearPalace }] : []),
  ];
  for (const [shaLabel, shaMap] of [['羊', yangMap], ['陀', tuoMap]] as const) {
    for (const { tag, palace } of targetAnchors) {
      const oppIdx = resolveOppositePalaceIndex(palace.index);
      const oppPalace = byIdx.get(oppIdx)!;
      const localHits = shaMap[palace.index];
      const oppHits = shaMap[oppIdx];
      const axisHits = [...localHits, ...oppHits];
      const axisTiers = new Set(axisHits.map((h) => h.tier));
      const oppShaTiers = new Set(oppHits.map((h) => h.tier));
      if (oppHits.length >= 2 && (oppShaTiers.has('decadal') || oppShaTiers.has('yearly'))) {
        addItem({
          kind: 'double-sha-clash',
          label: `双${shaLabel}冲${tag}`,
          palaceIndex: oppIdx,
          natalPalace: oppPalace.name,
          branch: oppPalace.earthlyBranch,
          stars: oppHits.map((h) => h.label),
          detail: `对宫${oppPalace.name}(${oppPalace.earthlyBranch})叠见${oppHits.map((h) => h.label).join('＋')}直冲${tag}命宫(${palace.name}${palace.earthlyBranch})`,
        }, `sha-opp:${shaLabel}:${palace.index}`);
      } else if (localHits.length >= 1 && oppHits.length >= 1 && (axisTiers.has('decadal') || axisTiers.has('yearly'))) {
        addItem({
          kind: 'double-sha-clash',
          label: `双${shaLabel}对冲${tag}`,
          palaceIndex: palace.index,
          natalPalace: palace.name,
          branch: palace.earthlyBranch,
          stars: axisHits.map((h) => h.label),
          detail: `${palace.name}(${palace.earthlyBranch})${localHits.map((h) => h.label).join('·')}与对宫${oppPalace.name}${oppHits.map((h) => h.label).join('·')}双${shaLabel}交冲${tag}`,
        }, `sha-axis:${shaLabel}:${palace.index}`);
      } else if (localHits.length >= 2 && (new Set(localHits.map((h) => h.tier)).has('decadal') || new Set(localHits.map((h) => h.tier)).has('yearly'))) {
        addItem({
          kind: 'double-sha-clash',
          label: `双${shaLabel}坐${tag}`,
          palaceIndex: palace.index,
          natalPalace: palace.name,
          branch: palace.earthlyBranch,
          stars: localHits.map((h) => h.label),
          detail: `${tag}命宫${palace.name}(${palace.earthlyBranch})叠见${localHits.map((h) => h.label).join('＋')}`,
        }, `sha-local:${shaLabel}:${palace.index}`);
      }
    }
  }

  // 5. 运忌流忌叠冲本命/大限
  const jiAnchors: Array<{ tag: string; palace: OverlayPalaceLike }> = [
    { tag: '本命', palace: soulPalace },
    ...(decPalace ? [{ tag: decadalLabel, palace: decPalace }] : []),
  ];
  for (const { tag, palace } of jiAnchors) {
    const oppIdx = resolveOppositePalaceIndex(palace.index);
    const oppPalace = byIdx.get(oppIdx)!;
    const oppDynamicJi = jiMap[oppIdx].filter((h) => h.tier === 'decadal' || h.tier === 'yearly');
    const oppAllJi = jiMap[oppIdx];
    const localDynamicJi = jiMap[palace.index].filter((h) => h.tier === 'decadal' || h.tier === 'yearly');
    if (oppDynamicJi.length >= 1 && oppAllJi.length >= 2) {
      addItem({
        kind: 'ji-clash-natal-decadal',
        label: `叠忌冲${tag}`,
        palaceIndex: oppIdx,
        natalPalace: oppPalace.name,
        branch: oppPalace.earthlyBranch,
        stars: oppAllJi.map((h) => h.label),
        detail: `${oppPalace.name}(${oppPalace.earthlyBranch})叠见${oppAllJi.map((h) => h.label).join('＋')}直冲${tag}命宫(${palace.name}${palace.earthlyBranch})`,
      }, `ji-clash:${tag}:${oppIdx}`);
    } else if (oppDynamicJi.length === 1 && oppAllJi.length === 1) {
      const hit = oppDynamicJi[0]!;
      addItem({
        kind: 'ji-clash-natal-decadal',
        label: `${hit.tier === 'decadal' ? '运' : '流'}忌冲${tag}`,
        palaceIndex: oppIdx,
        natalPalace: oppPalace.name,
        branch: oppPalace.earthlyBranch,
        stars: [hit.label],
        detail: `${hit.label}入${oppPalace.name}(${oppPalace.earthlyBranch})直冲${tag}命宫(${palace.name}${palace.earthlyBranch})`,
      }, `ji-clash-single:${tag}:${hit.tier}:${oppIdx}`);
    }
    if (localDynamicJi.length >= 1 && jiMap[palace.index].length >= 2) {
      addItem({
        kind: 'ji-clash-natal-decadal',
        label: `叠忌入${tag}`,
        palaceIndex: palace.index,
        natalPalace: palace.name,
        branch: palace.earthlyBranch,
        stars: jiMap[palace.index].map((h) => h.label),
        detail: `${tag}命宫${palace.name}(${palace.earthlyBranch})叠见${jiMap[palace.index].map((h) => h.label).join('＋')}`,
      }, `ji-enter:${tag}:${palace.index}`);
    }
  }

  return items;
}

export function formatZiweiHoroscopeOverlays(
  items: readonly ZiweiHoroscopeOverlayItem[],
  compact = false,
): string {
  if (!items.length) return '';
  const shown = compact ? items.slice(0, 4) : items;
  if (compact) {
    return shown.map((item) => `【${item.label}】${item.detail}`).join('；');
  }
  return shown.map((item) => `- 【${item.label}】${item.detail}`).join('\n');
}
