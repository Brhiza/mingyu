import { pillarPositions as positions, pillarLabels as labels } from './pillar-labels';
import type { BaziPillar, PillarName } from './pillars';
import { branchesClash } from './natal-facts';

type Pillars = Record<PillarName, BaziPillar>;

export type ZhuanwangPatternName = '曲直格' | '炎上格' | '稼穑格' | '从革格' | '润下格';

export interface ZhuanwangPatternResult {
  pattern: ZhuanwangPatternName;
  route: string;
  method: string;
  status: '条件成立' | '存在反证';
  dayStem: string;
  monthBranch: string;
  members: Array<{ branch: string; positions: PillarName[]; hiddenStems: string[] }>;
  visibleOfficer: Array<{ position: PillarName; stem: string }>;
  hiddenOfficer: Array<{ position: PillarName; branch: string; stem: string }>;
  externalClashes: Array<{ position: PillarName; branch: string; targets: string[] }>;
  visibleOutput: Array<{ position: PillarName; stem: string }>;
  visibleWealth: Array<{ position: PillarName; stem: string }>;
  blockers: string[];
  limitation: string;
}

interface ZhuanwangSpec {
  pattern: ZhuanwangPatternName;
  dayStems: string;
  officers: string;
  outputs: string;
  wealths: string;
  sanhe?: { members: string; method: string; seasonalMonths: string };
  sanhui?: { members: string; method: string };
  isEarth?: boolean;
  /** 本方三合/三会成员支内固有余气/合从藏干（不透干、无局外根时不单独破格）。 */
  allowMemberHiddenOfficer?: boolean;
}

const ZHUANWANG_SPECS: readonly ZhuanwangSpec[] = [
  {
    pattern: '曲直格', dayStems: '甲乙', officers: '庚辛', outputs: '丙丁', wealths: '戊己',
    sanhe: { members: '亥卯未', method: '《三命通会》卷六亥卯未曲直法', seasonalMonths: '寅卯辰' },
    sanhui: { members: '寅卯辰', method: '《渊海子平·神趣八法·类象》春生寅卯辰法' },
  },
  {
    pattern: '炎上格', dayStems: '丙丁', officers: '壬癸', outputs: '戊己', wealths: '庚辛',
    sanhe: { members: '寅午戌', method: '《三命通会》卷六寅午戌炎上法', seasonalMonths: '巳午未' },
    sanhui: { members: '巳午未', method: '《渊海子平·神趣八法·类象》夏生巳午未法' },
  },
  {
    pattern: '稼穑格', dayStems: '戊己', officers: '甲乙', outputs: '庚辛', wealths: '壬癸',
    isEarth: true,
    allowMemberHiddenOfficer: true,
  },
  {
    pattern: '从革格', dayStems: '庚辛', officers: '丙丁', outputs: '壬癸', wealths: '甲乙',
    sanhe: { members: '巳酉丑', method: '《三命通会》卷六巳酉丑从革法', seasonalMonths: '申酉戌' },
    sanhui: { members: '申酉戌', method: '《渊海子平·神趣八法·类象》秋生申酉戌法' },
    allowMemberHiddenOfficer: true,
  },
  {
    pattern: '润下格', dayStems: '壬癸', officers: '戊己', outputs: '甲乙', wealths: '丙丁',
    sanhe: { members: '申子辰', method: '《三命通会》卷六申子辰润下法', seasonalMonths: '亥子丑' },
    sanhui: { members: '亥子丑', method: '《渊海子平·神趣八法·类象》冬生亥子丑法' },
    allowMemberHiddenOfficer: true,
  },
];

function evaluateZhuanwangSpec(pillars: Pillars, spec: ZhuanwangSpec): ZhuanwangPatternResult | null {
  if (!spec.dayStems.includes(pillars.day.gan)) return null;
  const allBranches = positions.map((position) => pillars[position].zhi);
  const complete = (members: string) => [...members].every((branch) => allBranches.includes(branch));

  let route: string | null = null;
  let method = '';
  let members = '';
  let seasonalMonths = '';
  if (spec.isEarth) {
    const earthBranches = '辰戌丑未';
    const earthCount = allBranches.filter((b) => earthBranches.includes(b)).length;
    if (complete(earthBranches)) {
      route = '辰戌丑未四库';
      method = '《三命通会》卷六辰戌丑未稼穑法';
      members = earthBranches;
      seasonalMonths = earthBranches;
    } else if (earthBranches.includes(pillars.month.zhi) && earthCount >= 3 && allBranches.every((b) => earthBranches.includes(b) || '巳午'.includes(b))) {
      route = '四季土旺火生';
      method = '《滴天髓·形象》四季土旺稼穑法';
      members = [...new Set(allBranches.filter((b) => earthBranches.includes(b)))].join('');
      seasonalMonths = earthBranches;
    }
  } else {
    if (spec.sanhe && complete(spec.sanhe.members)) {
      route = `${spec.sanhe.members}${spec.pattern === '曲直格' ? '木局' : spec.pattern === '炎上格' ? '火局' : spec.pattern === '从革格' ? '金局' : '水局'}`;
      method = spec.sanhe.method;
      members = spec.sanhe.members;
      seasonalMonths = spec.sanhe.seasonalMonths;
    } else if (spec.sanhui && complete(spec.sanhui.members) && spec.sanhui.members.includes(pillars.month.zhi)) {
      route = `${spec.sanhui.members}${spec.pattern === '曲直格' ? '东方' : spec.pattern === '炎上格' ? '南方' : spec.pattern === '从革格' ? '西方' : '北方'}`;
      method = spec.sanhui.method;
      members = spec.sanhui.members;
      seasonalMonths = spec.sanhui.members;
    }
  }
  if (!route) return null;

  const memberFacts = [...members].map((branch) => ({
    branch,
    positions: positions.filter((position) => pillars[position].zhi === branch),
    hiddenStems: pillars[positions.find((position) => pillars[position].zhi === branch)!].hiddenStems.map((item) => item.stem),
  }));
  const visibleOfficer = positions.flatMap((position) =>
    spec.officers.includes(pillars[position].gan) ? [{ position, stem: pillars[position].gan }] : []);
  const hiddenOfficer = positions.flatMap((position) => {
    const branch = pillars[position].zhi;
    if (spec.allowMemberHiddenOfficer && members.includes(branch)) return [];
    return pillars[position].hiddenStems.flatMap(({ stem }) =>
      spec.officers.includes(stem) ? [{ position, branch, stem }] : []);
  });
  const externalClashes = positions.flatMap((position) => {
    const branch = pillars[position].zhi;
    if (members.includes(branch)) return [];
    const targets = [...members].filter((member) => branchesClash(branch, member));
    return targets.length ? [{ position, branch, targets }] : [];
  });
  const visibleOutput = positions.flatMap((position) =>
    position !== 'day' && spec.outputs.includes(pillars[position].gan) ? [{ position, stem: pillars[position].gan }] : []);
  const visibleWealth = positions.flatMap((position) =>
    position !== 'day' && spec.wealths.includes(pillars[position].gan) ? [{ position, stem: pillars[position].gan }] : []);
  const isSanheRoute = !spec.isEarth && Boolean(spec.sanhe && route.startsWith(spec.sanhe.members));
  const heavyWealthBreak = spec.isEarth
    ? visibleWealth.length >= 2 || allBranches.some((b) => '亥子'.includes(b))
    : visibleWealth.length >= 2
      || (isSanheRoute && !seasonalMonths.includes(pillars.month.zhi) && visibleWealth.length >= 1 && visibleOutput.length >= 1);
  const officerBreakLabel = `${spec.officers}透干`;
  const hiddenOfficerLabel = `${spec.officers}藏支`;
  const blockers = [
    ...(visibleOfficer.length ? [officerBreakLabel] : []),
    ...(hiddenOfficer.length ? [hiddenOfficerLabel] : []),
    ...(externalClashes.length ? ['局外支直接冲局'] : []),
    ...(heavyWealthBreak ? [spec.isEarth ? '强水财破稼穑土势' : visibleWealth.length >= 2 ? '财星重透通根破专旺' : '非当季月令且见泄耗成势破专旺'] : []),
  ];
  return {
    pattern: spec.pattern,
    route,
    method,
    status: blockers.length ? '存在反证' : '条件成立',
    dayStem: pillars.day.gan,
    monthBranch: pillars.month.zhi,
    members: memberFacts,
    visibleOfficer,
    hiddenOfficer,
    externalClashes,
    visibleOutput,
    visibleWealth,
    blockers,
    limitation: '按所列传统路线和严格官杀破格口径裁定；食伤透出记为泄秀条件，破格则归回普通正格，综合取用见用神裁定层。',
  };
}

/** 专旺五格（曲直/炎上/稼穑/从革/润下）严格路线与破格反证核验。 */
export function buildZhuanwangPattern(pillars: Pillars): ZhuanwangPatternResult | null {
  for (const spec of ZHUANWANG_SPECS) {
    const matched = evaluateZhuanwangSpec(pillars, spec);
    if (matched) return matched;
  }
  return null;
}

/** 曲直按两种明确路线核对，支中金及局外直接六冲分别保留。 */
export function buildQuzhi(pillars: Pillars) {
  const matched = evaluateZhuanwangSpec(pillars, ZHUANWANG_SPECS[0]!);
  if (!matched) return null;
  const { visibleOfficer: visibleMetal, hiddenOfficer: hiddenMetal, ...rest } = matched;
  return {
    ...rest,
    visibleMetal,
    hiddenMetal,
    limitation: '按所列传统路线和严格金制口径裁定；火土透出分别记为泄秀与财星条件，破格则归回普通正格，综合取用见用神裁定层。',
  };
}

type Quzhi = NonNullable<ReturnType<typeof buildQuzhi>>;
export function formatQuzhi(value: Quzhi | null) {
  if (!value) return '未命中两条曲直结构路线。';
  return `${value.pattern}（${value.route}）：${value.status}；${value.method}。成员：${value.members.map((item) => `${item.branch}在${item.positions.map((p) => labels[p]).join('、')}，藏${item.hiddenStems.join('、')}`).join('；')}。\n庚辛透干：${value.visibleMetal.map((item) => `${labels[item.position]}${item.stem}`).join('、') || '未见'}；庚辛藏支：${value.hiddenMetal.map((item) => `${labels[item.position]}${item.branch}藏${item.stem}`).join('、') || '未见'}；局外冲：${value.externalClashes.map((item) => `${labels[item.position]}${item.branch}冲${item.targets.join('、')}`).join('、') || '未见'}。\n食伤明透：${value.visibleOutput.map((item) => `${labels[item.position]}${item.stem}`).join('、') || '未见'}；财星明透：${value.visibleWealth.map((item) => `${labels[item.position]}${item.stem}`).join('、') || '未见'}。${value.limitation}`;
}
