import { EARTHLY_BRANCHES } from '../ganzhi-foundation';
import type { ZiweiPromptFlow } from './horoscope-range';
import type { ZiweiIndependentData } from '../ziwei';
import { getMutagensByStem, type HeavenlyStem, type ZiweiEngineRules } from './index';

type CandidateItem = Extract<ZiweiIndependentData, { unknown: unknown }>['unknown']['candidates'][number];
const BIRTH_MONTH_AUX_STARS = ['禄存', '擎羊', '陀罗', '天魁', '天钺', '左辅', '右弼'] as const;
export const HOUR_AUX_STARS = ['文昌', '文曲', '火星', '铃星', '地空', '地劫'] as const;
export const BRANCH_INDEX = new Map<string, number>(EARTHLY_BRANCHES.map((b, i) => [b, i]));

function classifySoulArchetype(palace: CandidateItem['chart']['natal']['palaces'][number] | undefined): string {
  if (!palace || !palace.majorStars.length) return '命无正曜借星簇';
  const names = new Set(palace.majorStars.map((s) => s.name));
  if (['七杀', '破军', '贪狼'].some((s) => names.has(s))) return '杀破狼开拓簇';
  if (['紫微', '天府', '廉贞', '天相'].some((s) => names.has(s))) return '紫府廉相掌权簇';
  if (['天机', '太阴', '天同', '天梁'].some((s) => names.has(s))) return '机月同梁谋划簇';
  return '日月巨门表达簇';
}

export function plateFingerprint(palaces: CandidateItem['chart']['natal']['palaces']): string {
  return [...palaces]
    .sort((a, b) => (BRANCH_INDEX.get(a.earthlyBranch) ?? 0) - (BRANCH_INDEX.get(b.earthlyBranch) ?? 0))
    .map((p) => `${p.earthlyBranch}:${p.majorStars.map((s) => `${s.name}${s.mutagen ?? ''}`).join('/') || '空'}`)
    .join('|');
}

export function formatSharedNatalBase(params: { candidates: readonly CandidateItem[]; genderLabel: string; flows: readonly (ZiweiPromptFlow | undefined)[]; rules: ZiweiEngineRules }) {
  const { candidates, genderLabel, flows, rules } = params;
  const first = candidates[0]!.chart;
  const yearStems = [...new Set(candidates.map((c) => c.chart.natal.chineseDate.slice(0, 1)))];
  const sameYearGan = yearStems.length === 1;
  const yearStem = yearStems[0] ?? '';
  const yearGanZhi = first.natal.chineseDate.split(' ')[0] ?? '';
  const muts = sameYearGan ? getMutagensByStem(yearStem as HeavenlyStem, rules.mutagenSchool) : [];
  const mutLine = muts.length === 4 ? `全天锁定生年四化（${yearStem}干）：禄${muts[0]}、权${muts[1]}、科${muts[2]}、忌${muts[3]}` : '';

  // 生年月系固定吉煞星落支交集
  const branchAuxList: string[] = [];
  const branchStarMap = new Map<string, string[]>();
  for (const b of EARTHLY_BRANCHES) {
    const sharedStars = BIRTH_MONTH_AUX_STARS.filter((starName) =>
      candidates.every((c) => {
        const p = c.chart.natal.palaces.find((x) => x.earthlyBranch === b);
        return Boolean(p && [...p.minorStars, ...p.adjectiveStars].some((s) => s.name === starName));
      }),
    );
    if (sharedStars.length) branchStarMap.set(b, sharedStars);
  }
  for (const [b, stars] of branchStarMap) {
    const idx = BRANCH_INDEX.get(b) ?? 0;
    const prev = EARTHLY_BRANCHES[(idx + 11) % 12]!;
    const next = EARTHLY_BRANCHES[(idx + 1) % 12]!;
    const flankedYangTuo = stars.includes('禄存')
      && (branchStarMap.get(prev)?.includes('擎羊') || branchStarMap.get(next)?.includes('擎羊'))
      && (branchStarMap.get(prev)?.includes('陀罗') || branchStarMap.get(next)?.includes('陀罗'));
    branchAuxList.push(`${b}宫[${stars.join('、')}${flankedYangTuo ? '·全天羊陀夹' : ''}]`);
  }

  // 跨换日、换年、童限或起限的候选不能由第一张盘代言。
  let sharedLimitSummary = '';
  const common = flows[0];
  if (common && flows.length === candidates.length && flows.every((f) => f?.year === common.year)) {
    const { heavenlyStem, earthlyBranch } = common.yearly;
    const annualMuts = getMutagensByStem(heavenlyStem as HeavenlyStem, rules.mutagenSchool);
    const annualLine = `${common.year}${heavenlyStem}${earthlyBranch}流年太岁同驻「${earthlyBranch}」宫（流四化：禄${annualMuts[0]}/权${annualMuts[1]}/科${annualMuts[2]}/忌${annualMuts[3]}）`;
    sharedLimitSummary = annualLine;
    if (flows.every((f) => f?.kind === common.kind && f.nominalAge === common.nominalAge)) {
      const names = new Set<string | undefined>(flows.map((f, i) => candidates[i]!.chart.natal.palaces[f!.decadal.index]?.name));
      const label = common.kind === 'childhood' ? '童限' : '大限';
      const steps = new Set(flows.map((flow) => Math.ceil(flow!.range[0] / 10)));
      if (common.kind === 'decadal' && names.size === 1 && !names.has(undefined) && steps.size === 1) {
        sharedLimitSummary = `虚岁${common.nominalAge}岁，${candidates.length}个候选均在第${[...steps][0]}大限·本命「${[...names][0]}」；${annualLine}。`;
      } else if (names.size <= 2 && !names.has(undefined)) {
        sharedLimitSummary = `虚岁${common.nominalAge}岁，${candidates.length}个候选${label}落本命[${[...names].join('/')}]；${annualLine}。`;
      }
    }
  }

  const lines = [
    `${sameYearGan ? `生年${yearGanZhi}` : '跨年分界'}${genderLabel ? `·${genderLabel}` : ''}；${mutLine || '生年四化随年干切换'}。`,
    branchAuxList.length ? `生年月系固定吉煞（全天不变落支）：${branchAuxList.join('；')}。` : '',
    sharedLimitSummary ? `全天收敛运限锚点：${sharedLimitSummary}` : '',
  ].filter(Boolean);

  return {
    section: lines.length ? `【全天不变共性底座】\n${lines.join('\n')}` : '',
    sharedLimitSummary,
  };
}

export function buildZiweiRectificationClusters(params: { candidates: readonly CandidateItem[]; isMinor: boolean; approxAge: number }): string {
  const { candidates, isMinor, approxAge } = params;
  if (candidates.length < 4) return '';
  type ClusterItem = { index: number; cand: CandidateItem; luPalace: string; jiPalace: string; bodyPalace: string; startAge: number };
  const clusters = new Map<string, ClusterItem[]>();
  const firstLunarDay = candidates[0]!.chart.natal.lunarDate;
  candidates.forEach((cand, index) => {
    const palaces = cand.chart.natal.palaces;
    const soulPalace = palaces.find((p) => p.name === '命宫');
    const bodyPalace = palaces.find((p) => p.isBodyPalace);
    const luPalace = palaces.find((p) => [...p.majorStars, ...p.minorStars].some((s) => s.mutagen === '禄'));
    const jiPalace = palaces.find((p) => [...p.majorStars, ...p.minorStars].some((s) => s.mutagen === '忌'));
    const startAge = Math.min(...palaces.map((p) => p.decadal.range[0]).filter((n) => n > 0));
    const key = cand.chart.natal.lunarDate !== firstLunarDay ? '晚子换日异动簇' : classifySoulArchetype(soulPalace);
    const list = clusters.get(key) ?? [];
    list.push({
      index, cand, luPalace: luPalace?.name ?? '待查', jiPalace: jiPalace?.name ?? '待查',
      bodyPalace: bodyPalace?.name ?? '待查', startAge: Number.isFinite(startAge) ? startAge : 0,
    });
    clusters.set(key, list);
  });

  const lines: string[] = [];
  if (isMinor) lines.push(`当前约 ${Math.max(0, approxAge)} 岁（${approxAge < 6 ? '幼童' : '未成年'}）：免以过往成人大事考时，仅列各簇先天性情动静观察点。`);
  for (const [label, items] of clusters) {
    const idxs = items.map((x) => x.index).join(',');
    const sampleMains = [...new Set(items.map((x) => {
      const ps = x.cand.chart.natal.palaces;
      const sp = ps.find((p) => p.name === '命宫');
      const opp = sp && !sp.majorStars.length ? ps[(sp.index + 6) % 12] : undefined;
      const starDesc = sp?.majorStars.map((s) => `${s.name}${s.brightness ?? ''}`).join('/')
        || (opp?.majorStars.length ? `借${opp.majorStars.map((s) => `${s.name}${s.brightness ?? ''}`).join('/')}` : '借对宫');
      return `${x.cand.chart.natal.soulBranch}[${starDesc}]`;
    }))].join('、');
    const luDist = [...new Set(items.map((x) => x.luPalace))].join('/');
    const jiDist = [...new Set(items.map((x) => x.jiPalace))].join('/');
    const bodyDist = [...new Set(items.map((x) => x.bodyPalace))].join('/');
    const ageDist = [...new Set(items.map((x) => x.startAge).filter((n) => n > 0))].sort((a, b) => a - b).join('/');
    lines.push(`- ${label}［候${idxs}］：命宫${sampleMains}${ageDist ? `；起限${ageDist}岁` : ''}；生年禄落「${luDist}」、忌落「${jiDist}」，身宫落「${bodyDist}」。`);
  }
  if (!isMinor) lines.push('定盘抓手：对比命主换限起运年龄（2/3/4/5/6岁起限节点）、执着重心（身宫落宫）、资源与波折领域（生年禄/忌落宫）及昌曲火铃空劫落位，配合外显性情即可快速收敛时辰。');
  return `【考时预聚类与定盘核验锚点】\n${lines.join('\n')}`;
}

export const GOOD_TOPIC_AUX = new Set(['左辅', '右弼', '文昌', '文曲', '天魁', '天钺', '禄存', '天马']);
export const SHA_TOPIC_AUX = new Set(['火星', '铃星', '擎羊', '陀罗', '地空', '地劫']);
