import { pillarLabels as PILLAR_LABELS, pillarPositions as PILLAR_ORDER } from './pillar-labels';
import { getSanxingPairType, getTenStar, isKe, isStemChong, isStemHe } from '../ganzhi-foundation';
import type { BaziPillar, PillarName } from './pillars';
import { branchesClash, seasonalState, stemElementOf } from './natal-facts';
import { collectTraditionalRoots, type buildDayMasterStrength } from './strength';
import type { buildPatternEvidence } from './pattern-evidence';

type Pillars = Record<PillarName, BaziPillar>;
type Strength = ReturnType<typeof buildDayMasterStrength>;
type PatternEvidence = ReturnType<typeof buildPatternEvidence>;

export interface UsefulGodPlacementItem {
  pillar: PillarName;
  branch?: string;
  stem: string;
  tenGod: string;
  status: '喜用五行透出' | '喜用五行藏支' | '忌神五行透出' | '忌神五行藏支' | '忌神干透出' | '忌神干藏支' | '喜忌冲突' | '中性';
  evidence: string;
}

export interface UsefulGodPlacementProfile {
  items: UsefulGodPlacementItem[];
  favorableCount: number;
  unfavorableCount: number;
  summary: string;
}

export interface StorehouseEntry {
  position: PillarName;
  branch: '辰' | '戌' | '丑' | '未';
  storedElement: string;
  storedStem: string;
  tenGodRole: string;
  role: '库' | '墓';
  openState: '闭库待开' | '透干自开' | '刑冲开库' | '冲墓损根' | '过冲损根';
  openMode?: '六冲开库' | '相刑开库';
  clashCount: number;
  wuxingTone: '喜用' | '忌神' | '中性';
  summary: string;
}

export interface StorehouseProfile {
  entries: StorehouseEntry[];
  summary: string;
}

export interface UsefulGodClarityProfile {
  truthStatus: '真神得用' | '藏而有底' | '虚浮无根' | '原局缺位' | '随运调衡';
  clarityStatus: '清纯' | '微浊有救' | '混浊待清';
  avoidControlStatus: '忌神受制' | '忌神半制' | '忌神肆虐' | '忌神潜伏' | '无定忌神';
  primaryVisiblePillars: PillarName[];
  solidRootPositions: PillarName[];
  evidence: string[];
  summary: string;
}

const STOREHOUSE_SPECS: Record<'辰' | '戌' | '丑' | '未', { element: string; stem: string; partner: string }> = {
  辰: { element: '水', stem: '癸', partner: '戌' },
  戌: { element: '火', stem: '丁', partner: '辰' },
  丑: { element: '金', stem: '辛', partner: '未' },
  未: { element: '木', stem: '乙', partner: '丑' },
};

const SOLID_KINDS = new Set(['本气', '生禄', '正库']);

function tenGodFamilyLabel(tenGod: string): string {
  if (tenGod === '正财' || tenGod === '偏财') return '财库';
  if (tenGod === '正官' || tenGod === '七杀') return '官杀库';
  if (tenGod === '正印' || tenGod === '偏印') return '印库';
  if (tenGod === '食神' || tenGod === '伤官') return '食伤库';
  return '比劫库';
}

/** 登记四柱透干与藏干的喜忌归属落位。 */
export function analyzeUsefulGodPlacement(
  pillars: Pillars,
  favorableWuxing: string[],
  unfavorableWuxing: string[],
  unfavorableStems: readonly string[] = [],
): UsefulGodPlacementProfile {
  const items: UsefulGodPlacementItem[] = [];
  const classify = (stem: string, element: string, location: '透出' | '藏支'): UsefulGodPlacementItem['status'] => {
    if (unfavorableStems.includes(stem)) return location === '透出' ? '忌神干透出' : '忌神干藏支';
    const isFav = element !== '' && favorableWuxing.includes(element);
    const isUnfav = element !== '' && unfavorableWuxing.includes(element);
    if (isFav && isUnfav) return '喜忌冲突';
    if (isFav) return location === '透出' ? '喜用五行透出' : '喜用五行藏支';
    if (isUnfav) return location === '透出' ? '忌神五行透出' : '忌神五行藏支';
    return '中性';
  };

  for (const pillarName of PILLAR_ORDER) {
    const pillar = pillars[pillarName];
    items.push({
      pillar: pillarName,
      stem: pillar.gan,
      tenGod: pillar.tenGod,
      status: classify(pillar.gan, pillar.stemElement, '透出'),
      evidence: `${pillar.gan}透于${pillarName}`,
    });
    for (const hidden of pillar.hiddenStems) {
      items.push({
        pillar: pillarName,
        branch: pillar.zhi,
        stem: hidden.stem,
        tenGod: hidden.tenGod,
        status: classify(hidden.stem, stemElementOf(hidden.stem), '藏支'),
        evidence: `${hidden.stem}藏于${pillar.zhi}`,
      });
    }
  }

  const favorableCount = items.filter((i) => i.status.startsWith('喜用')).length;
  const unfavorableCount = items.filter((i) => i.status.startsWith('忌神')).length;
  return { items, favorableCount, unfavorableCount, summary: '用神落点分析' };
}

export function pickPrimaryAvoidWuxing(
  pillars: Pillars,
  strength: Strength,
  monthCommanderStem: string,
  unfavorableWuxing: string[],
): string {
  if (!unfavorableWuxing.length) return '';
  if (unfavorableWuxing.length === 1) return unfavorableWuxing[0]!;
  const scores = new Map<string, number>();
  for (const el of unfavorableWuxing) scores.set(el, 0);
  const addScore = (el: string, delta: number) => {
    if (scores.has(el)) scores.set(el, (scores.get(el) ?? 0) + delta);
  };
  for (const pos of PILLAR_ORDER) {
    const p = pillars[pos];
    if (pos !== 'day') addScore(p.stemElement, 1.5);
    addScore(p.branchElement, pos === 'month' ? 3.0 : 1.5);
    p.hiddenStems.slice(1).forEach((h) => addScore(stemElementOf(h.stem), 0.5));
  }
  addScore(stemElementOf(monthCommanderStem), 1.0);
  for (const f of strength.formations) {
    if (f.established) addScore(f.element, 2.5);
  }
  let best = unfavorableWuxing[0]!;
  let bestScore = scores.get(best) ?? 0;
  for (const el of unfavorableWuxing) {
    const s = scores.get(el) ?? 0;
    if (s > bestScore) {
      best = el;
      bestScore = s;
    }
  }
  return best;
}

/** 核验四库（辰戌丑未）之墓库属性与开闭冲损状态。 */
export function evaluateNatalStorehouses(
  pillars: Pillars,
  strength: Strength,
  favorableWuxing: readonly string[],
  unfavorableWuxing: readonly string[],
): StorehouseProfile | undefined {
  const monthEl = pillars.month.branchElement;
  const dm = pillars.day.gan;
  const entries: StorehouseEntry[] = [];

  for (const pos of PILLAR_ORDER) {
    const zhi = pillars[pos].zhi;
    if (zhi !== '辰' && zhi !== '戌' && zhi !== '丑' && zhi !== '未') continue;
    const spec = STOREHOUSE_SPECS[zhi];
    const season = seasonalState(monthEl, spec.element);
    const exposedInStems = PILLAR_ORDER.some((p) => pillars[p].stemElement === spec.element);
    const roots = collectTraditionalRoots(pillars, spec.element);
    const hasActionableRoot = roots.some((r) => r.actionable && SOLID_KINDS.has(r.kind));
    const hasFormation = strength.formations.some((f) => f.established && f.element === spec.element);
    const role: '库' | '墓' =
      ['旺', '相'].includes(season) || hasFormation || (exposedInStems && hasActionableRoot) ? '库' : '墓';

    const hitKinds: Array<'六冲开库' | '相刑开库'> = [];
    for (const other of PILLAR_ORDER) {
      if (other === pos) continue;
      const otherZhi = pillars[other].zhi;
      if (branchesClash(zhi, otherZhi)) hitKinds.push('六冲开库');
      else {
        const xing = getSanxingPairType(zhi, otherZhi);
        if (xing && xing !== '自刑') hitKinds.push('相刑开库');
      }
    }
    const clashCount = hitKinds.length;
    const openMode = hitKinds.includes('六冲开库') ? '六冲开库' : hitKinds[0];

    let openState: StorehouseEntry['openState'];
    if (clashCount >= 2) openState = '过冲损根';
    else if (clashCount === 1) openState = role === '库' ? '刑冲开库' : '冲墓损根';
    else openState = exposedInStems ? '透干自开' : '闭库待开';

    const tenGodRole = tenGodFamilyLabel(getTenStar(dm, spec.stem));
    const wuxingTone: StorehouseEntry['wuxingTone'] = favorableWuxing.includes(spec.element)
      ? '喜用'
      : unfavorableWuxing.includes(spec.element) ? '忌神' : '中性';

    const posLabel = PILLAR_LABELS[pos];
    const detail = openState === '过冲损根'
      ? `遭${clashCount}重刑冲，过冲损根（防${spec.element}气震散）`
      : openState === '刑冲开库'
        ? `${openMode}放出${spec.element}气（${wuxingTone}）`
        : openState === '冲墓损根'
          ? `${openMode}引动衰墓（${spec.element}失令孤弱，防伤根待运扶）`
          : openState === '透干自开'
            ? `未受刑冲而干透${spec.element}，库气自通`
            : `闭藏待开（待岁运见${spec.partner}冲开）`;

    entries.push({
      position: pos,
      branch: zhi,
      storedElement: spec.element,
      storedStem: spec.stem,
      tenGodRole,
      role,
      openState,
      ...(openMode ? { openMode } : {}),
      clashCount,
      wuxingTone,
      summary: `${posLabel}${zhi}(${spec.element}${role}·${tenGodRole})：${detail}`,
    });
  }

  if (!entries.length) return undefined;
  return { entries, summary: entries.map((e) => e.summary).join('；') };
}

function isStemBoundInNatal(pillars: Pillars, pos: PillarName): boolean {
  const idx = PILLAR_ORDER.indexOf(pos);
  const stem = pillars[pos].gan;
  return [-1, 1].some((offset) => {
    const neighbor = PILLAR_ORDER[idx + offset];
    if (!neighbor) return false;
    const otherStem = pillars[neighbor].gan;
    if (!isStemHe(stem, otherStem)) return false;
    return !PILLAR_ORDER.some((c) => c !== pos && c !== neighbor && (isStemChong(pillars[c].gan, stem) || isStemChong(pillars[c].gan, otherStem)));
  });
}

/** 评估用神真假神、清浊与忌神受制状态。 */
export function evaluateUsefulGodClarity(input: {
  pillars: Pillars;
  strength: Strength;
  favorableWuxing: readonly string[];
  unfavorableWuxing: readonly string[];
  primaryFavorableWuxing: string;
  primaryUnfavorableWuxing: string;
  patternEvidence: PatternEvidence;
  monthCommanderStem: string;
  isSpecial: boolean;
}): UsefulGodClarityProfile {
  const {
    pillars,
    strength,
    favorableWuxing,
    unfavorableWuxing,
    primaryFavorableWuxing,
    primaryUnfavorableWuxing,
    patternEvidence,
    monthCommanderStem,
    isSpecial,
  } = input;

  if (!primaryFavorableWuxing) {
    return {
      truthStatus: '随运调衡',
      clarityStatus: '清纯',
      avoidControlStatus: primaryUnfavorableWuxing ? '忌神潜伏' : '无定忌神',
      primaryVisiblePillars: [],
      solidRootPositions: [],
      evidence: ['原局平衡流通，依岁运进退顺势调候扶抑'],
      summary: '用神随运调衡（清纯）',
    };
  }

  const primaryVisiblePillars = PILLAR_ORDER.filter((pos) => pillars[pos].stemElement === primaryFavorableWuxing);
  const primaryRoots = collectTraditionalRoots(pillars, primaryFavorableWuxing);
  const solidRoots = primaryRoots.filter((r) => r.actionable && SOLID_KINDS.has(r.kind));
  const allActionableRoots = primaryRoots.filter((r) => r.actionable);
  const solidRootPositions = [...new Set(solidRoots.map((r) => r.position))];
  const monthFavSeason = ['旺', '相'].includes(seasonalState(pillars.month.branchElement, primaryFavorableWuxing));
  const commanderIsPrimary = stemElementOf(monthCommanderStem) === primaryFavorableWuxing;

  const unblockedVisible = primaryVisiblePillars.filter((pos) => {
    const p = pillars[pos];
    const bound = pos !== 'day' && isStemBoundInNatal(pillars, pos);
    const controlledByUnfav = PILLAR_ORDER.some(
      (other) => other !== pos && unfavorableWuxing.includes(pillars[other].stemElement) && isKe(pillars[other].stemElement, p.stemElement),
    );
    return !bound && !controlledByUnfav;
  });

  let truthStatus: UsefulGodClarityProfile['truthStatus'];
  if (primaryVisiblePillars.length > 0 && (solidRoots.length > 0 || monthFavSeason || commanderIsPrimary)) {
    truthStatus = '真神得用';
  } else if (primaryVisiblePillars.length === 0 && allActionableRoots.length > 0) {
    truthStatus = '藏而有底';
  } else if (primaryVisiblePillars.length > 0) {
    truthStatus = '虚浮无根';
  } else {
    truthStatus = '原局缺位';
  }

  const patternBroken = !isSpecial && patternEvidence.decision?.status === '破格';
  const hasUnrepairedBreaker = Boolean(patternEvidence.decision?.breakers?.some((b) => b.effective && b.repairStatus === '不满足'));
  const hasBoundPrimary = primaryVisiblePillars.some((pos) => pos !== 'day' && isStemBoundInNatal(pillars, pos));
  const hasFavInStemsOrSolid = favorableWuxing.some((el) =>
    PILLAR_ORDER.some((pos) => pillars[pos].stemElement === el) || collectTraditionalRoots(pillars, el).some((r) => r.actionable),
  );

  let clarityStatus: UsefulGodClarityProfile['clarityStatus'];
  if (hasUnrepairedBreaker || (patternBroken && !hasFavInStemsOrSolid) || (truthStatus === '虚浮无根' && hasBoundPrimary)) {
    clarityStatus = '混浊待清';
  } else if (patternBroken || hasBoundPrimary || (primaryVisiblePillars.length > 0 && unblockedVisible.length === 0)) {
    clarityStatus = '微浊有救';
  } else {
    clarityStatus = '清纯';
  }

  let avoidControlStatus: UsefulGodClarityProfile['avoidControlStatus'] = '无定忌神';
  if (primaryUnfavorableWuxing) {
    const unfavVis = PILLAR_ORDER.filter((pos) => pos !== 'day' && pillars[pos].stemElement === primaryUnfavorableWuxing);
    const unfavRoots = collectTraditionalRoots(pillars, primaryUnfavorableWuxing).filter((r) => r.actionable);
    const controlledByFav = PILLAR_ORDER.some((pos) =>
      favorableWuxing.some((favEl) => (pillars[pos].stemElement === favEl || pillars[pos].branchElement === favEl) && isKe(favEl, primaryUnfavorableWuxing)),
    );
    const clashedBranch = PILLAR_ORDER.some((pos) =>
      pillars[pos].branchElement === primaryUnfavorableWuxing
      && PILLAR_ORDER.some((other) => other !== pos && branchesClash(pillars[pos].zhi, pillars[other].zhi)),
    );
    if (unfavVis.length === 0 && unfavRoots.length === 0) {
      avoidControlStatus = '忌神受制';
    } else if (unfavVis.length === 0) {
      avoidControlStatus = controlledByFav || clashedBranch ? '忌神受制' : '忌神潜伏';
    } else if (controlledByFav || clashedBranch || unfavRoots.length === 0) {
      avoidControlStatus = unfavRoots.length === 0 || (controlledByFav && clashedBranch) ? '忌神受制' : '忌神半制';
    } else {
      avoidControlStatus = '忌神肆虐';
    }
  }

  const evidence: string[] = [];
  if (primaryVisiblePillars.length) {
    evidence.push(`主用${primaryFavorableWuxing}透于${primaryVisiblePillars.map((p) => `${PILLAR_LABELS[p]}${pillars[p].gan}`).join('、')}`);
  } else {
    evidence.push(`主用${primaryFavorableWuxing}未透天干`);
  }
  if (solidRootPositions.length) {
    evidence.push(`通实根于${solidRootPositions.map((p) => `${PILLAR_LABELS[p]}${pillars[p].zhi}`).join('、')}`);
  } else if (allActionableRoots.length) {
    evidence.push(`仅见余气轻根于${[...new Set(allActionableRoots.map((r) => `${PILLAR_LABELS[r.position]}${r.branch}`))].join('、')}`);
  } else {
    evidence.push('地支无可用同气根');
  }
  if (hasBoundPrimary) evidence.push('主用天干见邻干合绊');
  if (primaryUnfavorableWuxing) evidence.push(`主忌${primaryUnfavorableWuxing}${avoidControlStatus}`);
  const formationsNote = strength.formations.find((f) => f.established && f.element === primaryFavorableWuxing);
  if (formationsNote) evidence.push(`兼见${formationsNote.members}${formationsNote.name}助真`);

  return {
    truthStatus,
    clarityStatus,
    avoidControlStatus,
    primaryVisiblePillars,
    solidRootPositions,
    evidence,
    summary: `${truthStatus}·${clarityStatus}·${avoidControlStatus}（${evidence.join('；')}）`,
  };
}
