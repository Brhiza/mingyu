import tables from './data/liuyao-data.json';
import { EARTHLY_BRANCHES, getBranchIndex } from '../ganzhi-foundation';
import { LU_SHEN, SANHE_SHENSHA, tianyiBranches, wenchangBranch, YANG_STEM_YANG_REN } from '../shared/shensha-tables';

const MONTH_TIANXI_MAP: Record<string, string> = tables.MONTH_TIANXI_MAP;
const sanheNames = tables.sanheNames as Record<keyof NonNullable<(typeof SANHE_SHENSHA)[string]>, string>;

export interface LiuyaoShenshaLine {
  position: number;
  sixRelative: string;
  najiaDizhi: string;
}

export interface LiuyaoShenshaInput {
  ganzhi: { month: string; day: string };
  yaosDetail: readonly LiuyaoShenshaLine[];
}

export interface LiuyaoShenshaEntry {
  label: string;
  branches: string[];
  hits: string[];
  text: string;
}

/** 按日干支与月建计算六爻常用神煞及其在卦中的落爻位置。 */
export function calculateLiuyaoShensha(data: LiuyaoShenshaInput): LiuyaoShenshaEntry[] {
  const dayStem = data.ganzhi.day[0] ?? '';
  const dayBranch = data.ganzhi.day[1] ?? '';
  const monthBranch = data.ganzhi.month[1] ?? '';
  const monthIdx = getBranchIndex(monthBranch);
  const tianyiBranch = monthIdx >= 0 ? EARTHLY_BRANCHES[(monthIdx + 11) % 12] : '';
  const tianxiBranch = MONTH_TIANXI_MAP[monthBranch] ?? '';
  const sanhe = SANHE_SHENSHA[dayBranch];

  const locateBranches = (branches: readonly string[]) =>
    data.yaosDetail
      .filter((y) => branches.includes(y.najiaDizhi))
      .map((y) => `${y.position}爻${y.sixRelative}${y.najiaDizhi}`);

  const buildEntry = (label: string, branches: string[]): LiuyaoShenshaEntry => {
    const hits = locateBranches(branches);
    const suffix = hits.length ? `［临${hits.join('/')}］` : '';
    return {
      label,
      branches,
      hits,
      text: `${label}${branches.join('、')}${suffix}`,
    };
  };

  const guiren = dayStem === '辛' ? ['午', '寅'] : tianyiBranches(dayStem)?.split('');
  const singles: [string, string | undefined][] = [
    ['禄神', LU_SHEN[dayStem]],
    ['羊刃', YANG_STEM_YANG_REN[dayStem]],
    ['文昌', wenchangBranch(dayStem)],
    ...(sanhe ? (Object.entries(sanheNames) as [keyof typeof sanhe, string][]).map(([key, label]): [string, string] => [
      label, sanhe[key],
    ]) : []),
    ['天医（月）', tianyiBranch],
    ['天喜（月）', tianxiBranch],
  ];

  return [
    ...(guiren?.length ? [buildEntry('天乙贵人', guiren)] : []),
    ...singles.flatMap(([label, branch]) => (branch ? [buildEntry(label, [branch])] : [])),
  ];
}

export function formatLiuyaoShenshaSummary(
  entries: readonly LiuyaoShenshaEntry[],
  options?: { onlyHits?: boolean },
): string {
  const list = options?.onlyHits ? entries.filter((entry) => entry.hits.length > 0) : entries;
  if (!options?.onlyHits) return list.map((entry) => entry.text).join('；');
  return list
    .map((entry) => `${entry.label}${entry.branches.join('、')}［临${entry.hits.map((h) => h.replace(/^(\d+爻).*$/u, '$1')).join('/')}］`)
    .join('；');
}
