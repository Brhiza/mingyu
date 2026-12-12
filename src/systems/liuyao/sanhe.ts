import tables from './data/sanhe-data.json';
import { SANHE_GROUPS, type EarthlyBranch } from '../ganzhi-foundation';
import { indexBy } from '../shared/declarative';

const groups = Object.entries(SANHE_GROUPS).map(([group, members]) => ({ group, members }));
const groupByTrigger = new Map(groups.flatMap((entry) => entry.members.map((branch) => [
  branch, { ...entry, required: entry.members.filter((member) => member !== branch) },
] as const)));

export interface LiuyaoSanheEntry {
  position: number;
  branch: string;
  isVoid?: boolean;
  isBroken?: boolean;
  isTomb?: boolean;
  isExternalTomb?: boolean;
  dongMuPositions?: readonly number[];
  changedIsVoid?: boolean;
  changedIsBroken?: boolean;
}

export interface LiuyaoSanheResult {
  group: string;
  members: string[];
  description: string;
}

const TOMB_AND_CLASH_BY_BRANCH: Record<string, { tomb: string; clash: string }> = {
  寅: { tomb: '未', clash: '丑' }, 卯: { tomb: '未', clash: '丑' },
  巳: { tomb: '戌', clash: '辰' }, 午: { tomb: '戌', clash: '辰' },
  申: { tomb: '丑', clash: '未' }, 酉: { tomb: '丑', clash: '未' },
  亥: { tomb: '辰', clash: '戌' }, 子: { tomb: '辰', clash: '戌' },
};

function describeFormation(
  detail: string, ready: string, { group, members }: typeof groups[number],
  entries: readonly LiuyaoSanheEntry[], minPositions: number, required: readonly string[] = members,
) {
  const combinations = required.reduce<LiuyaoSanheEntry[][]>((prefixes, branch) => {
    const matches = entries.filter((entry) => entry.branch === branch);
    return prefixes.flatMap((prefix) => matches.map((entry) => [...prefix, entry]));
  }, [[]]);
  const pendingSets = combinations
    .filter((selection) => new Set(selection.map(({ position }) => position)).size >= minPositions)
    .map((selection) => {
      const selectionPositions = new Set(selection.map(({ position }) => position));
      return [...new Set(selection.flatMap((entry) => {
        const tomb = entry.dongMuPositions !== undefined
          ? Boolean(entry.isExternalTomb) || entry.dongMuPositions.some((pos) => !selectionPositions.has(pos))
          : Boolean(entry.isTomb);
        return [
          ...(entry.isVoid || entry.isBroken ? [`待${entry.branch}填实`] : []),
          ...(entry.changedIsVoid ? [`变爻化空待填`] : []),
          ...(entry.changedIsBroken ? [`变爻化破待合`] : []),
          ...(tomb
            ? [
                (() => {
                  const tc = TOMB_AND_CLASH_BY_BRANCH[entry.branch];
                  return tc ? `待${entry.branch}冲墓(${tc.clash}冲${tc.tomb}墓)` : `待${entry.branch}冲墓`;
                })(),
              ]
            : []),
        ];
      }))];
    });
  if (!pendingSets.length || pendingSets.some((items) => items.length === 0)) {
    return `${detail}${ready}`;
  }
  // 去掉被更简成立条件严格包含的冗余分支（例如「待卯填实」已涵盖「待卯填实、待卯冲墓」）。
  const minimal = pendingSets.filter((items, idx) => !pendingSets.some((other, otherIdx) =>
    otherIdx !== idx
    && other.length < items.length
    && other.every((cond) => items.includes(cond)),
  ));
  const labels = [...new Set(minimal.map((items) => items.join('、')))];
  return `${detail}，${members.join('')}齐，${labels.join('或')}后成三合${group}`;
}

/** 三合须来自至少两个动爻或暗动爻位。 */
export function getLiuyaoSanheWithTriggerFromEntries(
  entries: readonly LiuyaoSanheEntry[],
  triggerBranch: string,
  triggerLabel: '日辰' | '月建',
): LiuyaoSanheResult | null {
  const match = groupByTrigger.get(triggerBranch as EarthlyBranch);
  if (!match) return null;
  const { group, members, required } = match;
  const matched = entries.filter(({ branch }) => required.includes(branch as EarthlyBranch));
  const positions = [...new Set(matched.map((entry) => entry.position))].sort((a, b) => a - b);
  if (positions.length < 2 || !required.every((branch) => matched.some((entry) => entry.branch === branch))) {
    return null;
  }
  const positionText = positions.map((position) => `第${position}爻`).join('、');
  return { group, members: [...members],
    description: describeFormation(`${triggerLabel}${triggerBranch}与${positionText}`, `同见三合${group}三支`, match, matched, 2, required) };
}

type ActiveYao = LiuyaoSanheEntry & {
  changedBranch?: string;
  changedEntry?: LiuyaoSanheEntry;
  isChanging: boolean;
};

export interface LiuyaoInHexagramSanheResult extends LiuyaoSanheResult {
  trigram: '内卦' | '外卦' | '跨内外卦';
  positions: number[];
}

const trigrams = tables.trigrams as ReadonlyArray<{
  first: number;
  last: number;
  label: '内卦' | '外卦';
}>;

/**
 * 检测不依赖日月的卦内自成三合局（《增删卜易·三合章》）：
 * 1) 卦中至少三爻（明动/暗动）原爻支合齐三合局三支；
 * 2) 初三两爻动（或四六两爻动）合其变出之爻共成三合局三支。
 */
export function collectLiuyaoInHexagramSanhe(activeYaos: readonly ActiveYao[]): LiuyaoInHexagramSanheResult[] {
  const results: LiuyaoInHexagramSanheResult[] = [];
  const movingByPosition = indexBy(activeYaos.filter((yao) => yao.isChanging).reverse(), (yao) => yao.position);
  for (const match of groups) {
    const { group, members } = match;
    const byOwn = activeYaos.filter((yao) => members.includes(yao.branch as EarthlyBranch));
    const hasThreeBranches = (yaos: readonly ActiveYao[]) => new Set(yaos.map((yao) => yao.position)).size >= 3
      && members.every((member) => yaos.some((yao) => yao.branch === member));
    const addOwn = (yaos: readonly ActiveYao[], trigram: LiuyaoInHexagramSanheResult['trigram']) => {
      results.push({
        group, members: [...members], trigram,
        positions: [...new Set(yaos.map((yao) => yao.position))].sort((a, b) => a - b),
        description: describeFormation(
          `卦内三动爻（${yaos.map((yao) => `第${yao.position}爻${yao.branch}`).join('、')}）`, `自成三合${group}`, match, yaos, 3),
      });
    };
    const localMatches = trigrams.map(({ first, last, label }) => ({
      label, yaos: byOwn.filter(({ position }) => position >= first && position <= last),
    })).filter(({ yaos }) => hasThreeBranches(yaos));
    for (const { yaos, label } of localMatches) addOwn(yaos, label);
    if (!localMatches.length && hasThreeBranches(byOwn)) addOwn(byOwn, '跨内外卦');

    for (const { first, last, label } of trigrams) {
      if (localMatches.some((match) => match.label === label)) continue;
      const firstYao = movingByPosition.get(first);
      const lastYao = movingByPosition.get(last);
      if (!firstYao || !lastYao) continue;
      const entries = [firstYao, lastYao].flatMap((yao) => {
        const changed = yao.changedEntry ?? (yao.changedBranch ? { position: yao.position, branch: yao.changedBranch } : undefined);
        return changed ? [yao, changed] : [yao];
      });
      if (members.every((member) => entries.some(({ branch }) => branch === member))) {
        results.push({
          group, members: [...members], trigram: label, positions: [first, last],
          description: describeFormation(`第${first}、${last}两爻动合变爻`, `成三合${group}`, match, entries, 2),
        });
      }
    }
  }
  return results;
}

/** 保留只消费首局的调用方式。 */
export function getLiuyaoInHexagramSanhe(activeYaos: readonly ActiveYao[]): LiuyaoSanheResult | null {
  const first = collectLiuyaoInHexagramSanhe(activeYaos)[0];
  return first ? { group: first.group, members: first.members, description: first.description } : null;
}

export type LiuyaoPendingSanhe = {
  group: string;
  members: string[];
  presentBranches: [string, string];
  missingBranch: string;
  positions: [number, number];
  description: string;
};

/** 三合局虚一待用：卦中两动（或暗动）爻具三合二支，缺一支待日月或流年太岁填实成局。 */
export function collectLiuyaoPendingSanhe(
  activeYaos: readonly { position: number; najiaDizhi: string }[],
  monthBranch?: string,
  dayBranch?: string,
): LiuyaoPendingSanhe[] {
  const byBranch = new Map<string, number>();
  for (const yao of activeYaos) {
    if (!byBranch.has(yao.najiaDizhi)) byBranch.set(yao.najiaDizhi, yao.position);
  }
  const results: LiuyaoPendingSanhe[] = [];
  for (const { group, members } of groups) {
    const present = members.filter((b) => byBranch.has(b));
    if (present.length !== 2) continue;
    const missingBranch = members.find((b) => !byBranch.has(b));
    if (!missingBranch || missingBranch === monthBranch || missingBranch === dayBranch) continue;
    const p1 = byBranch.get(present[0])!;
    const p2 = byBranch.get(present[1])!;
    if (p1 === p2) continue;
    const positions: [number, number] = p1 < p2 ? [p1, p2] : [p2, p1];
    results.push({
      group,
      members: [...members],
      presentBranches: [present[0], present[1]],
      missingBranch,
      positions,
      description: `第${positions[0]}、${positions[1]}爻(${present.join('')})缺${missingBranch}成三合${group}（虚一待用）`,
    });
  }
  return results;
}
