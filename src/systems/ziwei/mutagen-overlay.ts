export interface ThreeTierMutagenHit {
  tier: '生年' | '大限' | '童限' | '流年' | '流月' | '流日';
  mutagen: '禄' | '权' | '科' | '忌';
  star: string;
  scopePalace?: string;
}

export interface ThreeTierOverlayItem {
  palaceIndex: number;
  natalPalace: string;
  earthlyBranch: string;
  oppositeNatalPalace: string;
  kind: 'multi-lu' | 'multi-ji' | 'lu-ji-clash' | 'quan-ke-boost';
  label: string;
  hits: ThreeTierMutagenHit[];
  detail: string;
}

type OverlayPalace = {
  index: number;
  name: string;
  earthlyBranch: string;
  majorStars: readonly { name: string; mutagen?: string }[];
  minorStars: readonly { name: string; mutagen?: string }[];
};

type OverlayPlacement = {
  mutagen: string;
  star: string;
  targetIndex: number;
  natalPalace: string;
  targetBranch: string;
  scopePalace: string;
};

/**
 * A2 · 紫微斗数「三代四化叠宫引擎」（本命生年 × 大限 × 流年）：
 * 按 12 物理宫聚合三层四化，精准检出双禄/三禄聚焦、双忌/叠忌冲对宫、禄忌交战与权科加持。
 */
export function buildThreeTierMutagenOverlay(
  palaces: readonly OverlayPalace[],
  decadalPlacements?: readonly OverlayPlacement[],
  yearlyPlacements?: readonly OverlayPlacement[],
  decadalTierLabel: '大限' | '童限' = '大限',
  options?: { isMinor?: boolean; monthlyPlacements?: readonly OverlayPlacement[]; dailyPlacements?: readonly OverlayPlacement[] },
): ThreeTierOverlayItem[] {
  if (palaces.length !== 12) return [];
  const palacesByIndex = new Map(palaces.map((palace) => [palace.index, palace]));
  const orderedPalaces = [...palaces].sort((a, b) => a.index - b.index);
  const buckets = new Map<number, ThreeTierMutagenHit[]>();
  const addHit = (idx: number, hit: ThreeTierMutagenHit) => {
    const arr = buckets.get(idx) ?? [];
    arr.push(hit);
    buckets.set(idx, arr);
  };

  for (const p of palaces) {
    for (const s of [...p.majorStars, ...p.minorStars]) {
      if (s.mutagen === '禄' || s.mutagen === '权' || s.mutagen === '科' || s.mutagen === '忌') {
        addHit(p.index, { tier: '生年', mutagen: s.mutagen, star: s.name });
      }
    }
  }
  const scopes = [
    [decadalTierLabel, decadalPlacements],
    ['流年', yearlyPlacements],
    ['流月', options?.monthlyPlacements],
    ['流日', options?.dailyPlacements],
  ] as const;
  for (const [tier, placements] of scopes) {
    for (const { targetIndex, mutagen, star, scopePalace } of placements ?? []) {
      addHit(targetIndex, {
        tier,
        mutagen: mutagen as ThreeTierMutagenHit['mutagen'],
        star,
        scopePalace,
      });
    }
  }

  const results: ThreeTierOverlayItem[] = [];
  const fmtHit = (h: ThreeTierMutagenHit) =>
    `${h.tier}化${h.mutagen}${h.star}${h.scopePalace ? `(${h.tier}${h.scopePalace})` : ''}`;

  const describeHits = (hits: ThreeTierMutagenHit[]) => hits.map(fmtHit).join('＋');
  const tiers = (hits: ThreeTierMutagenHit[]) => new Set(hits.map(({ tier }) => tier)).size;
  const palaceLabel = (palace: OverlayPalace) => `本命${palace.name}（${palace.earthlyBranch}）`;
  const emit = (
    palace: OverlayPalace,
    opposite: OverlayPalace,
    kind: ThreeTierOverlayItem['kind'],
    label: string,
    hits: ThreeTierMutagenHit[],
    detail: string,
  ) => results.push({
    palaceIndex: palace.index,
    natalPalace: palace.name,
    earthlyBranch: palace.earthlyBranch,
    oppositeNatalPalace: opposite.name,
    kind,
    label,
    hits,
    detail,
  });

  for (const palace of orderedPalaces) {
    const hits = buckets.get(palace.index) ?? [];
    if (hits.length < 2) continue;
    const opposite = palacesByIndex.get((palace.index + 6) % 12);
    if (!opposite) continue;
    const lu = hits.filter(({ mutagen }) => mutagen === '禄');
    const ji = hits.filter(({ mutagen }) => mutagen === '忌');
    const authority = hits.filter(({ mutagen }) => mutagen === '权' || mutagen === '科');
    const prefix = palaceLabel(palace);
    const stacks = [
      { hits: ji, kind: 'multi-ji', labels: ['双忌叠冲', '三忌叠冲'], effect: '直冲' },
      { hits: lu, kind: 'multi-lu', labels: ['双禄叠加', '三禄聚焦'], effect: '照耀' },
    ] as const;
    for (const stack of stacks) {
      if (tiers(stack.hits) < 2 || stack.hits.length < 2) continue;
      emit(
        palace,
        opposite,
        stack.kind,
        stack.labels[stack.hits.length >= 3 ? 1 : 0],
        stack.hits,
        `${prefix}叠见${describeHits(stack.hits)}，${stack.effect}对宫本命${opposite.name}`,
      );
    }
    if (lu.length && ji.length) {
      const both = [...lu, ...ji];
      emit(
        palace,
        opposite,
        'lu-ji-clash',
        '禄忌交战',
        both,
        `${prefix}同宫见${describeHits(both)}（先得后耗/得失并存，波及对宫${opposite.name}）`,
      );
    }
    if (tiers(authority) >= 2) {
      const hasMultiJi = ji.length >= 2 && tiers(ji) >= 2;
      const sameStarJi = authority.some((a) => ji.some((j) => j.star === a.star));
      const hasQuan = authority.some((a) => a.mutagen === '权');
      const hasKe = authority.some((a) => a.mutagen === '科');
      const authorityLabel = hasQuan && hasKe ? '权科叠加' : hasQuan ? '双权叠加' : '双科叠加';
      if (hasMultiJi || sameStarJi) {
        emit(
          palace,
          opposite,
          'quan-ke-boost',
          '权科遇忌交错',
          authority,
          `${prefix}叠见${describeHits(authority)}，但同宫见${hasMultiJi ? '双忌叠冲' : '同星权/科忌交战'}（权责承压与名实拉锯并见，不作纯吉加持论）`,
        );
      } else {
        const boostNote = options?.isMinor
          ? (hasQuan ? '（学业专注/长辈规范与表达执行力正面加持）' : '（名声学业/考运清晰度正面加持）')
          : (hasQuan ? '（职权/声望/执行力加持）' : '（声望/文书/贵人美誉加持）');
        emit(
          palace,
          opposite,
          'quan-ke-boost',
          authorityLabel,
          authority,
          `${prefix}叠见${describeHits(authority)}${boostNote}`,
        );
      }
    }
  }

  const jiAt = (palace: OverlayPalace) => (buckets.get(palace.index) ?? []).filter(({ mutagen }) => mutagen === '忌');
  const luAt = (palace: OverlayPalace) => (buckets.get(palace.index) ?? []).filter(({ mutagen }) => mutagen === '禄');
  for (const palace of orderedPalaces) {
    if (palace.index >= 6) continue;
    const opposite = palacesByIndex.get(palace.index + 6);
    if (!opposite) continue;
    const local = jiAt(palace), other = jiAt(opposite);
    const combined = [...local, ...other];
    if (local.length && other.length && tiers(combined) >= 2) {
      emit(
        palace,
        opposite,
        'multi-ji',
        '对宫双忌对冲',
        combined,
        `${palaceLabel(palace)}见${describeHits(local)}与对宫${palaceLabel(opposite)}${describeHits(other)}对冲激荡`,
      );
    }
    const localLu = luAt(palace), otherLu = luAt(opposite);
    const combinedLu = [...localLu, ...otherLu];
    if (localLu.length && otherLu.length && tiers(combinedLu) >= 2) {
      emit(
        palace,
        opposite,
        'multi-lu',
        '对宫双禄对拱',
        combinedLu,
        `${palaceLabel(palace)}见${describeHits(localLu)}与对宫${palaceLabel(opposite)}${describeHits(otherLu)}双禄对拱照耀`,
      );
    }
  }
  for (const palace of orderedPalaces) {
    const opposite = palacesByIndex.get((palace.index + 6) % 12);
    if (!opposite) continue;
    const localJi = jiAt(palace), oppLu = luAt(opposite);
    const combined = [...localJi, ...oppLu];
    if (localJi.length && oppLu.length && tiers(combined) >= 2) {
      emit(
        palace,
        opposite,
        'lu-ji-clash',
        '对宫禄忌对冲',
        combined,
        `${palaceLabel(palace)}见${describeHits(localJi)}直冲对宫${palaceLabel(opposite)}${describeHits(oppLu)}（跨代禄忌对冲）`,
      );
    }
  }

  return results;
}

export function formatThreeTierMutagenOverlay(items: readonly ThreeTierOverlayItem[]): string {
  if (!items.length) return '';
  return items.map((item) => `- 【${item.label}】${item.detail}`).join('\n');
}
